import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  collectPlatformTemplates,
  PLATFORM_IDS,
} from "../configurators/index.js";
import { distributionBaseline } from "./migrate-distribution.js";
import {
  localTemplates,
  moved,
  operational,
  receipt,
  runtimeAddition,
  safeName,
} from "./migrate-plan.js";
import { stageCreation } from "./migrate-publish.js";
import { platformNamespace } from "./platform-namespace.js";

export const digest = (data: string | Buffer): string =>
  createHash("sha256").update(data).digest("hex");

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const safe = z.string().refine(safeName);
const identity = z.string().regex(/^\d+:\d+$/);

const record = z.strictObject({
  name: safe,
  mode: z.number().int().nonnegative(),
  bytes: z.base64().optional(), // absent for a directory
});
const change = z.strictObject({
  name: safe,
  after: hash,
  createdAccess: hash.optional(),
  access: hash.optional(), // absent for new runtime files
});
const move = z.strictObject({
  from: safe,
  to: safe,
});
const createdDirectory = z.strictObject({
  name: safe,
  identity: identity.optional(),
});
const common = {
  distribution: distributionBaseline.optional(),
  root: z.string(),
  backup: z.array(record),
  changes: z.array(change).min(1),
  createdBin: z.string().optional(),
};
const transactionV1 = z.strictObject({
  version: z.literal(1),
  ...common,
});
const transactionV2 = z.strictObject({
  version: z.literal(2),
  ...common,
  moves: z.array(move).default([]),
  createdDirs: z.array(createdDirectory).default([]),
});
const transactionSchema = z.discriminatedUnion("version", [
  transactionV1,
  transactionV2,
]);

export interface BackupRecord {
  name: string;
  mode: number;
  bytes?: string;
}
export interface Change {
  name: string;
  after: string;
  createdAccess?: string;
  access?: string;
}
export interface Move {
  from: string;
  to: string;
}
export interface CreatedDirectory {
  name: string;
  identity?: string;
}
export interface Transaction {
  version: 1 | 2;
  distribution?: z.infer<typeof distributionBaseline>;
  root: string;
  backup: BackupRecord[];
  changes: Change[];
  createdBin?: string;
  moves: Move[];
  createdDirs: CreatedDirectory[];
}

export function parseTransaction(value: unknown): Transaction {
  const parsed = transactionSchema.parse(value);
  return {
    ...parsed,
    moves: "moves" in parsed ? parsed.moves : [],
    createdDirs: "createdDirs" in parsed ? parsed.createdDirs : [],
  };
}

export function serializeTransaction(tx: Transaction): string {
  return JSON.stringify({
    version: 2,
    distribution: tx.distribution,
    root: tx.root,
    backup: tx.backup,
    changes: tx.changes,
    ...(tx.createdBin === undefined ? {} : { createdBin: tx.createdBin }),
    moves: tx.moves,
    createdDirs: tx.createdDirs,
  });
}

export function isGitRulePath(name: string): boolean {
  return name === ".gitignore" || name === ".gitattributes";
}

let allowedCache: Map<string, string> | undefined;
function allowedTemplates(): Map<string, string> {
  allowedCache ??= localTemplates();
  return allowedCache;
}

let aliasCache: Map<string, string> | undefined;
function platformAliases(): Map<string, string> {
  aliasCache ??= platformNamespace({}, new Set());
  return aliasCache;
}

let additionCache: Set<string> | undefined;
function platformAddition(name: string): boolean {
  if (!additionCache) {
    additionCache = new Set();
    for (const id of PLATFORM_IDS) {
      for (const key of collectPlatformTemplates(id)?.keys() ?? [])
        additionCache.add(key);
    }
  }
  return additionCache.has(name);
}

function allowedAddition(version: 1 | 2, name: string): boolean {
  return runtimeAddition(name) || (version === 2 && platformAddition(name));
}

function binDirectory(name: string): boolean {
  return name === ".trellis/bin" || name.startsWith(".trellis/bin/");
}

