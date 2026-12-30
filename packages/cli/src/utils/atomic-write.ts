// prettier-ignore
import { spawnSync, type SpawnSyncOptionsWithStringEncoding } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The ext2/ext3/ext4 family shares one statfs magic; only ext4 and tmpfs have
// actually been exercised. Other filesystems may expose different security
// metadata even when Node reports the same POSIX mode bits.
const SUPPORTED_FILESYSTEM_MAGICS = new Set([0xef53, 0x01021994]);
const XATTR_HELPER = fileURLToPath(
  new URL("../templates/cli-internal/copy-xattrs.py", import.meta.url),
);

export interface FileAccessSnapshot {
  fingerprint: string;
  // prettier-ignore
  identity: { dev: bigint; ino: bigint; size: bigint; mtimeNs: bigint; ctimeNs: bigint };
}

interface AtomicWriteOptions {
  requireExisting?: boolean;
  requireMissing?: boolean;
  expectedIdentity?: FileAccessSnapshot["identity"];
  expectedAccessFingerprint?: string;
  trustedSystemPython?: boolean;
}

/** Find a system-owned interpreter without consulting PATH or user directories. */
function trustedSystemPython(): string | null {
  if (process.platform !== "linux") return null;
  try {
    const systemOwner = fs.lstatSync("/").uid;
    for (const candidate of ["/usr/bin/python3", "/bin/python3"]) {
      try {
        const directory = path.dirname(candidate);
        let parent = "/";
        let trusted = true;
        for (const component of ["", ...directory.split("/").filter(Boolean)]) {
          if (component) parent = path.join(parent, component);
          const stat = fs.lstatSync(parent);
          if (
            !stat.isDirectory() ||
            stat.uid !== systemOwner ||
            (stat.mode & 0o022) !== 0
          ) {
            trusted = false;
            break;
          }
        }
        if (!trusted) continue;

        let executable = candidate;
        for (let depth = 0; depth < 8; depth += 1) {
          const stat = fs.lstatSync(executable);
          if (stat.uid !== systemOwner) break;
          if (stat.isSymbolicLink()) {
            const target = fs.readlinkSync(executable);
            if (
              target === "." ||
              target === ".." ||
              path.basename(target) !== target
            )
              break;
            executable = path.join(directory, target);
            continue;
          }
          if (
            !stat.isFile() ||
            (stat.mode & 0o022) !== 0 ||
            (stat.mode & 0o111) === 0
          )
            break;
          fs.accessSync(executable, fs.constants.X_OK);
          const probe = spawnSync(
            executable,
            ["-IS", "-c", "import sys; sys.exit(sys.version_info < (3, 9))"],
            { cwd: "/", env: {}, stdio: "ignore", timeout: 5000 },
          );
          if (!probe.error && probe.status === 0) return executable;
          break;
        }
      } catch {
        // Try the next fixed system location, never an inherited search path.
      }
    }
  } catch {
    // An uninspectable system root is not a trustworthy execution boundary.
  }
  return null;
}

/** The preference store checks this before its first persistent mutation. */
export function canUseTrustedMetadataHelper(): boolean {
  return trustedSystemPython() !== null;
}

function isSupportedFilesystem(directory: string): boolean {
  if (process.platform !== "linux") return false;
  try {
    return SUPPORTED_FILESYSTEM_MAGICS.has(fs.statfsSync(directory).type);
  } catch {
    return false;
  }
}

function assertSupportedFilesystem(directory: string): void {
  if (process.platform !== "linux") {
    throw new Error(
      "Cannot safely replace an existing file: ACL-preserving atomic writes currently require Linux ext-family or tmpfs filesystems.",
    );
  }
  if (!isSupportedFilesystem(directory)) {
    throw new Error(
      `Cannot safely replace an existing file in ${directory}: this filesystem has not been verified for ACL-preserving atomic writes.`,
    );
  }
}

/**
 * Whether replacing an existing target can preserve its access metadata.
 * New-file creation does not need this path: there is no prior metadata to
 * preserve, and it remains available on other platforms.
 */
export function canPreserveReplacementMetadata(directory: string): boolean {
  return isSupportedFilesystem(directory);
}

interface PrivateDirectory {
  path: string;
  stat: fs.Stats;
  fd?: number;
}

