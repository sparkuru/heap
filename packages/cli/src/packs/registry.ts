import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { capabilityIds } from "./capabilities.js";
import {
  acquirePersonalPackLock,
  PERSONAL_LOCKS_DIR,
} from "./personal-lock.js";
import {
  assertSafePackId,
  isSafePackId,
  parsePackManifestYaml,
  serializePackManifest,
  type PackContent,
  type PackManifest,
} from "./store.js";

interface PackPointer {
  schema: 1;
  id: string;
  fingerprint: string;
}

interface StrictPackRead {
  manifest: PackManifest;
  documents?: Record<string, string>;
  fingerprint?: string;
}

interface ExistingState {
  exists: boolean;
  hasPointer: boolean;
  manifest?: PackManifest;
  currentFingerprint?: string;
  versionFingerprints: Set<string>;
}

const PACK_YAML = "pack.yaml";
const CURRENT_POINTER = "current.json";
const VERSIONS_DIR = "versions";
const STAGING_DIR = ".staging";
const SAFE_FINGERPRINT = /^[a-f0-9]{64}$/;
const MAX_POINTER_BYTES = 8 * 1024;
const MAX_MANIFEST_BYTES = 256 * 1024;
// eslint-disable-next-line no-control-regex -- intentional terminal control-char sanitization
const CONTROL_CHARS = /[\u0000-\u001f\u007f\u0080-\u009f]/g;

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

function readRegularFileText(
  filePath: string,
  label: string,
  maxBytes?: number,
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
      return fs.readFileSync(fd, "utf-8");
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
    return buffer.subarray(0, total).toString("utf-8");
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

function expectedPackFiles(manifest: PackManifest): Set<string> {
  return new Set([PACK_YAML, manifest.workflow, ...manifest.files]);
}

function expectedPackDirectories(manifest: PackManifest): Set<string> {
  const directories = new Set<string>();
  for (const name of [manifest.workflow, ...manifest.files]) {
    const segments = name.split("/");
    for (let index = 1; index < segments.length; index += 1) {
      directories.add(segments.slice(0, index).join("/"));
    }
  }
  return directories;
}

function computePackFingerprint(
  manifest: PackManifest,
  documents: Record<string, string>,
): string {
  const payload = JSON.stringify({
    schema: 1,
    manifest: serializePackManifest(manifest),
    documents: Object.keys(documents)
      .sort()
      .map((name) => [name, documents[name]]),
  });
  return crypto.createHash("sha256").update(payload).digest("hex");
}

function assertKnownCapabilities(manifest: PackManifest): void {
  const known = new Set(capabilityIds);
  const unknown = manifest.capabilities.filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new Error(
      `Pack declares unknown capability id(s): ${unknown
        .map(sanitizeDiagnostic)
        .join(", ")}. Known audited capabilities: ${capabilityIds.join(", ")}`,
    );
  }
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

function walkStrictPackTree(
  rootDir: string,
  manifest: PackManifest,
  label: string,
): void {
  const expectedFiles = expectedPackFiles(manifest);
  const expectedDirs = expectedPackDirectories(manifest);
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
      throw new Error(`Missing pack file in ${label}: ${expected}`);
    }
  }
}

function readDeclaredPackDocuments(
  rootDir: string,
  manifest: PackManifest,
  label: string,
): Record<string, string> {
  const documents: Record<string, string> = {};
  for (const name of [manifest.workflow, ...manifest.files]) {
    assertNoSymlinkParents(rootDir, name, label);
    const filePath = path.join(rootDir, ...name.split("/"));
    documents[name] = readRegularFileText(filePath, `${label} file '${name}'`);
  }
  return documents;
}