export function validateTransaction(
  tx: Transaction,
  root: string,
  options: {
    persisted?: boolean;
    liveDocument?: (name: string) => boolean;
  } = {},
): void {
  const persisted = options.persisted ?? true;
  const allowed = allowedTemplates();
  const aliases = platformAliases();
  const names = new Set(tx.backup.map((f) => f.name));
  if (
    tx.root !== root ||
    names.size !== tx.backup.length ||
    !names.has(receipt) ||
    new Set(tx.changes.map((c) => c.name)).size !== tx.changes.length ||
    (tx.version === 1 && (tx.moves.length || tx.createdDirs.length))
  )
    throw new Error("Invalid migration backup");
  const backup = new Map(tx.backup.map((f) => [f.name, f]));
  for (const c of tx.changes) {
    const oldKnown =
      allowed.has(c.name) ||
      aliases.has(c.name) ||
      operational(c.name) ||
      c.name === receipt;
    const known =
      oldKnown ||
      (tx.version === 2 &&
        (isGitRulePath(c.name) || options.liveDocument?.(c.name) === true));
    const original = backup.get(c.name);
    if (
      !known ||
      (c.access !== undefined && original?.bytes === undefined) ||
      (c.access === undefined && !allowedAddition(tx.version, c.name)) ||
      (c.access !== undefined && c.createdAccess !== undefined) ||
      (persisted && c.access === undefined && c.createdAccess === undefined) ||
      (c.access !== undefined) !== names.has(c.name)
    )
      throw new Error("Invalid recovery entry " + c.name);
  }
  const changes = new Set(tx.changes.map((c) => c.name));
  const sources = new Set<string>();
  const targets = new Set<string>();
  for (const m of tx.moves) {
    const original = backup.get(m.from);
    const c = tx.changes.find((entry) => entry.name === m.from);
    if (
      aliases.get(m.from) !== m.to ||
      c?.access === undefined ||
      original?.bytes === undefined ||
      changes.has(m.to) ||
      names.has(m.to) ||
      sources.has(m.from) ||
      targets.has(m.to) ||
      sources.has(m.to) ||
      targets.has(m.from) ||
      binDirectory(m.from) ||
      binDirectory(m.to)
    )
      throw new Error(`Invalid recovery entry move ${m.from} -> ${m.to}`);
    sources.add(m.from);
    targets.add(m.to);
  }
  const destinations = [
    ...tx.changes.filter((c) => c.access === undefined).map((c) => c.name),
    ...tx.moves.map((m) => m.to),
  ];
  const dirs = new Set<string>();
  for (const dir of tx.createdDirs) {
    if (
      dirs.has(dir.name) ||
      binDirectory(dir.name) ||
      (persisted && dir.identity === undefined) ||
      !destinations.some((name) => name.startsWith(dir.name + "/"))
    )
      throw new Error("Invalid recovery entry " + dir.name);
    dirs.add(dir.name);
  }
}

export function physicalPath(
  root: string,
  name: string,
  heap: boolean,
): string {
  return path.join(root, heap ? moved(name) : name);
}

function unsafeParent(root: string, name: string): string | undefined {
  if (!safeName(name)) return name;
  let current = root;
  const rootStat = fs.lstatSync(current, { throwIfNoEntry: false });
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory())
    return current;
  const parts = name.split("/");
  for (let index = 0; index < parts.length - 1; index++) {
    current = path.join(current, parts[index]);
    const s = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!s || s.isSymbolicLink() || !s.isDirectory()) return current;
  }
  return undefined;
}

function assertParentChain(root: string, name: string): void {
  const unsafe = unsafeParent(root, name);
  if (unsafe !== undefined) throw new Error("Unsafe path " + unsafe);
}

/** Missing parent directories for destination paths, ancestors first. */
export function planMissingDirectories(
  root: string,
  destinations: string[],
): string[] {
  const planned = new Set<string>();
  for (const name of destinations) {
    if (!safeName(name))
      throw new Error("Unsafe migration destination " + name);
    const parts = name.split("/").slice(0, -1);
    let current = root;
    let missingFrom = -1;
    for (let index = 0; index < parts.length; index++) {
      current = path.join(current, parts[index]);
      const s = fs.lstatSync(current, { throwIfNoEntry: false });
      if (!s) {
        missingFrom = index;
        break;
      }
      if (s.isSymbolicLink() || !s.isDirectory())
        throw new Error("Unsafe path " + current);
    }
    if (missingFrom < 0) continue;
    let prefix = parts.slice(0, missingFrom).join("/");
    for (let index = missingFrom; index < parts.length; index++) {
      prefix = prefix ? prefix + "/" + parts[index] : parts[index];
      planned.add(prefix);
    }
  }
  return [...planned].sort(
    (a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b),
  );
}

export interface DirectoryMarkerEntry {
  name: string;
  temp: string;
  identity?: string;
}
export interface DirectoryMarker {
  version: 1;
  root: string;
  token: string;
  newFiles: string[];
  moves: string[];
  dirs: DirectoryMarkerEntry[];
}
export interface DirectoryRecovery {
  file: string;
  newFiles: string[];
  moves: string[];
}

