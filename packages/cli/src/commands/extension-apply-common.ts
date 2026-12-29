import fs from "node:fs";
import path from "node:path";
import { probePackLocation } from "../cli/runtime.js";

export interface ExtensionProjectTarget {
  cwd: string;
  status: "shared" | "private";
  businessRoot: string;
  knowledgeRoot: string;
  configPath: string;
}

export interface ParsedExtensionReference {
  bundleId: string;
  entryId: string;
}

export interface ExtensionTargetEntry {
  relativePath: string;
  content: string;
}

export interface PreparedExtensionFile {
  relativePath: string;
  absolutePath: string;
  content: string;
  action: "create" | "unchanged";
}

export interface ExtensionPreflight {
  root: string;
  rootDev: number | null;
  rootIno: number | null;
  files: PreparedExtensionFile[];
  conflicts: string[];
}

export interface ExtensionPublishResult {
  created: number;
  unchanged: number;
}

interface CreatedFileRecord {
  path: string;
  content: string;
  dev: number;
  ino: number;
  written: number;
  completed: boolean;
}

interface CreatedDirectoryRecord {
  path: string;
}

const SAFE_EXTENSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// eslint-disable-next-line no-control-regex -- intentional terminal control-char validation
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;
// eslint-disable-next-line no-control-regex -- intentional terminal control-char sanitization
const ALL_CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;

export function sanitizeExtensionText(value: string): string {
  return value.replace(ALL_CONTROL_CHARS, "?");
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function extensionDisplayPath(
  target: ExtensionProjectTarget,
  relativePath: string,
): string {
  const normalized = relativePath.split(path.sep).join("/");
  return target.status === "private"
    ? normalized
    : path.posix.join(".heap", normalized);
}

export function extensionTargetDisplay(
  target: ExtensionProjectTarget,
  logicalTarget: string,
): string {
  const normalized = logicalTarget.split(path.sep).join("/");
  return target.status === "private"
    ? `external knowledge root (${normalized})`
    : path.posix.join(".heap", normalized);
}

function isErrorCode(error: unknown, code: string): boolean {
  return (
    error instanceof Error && (error as NodeJS.ErrnoException).code === code
  );
}

function lstatOrNull(filePath: string): fs.Stats | null {
  try {
    return fs.lstatSync(filePath);
  } catch (error) {
    if (isErrorCode(error, "ENOENT") || isErrorCode(error, "ENOTDIR")) {
      return null;
    }
    throw error;
  }
}

function findCaseCollision(directory: string, segment: string): string | null {
  let names: string[];
  try {
    names = fs.readdirSync(directory);
  } catch (error) {
    if (isErrorCode(error, "ENOENT") || isErrorCode(error, "ENOTDIR")) {
      return null;
    }
    throw error;
  }
  const wanted = segment.normalize("NFC").toLowerCase();
  const matches = names
    .filter(
      (name) =>
        name !== segment && name.normalize("NFC").toLowerCase() === wanted,
    )
    .sort();
  return matches[0] ?? null;
}

export function resolveExtensionProjectTarget(
  cwd: string,
): ExtensionProjectTarget {
  const location = probePackLocation(cwd);
  return {
    cwd,
    status: location.status,
    businessRoot: location.businessRoot,
    knowledgeRoot: location.knowledgeRoot,
    configPath: path.join(location.knowledgeRoot, "config.yaml"),
  };
}

export function assertExtensionProjectTargetCurrent(
  target: ExtensionProjectTarget,
): void {
  let current: ReturnType<typeof probePackLocation>;
  try {
    current = probePackLocation(target.cwd);
  } catch (error) {
    throw new Error(
      `Cannot re-verify project identity: ${sanitizeExtensionText(
        errorMessage(error),
      )}. Aborting without writing.`,
    );
  }
  if (
    current.status !== target.status ||
    current.businessRoot !== target.businessRoot ||
    current.knowledgeRoot !== target.knowledgeRoot
  ) {
    throw new Error(
      "Project identity or knowledge root changed. Aborting without writing.",
    );
  }
}

export function parseExtensionEntryReference(
  reference: string,
): ParsedExtensionReference {
  const raw = reference.trim();
  if (!raw.startsWith("ext:")) {
    throw new Error(
      `Invalid extension reference '${sanitizeExtensionText(raw)}': expected ext:<id>/<entry>. Only explicit personal extension references are accepted here.`,
    );
  }
  const rest = raw.slice("ext:".length);
  const parts = rest.split("/");
  if (
    parts.length !== 2 ||
    !parts[0] ||
    !parts[1] ||
    !SAFE_EXTENSION_ID.test(parts[0]) ||
    !SAFE_EXTENSION_ID.test(parts[1]) ||
    parts[0].includes("..") ||
    parts[1].includes("..")
  ) {
    throw new Error(
      `Invalid extension reference '${sanitizeExtensionText(raw)}': expected ext:<id>/<entry>`,
    );
  }
  return { bundleId: parts[0], entryId: parts[1] };
}

export function resolveKnowledgeRoot(target: ExtensionProjectTarget): {
  root: string;
  rootDev: number | null;
  rootIno: number | null;
} {
  let root: string;
  try {
    root = fs.realpathSync(target.knowledgeRoot);
  } catch (error) {
    throw new Error(
      `Cannot resolve project knowledge root: ${sanitizeExtensionText(
        errorMessage(error),
      )}`,
    );
  }
  const stat = fs.lstatSync(root);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(
      `Project knowledge root is not a real directory: ${sanitizeExtensionText(
        root,
      )}`,
    );
  }
  return { root, rootDev: stat.dev, rootIno: stat.ino };
}

