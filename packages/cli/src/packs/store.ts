import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { writeFileAtomic } from "../utils/atomic-write.js";

export interface PackManifest {
  schema: 1;
  id: string;
  version: string;
  description: string;
  workflow: string;
  capabilities: string[];
  files: string[];
}

export interface PackContent {
  manifest: PackManifest;
  documents: Record<string, string>;
}

const PACK_YAML = "pack.yaml";
const DEFAULT_WORKFLOW = "workflow.md";
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// eslint-disable-next-line no-control-regex -- intentional terminal control-char validation
const CONTROL_CHARS = /[\u0000-\u001f\u007f\u0080-\u009f]/;
const RESERVED_SEGMENTS = new Set([".git", ".heap"]);

function sanitizeControlChars(value: string): string {
  // eslint-disable-next-line no-control-regex -- intentional terminal control-char sanitization
  return value.replace(/[\u0000-\u001f\u007f\u0080-\u009f]/g, "?");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertNoControlChars(value: string, field: string): string {
  if (CONTROL_CHARS.test(value)) {
    throw new Error(`Invalid ${field}: control characters are not allowed`);
  }
  return value;
}

function assertSafeId(id: string): string {
  if (!SAFE_ID.test(id) || id === "." || id === ".." || id.includes("..")) {
    throw new Error(`Invalid pack id: ${sanitizeControlChars(id)}`);
  }
  assertNoControlChars(id, "id");
  if (RESERVED_SEGMENTS.has(id.toLowerCase())) {
    throw new Error(
      `Invalid pack id: reserved name '${sanitizeControlChars(id)}'`,
    );
  }
  return id;
}

export function assertSafePackId(id: string): string {
  return assertSafeId(id);
}

export function isSafePackId(id: string): boolean {
  try {
    assertSafeId(id);
    return true;
  } catch {
    return false;
  }
}

function assertSafeRelativeMarkdownPath(value: string, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Invalid ${field}: expected non-empty string`);
  }
  assertNoControlChars(value, field);
  if (value.includes("\0") || value.includes("\\")) {
    throw new Error(`Invalid ${field}: unsafe path`);
  }
  if (
    path.isAbsolute(value) ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value)
  ) {
    throw new Error(`Invalid ${field}: absolute path is not allowed`);
  }
  const normalized = path.posix.normalize(value);
  if (
    normalized !== value ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.includes("/../")
  ) {
    throw new Error(`Invalid ${field}: path traversal is not allowed`);
  }
  const segments = normalized.split("/");
  if (
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    )
  ) {
    throw new Error(`Invalid ${field}: invalid path segment`);
  }
  if (
    segments.some(
      (segment) =>
        segment.startsWith(".") || RESERVED_SEGMENTS.has(segment.toLowerCase()),
    )
  ) {
    throw new Error(`Invalid ${field}: reserved or hidden path segment`);
  }
  if (!normalized.toLowerCase().endsWith(".md")) {
    throw new Error(`Invalid ${field}: only markdown files are allowed`);
  }
  return normalized;
}

function assertString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Invalid ${field}: expected non-empty string`);
  }
  assertNoControlChars(value, field);
  return value;
}

function assertStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`Invalid ${field}: expected string array`);
  }
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.length === 0) {
      throw new Error(`Invalid ${field}: expected non-empty strings`);
    }
    assertNoControlChars(item, field);
    out.push(item);
  }
  return out;
}

function assertNoSymlinkExisting(targetPath: string, label: string): fs.Stats {
  const stat = fs.lstatSync(targetPath, { throwIfNoEntry: false });
  if (!stat) {
    throw new Error(`Missing ${label}: ${targetPath}`);
  }
  if (stat.isSymbolicLink()) {
    throw new Error(`Refusing symlink ${label}: ${targetPath}`);
  }
  return stat;
}

function ensureContained(root: string, candidate: string): string {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, candidate);
  const relative = path.relative(resolvedRoot, resolved);
  if (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    // empty relative means same as root; caller should not ask for root itself as a file target
    if (resolved === resolvedRoot) {
      throw new Error("Path resolves to root");
    }
    throw new Error(`Path escapes root: ${candidate}`);
  }
  return resolved;
}