// prettier-ignore
function openPrivateDirectory(directory: string): PrivateDirectory {
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory()) {
    throw new Error(`Cannot create a private temporary directory in ${directory}`);
  }
  if (process.platform !== "win32") {
    if ((stat.mode & 0o777) !== 0o700) {
      throw new Error(`Private temporary directory is not owner-only: ${directory}`);
    }
    const uid = process.getuid?.();
    if (uid !== undefined && stat.uid !== uid) {
      throw new Error(`Private temporary directory is not owned by the current user: ${directory}`);
    }
  }
  if (process.platform === "win32") return { path: directory, stat };

  let fd: number | undefined;
  try {
    fd = fs.openSync(
      directory,
      fs.constants.O_RDONLY |
        (fs.constants.O_DIRECTORY ?? 0) |
        (fs.constants.O_NOFOLLOW ?? 0),
    );
    const opened = fs.fstatSync(fd);
    if (
      !opened.isDirectory() ||
      opened.dev !== stat.dev ||
      opened.ino !== stat.ino
    ) {
      throw new Error(`Private temporary directory changed while opening: ${directory}`);
    }
  } catch (error) {
    closeQuietly(fd);
    throw error;
  }
  return { path: directory, stat, fd };
}

function stagingPath(privateDirectory: PrivateDirectory): string {
  if (process.platform === "linux" && privateDirectory.fd !== undefined) {
    const descriptorPath = `/proc/self/fd/${privateDirectory.fd}`;
    if (fs.existsSync(descriptorPath)) {
      // Resolve through the open directory descriptor, not the mutable path,
      // so a renamed or replaced private directory cannot redirect staging.
      return path.join(descriptorPath, "file");
    }
  }
  return path.join(privateDirectory.path, "file");
}

function assertPrivateStaging(
  privateDirectory: PrivateDirectory,
  stagedPath: string,
  targetFd: number,
): void {
  const currentDirectory = fs.lstatSync(privateDirectory.path);
  if (
    !currentDirectory.isDirectory() ||
    currentDirectory.dev !== privateDirectory.stat.dev ||
    currentDirectory.ino !== privateDirectory.stat.ino
  ) {
    throw new Error(
      `Private temporary directory changed before writing: ${privateDirectory.path}`,
    );
  }
  const currentFile = fs.lstatSync(stagedPath);
  const openFile = fs.fstatSync(targetFd);
  if (
    !currentFile.isFile() ||
    currentFile.dev !== openFile.dev ||
    currentFile.ino !== openFile.ino
  ) {
    throw new Error(`Temporary file changed before writing: ${stagedPath}`);
  }
}

function removePrivateDirectory(privateDirectory: PrivateDirectory): void {
  if (privateDirectory.fd !== undefined && process.platform === "linux") {
    try {
      const actual = fs.realpathSync(`/proc/self/fd/${privateDirectory.fd}`);
      const stat = fs.lstatSync(actual);
      if (
        stat.isDirectory() &&
        stat.dev === privateDirectory.stat.dev &&
        stat.ino === privateDirectory.stat.ino
      ) {
        fs.rmdirSync(actual);
        return;
      }
    } catch {
      // Fall back to the path below; cleanup is best-effort.
    }
  }
  try {
    const stat = fs.lstatSync(privateDirectory.path);
    if (
      stat.isDirectory() &&
      stat.dev === privateDirectory.stat.dev &&
      stat.ino === privateDirectory.stat.ino
    ) {
      fs.rmdirSync(privateDirectory.path);
    }
  } catch {
    // Best-effort cleanup must not mask the operation result.
  }
}

function readTarget(filePath: string): fs.Stats | null {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  if (stat.isSymbolicLink()) {
    throw new Error(`Cannot safely replace symlink: ${filePath}`);
  }
  if (!stat.isFile()) {
    throw new Error(`Cannot safely replace a non-regular file: ${filePath}`);
  }
  if (stat.nlink !== 1) {
    throw new Error(
      `Cannot safely replace a file with hard links: ${filePath}`,
    );
  }
  if ((stat.mode & 0o222) === 0) {
    throw new Error(`Cannot write a read-only file: ${filePath}`);
  }
  return stat;
}

function sameTarget(before: fs.Stats, after: fs.Stats): boolean {
  return (
    before.dev === after.dev &&
    before.ino === after.ino &&
    before.mode === after.mode &&
    before.uid === after.uid &&
    before.gid === after.gid &&
    before.nlink === after.nlink &&
    before.size === after.size &&
    before.mtimeMs === after.mtimeMs &&
    before.ctimeMs === after.ctimeMs
  );
}