function safeRelativeSegments(relativePath: string): string[] {
  if (
    !relativePath ||
    relativePath.includes("\\") ||
    relativePath.includes("\0") ||
    path.posix.isAbsolute(relativePath) ||
    /^[A-Za-z]:/.test(relativePath)
  ) {
    throw new Error(
      `Unsafe extension target path: ${sanitizeExtensionText(relativePath)}`,
    );
  }
  const segments = relativePath.split("/");
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        segment.includes("/") ||
        CONTROL_CHARS.test(segment),
    )
  ) {
    throw new Error(
      `Unsafe extension target path: ${sanitizeExtensionText(relativePath)}`,
    );
  }
  return segments;
}

function readRegularFileBuffer(
  filePath: string,
  displayPath = filePath,
): Buffer {
  const noFollow = fs.constants.O_NOFOLLOW ?? 0;
  let fd: number | undefined;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | noFollow);
  } catch (error) {
    if (isErrorCode(error, "ELOOP")) {
      throw new Error(
        `target is a symlink: ${sanitizeExtensionText(displayPath)}`,
      );
    }
    throw error;
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) {
      throw new Error(
        `target is not a single-link regular file: ${sanitizeExtensionText(
          displayPath,
        )}`,
      );
    }
    return fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export function preflightTargetFiles(
  target: ExtensionProjectTarget,
  entries: ExtensionTargetEntry[],
): ExtensionPreflight {
  const { root, rootDev, rootIno } = resolveKnowledgeRoot(target);
  const files: PreparedExtensionFile[] = [];
  const conflicts: string[] = [];
  const seen = new Map<string, string>();

  for (const entry of entries) {
    const segments = safeRelativeSegments(entry.relativePath);
    const key = entry.relativePath.normalize("NFC").toLowerCase();
    if (seen.has(key)) {
      conflicts.push(
        `Duplicate extension target path: ${sanitizeExtensionText(entry.relativePath)}`,
      );
      continue;
    }
    seen.set(key, entry.relativePath);

    let current = root;
    let handled = false;
    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index] ?? "";
      current = path.join(current, segment);
      const isLeaf = index === segments.length - 1;
      const parent = path.dirname(current);
      const parentStat = lstatOrNull(parent);
      if (
        parentStat &&
        parentStat.isDirectory() &&
        !parentStat.isSymbolicLink()
      ) {
        const collision = findCaseCollision(parent, segment);
        if (collision !== null) {
          conflicts.push(
            `Refusing case-colliding target entry: ${sanitizeExtensionText(
              extensionDisplayPath(
                target,
                path
                  .relative(root, path.join(parent, collision))
                  .split(path.sep)
                  .join("/"),
              ),
            )} (expected ${sanitizeExtensionText(segment)})`,
          );
          handled = true;
          break;
        }
      }
      const stat = lstatOrNull(current);
      if (!isLeaf) {
        if (!stat) break;
        if (stat.isSymbolicLink()) {
          conflicts.push(
            `Refusing symlinked target parent: ${sanitizeExtensionText(
              extensionDisplayPath(
                target,
                path.relative(root, current).split(path.sep).join("/"),
              ),
            )}`,
          );
          handled = true;
          break;
        }
        if (!stat.isDirectory()) {
          conflicts.push(
            `Target parent is not a directory: ${sanitizeExtensionText(
              extensionDisplayPath(
                target,
                path.relative(root, current).split(path.sep).join("/"),
              ),
            )}`,
          );
          handled = true;
          break;
        }
        continue;
      }

      const displayPath = extensionDisplayPath(
        target,
        path.relative(root, current).split(path.sep).join("/"),
      );
      handled = true;
      if (!stat) {
        files.push({
          relativePath: entry.relativePath,
          absolutePath: current,
          content: entry.content,
          action: "create",
        });
        break;
      }
      if (stat.isSymbolicLink()) {
        conflicts.push(
          `Refusing symlink target: ${sanitizeExtensionText(displayPath)}`,
        );
        break;
      }
      if (!stat.isFile()) {
        conflicts.push(
          `Target is not a regular file: ${sanitizeExtensionText(displayPath)}`,
        );
        break;
      }
      if (stat.nlink !== 1) {
        conflicts.push(
          `Refusing hard-linked target: ${sanitizeExtensionText(displayPath)}`,
        );
        break;
      }
      const existing = readRegularFileBuffer(current, displayPath);
      if (existing.equals(Buffer.from(entry.content, "utf8"))) {
        files.push({
          relativePath: entry.relativePath,
          absolutePath: current,
          content: entry.content,
          action: "unchanged",
        });
      } else {
        conflicts.push(
          `Existing file differs from extension content: ${sanitizeExtensionText(
            displayPath,
          )}`,
        );
      }
      break;
    }

    if (!handled) {
      // Every parent existed and the leaf did not appear in the walk; treat as
      // missing, but keep this branch defensive for unusual filesystem races.
      const absolutePath = path.join(root, ...segments);
      files.push({
        relativePath: entry.relativePath,
        absolutePath,
        content: entry.content,
        action: "create",
      });
    }
  }

  return { root, rootDev, rootIno, files, conflicts };
}

