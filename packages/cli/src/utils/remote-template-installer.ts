import fs from "node:fs";
import path from "node:path";

export type TemplateStrategy = "skip" | "overwrite" | "append";

interface SourceEntry {
  relative: string;
  directory: boolean;
}

interface DirectoryRoot {
  path: string;
  stat: fs.Stats;
}

export interface TemplateInstallation {
  installed: boolean;
  writtenFiles: string[];
}

export class UnsafeTemplatePathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeTemplatePathError";
  }
}

async function lstatOrNull(file: string): Promise<fs.Stats | null> {
  try {
    return await fs.promises.lstat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function pathEntryExists(file: string): Promise<boolean> {
  return (await lstatOrNull(file)) !== null;
}

function relativeInside(root: string, target: string): string {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new UnsafeTemplatePathError(`Template path must stay inside ${root}: ${target}`);
  }
  return relative;
}

/** Reject symlinks in a Git checkout path before opening a source directory or index. */
export async function assertSourcePath(root: string, target: string): Promise<void> {
  const relative = relativeInside(root, target);
  let current = path.resolve(root);
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    const stat = await lstatOrNull(current);
    if (!stat) return;
    if (stat.isSymbolicLink()) {
      throw new UnsafeTemplatePathError(`Template source contains a symlink: ${current}`);
    }
  }
}

async function collectSourceEntries(root: string, omitRootGit: boolean): Promise<SourceEntry[]> {
  const entries: SourceEntry[] = [];
  const walk = async (relative: string): Promise<void> => {
    const current = path.join(root, relative);
    const stat = await fs.promises.lstat(current);
    if (stat.isSymbolicLink()) {
      throw new UnsafeTemplatePathError(`Template source contains a symlink: ${current}`);
    }
    if (!relative && !stat.isDirectory()) {
      throw new UnsafeTemplatePathError(`Template source root is not a directory: ${current}`);
    }
    if (stat.isDirectory()) {
      if (relative) entries.push({ relative, directory: true });
      const children = await fs.promises.readdir(current);
      for (const child of children) {
        if (!relative && omitRootGit && child === ".git") continue;
        await walk(path.join(relative, child));
      }
    } else if (stat.isFile() && stat.nlink === 1) {
      entries.push({ relative, directory: false });
    } else {
      throw new UnsafeTemplatePathError(`Template source is not a single-link regular file: ${current}`);
    }
  };
  await walk("");
  return entries;
}

async function captureRoot(directory: string): Promise<DirectoryRoot> {
  const stat = await fs.promises.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new UnsafeTemplatePathError(`Template root is not a real directory: ${directory}`);
  }
  return { path: directory, stat };
}

async function assertRoot(root: DirectoryRoot): Promise<void> {
  const current = await lstatOrNull(root.path);
  if (!current?.isDirectory() || current.isSymbolicLink() || current.dev !== root.stat.dev || current.ino !== root.stat.ino) {
    throw new UnsafeTemplatePathError(`Template root changed during installation: ${root.path}`);
  }
}

async function ensureDirectory(root: DirectoryRoot, directory: string, create: boolean): Promise<void> {
  await assertRoot(root);
  const relative = relativeInside(root.path, directory);
  let current = root.path;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    let stat = await lstatOrNull(current);
    if (!stat && create) {
      try {
        await fs.promises.mkdir(current);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      stat = await lstatOrNull(current);
    }
    if (!stat) continue;
    if (stat.isSymbolicLink()) {
      throw new UnsafeTemplatePathError(`Template destination contains a symlinked directory: ${current}`);
    }
    if (!stat.isDirectory()) {
      throw new UnsafeTemplatePathError(`Template destination is not a directory: ${current}`);
    }
  }
}

/** Check a template destination without creating or following nested directories. */
export async function assertSafeTemplateDirectory(trustedRoot: string, destination: string): Promise<void> {
  const relative = relativeInside(trustedRoot, destination);
  const root = await captureRoot(await fs.promises.realpath(trustedRoot));
  await ensureDirectory(root, path.join(root.path, relative), false);
}