const directoryMarkerSchema = z.strictObject({
  version: z.literal(1),
  root: z.string(),
  token: z.string().regex(/^[a-f0-9]{16}$/),
  newFiles: z.array(safe),
  moves: z.array(safe),
  dirs: z
    .array(
      z.strictObject({
        name: safe,
        temp: safe,
        identity: identity.optional(),
      }),
    )
    .min(1),
});

export function parseDirectoryMarker(
  value: unknown,
  root: string,
): DirectoryMarker {
  const parsed = directoryMarkerSchema.parse(value);
  if (parsed.root !== root) throw new Error("Invalid migration state");
  const validMoves = new Set(platformAliases().values());
  const newFiles = new Set<string>();
  for (const name of parsed.newFiles) {
    if (newFiles.has(name) || !allowedAddition(2, name))
      throw new Error("Invalid recovery entry " + name);
    newFiles.add(name);
  }
  const moves = new Set<string>();
  for (const name of parsed.moves) {
    if (moves.has(name) || !validMoves.has(name))
      throw new Error(`Invalid recovery entry move ${name}`);
    moves.add(name);
  }
  const destinations = [...newFiles, ...moves];
  const names = new Set<string>();
  const temps = new Set<string>();
  for (const [index, dir] of parsed.dirs.entries()) {
    const parent = dir.name.includes("/")
      ? dir.name.slice(0, dir.name.lastIndexOf("/"))
      : "";
    const expectedTemp =
      (parent ? parent + "/" : "") + `.heap-mkdir-${parsed.token}-${index}`;
    if (
      names.has(dir.name) ||
      temps.has(dir.temp) ||
      dir.temp !== expectedTemp ||
      binDirectory(dir.name) ||
      !destinations.some((name) => name.startsWith(dir.name + "/"))
    )
      throw new Error("Invalid recovery entry " + dir.name);
    names.add(dir.name);
    temps.add(dir.temp);
  }
  return parsed;
}

function writeMarkerFile(file: string, marker: DirectoryMarker): void {
  const raw = JSON.stringify(marker);
  const existing = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!existing) {
    stageCreation(file, raw, 0o600, (_source, publish) => publish());
  } else {
    if (
      !existing.isFile() ||
      existing.uid !== process.getuid?.() ||
      (existing.mode & 0o077) !== 0
    )
      throw new Error("Invalid migration state");
    const temporary = path.join(
      path.dirname(file),
      ".trellis-write-" + randomBytes(3).toString("hex"),
    );
    const fd = fs.openSync(temporary, "wx", 0o600);
    try {
      fs.writeFileSync(fd, raw);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.renameSync(temporary, file);
    } catch (error) {
      fs.rmSync(temporary, { force: true });
      throw error;
    }
  }
  const stat = fs.lstatSync(file);
  if (
    !stat.isFile() ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 0o077) !== 0
  )
    throw new Error("Invalid migration state");
  if (fs.readFileSync(file, "utf8") !== raw)
    throw new Error("Backup verification failed");
}

