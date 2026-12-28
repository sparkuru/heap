import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  captureDistribution,
  distributionBaseline,
  reportDistribution,
} from "../utils/migrate-distribution.js";
import { platformNamespace } from "../utils/platform-namespace.js";
import { reportLegacyPaths } from "../utils/migrate-guidance.js";
import { stageCreation } from "../utils/migrate-publish.js";
import { z } from "zod";
import {
  captureFileAccessSnapshot,
  writeFileAtomic,
} from "../utils/atomic-write.js";
import { getAblationStateRoot, projectKey } from "../utils/ablation-store.js";
import {
  localTemplates,
  moved,
  operational,
  planMigration,
  receipt,
  runtimeAddition,
  safeName,
} from "../utils/migrate-plan.js";

const digest = (data: string | Buffer): string =>
  createHash("sha256").update(data).digest("hex");
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const record = z.strictObject({
  name: z.string().refine(safeName),
  mode: z.number().int().nonnegative(),
  bytes: z.base64().optional(), // absent for a directory
});
const change = z.strictObject({
  name: z.string().refine(safeName),
  after: hash,
  createdAccess: hash.optional(),
  access: hash.optional(), // absent for new runtime files
});
const transaction = z.strictObject({
  version: z.literal(1),
  distribution: distributionBaseline.optional(),
  root: z.string(),
  backup: z.array(record),
  changes: z.array(change).min(1),
  createdBin: z.string().optional(),
});
type Transaction = z.infer<typeof transaction>;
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