/** Create a remote spec directory without knowingly traversing a nested link. */
export async function createSafeTemplateDirectory(trustedRoot: string, destination: string): Promise<void> {
  const relative = relativeInside(trustedRoot, destination);
  const root = await captureRoot(await fs.promises.realpath(trustedRoot));
  await ensureDirectory(root, path.join(root.path, relative), true);
}

/** Check the parent and leaf of a remote spec file before planning or writing it. */
export async function assertSafeTemplateFile(trustedRoot: string, destination: string): Promise<void> {
  const relative = relativeInside(trustedRoot, destination);
  const root = await captureRoot(await fs.promises.realpath(trustedRoot));
  const target = path.join(root.path, relative);
  await ensureDirectory(root, path.dirname(target), false);
  const stat = await lstatOrNull(target);
  if (stat?.isSymbolicLink()) {
    throw new UnsafeTemplatePathError(`Template destination is a symlink: ${destination}`);
  }
  if (stat && (!stat.isFile() || stat.nlink !== 1)) {
    throw new UnsafeTemplatePathError(`Template destination is not a single-link regular file: ${destination}`);
  }
}

/** Write through a checked leaf descriptor without following a leaf symlink. */
export function writeRegistrySpecFile(
  destination: string,
  content: string,
  mode: "create" | "replace",
  executable: boolean,
): void {
  const flags = fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW ?? 0) |
    (mode === "create" ? fs.constants.O_CREAT | fs.constants.O_EXCL : 0);
  const fd = fs.openSync(destination, flags, 0o666);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) {
      throw new UnsafeTemplatePathError(`Template destination is not a single-link regular file: ${destination}`);
    }
    if (mode === "replace") fs.ftruncateSync(fd, 0);
    fs.writeFileSync(fd, content);
    if (executable) fs.fchmodSync(fd, 0o755);
  } finally {
    fs.closeSync(fd);
  }
}

async function copyNewFile(source: string, destination: string): Promise<boolean> {
  let sourceHandle: fs.promises.FileHandle;
  try {
    sourceHandle = await fs.promises.open(
      source,
      fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ELOOP") {
      throw new UnsafeTemplatePathError(`Template source changed to a symlink: ${source}`);
    }
    throw error;
  }
  try {
    const stat = await sourceHandle.stat();
    if (!stat.isFile() || stat.nlink !== 1) {
      throw new UnsafeTemplatePathError(`Template source is not a single-link regular file: ${source}`);
    }
    let destinationHandle: fs.promises.FileHandle;
    try {
      destinationHandle = await fs.promises.open(destination, "wx", stat.mode & 0o777);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw error;
    }
    try {
      const buffer = Buffer.allocUnsafe(64 * 1024);
      for (;;) {
        const { bytesRead } = await sourceHandle.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) break;
        let offset = 0;
        while (offset < bytesRead) {
          const { bytesWritten } = await destinationHandle.write(buffer, offset, bytesRead - offset);
          if (bytesWritten === 0) throw new Error(`Could not write template file: ${destination}`);
          offset += bytesWritten;
        }
      }
    } finally {
      await destinationHandle.close();
    }
    return true;
  } finally {
    await sourceHandle.close();
  }
}

async function copyEntries(
  source: string,
  root: DirectoryRoot,
  destination: string,
  entries: SourceEntry[],
): Promise<string[]> {
  const written: string[] = [];
  await ensureDirectory(root, destination, true);
  for (const entry of entries) {
    const target = path.join(destination, entry.relative);
    if (entry.directory) {
      await ensureDirectory(root, target, true);
    } else {
      await ensureDirectory(root, path.dirname(target), true);
      if (await copyNewFile(path.join(source, entry.relative), target)) {
        written.push(entry.relative);
      }
    }
  }
  return written;
}