function removeDirectoryPath(
  root: string,
  relative: string,
  identity: string | undefined,
): void {
  if (unsafeParent(root, relative) !== undefined) return;
  const target = path.join(root, relative);
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) return;
  if (identity !== undefined && `${stat.dev}:${stat.ino}` !== identity) return;
  let entries: string[];
  try {
    entries = fs.readdirSync(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (entries.length) return;
  try {
    fs.rmdirSync(target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTEMPTY" && code !== "EEXIST")
      throw error;
  }
}

export function recoverDirectoryMarker(
  root: string,
  marker: DirectoryMarker,
): void {
  for (const dir of [...marker.dirs].reverse()) {
    if (dir.identity === undefined) {
      removeDirectoryPath(root, dir.temp, undefined);
      continue;
    }
    removeDirectoryPath(root, dir.temp, dir.identity);
    removeDirectoryPath(root, dir.name, dir.identity);
  }
}

/** Create only missing planned parents and record the exact new directories. */
export function createTransactionDirectories(
  root: string,
  dirs: CreatedDirectory[],
  recovery?: DirectoryRecovery,
): void {
  if (!dirs.length) return;
  const ordered = [...dirs].sort(
    (a, b) => a.name.split("/").length - b.name.split("/").length,
  );
  for (const dir of ordered) {
    if (dir.identity !== undefined)
      throw new Error("Invalid planned migration directory " + dir.name);
  }
  if (!recovery) {
    const created: CreatedDirectory[] = [];
    try {
      for (const dir of ordered) {
        assertParentChain(root, dir.name);
        const target = path.join(root, dir.name);
        const existing = fs.lstatSync(target, { throwIfNoEntry: false });
        if (existing) throw new Error("Migration conflict at " + target);
        fs.mkdirSync(target, { mode: 0o777 });
        const s = fs.lstatSync(target);
        if (!s.isDirectory() || s.isSymbolicLink())
          throw new Error("Unsafe path " + target);
        dir.identity = `${s.dev}:${s.ino}`;
        created.push(dir);
      }
    } catch (error) {
      removeCreatedDirectories(root, created);
      throw error;
    }
    return;
  }
  const token = randomBytes(8).toString("hex");
  const marker: DirectoryMarker = parseDirectoryMarker(
    {
      version: 1,
      root,
      token,
      newFiles: recovery.newFiles,
      moves: recovery.moves,
      dirs: ordered.map((dir, index) => {
        const parent = dir.name.includes("/")
          ? dir.name.slice(0, dir.name.lastIndexOf("/"))
          : "";
        return {
          name: dir.name,
          temp: (parent ? parent + "/" : "") + `.heap-mkdir-${token}-${index}`,
        };
      }),
    },
    root,
  );
  const markerPath = recovery.file;
  writeMarkerFile(markerPath, marker);
  try {
    for (const [index, entry] of marker.dirs.entries()) {
      const dir = ordered[index];
      if (dir?.name !== entry.name) throw new Error("Invalid migration state");
      assertParentChain(root, entry.name);
      const finalPath = path.join(root, entry.name);
      const tempPath = path.join(root, entry.temp);
      if (fs.lstatSync(finalPath, { throwIfNoEntry: false }))
        throw new Error("Migration conflict at " + finalPath);
      if (fs.lstatSync(tempPath, { throwIfNoEntry: false }))
        throw new Error("Migration conflict at " + tempPath);
      fs.mkdirSync(tempPath, { mode: 0o777 });
      const stat = fs.lstatSync(tempPath);
      if (!stat.isDirectory() || stat.isSymbolicLink())
        throw new Error("Unsafe path " + tempPath);
      entry.identity = `${stat.dev}:${stat.ino}`;
      dir.identity = entry.identity;
      writeMarkerFile(markerPath, marker);
      renameNoReplace(tempPath, finalPath, "directory");
    }
  } catch (error) {
    recoverDirectoryMarker(root, marker);
    fs.rmSync(markerPath, { force: true });
    throw error;
  }
}

/** Remove only untouched empty directories created by this transaction. */
export function removeCreatedDirectories(
  root: string,
  dirs: CreatedDirectory[],
): void {
  for (const dir of [...dirs].sort(
    (a, b) => b.name.split("/").length - a.name.split("/").length,
  )) {
    if (dir.identity === undefined || !safeName(dir.name)) continue;
    removeDirectoryPath(root, dir.name, dir.identity);
  }
}

const renameExclusive = `
import ctypes, os, sys
libc = ctypes.CDLL(None, use_errno=True)
if libc.renameat2(-100, os.fsencode(sys.argv[1]), -100, os.fsencode(sys.argv[2]), 1):
    error = ctypes.get_errno()
    raise OSError(error, os.strerror(error), sys.argv[2])
`;

function assertSafeParent(file: string): void {
  const parent = path.dirname(file);
  let here = path.parse(parent).root;
  for (const part of parent.slice(here.length).split(path.sep)) {
    if (!part) continue;
    here = path.join(here, part);
    const s = fs.lstatSync(here, { throwIfNoEntry: false });
    if (!s || s.isSymbolicLink() || !s.isDirectory())
      throw new Error("Unsafe path " + here);
  }
}

/** Move one regular file or directory without replacing a destination. */
export function renameNoReplace(
  from: string,
  to: string,
  kind: "file" | "directory" = "file",
): void {
  assertSafeParent(from);
  assertSafeParent(to);
  const source = fs.lstatSync(from, { throwIfNoEntry: false });
  if (kind === "file") {
    if (
      !source ||
      !source.isFile() ||
      source.isSymbolicLink() ||
      source.nlink !== 1
    )
      throw new Error("Unsafe path " + from);
  } else if (!source || !source.isDirectory() || source.isSymbolicLink()) {
    throw new Error("Unsafe path " + from);
  }
  const destination = fs.lstatSync(to, { throwIfNoEntry: false });
  if (destination) throw new Error("Migration conflict at " + to);
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-c", renameExclusive, from, to],
    { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(
      "Migration requires Linux renameat2(RENAME_NOREPLACE): " +
        result.stderr.trim(),
    );
}
