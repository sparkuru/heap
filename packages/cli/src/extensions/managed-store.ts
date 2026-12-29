import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { TextDecoder } from "node:util";
import { writeFileAtomic } from "../utils/atomic-write.js";
import {
  acquirePersonalPackLock,
  PERSONAL_LOCKS_DIR,
} from "../packs/personal-lock.js";

export interface ManagedBundleManifest {
  id: string;
  version: string;
}

export interface ManagedBundleAdapter<M extends ManagedBundleManifest> {
  label: string;
  homeSegments: readonly string[];
  manifestFileName: string;
  maxManifestBytes: number;
  maxPointerBytes: number;
  parseManifest(text: string, label: string): M;
  serializeManifest(manifest: M): string;
  documentPaths(manifest: M): readonly string[];
  maxDocumentBytes?(manifest: M, path: string): number | undefined;
  additionalDocumentPaths?(
    manifest: M,
    documents: Record<string, string>,
  ): readonly string[];
  assertSafeId(id: string): string;
  strictUtf8?: boolean;
  validateManifest?(manifest: M): void;
  validateDocuments?(manifest: M, documents: Record<string, string>): void;
  cloneManifest(manifest: M): M;
}

export interface ManagedBundleContent<M extends ManagedBundleManifest> {
  manifest: M;
  documents: Record<string, string>;
  fingerprint: string;
}

export interface ManagedBundleSnapshot<M extends ManagedBundleManifest> {
  manifest: M;
  fingerprint: string;
}

export interface ManagedBundleStore<M extends ManagedBundleManifest> {
  register(sourceDir: string, replace: boolean): M;
  unregister(id: string): void;
  list(): { manifests: M[]; warnings: string[] };
  listSnapshots(): {
    snapshots: ManagedBundleSnapshot<M>[];
    warnings: string[];
  };
  read(id: string): ManagedBundleContent<M>;
  dir(id: string): string;
}

interface BundlePointer {
  schema: 1;
  id: string;
  fingerprint: string;
}

interface StrictBundleRead<M extends ManagedBundleManifest> {
  manifest: M;
  documents?: Record<string, string>;
  fingerprint?: string;
}

interface ExistingState<M extends ManagedBundleManifest> {
  exists: boolean;
  hasPointer: boolean;
  manifest?: M;
  currentFingerprint?: string;
  versionFingerprints: Set<string>;
}

const CURRENT_POINTER = "current.json";
const VERSIONS_DIR = "versions";
const STAGING_DIR = ".staging";
const SAFE_FINGERPRINT = /^[a-f0-9]{64}$/;
// eslint-disable-next-line no-control-regex -- intentional terminal control-char sanitization
const CONTROL_CHARS = /[\u0000-\u001f\u007f\u0080-\u009f]/g;

