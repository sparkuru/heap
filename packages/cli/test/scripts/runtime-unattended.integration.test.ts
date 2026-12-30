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
const taskScript = fileURLToPath(
  new URL("../../src/templates/trellis/scripts/task.py", import.meta.url),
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
function taskTesting(...args: string[]) {
  const p = spawnSync(python, ["-B", taskScript, "testing", "--task", "a", ...args], {
    cwd: root,
    encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PYTHONUTF8: "1" },
  });
  expect(p.status, p.stderr).toBe(0);
  return p.stdout;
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

it("describes optional skips without waiving required checks", () => {
  const output = taskTesting("--set", "skip");
  expect(output).toMatch(/skip only optional.*automatic tests/i);
  expect(output).toMatch(/mandatory.*project.*workflow.*TDD/i);
  expect(output).toMatch(/required check.*forbidden.*conflict.*pause/i);
});

it.each([
  ["task", "passed"],
  ["task", "skipped"],
  ["project", "passed"],
])("accepts fresh %s skip policy evidence as %s without changing its result", (source, result) => {
  if (source === "task") taskTesting("--set", "skip");
  else fs.writeFileSync(file("config.yaml"), "testing_policy: skip\n");
  ok("init", "--task", "a", "--source", "approval", "--scope", "checks", "--allow", "verify,commit");
  ok("begin", "a", "verify");
  taskTesting("--record", "skipped", "--reason", "optional tests omitted");
  if (result === "passed") {
    taskTesting("--record", "passed", "--reason", "mandatory check passed");
  }

  expect(ok("finish", "a", "verify", ...evidence)).toMatchObject({
    next: { dir: "a", action: "commit" },
    state: { tasks: [{ done: [{ action: "verify", testing: expect.stringMatching(
      new RegExp(`^skip:${result}:[a-f0-9]{64}$`),
    ) }] }] },
  });

  if (result === "passed") {
    const testing = file("tasks", "a", "testing.json");
    const saved = JSON.parse(fs.readFileSync(testing, "utf8")) as {
      history: { reason: string }[];
    };
    saved.history[0].reason = "optional tests changed";
    fs.writeFileSync(testing, JSON.stringify(saved));
    expect(ok("next")).toMatchObject({
      next: null,
      blocked: [{ dir: "a", reason: expect.stringMatching(/testing changed/i) }],
    });
  }
});

it.each([
  ["skip", "failed"],
  ["normal", "skipped"],
  ["focused", "skipped"],
])("rejects a latest %s/%s result despite an earlier pass", (policy, result) => {
  taskTesting("--set", policy);
  ok("init", "--task", "a", "--source", "approval", "--scope", "checks", "--allow", "verify");
  ok("begin", "a", "verify");
  taskTesting("--record", "passed", "--reason", "earlier check");
  taskTesting("--record", result, "--reason", "latest check");
  const generations = fs.readdirSync(ledger());
  expect(refused("finish", "a", "verify", ...evidence)).toMatch(/matching.*testing evidence/i);
  expect(fs.readdirSync(ledger())).toEqual(generations);
});

it("keeps freshness, task, policy, source and future-time guards under skip", () => {
  taskTesting("--set", "skip");
  taskTesting("--record", "passed", "--reason", "before verify");
  ok("init", "--task", "a", "--source", "approval", "--scope", "checks", "--allow", "verify");
  ok("begin", "a", "verify");
  expect(refused("finish", "a", "verify", ...evidence)).toMatch(/fresh.*after begin/i);
  taskTesting("--record", "passed", "--reason", "required check");

  const testing = file("tasks", "a", "testing.json");
  const valid = fs.readFileSync(testing, "utf8");
  const generations = fs.readdirSync(ledger());
  for (const change of [
    { task: "b" },
    { policy: "normal" },
    { source: "project" },
    { time: new Date(Date.now() + 60_000).toISOString() },
  ]) {
    const state = JSON.parse(valid) as { history: Record<string, unknown>[] };
    Object.assign(state.history[state.history.length - 1], change);
    fs.writeFileSync(testing, JSON.stringify(state));
    expect(refused("finish", "a", "verify", ...evidence)).toMatch(/matching.*testing evidence/i);
    expect(fs.readdirSync(ledger())).toEqual(generations);
  }
  fs.writeFileSync(testing, valid);
  expect(ok("finish", "a", "verify", ...evidence)).toMatchObject({
    state: { tasks: [{ done: [{ testing: expect.stringMatching(/^skip:passed:/) }] }] },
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