function readSourcePackDirectory(rootDir: string): StrictPackRead {
  assertRealDirectory(rootDir, "pack source");
  const manifestPath = path.join(rootDir, PACK_YAML);
  const manifestText = readRegularFileText(
    manifestPath,
    `pack source ${PACK_YAML}`,
    MAX_MANIFEST_BYTES,
  );
  const manifest = parsePackManifestYaml(
    manifestText,
    `pack source ${PACK_YAML}`,
  );
  assertKnownCapabilities(manifest);
  const documents = readDeclaredPackDocuments(rootDir, manifest, "pack source");
  const fingerprint = computePackFingerprint(manifest, documents);
  return { manifest, documents, fingerprint };
}

function readStrictPackDirectory(
  rootDir: string,
  options: {
    expectedId?: string;
    expectedFingerprint?: string;
    metadataOnly: boolean;
    requireCanonicalManifest: boolean;
    label: string;
  },
): StrictPackRead {
  assertRealDirectory(rootDir, options.label);
  const manifestPath = path.join(rootDir, PACK_YAML);
  const manifestText = readRegularFileText(
    manifestPath,
    `${options.label} ${PACK_YAML}`,
    MAX_MANIFEST_BYTES,
  );
  const manifest = parsePackManifestYaml(
    manifestText,
    `${options.label} ${PACK_YAML}`,
  );
  if (options.expectedId !== undefined && manifest.id !== options.expectedId) {
    throw new Error(
      `Pack id '${sanitizeDiagnostic(manifest.id)}' does not match '${sanitizeDiagnostic(options.expectedId)}' in ${options.label}`,
    );
  }
  assertKnownCapabilities(manifest);
  if (
    options.requireCanonicalManifest &&
    manifestText !== serializePackManifest(manifest)
  ) {
    throw new Error(`Pack manifest has been modified in ${options.label}`);
  }
  if (options.metadataOnly) {
    return { manifest };
  }

  walkStrictPackTree(rootDir, manifest, options.label);
  const documents = readDeclaredPackDocuments(rootDir, manifest, options.label);
  const fingerprint = computePackFingerprint(manifest, documents);
  if (
    options.expectedFingerprint !== undefined &&
    fingerprint !== options.expectedFingerprint
  ) {
    throw new Error(`Pack snapshot fingerprint mismatch in ${options.label}`);
  }
  return { manifest, documents, fingerprint };
}

function cloneManifest(manifest: PackManifest): PackManifest {
  return {
    schema: 1,
    id: manifest.id,
    version: manifest.version,
    description: manifest.description,
    workflow: manifest.workflow,
    capabilities: [...manifest.capabilities],
    files: [...manifest.files],
  };
}