function capitalized(label: string): string {
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

function sanitizeDiagnostic(value: string): string {
  return value.replace(CONTROL_CHARS, "?");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function withSanitizedErrors<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    const message = errorMessage(error);
    const clean = sanitizeDiagnostic(message);
    if (error instanceof Error && clean === message) throw error;
    throw new Error(clean);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrorCode(error: unknown, code: string): boolean {
  return (
    error instanceof Error && (error as NodeJS.ErrnoException).code === code
  );
}

function lstatOrNull(targetPath: string): fs.Stats | null {
  try {
    return fs.lstatSync(targetPath);
  } catch (error) {
    if (isErrorCode(error, "ENOENT") || isErrorCode(error, "ENOTDIR")) {
      return null;
    }
    throw error;
  }
}

function assertRealDirectory(targetPath: string, label: string): fs.Stats {
  const stat = lstatOrNull(targetPath);
  if (!stat) {
    throw new Error(`Missing ${label}`);
  }
  if (stat.isSymbolicLink()) {
    throw new Error(`Refusing symlink ${label}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`${label} is not a real directory`);
  }
  return stat;
}

function decodeRegularText(
  buffer: Buffer,
  label: string,
  strictUtf8: boolean,
): string {
  if (!strictUtf8) {
    return buffer.toString("utf-8");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    throw new Error(`Invalid UTF-8 in ${label}`);
  }
}

function readRegularFileText(
  filePath: string,
  label: string,
  maxBytes?: number,
  strictUtf8 = false,
): string {
  const stat = lstatOrNull(filePath);
  if (!stat) {
    throw new Error(`Missing ${label}`);
  }
  if (stat.isSymbolicLink()) {
    throw new Error(`Refusing symlink ${label}`);
  }
  if (!stat.isFile()) {
    throw new Error(`Unsafe ${label}: expected a regular file`);
  }
  if (stat.nlink !== 1) {
    throw new Error(`Refusing hard-linked ${label}`);
  }
  if (maxBytes !== undefined && stat.size > maxBytes) {
    throw new Error(
      `Refusing oversized ${label}: ${stat.size} bytes exceeds the ${maxBytes}-byte limit`,
    );
  }
  const noFollow = fs.constants.O_NOFOLLOW ?? 0;
  let fd: number | undefined;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | noFollow);
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1) {
      throw new Error(`Unsafe ${label}: file changed before reading`);
    }
    if (maxBytes !== undefined && opened.size > maxBytes) {
      throw new Error(
        `Refusing oversized ${label}: ${opened.size} bytes exceeds the ${maxBytes}-byte limit`,
      );
    }
    if (maxBytes === undefined) {
      return decodeRegularText(fs.readFileSync(fd), label, strictUtf8);
    }
    const buffer = Buffer.allocUnsafe(maxBytes + 1);
    let total = 0;
    for (;;) {
      const remaining = buffer.length - total;
      if (remaining <= 0) {
        throw new Error(
          `Refusing oversized ${label}: exceeds the ${maxBytes}-byte limit`,
        );
      }
      const bytesRead = fs.readSync(fd, buffer, total, remaining, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maxBytes) {
        throw new Error(
          `Refusing oversized ${label}: exceeds the ${maxBytes}-byte limit`,
        );
      }
    }
    return decodeRegularText(buffer.subarray(0, total), label, strictUtf8);
  } catch (error) {
    if (isErrorCode(error, "ELOOP")) {
      throw new Error(`Refusing symlink ${label}`);
    }
    throw error;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // Best-effort cleanup must not mask the read result.
      }
    }
  }
}

function assertSafeRelativeDocumentPath(name: string, label: string): void {
  const normalized = path.posix.normalize(name);
  if (
    !name ||
    name.includes("\0") ||
    name.includes("\\") ||
    path.isAbsolute(name) ||
    path.posix.isAbsolute(name) ||
    /^[A-Za-z]:/.test(name) ||
    normalized !== name ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    name
      .split("/")
      .some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    throw new Error(
      `Invalid document path in ${label}: ${sanitizeDiagnostic(name)}`,
    );
  }
}

function allDocumentPaths<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  manifest: M,
  documents: Record<string, string>,
): readonly string[] {
  const paths = [...adapter.documentPaths(manifest)];
  if (adapter.additionalDocumentPaths) {
    paths.push(...adapter.additionalDocumentPaths(manifest, documents));
  }
  return paths;
}

function expectedBundleFiles<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  documentPaths: readonly string[],
): Set<string> {
  return new Set([adapter.manifestFileName, ...documentPaths]);
}

function expectedBundleDirectories(
  documentPaths: readonly string[],
): Set<string> {
  const directories = new Set<string>();
  for (const name of documentPaths) {
    const segments = name.split("/");
    for (let index = 1; index < segments.length; index += 1) {
      directories.add(segments.slice(0, index).join("/"));
    }
  }
  return directories;
}

function computeFingerprint<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  manifest: M,
  documents: Record<string, string>,
): string {
  const payload = JSON.stringify({
    schema: 1,
    manifest: adapter.serializeManifest(manifest),
    documents: Object.keys(documents)
      .sort()
      .map((name) => [name, documents[name]]),
  });
  return crypto.createHash("sha256").update(payload).digest("hex");
}

function validateManifest<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  manifest: M,
): void {
  adapter.validateManifest?.(manifest);
}

function validateDocuments<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  manifest: M,
  documents: Record<string, string>,
): void {
  adapter.validateDocuments?.(manifest, documents);
}

function assertNoSymlinkParents(
  root: string,
  relativePath: string,
  label: string,
): void {
  const parts = relativePath.split("/");
  let current = path.resolve(root);
  for (let index = 0; index < parts.length - 1; index += 1) {
    current = path.join(current, parts[index]);
    const stat = lstatOrNull(current);
    if (!stat) {
      throw new Error(
        `Missing directory in ${label}: ${parts.slice(0, index + 1).join("/")}`,
      );
    }
    if (stat.isSymbolicLink()) {
      throw new Error(
        `Refusing symlink directory in ${label}: ${parts.slice(0, index + 1).join("/")}`,
      );
    }
    if (!stat.isDirectory()) {
      throw new Error(
        `Path component is not a directory in ${label}: ${parts.slice(0, index + 1).join("/")}`,
      );
    }
  }
}

function walkStrictBundleTree<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  rootDir: string,
  manifest: M,
  label: string,
  documentPaths: readonly string[],
): void {
  const expectedFiles = expectedBundleFiles(adapter, documentPaths);
  const expectedDirs = expectedBundleDirectories(documentPaths);
  const seenFiles = new Set<string>();

  const walk = (relativeDir: string): void => {
    const absoluteDir = relativeDir
      ? path.join(rootDir, ...relativeDir.split("/"))
      : rootDir;
    const names = fs.readdirSync(absoluteDir).sort();
    for (const name of names) {
      const relative = relativeDir ? `${relativeDir}/${name}` : name;
      const fullPath = path.join(absoluteDir, name);
      const stat = lstatOrNull(fullPath);
      if (!stat) continue;
      if (stat.isSymbolicLink()) {
        throw new Error(`Refusing symlink in ${label}: ${relative}`);
      }
      if (stat.isDirectory()) {
        if (!expectedDirs.has(relative)) {
          throw new Error(`Unexpected directory in ${label}: ${relative}`);
        }
        walk(relative);
        continue;
      }
      if (stat.isFile()) {
        if (!expectedFiles.has(relative)) {
          throw new Error(`Unexpected file in ${label}: ${relative}`);
        }
        if (stat.nlink !== 1) {
          throw new Error(`Refusing hard-linked file in ${label}: ${relative}`);
        }
        seenFiles.add(relative);
        continue;
      }
      throw new Error(`Unsafe non-regular entry in ${label}: ${relative}`);
    }
  };

  walk("");
  for (const expected of expectedFiles) {
    if (!seenFiles.has(expected)) {
      throw new Error(`Missing ${adapter.label} file in ${label}: ${expected}`);
    }
  }
}

function readDocumentPaths<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  rootDir: string,
  manifest: M,
  paths: readonly string[],
  label: string,
  documents: Record<string, string>,
): void {
  for (const name of paths) {
    assertSafeRelativeDocumentPath(name, label);
    assertNoSymlinkParents(rootDir, name, label);
    const filePath = path.join(rootDir, ...name.split("/"));
    documents[name] = readRegularFileText(
      filePath,
      `${label} file '${name}'`,
      adapter.maxDocumentBytes?.(manifest, name),
      adapter.strictUtf8 === true,
    );
  }
}

function readDeclaredDocuments<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  rootDir: string,
  manifest: M,
  label: string,
): Record<string, string> {
  const documents: Record<string, string> = {};
  readDocumentPaths(
    adapter,
    rootDir,
    manifest,
    adapter.documentPaths(manifest),
    label,
    documents,
  );
  if (adapter.additionalDocumentPaths) {
    readDocumentPaths(
      adapter,
      rootDir,
      manifest,
      adapter.additionalDocumentPaths(manifest, documents),
      label,
      documents,
    );
  }
  return documents;
}

function readSourceBundleDirectory<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  rootDir: string,
): StrictBundleRead<M> {
  const sourceLabel = `${adapter.label} source`;
  assertRealDirectory(rootDir, sourceLabel);
  const manifestPath = path.join(rootDir, adapter.manifestFileName);
  const manifestText = readRegularFileText(
    manifestPath,
    `${sourceLabel} ${adapter.manifestFileName}`,
    adapter.maxManifestBytes,
    adapter.strictUtf8 === true,
  );
  const manifest = adapter.parseManifest(
    manifestText,
    `${sourceLabel} ${adapter.manifestFileName}`,
  );
  validateManifest(adapter, manifest);
  const documents = readDeclaredDocuments(
    adapter,
    rootDir,
    manifest,
    sourceLabel,
  );
  validateDocuments(adapter, manifest, documents);
  const fingerprint = computeFingerprint(adapter, manifest, documents);
  return { manifest, documents, fingerprint };
}

function readStrictBundleDirectory<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  rootDir: string,
  options: {
    expectedId?: string;
    expectedFingerprint?: string;
    metadataOnly: boolean;
    requireCanonicalManifest: boolean;
    label: string;
  },
): StrictBundleRead<M> {
  assertRealDirectory(rootDir, options.label);
  const manifestPath = path.join(rootDir, adapter.manifestFileName);
  const manifestText = readRegularFileText(
    manifestPath,
    `${options.label} ${adapter.manifestFileName}`,
    adapter.maxManifestBytes,
    adapter.strictUtf8 === true,
  );
  const manifest = adapter.parseManifest(
    manifestText,
    `${options.label} ${adapter.manifestFileName}`,
  );
  if (options.expectedId !== undefined && manifest.id !== options.expectedId) {
    throw new Error(
      `${capitalized(adapter.label)} id '${sanitizeDiagnostic(manifest.id)}' does not match '${sanitizeDiagnostic(options.expectedId)}' in ${options.label}`,
    );
  }
  validateManifest(adapter, manifest);
  if (
    options.requireCanonicalManifest &&
    manifestText !== adapter.serializeManifest(manifest)
  ) {
    throw new Error(
      `${capitalized(adapter.label)} manifest has been modified in ${options.label}`,
    );
  }
  if (options.metadataOnly) {
    return { manifest };
  }

  const documents = readDeclaredDocuments(
    adapter,
    rootDir,
    manifest,
    options.label,
  );
  walkStrictBundleTree(
    adapter,
    rootDir,
    manifest,
    options.label,
    allDocumentPaths(adapter, manifest, documents),
  );
  validateDocuments(adapter, manifest, documents);
  const fingerprint = computeFingerprint(adapter, manifest, documents);
  if (
    options.expectedFingerprint !== undefined &&
    fingerprint !== options.expectedFingerprint
  ) {
    throw new Error(
      `${capitalized(adapter.label)} snapshot fingerprint mismatch in ${options.label}`,
    );
  }
  return { manifest, documents, fingerprint };
}

function personalRootPath<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
): string {
  return path.join(os.homedir(), ".heap", ...adapter.homeSegments);
}

function canonicalPotentialPath(targetPath: string): string {
  let current = path.resolve(targetPath);
  const missing: string[] = [];
  for (let depth = 0; depth < 256; depth += 1) {
    try {
      const existing = fs.realpathSync(current);
      return missing.length > 0
        ? path.join(existing, ...missing.reverse())
        : existing;
    } catch (error) {
      if (!isErrorCode(error, "ENOENT") && !isErrorCode(error, "ENOTDIR")) {
        return path.resolve(targetPath);
      }
      const parent = path.dirname(current);
      if (parent === current) {
        return path.resolve(targetPath);
      }
      missing.push(path.basename(current));
      current = parent;
    }
  }
  return path.resolve(targetPath);
}

function isInsideOrSame(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return (
    relative === "" ||
    (relative !== ".." &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
}

function assertSourceOutsidePersonalRoots<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  sourceDir: string,
): void {
  const sourceCanonical = canonicalPotentialPath(sourceDir);
  const personalCanonical = canonicalPotentialPath(personalRootPath(adapter));
  if (
    isInsideOrSame(sourceCanonical, personalCanonical) ||
    isInsideOrSame(personalCanonical, sourceCanonical)
  ) {
    throw new Error(
      `${capitalized(adapter.label)} source overlaps the personal ${adapter.label} directory; choose a source directory outside it`,
    );
  }
}

function locatePersonalRoot<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
): { root: string; exists: boolean } {
  const home = path.resolve(os.homedir());
  const segments = [".heap", ...adapter.homeSegments];
  let current = home;
  let exists = true;
  for (const segment of segments) {
    current = path.join(current, segment);
    if (!exists) continue;
    const stat = lstatOrNull(current);
    if (!stat) {
      exists = false;
      continue;
    }
    if (stat.isSymbolicLink()) {
      throw new Error(
        `Refusing symlink in personal ${adapter.label} root path: ${current}`,
      );
    }
    if (!stat.isDirectory()) {
      throw new Error(
        `Personal ${adapter.label} root path component is not a directory: ${current}`,
      );
    }
  }
  return { root: path.join(home, ...segments), exists };
}

function ensureDirectorySafe(targetPath: string, label: string): void {
  let stat = lstatOrNull(targetPath);
  if (!stat) {
    try {
      fs.mkdirSync(targetPath, { mode: 0o700 });
    } catch (error) {
      if (!isErrorCode(error, "EEXIST")) throw error;
    }
    stat = fs.lstatSync(targetPath);
  }
  if (stat.isSymbolicLink()) {
    throw new Error(`Refusing symlink ${label}: ${targetPath}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`${label} is not a directory: ${targetPath}`);
  }
}

function ensurePersonalRoot<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
): string {
  const home = path.resolve(os.homedir());
  let current = home;
  for (const segment of [".heap", ...adapter.homeSegments]) {
    current = path.join(current, segment);
    ensureDirectorySafe(current, `personal ${adapter.label} path component`);
  }
  return current;
}

function ensureInternalDir<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  root: string,
  name: string,
): string {
  const target = path.join(root, name);
  ensureDirectorySafe(target, `personal ${adapter.label} internal directory`);
  return target;
}

