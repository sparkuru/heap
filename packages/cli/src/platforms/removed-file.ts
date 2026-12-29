import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  captureFileAccessSnapshot,
  writeFileAtomic,
  type FileAccessSnapshot,
} from "../utils/atomic-write.js";

const XATTR_HELPER = fileURLToPath(
  new URL("../templates/cli-internal/copy-xattrs.py", import.meta.url),
);

export interface RemovedFile {
  fd: number;
  stat: fs.BigIntStats;
  fingerprint: string;
}

const closeOnCollection = new FinalizationRegistry<number>((fd) => {
  try {
    fs.closeSync(fd);
  } catch {
    /* Already closed. */
  }
});

function sameIdentity(
  stat: fs.BigIntStats,
  identity: FileAccessSnapshot["identity"],
): boolean {
  return (
    stat.dev === identity.dev &&
    stat.ino === identity.ino &&
    stat.size === identity.size &&
    stat.mtimeNs === identity.mtimeNs &&
    stat.ctimeNs === identity.ctimeNs
  );
}

function sameRemovedFile(left: fs.BigIntStats, right: fs.BigIntStats): boolean {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.nlink === right.nlink &&
    left.mode === right.mode &&
    left.uid === right.uid &&
    left.gid === right.gid &&
    left.size === right.size &&
    left.mtimeNs === right.mtimeNs &&
    left.ctimeNs === right.ctimeNs
  );
}

/** Keep the original inode open so rollback can restore its access metadata. */
export function removeFileForRollback(
  file: string,
  expected: FileAccessSnapshot,
): RemovedFile {
  const current = captureFileAccessSnapshot(file);
  if (
    current.fingerprint !== expected.fingerprint ||
    Object.keys(expected.identity).some(
      (key) =>
        expected.identity[key as keyof typeof expected.identity] !==
        current.identity[key as keyof typeof current.identity],
    )
  ) {
    throw new Error(`Platform file changed before removal: ${file}`);
  }
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY |
      (fs.constants.O_NOFOLLOW ?? 0) |
      (fs.constants.O_NONBLOCK ?? 0),
  );
  try {
    const opened = fs.fstatSync(fd, { bigint: true });
    const entry = fs.lstatSync(file, { bigint: true });
    if (
      !opened.isFile() ||
      opened.nlink !== 1n ||
      !sameIdentity(opened, expected.identity) ||
      entry.dev !== opened.dev ||
      entry.ino !== opened.ino
    ) {
      throw new Error(`Platform file changed before removal: ${file}`);
    }
    fs.unlinkSync(file);
    const stat = fs.fstatSync(fd, { bigint: true });
    if (stat.nlink !== 0n)
      throw new Error(`Removed platform file acquired another link: ${file}`);
    const removed = { fd, stat, fingerprint: expected.fingerprint };
    closeOnCollection.register(removed, fd, removed);
    return removed;
  } catch (error) {
    fs.closeSync(fd);
    throw error;
  }
}

export function closeRemovedFile(removed: RemovedFile): void {
  closeOnCollection.unregister(removed);
  fs.closeSync(removed.fd);
}

function copyAccess(removed: RemovedFile, destinationFd: number): void {
  const options = {
    encoding: "utf8" as const,
    stdio: ["ignore", "pipe", "pipe", removed.fd, destinationFd] as [
      "ignore",
      "pipe",
      "pipe",
      number,
      number,
    ],
  };
  let result = spawnSync(
    "python3",
    [XATTR_HELPER, "--expect", removed.fingerprint],
    options,
  );
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
    result = spawnSync(
      "python",
      [XATTR_HELPER, "--expect", removed.fingerprint],
      options,
    );
  }
  if (result.error || result.status !== 0) {
    throw new Error(
      `Cannot restore platform file access metadata: ${result.error?.message ?? result.stderr.trim()}`,
    );
  }
}

/** Recreate an absent file exclusively, retaining the removed inode's metadata. */
export function restoreRemovedFile(
  file: string,
  bytes: Buffer,
  removed: RemovedFile,
  verifyDestination: () => void,
): void {
  if (
    !sameRemovedFile(removed.stat, fs.fstatSync(removed.fd, { bigint: true }))
  ) {
    throw new Error(`Removed platform file changed before rollback: ${file}`);
  }
  const original = Buffer.alloc(bytes.length);
  let offset = 0;
  while (offset < original.length) {
    const count = fs.readSync(
      removed.fd,
      original,
      offset,
      original.length - offset,
      offset,
    );
    if (count === 0) break;
    offset += count;
  }
  if (offset !== bytes.length || !original.equals(bytes))
    throw new Error(`Removed platform file changed before rollback: ${file}`);
  verifyDestination();
  const directory = fs.mkdtempSync(
    path.join(path.dirname(file), ".heap-platform-restore-"),
  );
  const initial = fs.lstatSync(directory);
  let directoryFd: number | undefined;
  let targetFd: number | undefined;
  let staged: string | undefined;
  try {
    if (
      !initial.isDirectory() ||
      (process.platform !== "win32" &&
        ((initial.mode & 0o777) !== 0o700 ||
          (process.getuid && initial.uid !== process.getuid())))
    ) {
      throw new Error(`Unsafe platform restore directory: ${directory}`);
    }
    directoryFd = fs.openSync(
      directory,
      fs.constants.O_RDONLY |
        (fs.constants.O_DIRECTORY ?? 0) |
        (fs.constants.O_NOFOLLOW ?? 0),
    );
    const opened = fs.fstatSync(directoryFd);
    if (opened.dev !== initial.dev || opened.ino !== initial.ino)
      throw new Error(`Platform restore directory changed: ${directory}`);
    const boundDir =
      process.platform === "linux" &&
      fs.existsSync(`/proc/self/fd/${directoryFd}`)
        ? `/proc/self/fd/${directoryFd}`
        : directory;
    staged = path.join(boundDir, "file");
    writeFileAtomic(staged, bytes, { requireMissing: true });
    targetFd = fs.openSync(
      staged,
      fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW ?? 0),
    );
    const target = fs.fstatSync(targetFd, { bigint: true });
    if (target.uid !== removed.stat.uid || target.gid !== removed.stat.gid) {
      fs.fchownSync(
        targetFd,
        Number(removed.stat.uid),
        Number(removed.stat.gid),
      );
    }
    fs.fchmodSync(targetFd, Number(removed.stat.mode & 0o7777n));
    copyAccess(removed, targetFd);
    const currentDir = fs.lstatSync(directory);
    const currentFile = fs.lstatSync(staged, { bigint: true });
    const openedFile = fs.fstatSync(targetFd, { bigint: true });
    if (
      currentDir.dev !== initial.dev ||
      currentDir.ino !== initial.ino ||
      currentFile.dev !== openedFile.dev ||
      currentFile.ino !== openedFile.ino ||
      !sameRemovedFile(removed.stat, fs.fstatSync(removed.fd, { bigint: true }))
    ) {
      throw new Error(`Platform file or restore directory changed: ${file}`);
    }
    verifyDestination();
    fs.linkSync(staged, file);
    fs.unlinkSync(staged);
    staged = undefined;
  } finally {
    if (targetFd !== undefined) fs.closeSync(targetFd);
    if (staged !== undefined) {
      try {
        fs.unlinkSync(staged);
      } catch {
        /* Preserve the original failure. */
      }
    }
    try {
      const current = fs.lstatSync(directory);
      if (current.dev === initial.dev && current.ino === initial.ino)
        fs.rmdirSync(directory);
    } catch {
      /* Preserve the original failure. */
    }
    if (directoryFd !== undefined) fs.closeSync(directoryFd);
  }
}
