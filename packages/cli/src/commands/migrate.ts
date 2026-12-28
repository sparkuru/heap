import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  captureDistribution,
  reportDistribution,
} from "../utils/migrate-distribution.js";
import { reportLegacyPaths } from "../utils/migrate-guidance.js";
import { stageCreation } from "../utils/migrate-publish.js";
import {
  captureFileAccessSnapshot,
  writeFileAtomic,
  type FileAccessSnapshot,
} from "../utils/atomic-write.js";
import { getAblationStateRoot, projectKey } from "../utils/ablation-store.js";
import { planMigration, receipt, safeName } from "../utils/migrate-plan.js";
import { planGitRules } from "../utils/migrate-git-rules.js";
import { liveDocument, planLiveDocs } from "../utils/migrate-live-docs.js";
import { planHosts } from "../utils/migrate-hosts.js";
import {
  createTransactionDirectories,
  digest,
  parseDirectoryMarker,
  parseTransaction,
  physicalPath,
  planMissingDirectories,
  recoverDirectoryMarker,
  removeCreatedDirectories,
  renameNoReplace,
  serializeTransaction,
  validateTransaction,
  type BackupRecord,
  type Change,
  type DirectoryMarker,
  type Transaction,
} from "../utils/migrate-transaction.js";

const stat = (file: string): fs.Stats | undefined =>
  fs.lstatSync(file, { throwIfNoEntry: false });

// Walk before reading. Even a dangling link occupies its path.
function inspect(file: string): fs.Stats | undefined {
  let here = path.parse(file).root;
  for (const part of file.slice(here.length).split(path.sep)) {
    here = path.join(here, part);
    const s = stat(here);
    if (!s) return undefined;
    if (
      s.isSymbolicLink() ||
      (!s.isDirectory() && (!s.isFile() || s.nlink !== 1 || here !== file))
    )
      throw new Error("Unsafe path " + here);
    if (here === file) return s;
  }
  return stat(here);
}