export function assertPreflightHasNoConflicts(
  preflight: ExtensionPreflight,
  label: string,
): void {
  if (preflight.conflicts.length === 0) return;
  throw new Error(
    `${label} application aborted due to conflicts; no files were written:\n${preflight.conflicts
      .map((conflict) => `  - ${conflict}`)
      .join("\n")}`,
  );
}

function assertKnowledgeRootIdentity(preflight: ExtensionPreflight): void {
  const stat = lstatOrNull(preflight.root);
  if (
    !stat ||
    stat.isSymbolicLink() ||
    !stat.isDirectory() ||
    (preflight.rootDev !== null && stat.dev !== preflight.rootDev) ||
    (preflight.rootIno !== null && stat.ino !== preflight.rootIno)
  ) {
    throw new Error(
      "Project knowledge root changed during apply. Aborting without writing.",
    );
  }
}

function verifyCreatedFileUnchanged(record: CreatedFileRecord): boolean {
  const stat = lstatOrNull(record.path);
  if (
    !stat ||
    stat.isSymbolicLink() ||
    !stat.isFile() ||
    stat.nlink !== 1 ||
    stat.dev !== record.dev ||
    stat.ino !== record.ino
  ) {
    return false;
  }
  if (!record.completed) {
    return stat.size === record.written;
  }
  try {
    const current = readRegularFileBuffer(record.path);
    return current.equals(Buffer.from(record.content, "utf8"));
  } catch {
    return false;
  }
}

function rollbackCreated(
  files: CreatedFileRecord[],
  directories: CreatedDirectoryRecord[],
): string[] {
  const failures: string[] = [];
  for (let index = files.length - 1; index >= 0; index -= 1) {
    const record = files[index];
    if (!record) continue;
    if (!lstatOrNull(record.path)) continue;
    if (!verifyCreatedFileUnchanged(record)) {
      failures.push(
        `preserved modified file ${sanitizeExtensionText(record.path)}`,
      );
      continue;
    }
    try {
      fs.unlinkSync(record.path);
    } catch (error) {
      if (!isErrorCode(error, "ENOENT")) {
        failures.push(
          `could not remove ${sanitizeExtensionText(
            record.path,
          )}: ${sanitizeExtensionText(errorMessage(error))}`,
        );
      }
    }
  }
  for (let index = directories.length - 1; index >= 0; index -= 1) {
    const record = directories[index];
    if (!record) continue;
    const stat = lstatOrNull(record.path);
    if (!stat) continue;
    if (stat.isSymbolicLink() || !stat.isDirectory()) continue;
    try {
      if (fs.readdirSync(record.path).length === 0) fs.rmdirSync(record.path);
    } catch (error) {
      if (!isErrorCode(error, "ENOENT") && !isErrorCode(error, "ENOTEMPTY")) {
        failures.push(
          `could not remove directory ${sanitizeExtensionText(
            record.path,
          )}: ${sanitizeExtensionText(errorMessage(error))}`,
        );
      }
    }
  }
  return failures;
}