function sameEntry(before: fs.Stats | null, after: fs.Stats | null): boolean {
  return before === null
    ? after === null
    : after !== null && before.dev === after.dev && before.ino === after.ino && before.mode === after.mode;
}

/** Install a validated remote tree without following links below the trusted root. */
export async function installTemplateDirectory(
  source: string,
  destination: string,
  strategy: TemplateStrategy,
  trustedRoot = path.dirname(destination),
  options?: { omitRootGit?: boolean },
): Promise<TemplateInstallation> {
  const relativeDestination = relativeInside(trustedRoot, destination);
  if (!relativeDestination) throw new UnsafeTemplatePathError("Template destination cannot replace its trusted root.");
  if (strategy === "skip" && await pathEntryExists(destination)) {
    return { installed: false, writtenFiles: [] };
  }

  const entries = await collectSourceEntries(source, options?.omitRootGit ?? false);
  await fs.promises.mkdir(trustedRoot, { recursive: true });
  const root = await captureRoot(await fs.promises.realpath(trustedRoot));
  const target = path.join(root.path, relativeDestination);
  await ensureDirectory(root, path.dirname(target), false);
  const initial = await lstatOrNull(target);
  if (strategy === "skip" && initial) {
    return { installed: false, writtenFiles: [] };
  }
  if (initial?.isSymbolicLink()) {
    throw new UnsafeTemplatePathError(`Template destination is a symlink: ${destination}`);
  }
  if (initial && !initial.isDirectory()) {
    throw new UnsafeTemplatePathError(`Template destination is not a directory: ${destination}`);
  }

  if (strategy === "skip") {
    await ensureDirectory(root, path.dirname(target), true);
    try {
      await fs.promises.mkdir(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        return { installed: false, writtenFiles: [] };
      }
      throw error;
    }
  }

  if (strategy !== "overwrite") {
    await ensureDirectory(root, target, false);
    for (const entry of entries) {
      if (entry.directory) await ensureDirectory(root, path.join(target, entry.relative), false);
    }
    const writtenFiles = await copyEntries(source, root, target, entries);
    await assertRoot(root);
    if (await fs.promises.realpath(trustedRoot) !== root.path) {
      throw new UnsafeTemplatePathError(`Template workflow root changed during installation: ${trustedRoot}`);
    }
    return { installed: true, writtenFiles };
  }

  await ensureDirectory(root, path.dirname(target), true);
  const staging = await fs.promises.mkdtemp(path.join(path.dirname(target), ".trellis-install-"));
  const next = path.join(staging, "new");
  const backup = path.join(staging, "previous");
  let retainBackup = false;
  let movedOld = false;
  try {
    const stagingRoot = await captureRoot(staging);
    const writtenFiles = await copyEntries(source, stagingRoot, next, entries);
    await ensureDirectory(root, path.dirname(target), false);
    if (await fs.promises.realpath(trustedRoot) !== root.path) {
      throw new UnsafeTemplatePathError(`Template workflow root changed during installation: ${trustedRoot}`);
    }
    if (!sameEntry(initial, await lstatOrNull(target))) {
      throw new UnsafeTemplatePathError(`Template destination changed during installation: ${destination}`);
    }
    if (initial) {
      await fs.promises.rename(target, backup);
      movedOld = true;
    }
    try {
      await fs.promises.rename(next, target);
    } catch (error) {
      if (movedOld) {
        try {
          if (await pathEntryExists(target)) throw new Error("destination is occupied");
          await fs.promises.rename(backup, target);
          movedOld = false;
        } catch {
          retainBackup = true;
          throw new Error(`Template installation failed; original tree retained at ${backup}`, { cause: error });
        }
      }
      throw error;
    }
    return { installed: true, writtenFiles };
  } finally {
    if (!retainBackup) {
      try {
        await fs.promises.rm(staging, { recursive: true, force: true });
      } catch {
        if (movedOld) {
          console.warn(`Previous spec tree could not be removed from ${backup}.`);
        }
      }
    }
  }
}