function parsePointer<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  text: string,
  id: string,
): BundlePointer {
  const invalid = (detail?: string): Error =>
    new Error(
      `Invalid personal ${adapter.label} pointer for '${sanitizeDiagnostic(id)}'${detail ? `: ${detail}` : ""}`,
    );
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw invalid();
  }
  if (!isRecord(parsed)) {
    throw invalid();
  }
  const allowed = new Set(["schema", "id", "fingerprint"]);
  for (const key of Object.keys(parsed)) {
    if (!allowed.has(key)) {
      throw invalid(`unknown field '${sanitizeDiagnostic(key)}'`);
    }
  }
  if (parsed["schema"] !== 1) {
    throw invalid("schema must be 1");
  }
  const pointerId = parsed["id"];
  const fingerprint = parsed["fingerprint"];
  if (typeof pointerId !== "string" || pointerId !== id) {
    throw invalid("id mismatch");
  }
  if (typeof fingerprint !== "string" || !SAFE_FINGERPRINT.test(fingerprint)) {
    throw invalid("invalid fingerprint");
  }
  return { schema: 1, id: pointerId, fingerprint };
}

function readPointer<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  idRoot: string,
  id: string,
): BundlePointer | null {
  const pointerPath = path.join(idRoot, CURRENT_POINTER);
  const stat = lstatOrNull(pointerPath);
  if (!stat) return null;
  const text = readRegularFileText(
    pointerPath,
    `personal ${adapter.label} pointer for '${id}'`,
    adapter.maxPointerBytes,
    adapter.strictUtf8 === true,
  );
  return parsePointer(adapter, text, id);
}

