import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  fdatasyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export interface CapabilityDescriptor {
  id: string;
  version: string;
  source: string;
  target: string;
}

export interface ProbeResult {
  ready: boolean;
  detail: string;
}

export interface CapabilityAdapter extends CapabilityDescriptor {
  probe(): Promise<ProbeResult>;
  install(): Promise<void>;
}

const HEX_SHA256 = /^[a-f0-9]{64}$/;

function assertAbsolutePath(p: string, label: string): string {
  if (!path.isAbsolute(p)) {
    throw new Error(`${label} must be an absolute path: ${p}`);
  }
  return p;
}

export function getCacheRoot(): string {
  const override = process.env.HEAP_PACK_CACHE_DIR?.trim();
  if (override) {
    assertAbsolutePath(override, "HEAP_PACK_CACHE_DIR");
    return path.resolve(override);
  }
  return path.join(homedir(), ".cache", "heap", "packs");
}

export function capabilityDir(id: string, version: string): string {
  const root = getCacheRoot();
  const dir = path.join(root, id, version);
  if (!isPathInside(root, dir)) {
    throw new Error(`Capability dir escapes cache root: ${id}`);
  }
  return dir;
}

export function markerPath(id: string, version: string): string {
  return path.join(capabilityDir(id, version), ".heap-capability.json");
}