function runMetadataHelper(
  sourceFd: number,
  targetFd: number | undefined,
  args: string[],
  trustedSystem = false,
): string {
  const spawnOptions: SpawnSyncOptionsWithStringEncoding = {
    encoding: "utf-8",
    // prettier-ignore
    stdio: ["ignore", "pipe", "pipe", sourceFd, ...(targetFd === undefined ? [] : [targetFd])],
  };
  let result;
  if (trustedSystem) {
    const python = trustedSystemPython();
    if (!python) throw new Error("Trusted system Python 3 is unavailable");
    result = spawnSync(python, ["-IS", XATTR_HELPER, ...args], {
      ...spawnOptions,
      cwd: "/",
      env: {},
    });
  } else {
    result = spawnSync("python3", [XATTR_HELPER, ...args], spawnOptions);
    if (
      (result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT"
    ) {
      result = spawnSync("python", [XATTR_HELPER, ...args], spawnOptions);
    }
  }
  if (result.error || result.status !== 0) {
    const reason = result.error?.message ?? result.stderr.trim();
    throw new Error(
      `Cannot preserve file ACLs and extended attributes with Python 3.9 or newer: ${reason || "metadata helper failed"}`,
    );
  }
  return result.stdout.trim();
}

function copyExtendedAttributes(
  sourceFd: number,
  targetFd: number,
  expectedFingerprint: string | undefined,
  trustedSystem = false,
): void {
  runMetadataHelper(
    sourceFd,
    targetFd,
    expectedFingerprint === undefined ? [] : ["--expect", expectedFingerprint],
    trustedSystem,
  );
}

function closeQuietly(fd: number | undefined): void {
  if (fd === undefined) return;
  try {
    fs.closeSync(fd);
  } catch {
    // Do not hide the original failure during cleanup.
  }
}

/** Capture a stable, opaque fingerprint of an existing file's access metadata. */
// prettier-ignore
export function captureFileAccessSnapshot(
  filePath: string,
  options: { trustedSystemPython?: boolean } = {},
): FileAccessSnapshot {
  assertSupportedFilesystem(path.dirname(filePath));
  const before = readTarget(filePath);
  if (!before) throw new Error(`Cannot safely inspect missing file: ${filePath}`);
  let fd: number | undefined;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    if (!sameTarget(before, fs.fstatSync(fd))) {
      throw new Error(`File changed before its access metadata could be captured: ${filePath}`);
    }
    const identity = fs.fstatSync(fd, { bigint: true });
    const fingerprint = runMetadataHelper(fd, undefined, ["--fingerprint"], options.trustedSystemPython);
    const after = fs.lstatSync(filePath, { bigint: true });
    if (
      !/^[a-f0-9]{64}$/.test(fingerprint) ||
      !sameTarget(before, fs.fstatSync(fd)) ||
      after.dev !== identity.dev ||
      after.ino !== identity.ino
    ) {
      throw new Error(`File changed before its access metadata could be captured: ${filePath}`);
    }
    return {
      fingerprint,
      identity: {
        dev: identity.dev,
        ino: identity.ino,
        size: identity.size,
        mtimeNs: identity.mtimeNs,
        ctimeNs: identity.ctimeNs,
      },
    };
  } finally {
    closeQuietly(fd);
  }
}

/**
 * Atomically create or replace a file without silently changing its access
 * metadata. Existing files must be writable single-link regular files; mode,
 * ownership and enumerable extended attributes are verified before replacing
 * them. The temporary file is private until publication.
 *
 * The Linux xattr helper requires Python 3 when replacing an existing file.
 * New files are created on any platform. Replacement fails closed on platforms
 * and filesystems whose access-metadata contract has not been verified.
 */