function privateDir(dir: string): void {
  if (!inspect(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const s = inspect(dir);
  if (
    !s?.isDirectory() ||
    s.uid !== process.getuid?.() ||
    (s.mode & 0o077) !== 0
  )
    throw new Error("Expected private migration directory " + dir);
}

function layout(root: string): boolean {
  const old = inspect(path.join(root, ".trellis"));
  const heap = inspect(path.join(root, ".heap"));
  if ((old && heap) || !(old ?? heap)?.isDirectory())
    throw new Error(
      "Expected exactly one project directory (.trellis or .heap)",
    );
  return heap !== undefined;
}

type AccessCache = Map<string, FileAccessSnapshot>;

function accessKey(snapshot: FileAccessSnapshot): string {
  return `${snapshot.identity.dev}:${snapshot.identity.ino}`;
}

function cachedAccess(file: string, cache: AccessCache): FileAccessSnapshot {
  const current = fs.lstatSync(file, { bigint: true });
  const key = `${current.dev}:${current.ino}`;
  const cached = cache.get(key);
  if (
    cached?.identity.dev === current.dev &&
    cached.identity.ino === current.ino &&
    cached.identity.size === current.size &&
    cached.identity.mtimeNs === current.mtimeNs &&
    cached.identity.ctimeNs === current.ctimeNs
  )
    return cached;
  const snapshot = captureFileAccessSnapshot(file);
  cache.set(accessKey(snapshot), snapshot);
  return snapshot;
}

function rememberAccess(
  cache: AccessCache,
  snapshot: FileAccessSnapshot,
): void {
  cache.set(accessKey(snapshot), snapshot);
}

function snapshot(root: string): {
  tx: Transaction;
  plan: Map<string, string>;
  accesses: AccessCache;
} {
  const accesses: AccessCache = new Map();
  const backup: Transaction["backup"] = [];
  const contents = new Map<string, Buffer>();
  const saved = new Set<string>();
  const reads = new Map<string, string | undefined>();
  function save(name: string): void {
    if (saved.has(name)) return;
    const file = path.join(root, name);
    const s = inspect(file);
    if (!s) return;
    saved.add(name);
    if (s.isDirectory()) {
      if (!name.startsWith(".trellis"))
        throw new Error("Expected file " + name);
      backup.push({ name, mode: s.mode & 0o7777 });
      for (const child of fs.readdirSync(file)) {
        const key = name + "/" + child;
        if (!safeName(key)) throw new Error("Unsafe backup path " + key);
        save(key);
      }
    } else {
      const data = fs.readFileSync(file);
      contents.set(name, data);
      backup.push({
        name,
        mode: s.mode & 0o7777,
        bytes: data.toString("base64"),
      });
    }
  }
  function read(name: string): string | undefined {
    if (!safeName(name)) throw new Error("Unsafe backup path " + name);
    if (reads.has(name)) return reads.get(name);
    if (!name.startsWith(".trellis/")) save(name);
    const data = contents.get(name);
    let text: string | undefined;
    if (data) {
      text = data.toString("utf8");
      if (!Buffer.from(text).equals(data))
        throw new Error("Invalid UTF-8 in " + name);
    }
    reads.set(name, text);
    return text;
  }
  save(".trellis");
  const isPrivate = contents.has(".trellis/.private");
  const baseline = captureDistribution(root, isPrivate);
  const plan = planMigration(root, [...contents.keys()], read);
  const moves = new Map<string, string>();
  if (!isPrivate) {
    planGitRules(root, baseline, read, plan);
    planLiveDocs(root, [...contents.keys()].filter(liveDocument), read, plan);
    planHosts(root, read, plan, moves);
  }
  const changes: Transaction["changes"] = [];
  for (const [name, text] of plan) {
    const access = contents.has(name)
      ? cachedAccess(path.join(root, name), accesses).fingerprint
      : undefined;
    changes.push({
      name,
      after: digest(text),
      access,
    });
  }
  const destinations = [
    ...[...plan.keys()].filter(
      (name) => !contents.has(name) && !name.startsWith(".trellis/bin/"),
    ),
    ...moves.values(),
  ];
  const missingDirs = planMissingDirectories(root, destinations);
  const tx = parseTransaction({
    version: 2,
    distribution: baseline,
    root,
    backup: backup.filter(
      (f) => f.name.startsWith(".trellis") || plan.has(f.name),
    ),
    changes,
    moves: [...moves].map(([from, to]) => ({ from, to })),
    createdDirs: missingDirs.map((name) => ({ name })),
  });
  return { tx, plan, accesses };
}

function validate(tx: Transaction, root: string, persisted = true): void {
  validateTransaction(tx, root, { persisted, liveDocument });
}

interface FileState {
  exists: boolean;
  isBefore: boolean;
  isAfter: boolean;
  access?: ReturnType<typeof captureFileAccessSnapshot>;
}

function readChangeState(
  c: Change,
  old: BackupRecord | undefined,
  file: string,
  cache: AccessCache,
): FileState {
  const s = inspect(file);
  const conflict = (): Error => new Error("Migration conflict at " + file);
  if (s && !s.isFile()) throw conflict();
  const access = s ? cachedAccess(file, cache) : undefined;
  if (c.access && access?.fingerprint !== c.access) throw conflict();
  const bytes = s ? fs.readFileSync(file) : undefined;
  const before = old
    ? old.bytes !== undefined && bytes?.toString("base64") === old.bytes
    : !s;
  const after =
    bytes !== undefined &&
    digest(bytes) === c.after &&
    (old !== undefined || access?.fingerprint === c.createdAccess);
  return { exists: s !== undefined, isBefore: before, isAfter: after, access };
}

type Direction = "before" | "after" | "either";

function verifyState(
  tx: Transaction,
  heap: boolean,
  expected: Direction,
  cache: AccessCache,
): void {
  const backup = new Map(tx.backup.map((f) => [f.name, f]));
  const movedFrom = new Set(tx.moves.map((m) => m.from));
  for (const c of tx.changes) {
    if (movedFrom.has(c.name)) continue;
    const file = physicalPath(tx.root, c.name, heap);
    const s = readChangeState(c, backup.get(c.name), file, cache);
    if (
      (expected === "before" && !s.isBefore) ||
      (expected === "after" && !s.isAfter) ||
      (expected === "either" && !s.isBefore && !s.isAfter)
    )
      throw new Error("Migration conflict at " + file);
  }
  for (const m of tx.moves) {
    const c = tx.changes.find((entry) => entry.name === m.from);
    const old = backup.get(m.from);
    if (!c || old?.bytes === undefined)
      throw new Error("Invalid recovery entry " + m.from);
    const fromFile = physicalPath(tx.root, m.from, heap);
    const toFile = physicalPath(tx.root, m.to, heap);
    const fromStat = inspect(fromFile);
    const toStat = inspect(toFile);
    if (fromStat && !fromStat.isFile())
      throw new Error("Migration conflict at " + fromFile);
    if (toStat && !toStat.isFile())
      throw new Error("Migration conflict at " + toFile);
    if (fromStat && toStat) throw new Error("Migration conflict at " + toFile);
    if (!fromStat && !toStat)
      throw new Error("Migration conflict at " + fromFile);
    const file = fromStat ? fromFile : toFile;
    const s = readChangeState(c, old, file, cache);
    if (!s.isBefore && !s.isAfter)
      throw new Error("Migration conflict at " + file);
    if (fromStat) {
      if (expected === "after" || (expected === "before" && !s.isBefore))
        throw new Error("Migration conflict at " + fromFile);
    } else if (expected === "before" || !s.isAfter) {
      throw new Error("Migration conflict at " + toFile);
    }
  }
}

function reconcileChanges(
  tx: Transaction,
  heap: boolean,
  expected: Direction,
  write: "rollback" | Map<string, string> | undefined,
  cache: AccessCache,
): void {
  const backup = new Map(tx.backup.map((f) => [f.name, f]));
  const movedFrom = new Set(tx.moves.map((m) => m.from));
  for (const c of tx.changes) {
    const old = backup.get(c.name);
    const file = physicalPath(tx.root, c.name, heap);
    const conflict = (): Error => new Error("Migration conflict at " + file);
    if (movedFrom.has(c.name)) {
      if (write === undefined) continue;
      const s = readChangeState(c, old, file, cache);
      if (write === "rollback") {
        if (s.isBefore) continue;
        if (!s.isAfter || old?.bytes === undefined || !s.access)
          throw conflict();
        writeFileAtomic(file, Buffer.from(old.bytes, "base64"), {
          requireExisting: true,
          expectedIdentity: s.access.identity,
          expectedAccessFingerprint: c.access,
        });
        continue;
      }
      if (expected === "before" && !s.isBefore) throw conflict();
      if (expected === "after" && !s.isAfter) throw conflict();
      if (expected === "either" && !s.isBefore && !s.isAfter) throw conflict();
      const data = write.get(c.name);
      if (
        data === undefined ||
        digest(data) !== c.after ||
        old === undefined ||
        !s.exists ||
        !s.access
      )
        throw conflict();
      writeFileAtomic(file, data, {
        requireExisting: true,
        expectedIdentity: s.access.identity,
        expectedAccessFingerprint: c.access,
      });
      continue;
    }
    const s = readChangeState(c, old, file, cache);
    if (write instanceof Map && old === undefined) {
      if (!s.isAfter) throw conflict();
      continue;
    }
    if (
      (expected === "before" && !s.isBefore) ||
      (expected === "after" && !s.isAfter) ||
      (expected === "either" && !s.isBefore && !s.isAfter)
    )
      throw conflict();
    if (write === undefined) continue;
    if (write === "rollback") {
      if (s.isBefore) continue;
      if (!s.isAfter) throw conflict();
      if (old === undefined) {
        fs.unlinkSync(file);
        continue;
      }
      if (old.bytes === undefined || !s.access) throw conflict();
      writeFileAtomic(file, Buffer.from(old.bytes, "base64"), {
        requireExisting: true,
        expectedIdentity: s.access.identity,
        expectedAccessFingerprint: c.access,
      });
      continue;
    }
    const data = write.get(c.name);
    if (
      data === undefined ||
      digest(data) !== c.after ||
      old === undefined ||
      !s.access
    )
      throw conflict();
    writeFileAtomic(file, data, {
      requireExisting: true,
      expectedIdentity: s.access.identity,
      expectedAccessFingerprint: c.access,
    });
  }
}

function applyMoves(tx: Transaction, heap: boolean, cache: AccessCache): void {
  const backup = new Map(tx.backup.map((f) => [f.name, f]));
  for (const m of tx.moves) {
    const c = tx.changes.find((entry) => entry.name === m.from);
    const old = backup.get(m.from);
    if (!c || old?.bytes === undefined)
      throw new Error("Invalid recovery entry " + m.from);
    const from = physicalPath(tx.root, m.from, heap);
    const to = physicalPath(tx.root, m.to, heap);
    const s = readChangeState(c, old, from, cache);
    if (!s.exists || !s.isAfter)
      throw new Error("Migration conflict at " + from);
    renameNoReplace(from, to);
  }
}

function reverseMoves(tx: Transaction, heap: boolean): void {
  for (const m of tx.moves) {
    const from = physicalPath(tx.root, m.from, heap);
    const to = physicalPath(tx.root, m.to, heap);
    const fromStat = inspect(from);
    const toStat = inspect(to);
    if (fromStat && toStat) throw new Error("Migration conflict at " + to);
    if (fromStat) {
      if (!fromStat.isFile()) throw new Error("Migration conflict at " + from);
      continue;
    }
    if (!toStat?.isFile()) throw new Error("Migration conflict at " + to);
    renameNoReplace(to, from);
  }
}

function moveRoot(root: string, heap: boolean): void {
  if (layout(root) !== heap) throw new Error("Project layout changed");
  const from = path.join(root, heap ? ".heap" : ".trellis");
  const to = path.join(root, heap ? ".trellis" : ".heap");
  fs.renameSync(from, to);
}

function reportRepairs(tx: Transaction): void {
  const movedSources = new Set(tx.moves.map((m) => m.from));
  const updated = tx.changes.filter(
    (c) =>
      c.access !== undefined && !movedSources.has(c.name) && c.name !== receipt,
  ).length;
  const added = tx.changes.filter((c) => c.access === undefined).length;
  console.log(
    `Repairs: ${updated} updated, ${tx.moves.length} moved, ${added} added.`,
  );
}

function reportApplied(tx: Transaction): void {
  const files = tx.backup
    .filter((f) => f.bytes !== undefined)
    .map((f) => f.name);
  files.push(...tx.changes.filter((c) => !c.access).map((c) => c.name));
  if (
    reportDistribution(
      tx.root,
      stat(path.join(tx.root, ".heap/.private")) ? "private" : tx.distribution,
      files,
      (name) => {
        try {
          const entry = inspect(path.join(tx.root, name));
          return entry?.isFile() ? entry.mode : undefined;
        } catch {
          return undefined;
        }
      },
    )
  )
    process.exitCode = 2;
  reportLegacyPaths(tx.root);
  reportRepairs(tx);
}

const phases = ["preparing", "applied", "restoring"] as const;
const markerName = "directories.json";
function run(root: string, dir: string, rollback: boolean): void {
  const heap = layout(root);
  const existing = inspect(dir);
  if (existing) {
    privateDir(path.dirname(dir));
    privateDir(dir);
  }
  const markerPath = path.join(dir, markerName);
  let marker: DirectoryMarker | undefined;
  if (existing) {
    const markerStat = inspect(markerPath);
    if (markerStat) {
      if (
        !markerStat.isFile() ||
        markerStat.uid !== process.getuid?.() ||
        (markerStat.mode & 0o077) !== 0
      )
        throw new Error("Invalid migration state in " + dir);
      marker = parseDirectoryMarker(
        JSON.parse(fs.readFileSync(markerPath, "utf8")),
        root,
      );
    }
  }
  const entries = (existing ? fs.readdirSync(dir) : []).filter(
    (name) =>
      name !== markerName && !/^\.trellis-write-[a-zA-Z0-9]{6}$/.test(name),
  );
  if (entries.length) {
    const name = entries[0];
    const [phase, sum, ext] = name.split(".");
    const file = path.join(dir, name);
    const metadata = inspect(file);
    if (
      entries.length !== 1 ||
      !phases.some((p) => p === phase) ||
      ext !== "json" ||
      name !== phase + "." + sum + ".json" ||
      !metadata?.isFile() ||
      metadata.uid !== process.getuid?.() ||
      (metadata.mode & 0o077) !== 0
    )
      throw new Error("Invalid migration state in " + dir);
    const raw = fs.readFileSync(file, "utf8");
    if (digest(raw) !== sum)
      throw new Error("Damaged migration backup " + file);
    const tx = parseTransaction(JSON.parse(raw));
    validate(tx, root);
    if (marker) {
      fs.unlinkSync(markerPath);
      marker = undefined;
    }
    if (!rollback) {
      if (heap && phase === "applied") {
        console.log("Already migrated. Backup " + file);
        reportApplied(tx);
        return;
      }
      throw new Error(
        "Unresolved migration. Run heap migrate --rollback. Backup " + file,
      );
    }
    if (phase === "applied" && !heap)
      throw new Error("Missing .heap for applied migration");
    const cache: AccessCache = new Map();
    verifyState(tx, heap, phase === "applied" ? "after" : "either", cache);
    const restoring = path.join(dir, "restoring." + sum + ".json");
    if (phase !== "restoring") fs.renameSync(file, restoring);
    reverseMoves(tx, heap);
    reconcileChanges(tx, heap, "either", "rollback", cache);
    if (tx.createdBin) {
      const bin = path.join(root, heap ? ".heap/bin" : ".trellis/bin");
      const binStat = inspect(bin);
      if (
        binStat &&
        tx.createdBin === `${binStat.dev}:${binStat.ino}` &&
        !fs.readdirSync(bin).length
      )
        fs.rmdirSync(bin);
    }
    if (heap) moveRoot(root, true);
    verifyState(tx, false, "before", cache);
    removeCreatedDirectories(root, tx.createdDirs);
    fs.unlinkSync(restoring);
    console.log("Restored .trellis");
    return;
  }
  if (marker) {
    if (rollback) {
      recoverDirectoryMarker(root, marker);
      fs.unlinkSync(markerPath);
      console.log("Restored .trellis");
      return;
    }
    throw new Error(
      "Unresolved migration. Run heap migrate --rollback. Backup " + markerPath,
    );
  }
  if (rollback) {
    console.log("No migration backup for " + root);
    return;
  }
  if (heap) {
    console.log("Already a .heap project");
    return;
  }
  const { tx, plan, accesses } = snapshot(root);
  validate(tx, root, false);
  verifyState(tx, false, "before", accesses);
  const useMarker = tx.createdDirs.length > 0;
  if (useMarker) {
    privateDir(path.dirname(dir));
    privateDir(dir);
    createTransactionDirectories(root, tx.createdDirs, {
      file: markerPath,
      newFiles: tx.changes
        .filter((c) => c.access === undefined)
        .map((c) => c.name),
      moves: tx.moves.map((m) => m.to),
    });
  }
  let suffix = "";
  let persisted = false;
  try {
    function content(name: string): string {
      const value = plan.get(name);
      if (value === undefined)
        throw new Error("Missing migration content " + name);
      return value;
    }
    function prepare(): string {
      validate(tx, root, true);
      const raw = serializeTransaction(tx);
      const suffix = "." + digest(raw) + ".json";
      const preparing = path.join(dir, "preparing" + suffix);
      console.log(
        "Private backup includes project history and potentially sensitive files in " +
          dir,
      );
      privateDir(path.dirname(dir));
      privateDir(dir);
      stageCreation(preparing, raw, 0o600, (_source, publish) => publish());
      if (
        !inspect(preparing)?.isFile() ||
        fs.readFileSync(preparing, "utf8") !== raw
      )
        throw new Error("Backup verification failed");
      persisted = true;
      if (useMarker) fs.rmSync(markerPath, { force: true });
      verifyState(tx, false, "before", accesses);
      return suffix;
    }
    // Keep every staged inode alive until the verified transaction contains
    // all fingerprints. A new bin directory is published as one unit.
    const additions = tx.changes.filter((c) => !c.access);
    const bin = path.join(root, ".trellis/bin");
    const newBin = !inspect(bin);
    const files = additions.filter(
      (c) => !newBin || !c.name.startsWith(".trellis/bin/"),
    );
    const launchers = additions.filter(
      (c) => newBin && c.name.startsWith(".trellis/bin/"),
    );
    function stage(index: number): string {
      const file = files[index];
      if (file) {
        const target = path.join(root, file.name);
        if (inspect(target) || !inspect(path.dirname(target))?.isDirectory())
          throw new Error("Invalid migration destination " + target);
        let suffix = "";
        const executable =
          file.name.endsWith("/heap") ||
          file.name.startsWith(".trellis/scripts/heap");
        stageCreation(
          target,
          content(file.name),
          executable ? 0o755 : 0o666,
          (source, publish) => {
            const captured = captureFileAccessSnapshot(source);
            rememberAccess(accesses, captured);
            file.createdAccess = captured.fingerprint;
            suffix = stage(index + 1);
            publish();
          },
        );
        return suffix;
      }
      if (!launchers.length) return prepare();
      const data = new Map(
        launchers.map((c) => [path.basename(c.name), content(c.name)]),
      );
      let suffix = "";
      stageCreation(bin, data, 0o755, (source, publish) => {
        const dirStat = fs.lstatSync(source);
        tx.createdBin = `${dirStat.dev}:${dirStat.ino}`;
        for (const c of launchers) {
          const captured = captureFileAccessSnapshot(
            path.join(source, path.basename(c.name)),
          );
          rememberAccess(accesses, captured);
          c.createdAccess = captured.fingerprint;
        }
        suffix = prepare();
        publish();
      });
      return suffix;
    }
    suffix = stage(0);
  } catch (error) {
    if (!persisted) {
      if (useMarker && inspect(markerPath)?.isFile()) {
        const marker = parseDirectoryMarker(
          JSON.parse(fs.readFileSync(markerPath, "utf8")),
          root,
        );
        recoverDirectoryMarker(root, marker);
        fs.rmSync(markerPath, { force: true });
      } else {
        removeCreatedDirectories(root, tx.createdDirs);
      }
    }
    throw error;
  }
  const preparing = path.join(dir, "preparing" + suffix);
  moveRoot(root, false);
  reconcileChanges(tx, true, "before", plan, accesses);
  applyMoves(tx, true, accesses);
  verifyState(tx, true, "after", accesses);
  fs.renameSync(preparing, path.join(dir, "applied" + suffix));
  console.log("Migrated to .heap. To undo, run heap migrate --rollback");
  reportApplied(tx);
}

export function migrate({
  rollback = false,
}: { rollback?: boolean } = {}): void {
  if (process.platform !== "linux")
    throw new Error(
      "Migration needs Linux file locking and ACL-preserving atomic writes.",
    );
  const root = fs.realpathSync(process.cwd());
  layout(root);
  const key = projectKey(root);
  const base = path.join(os.homedir(), ".heap", "migrations");
  const dir = path.join(base, key);
  if (
    !path.isAbsolute(base) ||
    !path.relative(root, base).startsWith(".." + path.sep)
  )
    throw new Error("Migration state must be outside project");
  for (const item of [key, key + ".lock"]) {
    const file = path.join(getAblationStateRoot(), item);
    if (inspect(file)) throw new Error("Resolve prior ablation first: " + file);
  }
  // Directory descriptor stays open in this process. The kernel releases
  // flock even on SIGKILL, so recovery never needs to break a stale lock.
  const fd = fs.openSync(
    root,
    fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW,
  );
  try {
    const lock = spawnSync("/usr/bin/flock", ["-n", "3"], {
      stdio: ["ignore", "ignore", "pipe", fd],
      encoding: "utf8",
    });
    if (lock.error)
      throw new Error(
        "Migration requires /usr/bin/flock: " + lock.error.message,
      );
    if (lock.status !== 0)
      throw new Error(
        "Cannot acquire migration lock " +
          root +
          ": " +
          (lock.stderr.trim() || "flock exited " + lock.status),
      );
    try {
      run(root, dir, rollback);
    } catch (error) {
      if (inspect(dir)?.isDirectory()) {
        console.error(
          "Check migration state in " +
            dir +
            ". Keep the backup and use heap migrate --rollback after resolving conflicts.",
        );
      }
      throw error;
    }
  } finally {
    fs.closeSync(fd);
  }
}