function validateIdRootLayout<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  idRoot: string,
  id: string,
): void {
  const names = fs.readdirSync(idRoot).sort();
  for (const name of names) {
    const fullPath = path.join(idRoot, name);
    const stat = lstatOrNull(fullPath);
    if (!stat) continue;
    if (stat.isSymbolicLink()) {
      throw new Error(
        `Refusing symlink personal ${adapter.label} state entry '${sanitizeDiagnostic(name)}' for '${sanitizeDiagnostic(id)}'`,
      );
    }
    if (name === CURRENT_POINTER) {
      if (!stat.isFile() || stat.nlink !== 1) {
        throw new Error(
          `Unsafe personal ${adapter.label} pointer for '${sanitizeDiagnostic(id)}'`,
        );
      }
      continue;
    }
    if (name === VERSIONS_DIR) {
      if (!stat.isDirectory()) {
        throw new Error(
          `Unsafe personal ${adapter.label} versions entry for '${sanitizeDiagnostic(id)}'`,
        );
      }
      continue;
    }
    throw new Error(
      `Unexpected personal ${adapter.label} state entry '${sanitizeDiagnostic(name)}' for '${sanitizeDiagnostic(id)}'`,
    );
  }
}

function validateVersionsLayout<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  idRoot: string,
  id: string,
): string {
  const versionsDir = path.join(idRoot, VERSIONS_DIR);
  const stat = lstatOrNull(versionsDir);
  if (!stat) {
    throw new Error(
      `Personal ${adapter.label} '${sanitizeDiagnostic(id)}' has no versions directory`,
    );
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(
      `Unsafe personal ${adapter.label} versions directory for '${sanitizeDiagnostic(id)}'`,
    );
  }
  for (const name of fs.readdirSync(versionsDir).sort()) {
    const fullPath = path.join(versionsDir, name);
    const entryStat = lstatOrNull(fullPath);
    if (!entryStat) continue;
    if (!SAFE_FINGERPRINT.test(name)) {
      throw new Error(
        `Unexpected personal ${adapter.label} version entry '${sanitizeDiagnostic(name)}' for '${sanitizeDiagnostic(id)}'`,
      );
    }
    if (entryStat.isSymbolicLink() || !entryStat.isDirectory()) {
      throw new Error(
        `Unsafe personal ${adapter.label} version entry '${name}' for '${sanitizeDiagnostic(id)}'`,
      );
    }
  }
  return versionsDir;
}