function personalPacksRootPath(): string {
  return path.join(os.homedir(), ".heap", "extensions", "packs");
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

function assertSourceOutsidePersonalRoots(sourceDir: string): void {
  const sourceCanonical = canonicalPotentialPath(sourceDir);
  const packsCanonical = canonicalPotentialPath(personalPacksRootPath());
  if (
    isInsideOrSame(sourceCanonical, packsCanonical) ||
    isInsideOrSame(packsCanonical, sourceCanonical)
  ) {
    throw new Error(
      "Pack source overlaps the personal pack directory; choose a source directory outside it",
    );
  }
}

function locatePersonalRoot(): { root: string; exists: boolean } {
  const home = path.resolve(os.homedir());
  const segments = [".heap", "extensions", "packs"];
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
        `Refusing symlink in personal pack root path: ${current}`,
      );
    }
    if (!stat.isDirectory()) {
      throw new Error(
        `Personal pack root path component is not a directory: ${current}`,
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

function ensurePersonalRoot(): string {
  const home = path.resolve(os.homedir());
  let current = home;
  for (const segment of [".heap", "extensions", "packs"]) {
    current = path.join(current, segment);
    ensureDirectorySafe(current, "personal pack path component");
  }
  return current;
}

function ensureInternalDir(root: string, name: string): string {
  const target = path.join(root, name);
  ensureDirectorySafe(target, "personal pack internal directory");
  return target;
}

function parsePointer(text: string, id: string): PackPointer {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error(
      `Invalid personal pack pointer for '${sanitizeDiagnostic(id)}'`,
    );
  }
  if (!isRecord(parsed)) {
    throw new Error(
      `Invalid personal pack pointer for '${sanitizeDiagnostic(id)}'`,
    );
  }
  const allowed = new Set(["schema", "id", "fingerprint"]);
  for (const key of Object.keys(parsed)) {
    if (!allowed.has(key)) {
      throw new Error(
        `Invalid personal pack pointer for '${sanitizeDiagnostic(id)}': unknown field '${sanitizeDiagnostic(key)}'`,
      );
    }
  }
  if (parsed["schema"] !== 1) {
    throw new Error(
      `Invalid personal pack pointer for '${sanitizeDiagnostic(id)}': schema must be 1`,
    );
  }
  const pointerId = parsed["id"];
  const fingerprint = parsed["fingerprint"];
  if (typeof pointerId !== "string" || pointerId !== id) {
    throw new Error(
      `Invalid personal pack pointer for '${sanitizeDiagnostic(id)}': id mismatch`,
    );
  }
  if (typeof fingerprint !== "string" || !SAFE_FINGERPRINT.test(fingerprint)) {
    throw new Error(
      `Invalid personal pack pointer for '${sanitizeDiagnostic(id)}': invalid fingerprint`,
    );
  }
  return { schema: 1, id: pointerId, fingerprint };
}

function readPointer(idRoot: string, id: string): PackPointer | null {
  const pointerPath = path.join(idRoot, CURRENT_POINTER);
  const stat = lstatOrNull(pointerPath);
  if (!stat) return null;
  const text = readRegularFileText(
    pointerPath,
    `personal pack pointer for '${id}'`,
    MAX_POINTER_BYTES,
  );
  return parsePointer(text, id);
}

function validateIdRootLayout(idRoot: string, id: string): void {
  const names = fs.readdirSync(idRoot).sort();
  for (const name of names) {
    const fullPath = path.join(idRoot, name);
    const stat = lstatOrNull(fullPath);
    if (!stat) continue;
    if (stat.isSymbolicLink()) {
      throw new Error(
        `Refusing symlink personal pack state entry '${sanitizeDiagnostic(name)}' for '${sanitizeDiagnostic(id)}'`,
      );
    }
    if (name === CURRENT_POINTER) {
      if (!stat.isFile() || stat.nlink !== 1) {
        throw new Error(
          `Unsafe personal pack pointer for '${sanitizeDiagnostic(id)}'`,
        );
      }
      continue;
    }
    if (name === VERSIONS_DIR) {
      if (!stat.isDirectory()) {
        throw new Error(
          `Unsafe personal pack versions entry for '${sanitizeDiagnostic(id)}'`,
        );
      }
      continue;
    }
    throw new Error(
      `Unexpected personal pack state entry '${sanitizeDiagnostic(name)}' for '${sanitizeDiagnostic(id)}'`,
    );
  }
}

function validateVersionsLayout(idRoot: string, id: string): string {
  const versionsDir = path.join(idRoot, VERSIONS_DIR);
  const stat = lstatOrNull(versionsDir);
  if (!stat) {
    throw new Error(
      `Personal pack '${sanitizeDiagnostic(id)}' has no versions directory`,
    );
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(
      `Unsafe personal pack versions directory for '${sanitizeDiagnostic(id)}'`,
    );
  }
  for (const name of fs.readdirSync(versionsDir).sort()) {
    const fullPath = path.join(versionsDir, name);
    const entryStat = lstatOrNull(fullPath);
    if (!entryStat) continue;
    if (!SAFE_FINGERPRINT.test(name)) {
      throw new Error(
        `Unexpected personal pack version entry '${sanitizeDiagnostic(name)}' for '${sanitizeDiagnostic(id)}'`,
      );
    }
    if (entryStat.isSymbolicLink() || !entryStat.isDirectory()) {
      throw new Error(
        `Unsafe personal pack version entry '${name}' for '${sanitizeDiagnostic(id)}'`,
      );
    }
  }
  return versionsDir;
}

function readCurrentSnapshot(
  idRoot: string,
  id: string,
  metadataOnly: boolean,
): StrictPackRead {
  if (!metadataOnly) {
    validateIdRootLayout(idRoot, id);
  }
  const pointer = readPointer(idRoot, id);
  if (!pointer) {
    throw new Error(
      `Personal pack '${sanitizeDiagnostic(id)}' has no current pointer`,
    );
  }
  let versionsDir: string;
  if (metadataOnly) {
    versionsDir = path.join(idRoot, VERSIONS_DIR);
    const versionsStat = lstatOrNull(versionsDir);
    if (!versionsStat) {
      throw new Error(
        `Personal pack '${sanitizeDiagnostic(id)}' has no versions directory`,
      );
    }
    if (versionsStat.isSymbolicLink() || !versionsStat.isDirectory()) {
      throw new Error(
        `Unsafe personal pack versions directory for '${sanitizeDiagnostic(id)}'`,
      );
    }
  } else {
    versionsDir = validateVersionsLayout(idRoot, id);
  }
  const snapshotDir = path.join(versionsDir, pointer.fingerprint);
  const snapshotStat = lstatOrNull(snapshotDir);
  if (!snapshotStat) {
    throw new Error(
      `Personal pack '${sanitizeDiagnostic(id)}' pointer references a missing snapshot`,
    );
  }
  if (snapshotStat.isSymbolicLink() || !snapshotStat.isDirectory()) {
    throw new Error(
      `Unsafe personal pack snapshot directory for '${sanitizeDiagnostic(id)}'`,
    );
  }
  return readStrictPackDirectory(snapshotDir, {
    expectedId: id,
    expectedFingerprint: pointer.fingerprint,
    metadataOnly,
    requireCanonicalManifest: true,
    label: `personal pack '${id}' snapshot`,
  });
}

function readCurrentWithRetry(
  idRoot: string,
  id: string,
  metadataOnly: boolean,
): StrictPackRead {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let pointerFingerprint: string | undefined;
    try {
      if (!metadataOnly) {
        validateIdRootLayout(idRoot, id);
      }
      const pointer = readPointer(idRoot, id);
      if (!pointer) {
        throw new Error(
          `Personal pack '${sanitizeDiagnostic(id)}' has no current pointer`,
        );
      }
      pointerFingerprint = pointer.fingerprint;
      return readCurrentSnapshot(idRoot, id, metadataOnly);
    } catch (error) {
      lastError = error;
      let nextFingerprint: string | undefined;
      try {
        nextFingerprint = readPointer(idRoot, id)?.fingerprint;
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

function inspectExistingId(idRoot: string, id: string): ExistingState {
  const stat = lstatOrNull(idRoot);
  if (!stat) {
    return { exists: false, hasPointer: false, versionFingerprints: new Set() };
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(
      `Unsafe personal pack directory for '${sanitizeDiagnostic(id)}'`,
    );
  }
  validateIdRootLayout(idRoot, id);
  const versionsDir = path.join(idRoot, VERSIONS_DIR);
  const versionFingerprints = new Set<string>();
  const manifests = new Map<string, PackManifest>();
  const versionsStat = lstatOrNull(versionsDir);
  if (versionsStat) {
    if (versionsStat.isSymbolicLink() || !versionsStat.isDirectory()) {
      throw new Error(
        `Unsafe personal pack versions directory for '${sanitizeDiagnostic(id)}'`,
      );
    }
    for (const name of fs.readdirSync(versionsDir).sort()) {
      if (!SAFE_FINGERPRINT.test(name)) {
        throw new Error(
          `Unexpected personal pack version entry '${sanitizeDiagnostic(name)}' for '${sanitizeDiagnostic(id)}'`,
        );
      }
      const versionDir = path.join(versionsDir, name);
      const versionStat = lstatOrNull(versionDir);
      if (!versionStat) continue;
      if (versionStat.isSymbolicLink() || !versionStat.isDirectory()) {
        throw new Error(
          `Unsafe personal pack version entry '${name}' for '${sanitizeDiagnostic(id)}'`,
        );
      }
      const result = readStrictPackDirectory(versionDir, {
        expectedId: id,
        expectedFingerprint: name,
        metadataOnly: false,
        requireCanonicalManifest: true,
        label: `personal pack '${id}' snapshot '${name}'`,
      });
      versionFingerprints.add(name);
      manifests.set(name, result.manifest);
    }
  }
  const pointer = readPointer(idRoot, id);
  if (!pointer) {
    return {
      exists: true,
      hasPointer: false,
      versionFingerprints,
    };
  }
  if (!versionFingerprints.has(pointer.fingerprint)) {
    throw new Error(
      `Personal pack '${sanitizeDiagnostic(id)}' pointer references a missing snapshot; refusing to modify corrupted state`,
    );
  }
  const manifest = manifests.get(pointer.fingerprint);
  if (!manifest) {
    throw new Error(
      `Personal pack '${sanitizeDiagnostic(id)}' pointer references an unverified snapshot`,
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

function createStagingDirectory(root: string): string {
  const stagingRoot = ensureInternalDir(root, STAGING_DIR);
  const stagingDir = fs.mkdtempSync(path.join(stagingRoot, "op-"));
  assertRealDirectory(stagingDir, "personal pack staging directory");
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

function ensureRelativeDirs(root: string, relativeDir: string): void {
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
      throw new Error(`Unsafe personal pack staging directory: ${relativeDir}`);
    }
  }
}

function writeNewTextFile(
  root: string,
  relativePath: string,
  content: string,
): void {
  const segments = relativePath.split("/");
  const parentRelative = segments.slice(0, -1).join("/");
  ensureRelativeDirs(root, parentRelative);
  const target = path.join(root, ...segments);
  fs.writeFileSync(target, content, {
    encoding: "utf-8",
    flag: "wx",
    mode: 0o600,
  });
}

function writeSnapshotToStaging(
  stagingDir: string,
  manifest: PackManifest,
  documents: Record<string, string>,
): string {
  const snapshotDir = path.join(stagingDir, "snapshot");
  fs.mkdirSync(snapshotDir, { mode: 0o700 });
  writeNewTextFile(snapshotDir, PACK_YAML, serializePackManifest(manifest));
  for (const name of [manifest.workflow, ...manifest.files]) {
    const content = documents[name];
    if (content === undefined) {
      throw new Error(`Missing pack document for staging: ${name}`);
    }
    writeNewTextFile(snapshotDir, name, content);
  }
  return snapshotDir;
}

function publishPointer(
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
        `Unsafe personal pack pointer for '${sanitizeDiagnostic(id)}'`,
      );
    }
    if ((existing.mode & 0o222) === 0) {
      throw new Error(
        `Cannot replace read-only personal pack pointer for '${sanitizeDiagnostic(id)}'`,
      );
    }
  }
  const pointerContent = `${JSON.stringify(
    { schema: 1, id, fingerprint } satisfies PackPointer,
    null,
    2,
  )}\n`;
  const tempPointer = path.join(
    stagingDir,
    `pointer-${crypto.randomBytes(8).toString("hex")}.json`,
  );
  writeFileAtomic(tempPointer, pointerContent, { requireMissing: true });
  fs.chmodSync(tempPointer, existing ? existing.mode & 0o777 : 0o600);
  assertRealDirectory(idRoot, `personal pack directory for '${id}'`);
  fs.renameSync(tempPointer, pointerPath);
}

function ensureIdRoot(idRoot: string, id: string): void {
  ensureDirectorySafe(idRoot, `personal pack directory for '${id}'`);
}

function ensureVersionsDirectory(idRoot: string, id: string): string {
  const versionsDir = path.join(idRoot, VERSIONS_DIR);
  ensureDirectorySafe(
    versionsDir,
    `personal pack versions directory for '${id}'`,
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

function publishSnapshot(
  root: string,
  idRoot: string,
  id: string,
  manifest: PackManifest,
  documents: Record<string, string>,
  fingerprint: string,
  existing: ExistingState,
): void {
  const stagingDir = createStagingDirectory(root);
  try {
    const stagedSnapshotDir = writeSnapshotToStaging(
      stagingDir,
      manifest,
      documents,
    );
    const staged = readStrictPackDirectory(stagedSnapshotDir, {
      expectedId: id,
      expectedFingerprint: fingerprint,
      metadataOnly: false,
      requireCanonicalManifest: true,
      label: `staged personal pack '${id}'`,
    });
    if (!staged.documents) {
      throw new Error(`Failed to verify staged personal pack '${id}'`);
    }

    ensureIdRoot(idRoot, id);
    const versionsDir = ensureVersionsDirectory(idRoot, id);
    const targetDir = path.join(versionsDir, fingerprint);
    const targetStat = lstatOrNull(targetDir);
    if (targetStat) {
      if (targetStat.isSymbolicLink() || !targetStat.isDirectory()) {
        throw new Error(
          `Unsafe personal pack snapshot for '${sanitizeDiagnostic(id)}'`,
        );
      }
      // A matching snapshot may exist after an interrupted publication.
      if (!existing.versionFingerprints.has(fingerprint)) {
        throw new Error(
          `Unexpected personal pack snapshot '${fingerprint}' for '${sanitizeDiagnostic(id)}'`,
        );
      }
    } else {
      fs.renameSync(stagedSnapshotDir, targetDir);
    }

    publishPointer(idRoot, id, fingerprint, stagingDir);
    cleanupOldVersions(versionsDir, fingerprint, existing.versionFingerprints);
  } finally {
    removeStagingDirectory(stagingDir, root);
  }
}

export function registerPack(
  sourceDir: string,
  replace: boolean,
): PackManifest {
  return withSanitizedErrors(() => {
    if (!path.isAbsolute(sourceDir)) {
      throw new Error("Pack source must be an absolute path");
    }
    const resolvedSource = path.resolve(sourceDir);
    assertSourceOutsidePersonalRoots(resolvedSource);
    const source = readSourcePackDirectory(resolvedSource);
    if (!source.documents || !source.fingerprint) {
      throw new Error("Failed to read pack source content");
    }
    assertKnownCapabilities(source.manifest);
    const manifest = source.manifest;
    const id = assertSafePackId(manifest.id);
    const fingerprint = source.fingerprint;
    const root = ensurePersonalRoot();
    const lock = acquirePersonalPackLock(root, id);
    try {
      const idRoot = path.join(root, id);
      const existing = inspectExistingId(idRoot, id);
      if (existing.exists && existing.hasPointer) {
        if (!existing.manifest || !existing.currentFingerprint) {
          throw new Error(
            `Personal pack '${id}' is in an inconsistent state; refusing to modify`,
          );
        }
        if (existing.currentFingerprint === fingerprint) {
          return cloneManifest(existing.manifest);
        }
        if (existing.manifest.version === manifest.version) {
          throw new Error(
            `Personal pack '${id}' already has version '${manifest.version}' with different content; refusing same-version replacement`,
          );
        }
        if (!replace) {
          throw new Error(
            `Personal pack '${id}' is already registered at version '${existing.manifest.version}'; use --replace to switch to version '${manifest.version}'`,
          );
        }
      }
      publishSnapshot(
        root,
        idRoot,
        id,
        manifest,
        source.documents,
        fingerprint,
        existing,
      );
      return cloneManifest(manifest);
    } finally {
      lock.release();
    }
  });
}

export function unregisterPack(id: string): void {
  withSanitizedErrors(() => {
    const safeId = assertSafePackId(id);
    const rootInfo = locatePersonalRoot();
    if (!rootInfo.exists) {
      throw new Error(`Personal pack '${safeId}' is not registered`);
    }
    const idRoot = path.join(rootInfo.root, safeId);
    if (!lstatOrNull(idRoot)) {
      throw new Error(`Personal pack '${safeId}' is not registered`);
    }
    const lock = acquirePersonalPackLock(rootInfo.root, safeId);
    try {
      const existing = inspectExistingId(idRoot, safeId);
      if (!existing.exists) {
        throw new Error(`Personal pack '${safeId}' is not registered`);
      }
      if (!existing.hasPointer) {
        throw new Error(
          `Personal pack '${safeId}' is corrupted (missing current pointer); refusing to unregister`,
        );
      }
      const stagingRoot = ensureInternalDir(rootInfo.root, STAGING_DIR);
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
  });
}

export function personalPacks(): {
  packs: PackManifest[];
  warnings: string[];
} {
  return withSanitizedErrors(() => {
    const warnings: string[] = [];
    let rootInfo: { root: string; exists: boolean };
    try {
      rootInfo = locatePersonalRoot();
    } catch (error) {
      return {
        packs: [],
        warnings: [
          `Unsafe personal pack root: ${sanitizeDiagnostic(errorMessage(error))}`,
        ],
      };
    }
    if (!rootInfo.exists) {
      return { packs: [], warnings: [] };
    }
    let entries: string[];
    try {
      entries = fs.readdirSync(rootInfo.root).sort();
    } catch (error) {
      return {
        packs: [],
        warnings: [
          `Cannot read personal pack root: ${sanitizeDiagnostic(errorMessage(error))}`,
        ],
      };
    }
    const packs: PackManifest[] = [];
    for (const name of entries) {
      if (name === PERSONAL_LOCKS_DIR || name === STAGING_DIR) continue;
      if (!isSafePackId(name)) {
        warnings.push(
          `Ignoring invalid personal pack entry '${sanitizeDiagnostic(name)}'`,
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
        const result = readCurrentWithRetry(idDir, name, true);
        packs.push(cloneManifest(result.manifest));
      } catch (error) {
        warnings.push(
          `Personal pack '${sanitizeDiagnostic(name)}' at ${sanitizeDiagnostic(idDir)}: ${sanitizeDiagnostic(errorMessage(error))}`,
        );
      }
    }
    return { packs, warnings };
  });
}

export function readPersonalPack(id: string): PackContent {
  return withSanitizedErrors(() => {
    const safeId = assertSafePackId(id);
    const rootInfo = locatePersonalRoot();
    if (!rootInfo.exists) {
      throw new Error(`Personal pack '${safeId}' is not registered`);
    }
    const idRoot = path.join(rootInfo.root, safeId);
    const stat = lstatOrNull(idRoot);
    if (!stat) {
      throw new Error(`Personal pack '${safeId}' is not registered`);
    }
    if (stat.isSymbolicLink()) {
      throw new Error(
        `Refusing symlink personal pack directory for '${safeId}'`,
      );
    }
    if (!stat.isDirectory()) {
      throw new Error(`Personal pack path for '${safeId}' is not a directory`);
    }
    const result = readCurrentWithRetry(idRoot, safeId, false);
    if (!result.documents) {
      throw new Error(`Failed to read personal pack documents for '${safeId}'`);
    }
    return {
      manifest: cloneManifest(result.manifest),
      documents: { ...result.documents },
    };
  });
}

export function personalPackDir(id: string): string {
  return withSanitizedErrors(() => {
    const safeId = assertSafePackId(id);
    return path.join(personalPacksRootPath(), safeId);
  });
}