function performAtomicWrite(
  filePath: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions,
  preflight: boolean,
  verifyFutureReplacement = false,
): void {
  const directory = path.dirname(filePath);
  const before = readTarget(filePath);
  if (before && options.requireMissing) {
    throw new Error(`Cannot safely create an existing file: ${filePath}`);
  }
  if (before) {
    // Only replacement has prior access metadata to preserve. New-file
    // creation keeps normal creation semantics and remains available on
    // platforms where the replacement contract has not been verified.
    assertSupportedFilesystem(directory);
  }
  // prettier-ignore
  if (!before && (options.requireExisting || options.expectedIdentity || options.expectedAccessFingerprint !== undefined)) {
    throw new Error(`Cannot safely replace missing file: ${filePath}`);
  }
  let sourceFd: number | undefined;
  let targetFd: number | undefined;
  let privateDirectory: PrivateDirectory | undefined;
  let temporary: string | undefined;
  let temporaryDisplay: string | undefined;

  try {
    if (before) {
      let writableFd: number | undefined;
      try {
        writableFd = fs.openSync(
          filePath,
          fs.constants.O_WRONLY |
            fs.constants.O_NOFOLLOW |
            fs.constants.O_NONBLOCK,
        );
        if (!sameTarget(before, fs.fstatSync(writableFd))) {
          throw new Error(
            `File changed before it could be safely replaced: ${filePath}`,
          );
        }
      } finally {
        closeQuietly(writableFd);
      }
      sourceFd = fs.openSync(
        filePath,
        fs.constants.O_RDONLY |
          fs.constants.O_NOFOLLOW |
          fs.constants.O_NONBLOCK,
      );
      if (!sameTarget(before, fs.fstatSync(sourceFd))) {
        throw new Error(
          `File changed before it could be safely replaced: ${filePath}`,
        );
      }
      if (options.expectedIdentity) {
        const identity = fs.fstatSync(sourceFd, { bigint: true });
        if (
          identity.dev !== options.expectedIdentity.dev ||
          identity.ino !== options.expectedIdentity.ino ||
          identity.size !== options.expectedIdentity.size ||
          identity.mtimeNs !== options.expectedIdentity.mtimeNs ||
          identity.ctimeNs !== options.expectedIdentity.ctimeNs
        ) {
          // prettier-ignore
          throw new Error(`File changed before it could be safely replaced: ${filePath}`);
        }
      }
    }

    privateDirectory = (() => {
      const created = fs.mkdtempSync(path.join(directory, ".trellis-write-"));
      try {
        return openPrivateDirectory(created);
      } catch (error) {
        try {
          fs.rmdirSync(created);
        } catch {
          // The directory may have been moved or replaced; leave it alone.
        }
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Cannot create a private temporary directory in ${directory}: ${detail}`,
          { cause: error },
        );
      }
    })();
    temporaryDisplay = path.join(privateDirectory.path, "file");
    temporary = stagingPath(privateDirectory);
    targetFd = fs.openSync(
      temporary,
      fs.constants.O_WRONLY |
        fs.constants.O_CREAT |
        fs.constants.O_EXCL |
        fs.constants.O_NOFOLLOW,
      0o666,
    );
    assertPrivateStaging(privateDirectory, temporary, targetFd);
    fs.writeFileSync(targetFd, data);

    if (before && sourceFd !== undefined) {
      const temporaryStat = fs.fstatSync(targetFd);
      if (temporaryStat.dev !== before.dev) {
        throw new Error(
          `Cannot atomically replace a file across filesystems: ${filePath}`,
        );
      }
      if (
        temporaryStat.uid !== before.uid ||
        temporaryStat.gid !== before.gid
      ) {
        fs.fchownSync(targetFd, before.uid, before.gid);
      }
      fs.fchmodSync(targetFd, before.mode & 0o7777);
      copyExtendedAttributes(
        sourceFd,
        targetFd,
        options.expectedAccessFingerprint,
        options.trustedSystemPython,
      );
      const preserved = fs.fstatSync(targetFd);
      if (
        preserved.uid !== before.uid ||
        preserved.gid !== before.gid ||
        (preserved.mode & 0o7777) !== (before.mode & 0o7777)
      ) {
        throw new Error(
          `Could not preserve file ownership or mode: ${filePath}`,
        );
      }
      if (
        !sameTarget(before, fs.fstatSync(sourceFd)) ||
        !sameTarget(before, fs.lstatSync(filePath))
      ) {
        throw new Error(
          `File changed before it could be safely replaced: ${filePath}`,
        );
      }
    }

    fs.closeSync(targetFd);
    targetFd = undefined;
    if (preflight) {
      if (!before && verifyFutureReplacement) {
        // Probe a second write against the private, newly created inode. This
        // exercises the same metadata path a later receipt update will need.
        performAtomicWrite(temporary, "", { requireExisting: true }, true);
      }
      return;
    }
    if (before) {
      fs.renameSync(temporary, filePath);
      temporary = undefined;
    } else {
      // link() creates the destination only if it is still absent.
      fs.linkSync(temporary, filePath);
      try {
        fs.unlinkSync(temporary);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.warn(
          `Atomic write to ${filePath} succeeded, but its temporary hard link ${temporaryDisplay ?? temporary} could not be removed (${detail}). Remove that link before updating the file again.`,
        );
      }
      temporary = undefined;
    }
  } finally {
    closeQuietly(targetFd);
    closeQuietly(sourceFd);
    if (temporary !== undefined) {
      try {
        fs.unlinkSync(temporary);
      } catch {
        // Best-effort cleanup must not mask the operation result.
      }
    }
    if (privateDirectory !== undefined) {
      removePrivateDirectory(privateDirectory);
      closeQuietly(privateDirectory.fd);
    }
  }
}

/** Validate the actual staging path without publishing content or replacing the target. */
export function preflightFileAtomic(
  filePath: string,
  options: { verifyFutureReplacement?: boolean } = {},
): void {
  performAtomicWrite(filePath, "", {}, true, options.verifyFutureReplacement);
}

/** Publish new file data atomically after validating the target and its metadata. */
export function writeFileAtomic(
  filePath: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {},
): void {
  performAtomicWrite(filePath, data, options, false);
}