function readCurrentSnapshot<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  idRoot: string,
  id: string,
  metadataOnly: boolean,
): StrictBundleRead<M> {
  if (!metadataOnly) {
    validateIdRootLayout(adapter, idRoot, id);
  }
  const pointer = readPointer(adapter, idRoot, id);
  if (!pointer) {
    throw new Error(
      `Personal ${adapter.label} '${sanitizeDiagnostic(id)}' has no current pointer`,
    );
  }
  let versionsDir: string;
  if (metadataOnly) {
    versionsDir = path.join(idRoot, VERSIONS_DIR);
    const versionsStat = lstatOrNull(versionsDir);
    if (!versionsStat) {
      throw new Error(
        `Personal ${adapter.label} '${sanitizeDiagnostic(id)}' has no versions directory`,
      );
    }
    if (versionsStat.isSymbolicLink() || !versionsStat.isDirectory()) {
      throw new Error(
        `Unsafe personal ${adapter.label} versions directory for '${sanitizeDiagnostic(id)}'`,
      );
    }
  } else {
    versionsDir = validateVersionsLayout(adapter, idRoot, id);
  }
  const snapshotDir = path.join(versionsDir, pointer.fingerprint);
  const snapshotStat = lstatOrNull(snapshotDir);
  if (!snapshotStat) {
    throw new Error(
      `Personal ${adapter.label} '${sanitizeDiagnostic(id)}' pointer references a missing snapshot`,
    );
  }
  if (snapshotStat.isSymbolicLink() || !snapshotStat.isDirectory()) {
    throw new Error(
      `Unsafe personal ${adapter.label} snapshot directory for '${sanitizeDiagnostic(id)}'`,
    );
  }
  const result = readStrictBundleDirectory(adapter, snapshotDir, {
    expectedId: id,
    expectedFingerprint: pointer.fingerprint,
    metadataOnly,
    requireCanonicalManifest: true,
    label: `personal ${adapter.label} '${id}' snapshot`,
  });
  if (metadataOnly) {
    return { ...result, fingerprint: pointer.fingerprint };
  }
  return result;
}

function readCurrentWithRetry<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  idRoot: string,
  id: string,
  metadataOnly: boolean,
): StrictBundleRead<M> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let pointerFingerprint: string | undefined;
    try {
      if (!metadataOnly) {
        validateIdRootLayout(adapter, idRoot, id);
      }
      const pointer = readPointer(adapter, idRoot, id);
      if (!pointer) {
        throw new Error(
          `Personal ${adapter.label} '${sanitizeDiagnostic(id)}' has no current pointer`,
        );
      }
      pointerFingerprint = pointer.fingerprint;
      return readCurrentSnapshot(adapter, idRoot, id, metadataOnly);
    } catch (error) {
      lastError = error;
      let nextFingerprint: string | undefined;
      try {
        nextFingerprint = readPointer(adapter, idRoot, id)?.fingerprint;
      } catch {
        nextFingerprint = undefined;
      }
      if (
        (pointerFingerprint !== undefined &&
          nextFingerprint !== undefined &&
          nextFingerprint !== pointerFingerprint) ||
        (pointerFingerprint === undefined && nextFingerprint !== undefined)
      ) {
        continue;
      }
      throw error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(sanitizeDiagnostic(errorMessage(lastError)));
}

function inspectExistingId<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  idRoot: string,
  id: string,
): ExistingState<M> {
  const stat = lstatOrNull(idRoot);
  if (!stat) {
    return { exists: false, hasPointer: false, versionFingerprints: new Set() };
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(
      `Unsafe personal ${adapter.label} directory for '${sanitizeDiagnostic(id)}'`,
    );
  }
  validateIdRootLayout(adapter, idRoot, id);
  const versionsDir = path.join(idRoot, VERSIONS_DIR);
  const versionFingerprints = new Set<string>();
  const manifests = new Map<string, M>();
  const versionsStat = lstatOrNull(versionsDir);
  if (versionsStat) {
    if (versionsStat.isSymbolicLink() || !versionsStat.isDirectory()) {
      throw new Error(
        `Unsafe personal ${adapter.label} versions directory for '${sanitizeDiagnostic(id)}'`,
      );
    }
    for (const name of fs.readdirSync(versionsDir).sort()) {
      if (!SAFE_FINGERPRINT.test(name)) {
        throw new Error(
          `Unexpected personal ${adapter.label} version entry '${sanitizeDiagnostic(name)}' for '${sanitizeDiagnostic(id)}'`,
        );
      }
      const versionDir = path.join(versionsDir, name);
      const versionStat = lstatOrNull(versionDir);
      if (!versionStat) continue;
      if (versionStat.isSymbolicLink() || !versionStat.isDirectory()) {
        throw new Error(
          `Unsafe personal ${adapter.label} version entry '${name}' for '${sanitizeDiagnostic(id)}'`,
        );
      }
      const result = readStrictBundleDirectory(adapter, versionDir, {
        expectedId: id,
        expectedFingerprint: name,
        metadataOnly: false,
        requireCanonicalManifest: true,
        label: `personal ${adapter.label} '${id}' snapshot '${name}'`,
      });
      versionFingerprints.add(name);
      manifests.set(name, result.manifest);
    }
  }
  const pointer = readPointer(adapter, idRoot, id);
  if (!pointer) {
    return {
      exists: true,
      hasPointer: false,
      versionFingerprints,
    };
  }
  if (!versionFingerprints.has(pointer.fingerprint)) {
    throw new Error(
      `Personal ${adapter.label} '${sanitizeDiagnostic(id)}' pointer references a missing snapshot; refusing to modify corrupted state`,
    );
  }
  const manifest = manifests.get(pointer.fingerprint);
  if (!manifest) {
    throw new Error(
      `Personal ${adapter.label} '${sanitizeDiagnostic(id)}' pointer references an unverified snapshot`,
    );
  }
  return {
    exists: true,
    hasPointer: true,
    manifest,
    currentFingerprint: pointer.fingerprint,
    versionFingerprints,
  };
}