function parseManifest(raw: unknown): PackManifest {
  if (!isRecord(raw)) {
    throw new Error("Invalid pack manifest: expected mapping");
  }
  const allowed = new Set([
    "schema",
    "id",
    "version",
    "description",
    "workflow",
    "capabilities",
    "files",
  ]);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) {
      throw new Error(
        `Invalid pack manifest: unknown field '${sanitizeControlChars(key)}'`,
      );
    }
  }
  if (raw.schema !== 1) {
    throw new Error("Invalid pack manifest: schema must be 1");
  }
  const id = assertSafeId(assertString(raw.id, "id"));
  const version = assertString(raw.version, "version");
  const description = assertString(raw.description, "description");
  const workflow =
    raw.workflow === undefined
      ? DEFAULT_WORKFLOW
      : assertSafeRelativeMarkdownPath(
          assertString(raw.workflow, "workflow"),
          "workflow",
        );
  const capabilities =
    raw.capabilities === undefined
      ? []
      : assertStringArray(raw.capabilities, "capabilities");
  const filesRaw =
    raw.files === undefined ? [] : assertStringArray(raw.files, "files");
  const files = filesRaw.map((file) =>
    assertSafeRelativeMarkdownPath(file, "files"),
  );
  // workflow must not also appear as an extra file entry
  const seen = new Set<string>();
  for (const file of [workflow, ...files]) {
    if (seen.has(file)) {
      throw new Error(
        `Invalid pack manifest: duplicate file '${sanitizeControlChars(file)}'`,
      );
    }
    seen.add(file);
  }
  return {
    schema: 1,
    id,
    version,
    description,
    workflow,
    capabilities: [...capabilities],
    files: [...files],
  };
}