export function readMarker(
  id: string,
  version: string,
): Record<string, unknown> | null {
  const file = markerPath(id, version);
  if (!pathExists(file)) return null;
  try {
    const st = lstatSync(file);
    if (st.isSymbolicLink() || !st.isFile()) return null;
    const data = JSON.parse(readFileSync(file, "utf-8")) as unknown;
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    return data as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function writeMarker(
  id: string,
  version: string,
  payload: Record<string, unknown>,
): void {
  const dir = capabilityDir(id, version);
  mkdirSync(dir, { recursive: true });
  const file = markerPath(id, version);
  atomicWriteFile(
    file,
    JSON.stringify({ id, version, ...payload }, null, 2) + "\n",
  );
}

export function atomicWriteFile(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  ensureSafeDir(dir);
  if (lstatExists(filePath)) {
    const st = lstatSync(filePath);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to overwrite symlink: ${filePath}`);
    }
  }
  const tmp = path.join(
    dir,
    `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeFileSync(fd, content, "utf-8");
    fdatasyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, filePath);
}

export function sha256File(filePath: string): string {
  const hash = createHash("sha256");
  hash.update(readFileSync(filePath));
  return hash.digest("hex");
}

export function sha256Buffer(buf: Uint8Array): string {
  const hash = createHash("sha256");
  hash.update(buf);
  return hash.digest("hex");
}

export function assertSha256(
  actual: string,
  expected: string,
  label: string,
): void {
  if (!HEX_SHA256.test(expected)) {
    throw new Error(`Invalid expected SHA256 for ${label}`);
  }
  if (actual !== expected) {
    throw new Error(
      `SHA256 mismatch for ${label}: expected ${expected}, got ${actual}`,
    );
  }
}

export async function downloadToFile(
  url: string,
  destPath: string,
  expectedSha256: string,
  label: string,
): Promise<void> {
  const dir = path.dirname(destPath);
  mkdirSync(dir, { recursive: true });
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(120_000),
    headers: { "user-agent": "heap-pack-loader" },
  });
  if (!res.ok) {
    throw new Error(
      `Download failed for ${label}: ${res.status} ${res.statusText} (${url})`,
    );
  }
  const body = new Uint8Array(await res.arrayBuffer());
  assertSha256(sha256Buffer(body), expectedSha256, label);
  const tmp = `${destPath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, body);
  renameSync(tmp, destPath);
}

export interface TarEntry {
  path: string;
  type: string;
}

export interface TarVerboseEntry {
  path: string;
  type: string;
  linkTarget?: string;
  raw: string;
}

function parseTarVerboseLine(line: string): TarVerboseEntry | null {
  const raw = line.trimEnd();
  if (!raw.trim()) return null;
  const type = raw[0] ?? "";
  // GNU tar -tvzf: "lrwxrwxrwx user/group 0 date time path -> target"
  // BSD tar similar. Split on whitespace with a max; path is field 5+.
  const m = raw.match(/^\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+(.*)$/);
  const namePart = (m?.[1] ?? "").trim();
  if (!namePart) {
    return { path: raw.trim(), type, raw };
  }
  if (type === "l" || type === "h") {
    const arrow = namePart.lastIndexOf(" -> ");
    if (arrow > 0) {
      return {
        path: namePart.slice(0, arrow),
        type,
        linkTarget: namePart.slice(arrow + 4),
        raw,
      };
    }
  }
  return { path: namePart, type, raw };
}

export function listTarVerboseEntries(archivePath: string): TarVerboseEntry[] {
  const r = spawnSync("tar", ["-tvzf", archivePath], {
    encoding: "utf-8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (r.error) throw new Error(`tar not available: ${r.error.message}`);
  if (r.status !== 0) {
    throw new Error(`tar -tvzf failed: ${(r.stderr || "").trim()}`);
  }
  const entries = (r.stdout || "")
    .split("\n")
    .map(parseTarVerboseLine)
    .filter((e): e is TarVerboseEntry => e !== null);
  if (entries.length === 0) {
    throw new Error(`tar -tvzf returned no entries for ${archivePath}`);
  }
  return entries;
}

function isSafeTarPath(p: string): boolean {
  if (!p || p.startsWith("/") || p.startsWith("\\")) return false;
  if (/^[A-Za-z]:[\\/]/.test(p)) return false;
  const parts = p.split(/[\\/]+/);
  for (const part of parts) {
    if (part === ".." || part === ".") return false;
    if (part === "") continue; // trailing slash from dirs
    if (part.includes("\0")) return false;
  }
  // must contain at least one real segment
  return parts.some((part) => part !== "");
}

export interface ExtractTarGzOptions {
  /**
   * Exact tar entry paths (as listed by tar) that are allowed to be symlinks
   * but must NOT be extracted. Used only for pinned, reviewed exceptions.
   */
  excludeSymlinkPaths?: readonly string[];
}

export function extractTarGz(
  archivePath: string,
  destDir: string,
  label: string,
  options: ExtractTarGzOptions = {},
): void {
  ensureSafeDir(destDir);
  const entries = listTarVerboseEntries(archivePath);
  const exclude = new Set(options.excludeSymlinkPaths ?? []);

  for (const e of entries) {
    if (!isSafeTarPath(e.path)) {
      throw new Error(`Unsafe path in ${label}: ${e.path}`);
    }
    const allowedTypes = new Set(["-", "d", "r", "x"]);
    if (allowedTypes.has(e.type)) continue;
    if (e.type === "l" && exclude.has(e.path)) {
      // Explicitly allowed pinned symlink: validated but excluded from extraction.
      continue;
    }
    throw new Error(`Unsafe entry type in ${label}: ${e.raw.slice(0, 200)}`);
  }

  const args = [
    "-xzf",
    archivePath,
    "-C",
    destDir,
    "--no-same-owner",
    "--no-same-permissions",
  ];
  for (const p of exclude) {
    // tar --exclude matches archive member names.
    args.push(`--exclude=${p}`);
  }

  const r = spawnSync("tar", args, {
    encoding: "utf-8",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (r.error)
    throw new Error(`tar extract failed for ${label}: ${r.error.message}`);
  if (r.status !== 0) {
    throw new Error(
      `tar extract failed for ${label}: ${(r.stderr || "").trim()}`,
    );
  }
}

export function findExtractedRoot(destDir: string): string {
  const entries = readdirSync(destDir, { withFileTypes: true }).filter(
    (e) => e.name !== ".heap-capability.json" && !e.name.startsWith(".tmp-"),
  );
  if (entries.length === 1 && entries[0].isDirectory()) {
    return path.join(destDir, entries[0].name);
  }
  return destDir;
}

export function ensureSafeDir(dir: string): void {
  const abs = assertAbsolutePath(path.resolve(dir), "directory");
  if (existsSync(abs)) {
    const st = lstatSync(abs);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing symlinked directory: ${abs}`);
    }
    if (!st.isDirectory()) {
      throw new Error(`Expected directory: ${abs}`);
    }
    return;
  }
  mkdirSync(abs, { recursive: true });
  const st = lstatSync(abs);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`Unsafe directory after create: ${abs}`);
  }
}

export function ensureDir(dir: string): void {
  ensureSafeDir(dir);
}

export function pathExists(filePath: string): boolean {
  return existsSync(filePath);
}

export function isExecutable(filePath: string): boolean {
  try {
    const st = statSync(filePath);
    if (!st.isFile()) return false;
    // On POSIX, check execute bit; on Windows just existence.
    if (process.platform === "win32") return true;
    return (st.mode & 0o111) !== 0;
  } catch {
    return false;
  }
}

export function runChecked(
  cmd: string,
  args: string[],
  opts: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    label: string;
    timeout?: number;
  },
): { stdout: string; stderr: string } {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    env: opts.env,
    encoding: "utf-8",
    timeout: opts.timeout ?? 300_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.error) {
    throw new Error(`${opts.label} failed to start: ${r.error.message}`);
  }
  if (r.status !== 0) {
    const err = (r.stderr || r.stdout || "").trim().slice(0, 2000);
    throw new Error(`${opts.label} failed (exit ${r.status}): ${err}`);
  }
  return { stdout: r.stdout || "", stderr: r.stderr || "" };
}