function createStagingDirectory<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  root: string,
): string {
  const stagingRoot = ensureInternalDir(adapter, root, STAGING_DIR);
  const stagingDir = fs.mkdtempSync(path.join(stagingRoot, "op-"));
  assertRealDirectory(
    stagingDir,
    `personal ${adapter.label} staging directory`,
  );
  return stagingDir;
}

function removeStagingDirectory(stagingDir: string, root: string): void {
  const stagingRoot = path.join(root, STAGING_DIR);
  if (stagingDir === stagingRoot || !isInsideOrSame(stagingRoot, stagingDir)) {
    return;
  }
  const stat = lstatOrNull(stagingDir);
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) return;
  try {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  } catch {
    // Stale private staging directories are ignored by later operations.
  }
}

function ensureRelativeDirs<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  root: string,
  relativeDir: string,
): void {
  if (!relativeDir) return;
  let current = path.resolve(root);
  for (const segment of relativeDir.split("/")) {
    current = path.join(current, segment);
    let stat = lstatOrNull(current);
    if (!stat) {
      fs.mkdirSync(current, { mode: 0o700 });
      stat = fs.lstatSync(current);
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error(
        `Unsafe personal ${adapter.label} staging directory: ${relativeDir}`,
      );
    }
  }
}

function writeNewTextFile<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  root: string,
  relativePath: string,
  content: string,
): void {
  const segments = relativePath.split("/");
  const parentRelative = segments.slice(0, -1).join("/");
  ensureRelativeDirs(adapter, root, parentRelative);
  const target = path.join(root, ...segments);
  fs.writeFileSync(target, content, {
    encoding: "utf-8",
    flag: "wx",
    mode: 0o600,
  });
}

function writeSnapshotToStaging<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  stagingDir: string,
  manifest: M,
  documents: Record<string, string>,
): string {
  const snapshotDir = path.join(stagingDir, "snapshot");
  fs.mkdirSync(snapshotDir, { mode: 0o700 });
  writeNewTextFile(
    adapter,
    snapshotDir,
    adapter.manifestFileName,
    adapter.serializeManifest(manifest),
  );
  for (const name of allDocumentPaths(adapter, manifest, documents)) {
    const content = documents[name];
    if (content === undefined) {
      throw new Error(`Missing ${adapter.label} document for staging: ${name}`);
    }
    writeNewTextFile(adapter, snapshotDir, name, content);
  }
  return snapshotDir;
}

function publishPointer<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  idRoot: string,
  id: string,
  fingerprint: string,
  stagingDir: string,
): void {
  const pointerPath = path.join(idRoot, CURRENT_POINTER);
  const existing = lstatOrNull(pointerPath);
  if (existing) {
    if (
      existing.isSymbolicLink() ||
      !existing.isFile() ||
      existing.nlink !== 1
    ) {
      throw new Error(
        `Unsafe personal ${adapter.label} pointer for '${sanitizeDiagnostic(id)}'`,
      );
    }
    if ((existing.mode & 0o222) === 0) {
      throw new Error(
        `Cannot replace read-only personal ${adapter.label} pointer for '${sanitizeDiagnostic(id)}'`,
      );
    }
  }
  const pointerContent = `${JSON.stringify(
    { schema: 1, id, fingerprint } satisfies BundlePointer,
    null,
    2,
  )}\n`;
  const tempPointer = path.join(
    stagingDir,
    `pointer-${crypto.randomBytes(8).toString("hex")}.json`,
  );
  writeFileAtomic(tempPointer, pointerContent, { requireMissing: true });
  fs.chmodSync(tempPointer, existing ? existing.mode & 0o777 : 0o600);
  assertRealDirectory(
    idRoot,
    `personal ${adapter.label} directory for '${id}'`,
  );
  fs.renameSync(tempPointer, pointerPath);
}

function ensureIdRoot<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  idRoot: string,
  id: string,
): void {
  ensureDirectorySafe(
    idRoot,
    `personal ${adapter.label} directory for '${id}'`,
  );
}

