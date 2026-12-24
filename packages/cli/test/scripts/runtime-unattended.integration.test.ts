import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, it } from "vitest";

const script = fileURLToPath(
  new URL(
    "../../src/templates/trellis/scripts/heap_unattended.py",
    import.meta.url,
  ),
);
const python = process.platform === "win32" ? "python" : "python3";
let root: string;
const file = (...parts: string[]) => path.join(root, ".heap", ...parts);
const ledger = () => file(".runtime", "unattended");
const start = [
  "init",
  "--task",
  "./.heap/tasks/a/",
  "--task",
  "b",
  "--task",
  "c",
  "--depends",
  "b:a",
  "--source",
  "批准 #2",
  "--scope",
  "docs",
  "--allow",
  "plan",
];
const evidence = ["--evidence", "checked effects"];
function run(...args: string[]) {
  return spawnSync(python, ["-IS", script, ...args], {
    cwd: root,
    encoding: "utf8",
  });
}
function ok(...args: string[]): unknown {
  const p = run(...args);
  expect(p.status, p.stderr).toBe(0);
  expect(p.stderr).toBe("");
  return JSON.parse(p.stdout);
}
function refused(...args: string[]) {
  const p = run(...args);
  expect(p.status).toBe(1);
  expect(p.stdout).toBe("");
  expect(p.stderr).not.toContain("Traceback");
  return p.stderr;
}
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-runtime-unattended-"));
  for (const id of ["a", "b", "c"]) {
    fs.mkdirSync(file("tasks", id), { recursive: true });
    fs.writeFileSync(file("tasks", id, "task.json"), JSON.stringify({ id }));
  }
  fs.writeFileSync(
    path.join(root, "socket.py"),
    "raise RuntimeError('project import')",
  );
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it("publishes one claim, preserves it across isolation and releases dependencies", async () => {
  const first = ok("--brief", ...start);
  expect(ok("next", "--brief")).toEqual(first);
  expect(fs.readdirSync(ledger())).toHaveLength(1);
  const begin = () =>
    promisify(execFile)(python, ["-IS", script, "begin", "a", "plan"], {
      cwd: root,
    });
  const results = await Promise.allSettled([begin(), begin()]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(fs.readdirSync(ledger())).toHaveLength(2);
  expect(ok("next", "--brief")).toMatchObject({
    stop: "Reconcile active claim",
    state: { claims: [{ dir: "a" }] },
  });
  fs.renameSync(file("tasks", "a"), file("tasks", "gone"));
  expect(ok("next")).toMatchObject({ next: { dir: "c" } });
  ok("block", "a", "--reason", "missing");
  ok("begin", "c", "plan");
  fs.renameSync(file("tasks", "gone"), file("tasks", "a"));
  expect(refused("resume", "a", ...evidence)).toContain("Another step active");
  ok("finish", "c", "plan", ...evidence);
  ok("resume", "a", ...evidence);
  expect(ok("finish", "a", "plan", ...evidence)).toMatchObject({
    next: { dir: "b" },
  });
});

it("requires fresh testing and the same moved directory, preserving JSON digests", () => {
  const testing = file("tasks", "a", "testing.json");
  const record = (revision: string) => {
    const entry = {
      task: "a",
      time: new Date().toISOString(),
      policy: "normal",
      reason: "suite",
      revision,
      source: "default",
      result: "passed",
    };
    fs.writeFileSync(
      testing,
      JSON.stringify({
        history: [
          {
            extra: true,
            ...Object.fromEntries(Object.entries(entry).reverse()),
          },
        ],
      }),
    );
    return createHash("sha256")
      .update(JSON.stringify([entry]))
      .digest("hex");
  };
  ok(...start, "--allow", "archive,commit,verify");
  ok("begin", "a", "verify");
  refused("finish", "a", "verify", ...evidence);
  const hash = record("abc");
  expect(ok("finish", "a", "verify", ...evidence)).toMatchObject({
    next: { action: "commit" },
  });
  const raw = fs.readFileSync(path.join(ledger(), "000000000003.json"), "utf8");
  const snapshot = JSON.parse(raw) as { state: unknown; checksum: string };
  expect(snapshot.checksum).toBe(
    createHash("sha256").update(JSON.stringify(snapshot.state)).digest("hex"),
  );
  expect(raw).toContain("normal:passed:" + hash);
  ok("begin", "a", "commit");
  ok("finish", "a", "commit", ...evidence);
  ok("begin", "a", "archive");
  refused("finish", "a", "archive", ...evidence);
  fs.mkdirSync(file("tasks", "archive", "2026-12"), { recursive: true });
  fs.renameSync(file("tasks", "a"), file("tasks", "archive", "2026-12", "a"));
  expect(ok("finish", "a", "archive", ...evidence)).toMatchObject({
    next: { dir: "b" },
  });
});

it("limits retries and requires revoked claim reconciliation across private mode changes", () => {
  ok(...start, "--retries", "0");
  ok("begin", "a", "plan");
  ok("fail", "a", "plan", "--reason", "blocked", ...evidence);
  expect(refused("resume", "a", ...evidence)).toContain("exhausted");
  ok("begin", "c", "plan");
  fs.writeFileSync(file(".private"), "");
  expect(ok("next")).toMatchObject({ stop: "Private mode changed" });
  refused("finish", "c", "plan", ...evidence);
  ok("revoke", "--reason", "stop");
  expect(refused(...start)).toContain("Reconcile");
  expect(ok(...start, ...evidence)).toMatchObject({ private: true });
});

it("rejects unsafe inputs and damaged or noncontiguous generations without overwriting", () => {
  for (const extra of [
    ["--task", "../d"],
    ["--task", "a"],
    ["--depends", "a:b"],
    ["--expires", "2020-01-01T00:00:00Z"],
    ["--environment", "token=example"],
  ]) {
    expect(refused(...start, ...extra)).not.toContain("example");
  }
  expect(fs.readdirSync(ledger())).toEqual([]);
  ok(...start);
  const checkpoint = path.join(ledger(), "000000000001.json");
  const damaged = fs
    .readFileSync(checkpoint, "utf8")
    .replace("docs", "changed");
  fs.writeFileSync(checkpoint, damaged);
  expect(refused("begin", "a", "plan")).toContain("Damaged checkpoint");
  expect(fs.readFileSync(checkpoint, "utf8")).toBe(damaged);
  fs.renameSync(checkpoint, path.join(ledger(), "000000000002.json"));
  expect(refused("next")).toContain("Missing or unexpected");
});

it.skipIf(process.platform === "win32")(
  "refuses linked inputs and dual roots",
  () => {
    fs.symlinkSync(file("tasks", "a"), file("tasks", "alias"));
    refused(...start, "--task", "alias");
    fs.linkSync(file("tasks", "a", "task.json"), file("copy"));
    expect(refused(...start)).toContain("unsafe file");
    fs.mkdirSync(path.join(root, ".trellis"));
    expect(refused(...start)).toContain("Legacy or dual");
  },
);