export function isPathInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

interface OwnerReceipt {
  heapOwned: true;
  id: string;
  version: string;
}

function ownerReceiptPath(dir: string): string {
  return `${dir}.heap-owner.json`;
}

function readOwnerReceipt(dir: string): OwnerReceipt | null {
  const file = ownerReceiptPath(dir);
  if (!pathExists(file)) return null;
  try {
    const st = lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink()) return null;
    const data = JSON.parse(readFileSync(file, "utf-8")) as unknown;
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const rec = data as Record<string, unknown>;
    if (rec["heapOwned"] !== true) return null;
    if (typeof rec["id"] !== "string" || typeof rec["version"] !== "string")
      return null;
    return { heapOwned: true, id: rec["id"], version: rec["version"] };
  } catch {
    return null;
  }
}

export function writeOwnerReceipt(
  dir: string,
  id: string,
  version: string,
): void {
  const receipt: OwnerReceipt = { heapOwned: true, id, version };
  atomicWriteFile(
    ownerReceiptPath(dir),
    JSON.stringify(receipt, null, 2) + "\n",
  );
}

export function hasValidInstalledMarker(id: string, version: string): boolean {
  const marker = readMarker(id, version);
  return marker?.["id"] === id && marker?.["version"] === version;
}

function dirIsEmpty(dir: string): boolean {
  const entries = readdirSync(dir);
  return entries.length === 0;
}

function lstatExists(p: string): boolean {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

export interface OwnedStagingOptions {
  id: string;
  version: string;
  expectedParent: string;
  /** Accept existing correct installed marker as ownership proof for replacement. */
  hasTrustedMarker: boolean;
}

export function makeOwnedStagingDir(
  expectedParent: string,
  name: string,
): string {
  const parent = path.resolve(expectedParent);
  ensureSafeDir(parent);
  const staging = path.join(
    parent,
    `.heap-staging-${name}-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );
  mkdirSync(staging, { recursive: false, mode: 0o700 });
  const st = lstatSync(staging);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`Unsafe staging dir: ${staging}`);
  }
  return staging;
}

export function installOwnedStagingDir(
  staging: string,
  dest: string,
  opts: OwnedStagingOptions,
): void {
  const absDest = path.resolve(dest);
  const absParent = path.resolve(opts.expectedParent);
  const absStaging = path.resolve(staging);
  if (!isPathInside(absParent, absDest) || absDest === absParent) {
    throw new Error(`Refusing target outside expected parent: ${absDest}`);
  }
  if (!isPathInside(absParent, absStaging) || absStaging === absParent) {
    throw new Error(`Refusing staging outside expected parent: ${absStaging}`);
  }

  const placeStaged = (): void => {
    // Ownership receipt is created only when target is absent.
    if (lstatExists(absDest)) {
      throw new Error(`Refusing to overwrite existing target: ${absDest}`);
    }
    writeOwnerReceipt(absDest, opts.id, opts.version);
    try {
      renameSync(absStaging, absDest);
    } catch (err) {
      try {
        rmSync(ownerReceiptPath(absDest), { force: true });
      } catch {
        // ignore cleanup error
      }
      throw err;
    }
  };

  if (!lstatExists(absDest)) {
    placeStaged();
    return;
  }

  const st = lstatSync(absDest);
  if (st.isSymbolicLink()) {
    throw new Error(`Refusing symlinked target: ${absDest}`);
  }
  if (!st.isDirectory()) {
    throw new Error(`Refusing non-directory target: ${absDest}`);
  }

  const receipt = readOwnerReceipt(absDest);
  const ownedByReceipt =
    receipt?.id === opts.id && receipt?.version === opts.version;
  const ownedByMarker = opts.hasTrustedMarker;
  if (!ownedByReceipt && !ownedByMarker) {
    if (dirIsEmpty(absDest)) {
      rmSync(absDest, { recursive: true, force: true });
      placeStaged();
      return;
    }
    throw new Error(
      `Refusing to replace unowned existing directory: ${absDest} (missing Heap ownership receipt or trusted installed marker)`,
    );
  }

  // Owned partial/existing dir: replace with freshly staged content.
  rmSync(absDest, { recursive: true, force: true });
  placeStaged();
}

export function cleanupStagingDir(
  staging: string,
  expectedParent: string,
): void {
  if (!lstatExists(staging)) return;
  const absStaging = path.resolve(staging);
  const absParent = path.resolve(expectedParent);
  if (!isPathInside(absParent, absStaging)) return;
  const st = lstatSync(absStaging);
  if (st.isSymbolicLink() || !st.isDirectory()) return;
  rmSync(absStaging, { recursive: true, force: true });
}