function ensureVersionsDirectory<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  idRoot: string,
  id: string,
): string {
  const versionsDir = path.join(idRoot, VERSIONS_DIR);
  ensureDirectorySafe(
    versionsDir,
    `personal ${adapter.label} versions directory for '${id}'`,
  );
  return versionsDir;
}

function cleanupOldVersions(
  versionsDir: string,
  activeFingerprint: string,
  previousFingerprints: Set<string>,
): void {
  for (const fingerprint of previousFingerprints) {
    if (fingerprint === activeFingerprint) continue;
    if (!SAFE_FINGERPRINT.test(fingerprint)) continue;
    const oldDir = path.join(versionsDir, fingerprint);
    const stat = lstatOrNull(oldDir);
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) continue;
    try {
      fs.rmSync(oldDir, { recursive: true, force: true });
    } catch {
      // Leave a validated old snapshot in place; later operations can retry.
    }
  }
}

function publishSnapshot<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  root: string,
  idRoot: string,
  id: string,
  manifest: M,
  documents: Record<string, string>,
  fingerprint: string,
  existing: ExistingState<M>,
): void {
  const stagingDir = createStagingDirectory(adapter, root);
  try {
    const stagedSnapshotDir = writeSnapshotToStaging(
      adapter,
      stagingDir,
      manifest,
      documents,
    );
    const staged = readStrictBundleDirectory(adapter, stagedSnapshotDir, {
      expectedId: id,
      expectedFingerprint: fingerprint,
      metadataOnly: false,
      requireCanonicalManifest: true,
      label: `staged personal ${adapter.label} '${id}'`,
    });
    if (!staged.documents) {
      throw new Error(
        `Failed to verify staged personal ${adapter.label} '${id}'`,
      );
    }

    ensureIdRoot(adapter, idRoot, id);
    const versionsDir = ensureVersionsDirectory(adapter, idRoot, id);
    const targetDir = path.join(versionsDir, fingerprint);
    const targetStat = lstatOrNull(targetDir);
    if (targetStat) {
      if (targetStat.isSymbolicLink() || !targetStat.isDirectory()) {
        throw new Error(
          `Unsafe personal ${adapter.label} snapshot for '${sanitizeDiagnostic(id)}'`,
        );
      }
      // A matching snapshot may exist after an interrupted publication.
      if (!existing.versionFingerprints.has(fingerprint)) {
        throw new Error(
          `Unexpected personal ${adapter.label} snapshot '${fingerprint}' for '${sanitizeDiagnostic(id)}'`,
        );
      }
    } else {
      fs.renameSync(stagedSnapshotDir, targetDir);
    }

    publishPointer(adapter, idRoot, id, fingerprint, stagingDir);
    cleanupOldVersions(versionsDir, fingerprint, existing.versionFingerprints);
  } finally {
    removeStagingDirectory(stagingDir, root);
  }
}

function registerBundle<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  sourceDir: string,
  replace: boolean,
): M {
  if (!path.isAbsolute(sourceDir)) {
    throw new Error(
      `${capitalized(adapter.label)} source must be an absolute path`,
    );
  }
  const resolvedSource = path.resolve(sourceDir);
  assertSourceOutsidePersonalRoots(adapter, resolvedSource);
  const source = readSourceBundleDirectory(adapter, resolvedSource);
  if (!source.documents || !source.fingerprint) {
    throw new Error(`Failed to read ${adapter.label} source content`);
  }
  const manifest = source.manifest;
  const id = adapter.assertSafeId(manifest.id);
  const fingerprint = source.fingerprint;
  const root = ensurePersonalRoot(adapter);
  const lock = acquirePersonalPackLock(root, id, adapter.label);
  try {
    const idRoot = path.join(root, id);
    const existing = inspectExistingId(adapter, idRoot, id);
    if (existing.exists && existing.hasPointer) {
      if (!existing.manifest || !existing.currentFingerprint) {
        throw new Error(
          `Personal ${adapter.label} '${id}' is in an inconsistent state; refusing to modify`,
        );
      }
      if (existing.currentFingerprint === fingerprint) {
        return adapter.cloneManifest(existing.manifest);
      }
      if (existing.manifest.version === manifest.version) {
        throw new Error(
          `Personal ${adapter.label} '${id}' already has version '${manifest.version}' with different content; refusing same-version replacement`,
        );
      }
      if (!replace) {
        throw new Error(
          `Personal ${adapter.label} '${id}' is already registered at version '${existing.manifest.version}'; use --replace to switch to version '${manifest.version}'`,
        );
      }
    }
    publishSnapshot(
      adapter,
      root,
      idRoot,
      id,
      manifest,
      source.documents,
      fingerprint,
      existing,
    );
    return adapter.cloneManifest(manifest);
  } finally {
    lock.release();
  }
}

function unregisterBundle<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  id: string,
): void {
  const safeId = adapter.assertSafeId(id);
  const rootInfo = locatePersonalRoot(adapter);
  if (!rootInfo.exists) {
    throw new Error(`Personal ${adapter.label} '${safeId}' is not registered`);
  }
  const idRoot = path.join(rootInfo.root, safeId);
  if (!lstatOrNull(idRoot)) {
    throw new Error(`Personal ${adapter.label} '${safeId}' is not registered`);
  }
  const lock = acquirePersonalPackLock(rootInfo.root, safeId, adapter.label);
  try {
    const existing = inspectExistingId(adapter, idRoot, safeId);
    if (!existing.exists) {
      throw new Error(
        `Personal ${adapter.label} '${safeId}' is not registered`,
      );
    }
    if (!existing.hasPointer) {
      throw new Error(
        `Personal ${adapter.label} '${safeId}' is corrupted (missing current pointer); refusing to unregister`,
      );
    }
    const stagingRoot = ensureInternalDir(adapter, rootInfo.root, STAGING_DIR);
    const removedPath = path.join(
      stagingRoot,
      `removed-${safeId}-${crypto.randomBytes(8).toString("hex")}`,
    );
    fs.renameSync(idRoot, removedPath);
    try {
      fs.rmSync(removedPath, { recursive: true, force: true });
    } catch {
      // The registration is already removed atomically; stale private
      // leftovers are ignored by later operations.
    }
  } finally {
    lock.release();
  }
}