export function parsePackManifestYaml(
  text: string,
  label = "pack manifest",
): PackManifest {
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Invalid YAML in ${sanitizeControlChars(label)}: ${sanitizeControlChars(message)}`,
    );
  }
  return parseManifest(parsed);
}

export function serializePackManifest(manifest: PackManifest): string {
  return manifestToYaml(manifest);
}

function readManifestFile(manifestPath: string): PackManifest {
  const stat = assertNoSymlinkExisting(manifestPath, "pack manifest");
  if (!stat.isFile()) {
    throw new Error(
      `Pack manifest is not a file: ${sanitizeControlChars(manifestPath)}`,
    );
  }
  const text = fs.readFileSync(manifestPath, "utf-8");
  return parsePackManifestYaml(text, manifestPath);
}

function readPackDocuments(
  sourceDir: string,
  manifest: PackManifest,
): Record<string, string> {
  const documents: Record<string, string> = {};
  const names = [manifest.workflow, ...manifest.files];
  for (const name of names) {
    const fullPath = ensureContained(sourceDir, name);
    // disallow symlinked parent dirs inside pack root by checking each segment
    assertNoSymlinkParents(sourceDir, name);
    const stat = assertNoSymlinkExisting(fullPath, `pack file '${name}'`);
    if (!stat.isFile()) {
      throw new Error(`Pack file is not a regular file: ${name}`);
    }
    documents[name] = fs.readFileSync(fullPath, "utf-8");
  }
  return documents;
}

function assertNoSymlinkParents(
  root: string,
  relativePath: string,
  options: { allowMissing?: boolean } = {},
): void {
  const parts = relativePath.split("/");
  let current = path.resolve(root);
  for (let i = 0; i < parts.length - 1; i += 1) {
    current = path.join(current, parts[i]);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!stat) {
      if (options.allowMissing) {
        return;
      }
      throw new Error(
        `Missing pack directory: ${parts.slice(0, i + 1).join("/")}`,
      );
    }
    if (stat.isSymbolicLink()) {
      throw new Error(
        `Refusing symlink directory in pack: ${parts.slice(0, i + 1).join("/")}`,
      );
    }
    if (!stat.isDirectory()) {
      throw new Error(
        `Pack path component is not a directory: ${parts.slice(0, i + 1).join("/")}`,
      );
    }
  }
}

function listPackDirs(dir: string): string[] {
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) return [];
  if (stat.isSymbolicLink()) {
    throw new Error(`Refusing symlink pack catalog: ${dir}`);
  }
  if (!stat.isDirectory()) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => {
      if (entry.isSymbolicLink()) return false;
      return entry.isDirectory();
    })
    .map((entry) => entry.name)
    .sort();
}

function catalogCandidates(): string[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.join(here, "catalog")];
  // Dev/test only: allow reading repo marketplace source when running from src/packs.
  const isSourceLayout =
    path.basename(here) === "packs" &&
    path.basename(path.dirname(here)) === "src";
  if (isSourceLayout) {
    const marketplace = path.resolve(here, "../../../../marketplace/packs");
    // Only accept the expected repo-layout source path (packages/cli/src/packs -> repo/marketplace/packs).
    const repoRoot = path.resolve(here, "../../../..");
    const expected = path.join(repoRoot, "marketplace", "packs");
    if (marketplace === expected) {
      candidates.push(marketplace);
    }
  }
  return candidates;
}

function resolveCatalogDir(): string | undefined {
  for (const candidate of catalogCandidates()) {
    const stat = fs.lstatSync(candidate, { throwIfNoEntry: false });
    if (stat && !stat.isSymbolicLink() && stat.isDirectory()) {
      return candidate;
    }
  }
  return undefined;
}

function assertSafeSourceDir(source: string): string {
  const resolved = path.resolve(source);
  const stat = assertNoSymlinkExisting(resolved, "pack source");
  if (!stat.isDirectory()) {
    throw new Error(`Pack source is not a directory: ${source}`);
  }
  return resolved;
}

function manifestToYaml(manifest: PackManifest): string {
  return stringifyYaml({
    schema: manifest.schema,
    id: manifest.id,
    version: manifest.version,
    description: manifest.description,
    workflow: manifest.workflow,
    capabilities: [...manifest.capabilities],
    files: [...manifest.files],
  });
}

function validatePackContent(pack: PackContent): PackManifest {
  const manifest = parseManifest(pack.manifest as unknown);
  // ensure documents match manifest file set exactly
  const expected = new Set([manifest.workflow, ...manifest.files]);
  const actual = Object.keys(pack.documents);
  for (const name of actual) {
    const safe = assertSafeRelativeMarkdownPath(name, "documents key");
    if (!expected.has(safe)) {
      throw new Error(`Unexpected pack document: ${name}`);
    }
    if (typeof pack.documents[name] !== "string") {
      throw new Error(
        `Invalid pack document content for '${name}': expected string`,
      );
    }
  }
  for (const name of expected) {
    if (typeof pack.documents[name] !== "string") {
      throw new Error(`Missing pack document content for '${name}'`);
    }
  }
  return manifest;
}

export function readPack(source: string): PackContent {
  const sourceDir = assertSafeSourceDir(source);
  const manifest = readManifestFile(path.join(sourceDir, PACK_YAML));
  const documents = readPackDocuments(sourceDir, manifest);
  return { manifest, documents };
}

export function officialPacks(): PackManifest[] {
  const catalogDir = resolveCatalogDir();
  if (!catalogDir) return [];
  const manifests: PackManifest[] = [];
  for (const name of listPackDirs(catalogDir)) {
    // skip hidden/non-id-like dirs defensively
    if (!SAFE_ID.test(name) || name === "." || name === "..") continue;
    const packDir = path.join(catalogDir, name);
    const manifestPath = path.join(packDir, PACK_YAML);
    const stat = fs.lstatSync(manifestPath, { throwIfNoEntry: false });
    if (!stat || stat.isSymbolicLink() || !stat.isFile()) continue;
    const manifest = readManifestFile(manifestPath);
    if (manifest.id !== name) {
      throw new Error(
        `Pack id '${manifest.id}' does not match directory '${name}'`,
      );
    }
    manifests.push(manifest);
  }
  return manifests;
}

function assertSafeRootDir(root: string): string {
  const resolvedRoot = path.resolve(root);
  const rootStat = fs.lstatSync(resolvedRoot, { throwIfNoEntry: false });
  if (!rootStat) {
    throw new Error(`Knowledge root does not exist: ${root}`);
  }
  if (rootStat.isSymbolicLink())
    throw new Error(`Refusing symlink root: ${resolvedRoot}`);
  if (!rootStat.isDirectory())
    throw new Error(`Knowledge root is not a directory: ${resolvedRoot}`);
  return resolvedRoot;
}

function ensureSafeDirectory(targetDir: string, root: string): void {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(targetDir);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (
    rel === "" ||
    rel === ".." ||
    rel.startsWith(`..${path.sep}`) ||
    path.isAbsolute(rel)
  ) {
    if (resolvedTarget === resolvedRoot) return;
    throw new Error(`Pack target escapes root: ${targetDir}`);
  }
  const parts = rel.split(path.sep).filter((p) => p.length > 0);
  let current = resolvedRoot;
  for (const part of parts) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!stat) {
      fs.mkdirSync(current);
      const created = fs.lstatSync(current);
      if (created.isSymbolicLink() || !created.isDirectory()) {
        throw new Error(`Failed to create safe directory: ${current}`);
      }
      continue;
    }
    if (stat.isSymbolicLink()) {
      throw new Error(`Refusing symlink directory: ${current}`);
    }
    if (!stat.isDirectory()) {
      throw new Error(`Pack path component is not a directory: ${current}`);
    }
  }
}

interface PlannedWrite {
  path: string;
  content: string;
  label: string;
}

function planWrites(
  packDir: string,
  manifest: PackManifest,
  documents: Record<string, string>,
): PlannedWrite[] {
  const writes: PlannedWrite[] = [];
  const names = [manifest.workflow, ...manifest.files];
  for (const name of names) {
    const targetPath = ensureContained(packDir, name);
    writes.push({ path: targetPath, content: documents[name], label: name });
  }
  // Publish manifest last so an incomplete install is not claimed as complete.
  writes.push({
    path: path.join(packDir, PACK_YAML),
    content: manifestToYaml(manifest),
    label: PACK_YAML,
  });
  return writes;
}

function assertNoUserModification(write: PlannedWrite): void {
  const stat = fs.lstatSync(write.path, { throwIfNoEntry: false });
  if (!stat) return;
  if (stat.isSymbolicLink()) {
    throw new Error(`Refusing to overwrite symlink: ${write.label}`);
  }
  if (!stat.isFile()) {
    throw new Error(`Refusing to overwrite non-file: ${write.label}`);
  }
  const existing = fs.readFileSync(write.path, "utf-8");
  if (existing !== write.content) {
    throw new Error(
      `Refusing to overwrite user-modified pack file: ${write.label}`,
    );
  }
}

function writePlanned(write: PlannedWrite): void {
  const stat = fs.lstatSync(write.path, { throwIfNoEntry: false });
  if (stat) {
    if (stat.isSymbolicLink()) {
      throw new Error(`Refusing to overwrite symlink: ${write.label}`);
    }
    if (!stat.isFile()) {
      throw new Error(`Refusing to overwrite non-file: ${write.label}`);
    }
    const existing = fs.readFileSync(write.path, "utf-8");
    if (existing === write.content) {
      return; // idempotent
    }
    throw new Error(
      `Refusing to overwrite user-modified pack file: ${write.label}`,
    );
  }
  // New file - write atomically. writeFileAtomic supports creating new files.
  writeFileAtomic(write.path, write.content);
}

function assertSafeExistingPath(targetPath: string, label: string): void {
  const stat = fs.lstatSync(targetPath, { throwIfNoEntry: false });
  if (!stat) return;
  if (stat.isSymbolicLink()) {
    throw new Error(`Refusing symlink ${label}: ${targetPath}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`Unsafe ${label}: not a directory: ${targetPath}`);
  }
}