function ensureParentDirectories(
  root: string,
  absolutePath: string,
  createdDirectories: CreatedDirectoryRecord[],
): void {
  const relative = path.relative(root, path.dirname(absolutePath));
  if (
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(
      `Extension target escapes the knowledge root: ${sanitizeExtensionText(
        absolutePath,
      )}`,
    );
  }
  let current = root;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    let stat = lstatOrNull(current);
    if (!stat) {
      try {
        fs.mkdirSync(current);
        createdDirectories.push({ path: current });
      } catch (error) {
        if (!isErrorCode(error, "EEXIST")) throw error;
      }
      stat = lstatOrNull(current);
    }
    if (!stat) {
      throw new Error(
        `Could not create target directory: ${sanitizeExtensionText(current)}`,
      );
    }
    if (stat.isSymbolicLink()) {
      throw new Error(
        `Refusing symlinked target parent: ${sanitizeExtensionText(current)}`,
      );
    }
    if (!stat.isDirectory()) {
      throw new Error(
        `Target parent is not a directory: ${sanitizeExtensionText(current)}`,
      );
    }
  }
}

function createPreparedFile(
  targetPath: string,
  content: Buffer,
  createdFiles: CreatedFileRecord[],
): void {
  const noFollow = fs.constants.O_NOFOLLOW ?? 0;
  const flags =
    fs.constants.O_WRONLY |
    fs.constants.O_CREAT |
    fs.constants.O_EXCL |
    noFollow;
  const fd = fs.openSync(targetPath, flags, 0o666);
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1) {
      throw new Error(
        `Target is not a single-link regular file: ${sanitizeExtensionText(
          targetPath,
        )}`,
      );
    }
    const record: CreatedFileRecord = {
      path: targetPath,
      content: content.toString("utf8"),
      dev: opened.dev,
      ino: opened.ino,
      written: 0,
      completed: false,
    };
    createdFiles.push(record);
    let offset = 0;
    while (offset < content.length) {
      const written = fs.writeSync(
        fd,
        content,
        offset,
        content.length - offset,
      );
      if (written <= 0) {
        throw new Error(
          `Could not write extension target: ${sanitizeExtensionText(
            targetPath,
          )}`,
        );
      }
      offset += written;
      record.written = offset;
    }
    record.completed = true;
  } finally {
    fs.closeSync(fd);
  }
}

export function publishPreparedFiles(
  target: ExtensionProjectTarget,
  preflight: ExtensionPreflight,
): ExtensionPublishResult {
  assertExtensionProjectTargetCurrent(target);
  assertKnowledgeRootIdentity(preflight);

  const createdFiles: CreatedFileRecord[] = [];
  const createdDirectories: CreatedDirectoryRecord[] = [];
  let created = 0;
  let unchanged = 0;

  try {
    for (const file of preflight.files) {
      if (file.action === "unchanged") {
        unchanged += 1;
        continue;
      }
      const absolutePath = path.resolve(
        preflight.root,
        ...safeRelativeSegments(file.relativePath),
      );
      const relative = path.relative(preflight.root, absolutePath);
      if (
        !relative ||
        relative === ".." ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
      ) {
        throw new Error(
          `Extension target escapes the knowledge root: ${sanitizeExtensionText(
            file.absolutePath,
          )}`,
        );
      }
      ensureParentDirectories(preflight.root, absolutePath, createdDirectories);
      createPreparedFile(
        absolutePath,
        Buffer.from(file.content, "utf8"),
        createdFiles,
      );
      created += 1;
    }
  } catch (error) {
    const cleanupFailures = rollbackCreated(createdFiles, createdDirectories);
    if (cleanupFailures.length > 0) {
      throw new Error(
        `${sanitizeExtensionText(errorMessage(error))} (Rollback incomplete: ${cleanupFailures.join("; ")})`,
      );
    }
    throw error;
  }

  return { created, unchanged };
}

export function printExtensionApplyPlan(
  preflight: ExtensionPreflight,
  target: ExtensionProjectTarget,
  targetRootDisplay: string,
): void {
  console.log(`  Target: ${sanitizeExtensionText(targetRootDisplay)}`);
  for (const file of preflight.files) {
    const marker = file.action === "create" ? "+" : "=";
    console.log(
      `  ${marker} ${file.action} ${sanitizeExtensionText(
        extensionDisplayPath(target, file.relativePath),
      )}`,
    );
  }
  for (const conflict of preflight.conflicts) {
    console.log(`  ! conflict ${conflict}`);
  }
}