function listBundleSnapshots<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
): {
  snapshots: ManagedBundleSnapshot<M>[];
  warnings: string[];
} {
  const warnings: string[] = [];
  let rootInfo: { root: string; exists: boolean };
  try {
    rootInfo = locatePersonalRoot(adapter);
  } catch (error) {
    return {
      snapshots: [],
      warnings: [
        `Unsafe personal ${adapter.label} root: ${sanitizeDiagnostic(errorMessage(error))}`,
      ],
    };
  }
  if (!rootInfo.exists) {
    return { snapshots: [], warnings: [] };
  }
  let entries: string[];
  try {
    entries = fs.readdirSync(rootInfo.root).sort();
  } catch (error) {
    return {
      snapshots: [],
      warnings: [
        `Cannot read personal ${adapter.label} root: ${sanitizeDiagnostic(errorMessage(error))}`,
      ],
    };
  }
  const snapshots: ManagedBundleSnapshot<M>[] = [];
  for (const name of entries) {
    if (name === PERSONAL_LOCKS_DIR || name === STAGING_DIR) continue;
    let safeName = true;
    try {
      adapter.assertSafeId(name);
    } catch {
      safeName = false;
    }
    if (!safeName) {
      warnings.push(
        `Ignoring invalid personal ${adapter.label} entry '${sanitizeDiagnostic(name)}'`,
      );
      continue;
    }
    const idDir = path.join(rootInfo.root, name);
    try {
      const stat = lstatOrNull(idDir);
      if (!stat) continue;
      if (stat.isSymbolicLink()) {
        throw new Error("refusing symlink directory");
      }
      if (!stat.isDirectory()) {
        throw new Error("expected a directory");
      }
      const result = readCurrentWithRetry(adapter, idDir, name, true);
      if (!result.fingerprint) {
        throw new Error("missing verified snapshot fingerprint");
      }
      snapshots.push({
        manifest: adapter.cloneManifest(result.manifest),
        fingerprint: result.fingerprint,
      });
    } catch (error) {
      warnings.push(
        `Personal ${adapter.label} '${sanitizeDiagnostic(name)}' at ${sanitizeDiagnostic(idDir)}: ${sanitizeDiagnostic(errorMessage(error))}`,
      );
    }
  }
  return { snapshots, warnings };
}

function listBundles<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
): { manifests: M[]; warnings: string[] } {
  const listed = listBundleSnapshots(adapter);
  return {
    manifests: listed.snapshots.map((snapshot) => snapshot.manifest),
    warnings: listed.warnings,
  };
}

function readBundle<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  id: string,
): ManagedBundleContent<M> {
  const safeId = adapter.assertSafeId(id);
  const rootInfo = locatePersonalRoot(adapter);
  if (!rootInfo.exists) {
    throw new Error(`Personal ${adapter.label} '${safeId}' is not registered`);
  }
  const idRoot = path.join(rootInfo.root, safeId);
  const stat = lstatOrNull(idRoot);
  if (!stat) {
    throw new Error(`Personal ${adapter.label} '${safeId}' is not registered`);
  }
  if (stat.isSymbolicLink()) {
    throw new Error(
      `Refusing symlink personal ${adapter.label} directory for '${safeId}'`,
    );
  }
  if (!stat.isDirectory()) {
    throw new Error(
      `Personal ${adapter.label} path for '${safeId}' is not a directory`,
    );
  }
  const result = readCurrentWithRetry(adapter, idRoot, safeId, false);
  if (!result.documents || !result.fingerprint) {
    throw new Error(
      `Failed to read personal ${adapter.label} documents for '${safeId}'`,
    );
  }
  return {
    manifest: adapter.cloneManifest(result.manifest),
    documents: { ...result.documents },
    fingerprint: result.fingerprint,
  };
}

function bundleDir<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
  id: string,
): string {
  const safeId = adapter.assertSafeId(id);
  return path.join(personalRootPath(adapter), safeId);
}

export function createManagedBundleStore<M extends ManagedBundleManifest>(
  adapter: ManagedBundleAdapter<M>,
): ManagedBundleStore<M> {
  return {
    register: (sourceDir, replace) =>
      withSanitizedErrors(() => registerBundle(adapter, sourceDir, replace)),
    unregister: (id) =>
      withSanitizedErrors(() => unregisterBundle(adapter, id)),
    list: () => withSanitizedErrors(() => listBundles(adapter)),
    listSnapshots: () =>
      withSanitizedErrors(() => listBundleSnapshots(adapter)),
    read: (id) => withSanitizedErrors(() => readBundle(adapter, id)),
    dir: (id) => withSanitizedErrors(() => bundleDir(adapter, id)),
  };
}