export function savePack(knowledgeRoot: string, pack: PackContent): void {
  const manifest = validatePackContent(pack);
  const root = assertSafeRootDir(knowledgeRoot);
  const packsRoot = path.join(root, "packs");
  const packDir = path.join(packsRoot, manifest.id);

  if (!path.isAbsolute(root)) {
    throw new Error("knowledgeRoot must be an absolute path");
  }

  // Validate target layout without creating partial state.
  assertSafeExistingPath(packsRoot, "packs root");
  assertSafeExistingPath(packDir, "pack directory");

  const writes = planWrites(packDir, manifest, pack.documents);

  // Preflight: reject symlinked existing parents and conflicting files before any writes.
  for (const write of writes) {
    const rel = path.relative(packDir, write.path);
    if (rel.includes(path.sep)) {
      assertNoSymlinkParents(packDir, rel.split(path.sep).join("/"), {
        allowMissing: true,
      });
    }
    assertNoUserModification(write);
  }

  // Create directories only after validation/preflight.
  ensureSafeDirectory(packsRoot, root);
  ensureSafeDirectory(packDir, packsRoot);

  for (const write of writes) {
    const rel = path.relative(packDir, write.path);
    if (rel.includes(path.sep)) {
      const parent = path.dirname(write.path);
      ensureSafeDirectory(parent, packDir);
    }
    writePlanned(write);
  }
}

export function installedPacks(knowledgeRoot: string): PackManifest[] {
  const root = path.resolve(knowledgeRoot);
  const packsRoot = path.join(root, "packs");
  const stat = fs.lstatSync(packsRoot, { throwIfNoEntry: false });
  if (!stat) return [];
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(`Unsafe packs root: ${packsRoot}`);
  }
  const manifests: PackManifest[] = [];
  for (const name of listPackDirs(packsRoot)) {
    if (!SAFE_ID.test(name) || name === "." || name === "..") continue;
    const manifestPath = path.join(packsRoot, name, PACK_YAML);
    const mstat = fs.lstatSync(manifestPath, { throwIfNoEntry: false });
    if (!mstat) continue;
    if (mstat.isSymbolicLink() || !mstat.isFile()) {
      throw new Error(`Unsafe installed pack manifest: ${manifestPath}`);
    }
    const manifest = readManifestFile(manifestPath);
    if (manifest.id !== name) {
      throw new Error(
        `Installed pack id '${manifest.id}' does not match directory '${name}'`,
      );
    }
    manifests.push(manifest);
  }
  return manifests;
}