function snapshot(root: string): {
  tx: Transaction;
  plan: Map<string, string>;
} {
  const backup: Transaction["backup"] = [];
  const contents = new Map<string, Buffer>();
  function save(name: string): void {
    const file = path.join(root, name);
    const s = inspect(file);
    if (!s) return;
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
  save(".trellis");
  const plan = planMigration(root, [...contents.keys()], (name) => {
    if (!name.startsWith(".trellis/")) save(name);
    const data = contents.get(name);
    if (!data) return undefined;
    const text = data.toString("utf8");
    if (!Buffer.from(text).equals(data))
      throw new Error("Invalid UTF-8 in " + name);
    return text;
  });
  const changes: Transaction["changes"] = [];
  for (const [name, text] of plan) {
    const access = contents.has(name)
      ? captureFileAccessSnapshot(path.join(root, name)).fingerprint
      : undefined;
    changes.push({
      name,
      after: digest(text),
      access,
    });
  }
  // Only changed external files belong in the private backup.
  const tx = transaction.parse({
    version: 1,
    distribution: captureDistribution(root, contents.has(".trellis/.private")),
    root,
    backup: backup.filter(
      (f) => f.name.startsWith(".trellis") || plan.has(f.name),
    ),
    changes,
  });
  return { tx, plan };
}

function validate(tx: Transaction, root: string): void {
  const allowed = localTemplates();
  // Pre-rename transactions contain the original installed host paths.
  const previous = platformNamespace({}, new Set());
  const names = new Set(tx.backup.map((f) => f.name));
  if (
    tx.root !== root ||
    names.size !== tx.backup.length ||
    !names.has(receipt) ||
    new Set(tx.changes.map((c) => c.name)).size !== tx.changes.length
  )
    throw new Error("Invalid migration backup");
  for (const c of tx.changes) {
    if (
      !(
        allowed.has(c.name) ||
        previous.has(c.name) ||
        operational(c.name) ||
        c.name === receipt
      ) ||
      (c.access === undefined && !runtimeAddition(c.name)) ||
      (c.createdAccess !== undefined) !== (c.access === undefined) ||
      (c.access !== undefined) !== names.has(c.name)
    )
      throw new Error("Invalid recovery entry " + c.name);
  }
}

type Direction = "before" | "after" | "either";
function reconcile(
  tx: Transaction,
  heap: boolean,
  expected: Direction,
  write?: "rollback" | Map<string, string>,
): void {
  const bin = path.join(tx.root, heap ? ".heap/bin" : ".trellis/bin");
  if (tx.createdBin) {
    const dir = inspect(bin);
    if (
      dir &&
      (!dir.isDirectory() || tx.createdBin !== `${dir.dev}:${dir.ino}`)
    ) {
      throw new Error("Migration conflict at " + bin);
    }
  }
  const files = new Map(tx.backup.map((f) => [f.name, f]));
  for (const c of tx.changes) {
    const file = path.join(tx.root, heap ? moved(c.name) : c.name);
    const old = files.get(c.name);
    const s = inspect(file);
    const conflict = (): Error => new Error("Migration conflict at " + file);
    if (s && !s.isFile()) throw conflict();
    const access = s ? captureFileAccessSnapshot(file) : undefined;
    if (c.access && access?.fingerprint !== c.access) throw conflict();
    const bytes = s ? fs.readFileSync(file) : undefined;
    const before = old
      ? old.bytes !== undefined && bytes?.toString("base64") === old.bytes
      : !s;
    const after =
      bytes &&
      digest(bytes) === c.after &&
      (old !== undefined || access?.fingerprint === c.createdAccess);
    // New files were published from their original staged inodes
    // before the root rename. Never recreate it during the replacement pass.
    if (write instanceof Map && !old) {
      if (!after) throw conflict();
      continue;
    }
    if (
      (expected === "before" && !before) ||
      (expected === "after" && !after) ||
      (!before && !after)
    )
      throw conflict();
    if (!write) continue;
    if (write === "rollback" && before) continue;
    if (write === "rollback" && !old) {
      fs.unlinkSync(file);
      continue;
    }
    const data =
      write === "rollback"
        ? Buffer.from(old?.bytes ?? "", "base64")
        : write.get(c.name);
    if (
      data === undefined ||
      (write !== "rollback" && digest(data) !== c.after)
    )
      throw conflict();
    if (!access) throw conflict();
    writeFileAtomic(file, data, {
      requireExisting: true,
      expectedIdentity: access.identity,
      expectedAccessFingerprint: c.access,
    });
  }
}

function moveRoot(root: string, heap: boolean): void {
  if (layout(root) !== heap) throw new Error("Project layout changed");
  const from = path.join(root, heap ? ".heap" : ".trellis");
  const to = path.join(root, heap ? ".trellis" : ".heap");
  fs.renameSync(from, to);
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
}

const phases = ["preparing", "applied", "restoring"] as const;
function run(root: string, dir: string, rollback: boolean): void {
  const heap = layout(root);
  const existing = inspect(dir);
  if (existing) {
    privateDir(path.dirname(dir));
    privateDir(dir);
  }
  const entries = (existing ? fs.readdirSync(dir) : []).filter(
    (name) => !/^\.trellis-write-[a-zA-Z0-9]{6}$/.test(name),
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
    const tx = transaction.parse(JSON.parse(raw));
    validate(tx, root);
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
    reconcile(tx, heap, phase === "applied" ? "after" : "either");
    const restoring = path.join(dir, "restoring." + sum + ".json");
    if (phase !== "restoring") fs.renameSync(file, restoring);
    reconcile(tx, heap, "either", "rollback");
    if (tx.createdBin) {
      const bin = path.join(root, heap ? ".heap/bin" : ".trellis/bin");
      const dir = inspect(bin);
      if (
        dir &&
        tx.createdBin === `${dir.dev}:${dir.ino}` &&
        !fs.readdirSync(bin).length
      )
        fs.rmdirSync(bin);
    }
    if (heap) moveRoot(root, true);
    reconcile(tx, false, "before");
    fs.unlinkSync(restoring);
    console.log("Restored .trellis");
    return;
  }
  if (rollback) {
    console.log("No migration backup for " + root);
    return;
  }
  if (heap) {
    console.log("Already a .heap project");
    return;
  }
  const { tx, plan } = snapshot(root);
  function prepare(): string {
    validate(tx, root);
    const raw = JSON.stringify(tx);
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
    reconcile(tx, false, "before");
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
  function content(name: string): string {
    const value = plan.get(name);
    if (value === undefined)
      throw new Error("Missing migration content " + name);
    return value;
  }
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
          file.createdAccess = captureFileAccessSnapshot(source).fingerprint;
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
      const dir = fs.lstatSync(source);
      tx.createdBin = `${dir.dev}:${dir.ino}`;
      for (const c of launchers) {
        c.createdAccess = captureFileAccessSnapshot(
          path.join(source, path.basename(c.name)),
        ).fingerprint;
      }
      suffix = prepare();
      publish();
    });
    return suffix;
  }
  const suffix = stage(0);
  const preparing = path.join(dir, "preparing" + suffix);
  moveRoot(root, false);
  reconcile(tx, true, "before", plan);
  reconcile(tx, true, "after");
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
