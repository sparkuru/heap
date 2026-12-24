import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ledger } from "../fixtures/p8/utils/fork-store.js";

const cwd = process.cwd();
let tmp: string;
function git(...args: string[]): string {
  return execFileSync(
    "git",
    [
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "user.name=Test",
      "-c",
      "commit.gpgSign=false",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { encoding: "utf8" },
  ).trim();
}
function commit(...files: string[]): void {
  git("add", "--", ...files);
  git("commit", "-qm", "fixture");
}
const init = { base: "origin-point", upstream: "incoming" };
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "heap-fork-"));
  process.chdir(tmp);
  git("init", "-q", "-b", "ours");
  fs.mkdirSync(".heap/tasks/t", { recursive: true });
  fs.writeFileSync(".heap/tasks/t/prd.md", "Keep integration disabled");
  fs.writeFileSync("integration", "old");
  fs.writeFileSync("shared", "base");
  fs.writeFileSync("old", "rename");
  commit("integration", "shared", "old");
  git("tag", init.base);
  git("switch", "-qc", "incoming");
  fs.writeFileSync("integration", "new");
  fs.writeFileSync("shared", "upstream");
  fs.writeFileSync("api", "function checkContract(x) { return x }");
  commit("integration", "shared", "api");
  git("switch", "-q", "ours");
  fs.unlinkSync("integration");
  fs.renameSync("old", "new");
  commit("integration", "old", "new");
  fs.writeFileSync("shared", "local");
  fs.writeFileSync("caller.test", "checkContract(false)");
  commit("shared", "caller.test");
});
afterEach(() => {
  process.chdir(cwd);
  fs.rmSync(tmp, { recursive: true, force: true });
});
const script = fileURLToPath(
  new URL("../../src/templates/trellis/scripts/heap_fork.py", import.meta.url),
);
function heap(...args: string[]) {
  return spawnSync("python3", ["-I", "-S", "-B", script, ...args.slice(1)], {
    cwd: tmp,
    encoding: "utf8",
  });
}
function runFork(
  command: string,
  options: Record<string, string | boolean> = {},
  id?: string,
): unknown {
  const args = id ? [id] : [];
  for (const [key, value] of Object.entries(options)) {
    args.push("--" + (key === "exitCondition" ? "exit-condition" : key));
    if (typeof value === "string") args.push(value);
  }
  const result = heap("fork", command, ...args);
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}
const forkInit = [
  "fork",
  "init",
  "--base",
  init.base,
  "--upstream",
  init.upstream,
  "--version",
];

it("persists the fork version and reads it in a separate review process", () => {
  const origin = { type: "init", version: "fork-v1" };
  const result = heap(...forkInit, origin.version);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject(origin);
  expect(ledger().history).toMatchObject([origin]);

  const review = heap("fork", "review");
  expect(review.status, review.stderr).toBe(0);
  expect(JSON.parse(review.stdout)).toMatchObject({ type: "review", origin });
});

it("rejects a missing fork version label before recording history", () => {
  const result = heap(...forkInit);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("--version <label>");
  expect(result.stderr).toContain("argument missing");
  expect(fs.existsSync(".heap/fork")).toBe(false);
});

it("captures HEAD intent once, compares both sides and preserves staged and unstaged work", () => {
  expect(runFork("init", { ...init, version: "1.0" })).toMatchObject({
    version: "1.0",
  });
  fs.writeFileSync("shared", "staged");
  git("add", "shared");
  fs.writeFileSync("shared", "unstaged");
  const index = fs.readFileSync(".git/index");
  const annotation = {
    task: ".heap/tasks/t",
    reason: "keep API",
    category: "temporary",
  };
  expect(() => runFork("capture", annotation)).toThrow(/exit-condition/);
  const capture = { ...annotation, exitCondition: "upstream supports false" };
  runFork("capture", capture);
  runFork("capture", capture);
  fs.writeFileSync(".heap/fork/notes.md", "manual");
  const report = runFork("review");
  expect(report).toMatchObject({
    sync: null,
    dirty: expect.arrayContaining(["MM shared"]),
    annotations: [{ commit: git("rev-parse", "HEAD"), reason: "keep API" }],
    items: [
      { kind: "upstream-only", candidates: [{ common: ["checkContract"] }] },
      { kind: "local-deletion" },
      { kind: "shared" },
    ],
    localOnly: expect.arrayContaining([
      expect.objectContaining({ from: "old", path: "new" }),
    ]),
  });
  expect(runFork("review")).toEqual(report);
  expect(ledger().history.map((e) => e.type)).toEqual([
    "init",
    "capture",
    "review",
  ]);
  expect(fs.readFileSync(".heap/fork/notes.md", "utf8")).toBe("manual");
  expect(fs.readFileSync(".git/index")).toEqual(index);
  expect(fs.readFileSync("shared", "utf8")).toBe("unstaged");
});
it("requires approval and fresh tips, resumes partial outcomes and retains rejection after sync", () => {
  runFork("init", init);
  const { pending } = runFork("review") as { pending: string[] };
  const [first, ...rest] = pending;
  const keep = {
    action: "keep",
    reason: "removed by design",
    category: "rejected",
    scope: "one path",
  };
  const outcome = { ...keep, result: "verified", evidence: "checked deletion" };
  expect(() => runFork("decide", outcome, first)).toThrow(/approval/);
  runFork("decide", { ...keep, confirm: true }, first);
  fs.writeFileSync("extra", "local");
  commit("extra");
  expect(() => runFork("decide", outcome, first)).toThrow(/stale/);
  expect(runFork("review")).toMatchObject({ pending });
  expect(() =>
    runFork("decide", { ...outcome, scope: "everything" }, first),
  ).toThrow(/approval/);
  runFork("decide", outcome, first);
  expect(runFork("review")).toMatchObject({ pending: rest, sync: null });
  expect(() => runFork("sync-point", { confirm: true })).toThrow(/pending/);
  for (const id of rest) {
    runFork("decide", { ...keep, confirm: true }, id);
    runFork("decide", outcome, id);
  }
  expect(() => runFork("sync-point")).toThrow(/confirm/);
  const sync = runFork("sync-point", { confirm: true });
  expect(runFork("review")).toMatchObject({
    sync,
    pending: [],
    decisions: expect.arrayContaining([
      expect.objectContaining({
        decision: expect.objectContaining({ category: "rejected" }),
      }),
    ]),
  });
});
it("fails closed on credentials, unsafe paths, legacy roots and edited records", () => {
  expect(() =>
    runFork("init", { ...init, upstream: "https://me:pass@host/x" }),
  ).toThrow(/credential/);
  expect(() => runFork("init", { ...init, base: "--help" })).toThrow();
  fs.mkdirSync(".trellis");
  expect(() => runFork("init", init)).toThrow(/heap project/);
  fs.rmdirSync(".trellis");
  fs.symlinkSync(tmp, ".heap/fork", "dir");
  expect(() => runFork("init", init)).toThrow(/Unsafe/);
  fs.unlinkSync(".heap/fork");
  runFork("init", init);
  expect(() => runFork("capture", { task: "../outside" })).toThrow();
  expect(() => runFork("capture", { reason: "token=hidden" })).toThrow();
  fs.appendFileSync(".heap/fork/00000001.json", "note");
  expect(() => runFork("review")).toThrow(/Restore/);
});

it("keeps deferred items across upstream advances and rejects stale sync", () => {
  runFork("init", init);
  const { pending } = runFork("review") as { pending: string[] };
  const options = {
    action: "defer",
    scope: "api",
    reason: "waiting for tests",
  };
  runFork("decide", { ...options, confirm: true }, pending[0]);
  runFork(
    "decide",
    { ...options, result: "deferred", evidence: "missing tests" },
    pending[0],
  );
  git("switch", "-q", "incoming");
  fs.writeFileSync("another", "next");
  commit("another");
  git("switch", "-q", "ours");
  expect(() => runFork("sync-point", { confirm: true })).toThrow(/stale/);
  expect(runFork("review")).toMatchObject({
    pending: expect.arrayContaining(pending),
    sync: null,
  });
  expect(() => runFork("sync-point", { confirm: true })).toThrow(/pending/);
});

it("carries deletion and decisions across sync, rename and eventual local restoration", () => {
  runFork("init", init);
  const first = runFork("review") as { items: { id: string; kind: string }[] };
  const removed = first.items.find((i) => i.kind === "local-deletion")?.id;
  expect(removed).toBeDefined();
  for (const { id } of first.items) {
    const opts = {
      action: "keep",
      reason: "disabled integration",
      category: "rejected",
      scope: "one file",
    };
    runFork("decide", { ...opts, confirm: true }, id);
    runFork("decide", { ...opts, result: "verified", evidence: "checked" }, id);
  }
  runFork("sync-point", { confirm: true });
  git("switch", "-q", "incoming");
  fs.writeFileSync("integration", "changed");
  fs.writeFileSync("binary", Buffer.from([0, 255, 254]));
  commit("integration", "binary");
  git("switch", "-q", "ours");
  const priorDecisions = expect.arrayContaining([
    expect.objectContaining({
      id: removed,
      decision: expect.objectContaining({
        category: "rejected",
        reason: "disabled integration",
        result: "verified",
      }),
    }),
  ]);
  const second = runFork("review");
  expect(second).toMatchObject({
    items: [
      { kind: "upstream-only", priorDecisions: [] },
      { kind: "local-deletion", shared: [], priorDecisions },
    ],
    pending: [expect.any(String), expect.any(String)],
  });
  const count = ledger().history.length;
  expect(runFork("review")).toEqual(second);
  expect(ledger().history).toHaveLength(count);
  git("switch", "-q", "incoming");
  fs.renameSync("integration", "renamed");
  commit("integration", "renamed");
  git("switch", "-q", "ours");
  expect(runFork("review")).toMatchObject({
    items: expect.arrayContaining([
      expect.objectContaining({
        kind: "local-deletion",
        change: expect.objectContaining({ path: "renamed" }),
        priorDecisions,
      }),
    ]),
  });
  fs.writeFileSync("integration", "restored");
  fs.writeFileSync("renamed", "restored");
  commit("integration", "renamed");
  expect(runFork("review")).toMatchObject({
    items: [
      { kind: "upstream-only" },
      { kind: "shared", priorDecisions },
      { kind: "shared", priorDecisions },
    ],
  });
});

it("limits repeated paths to latest evidence while retaining upstream IDs", () => {
  fs.appendFileSync("caller.test", "checkContract(true)");
  fs.appendFileSync("shared", " more");
  commit("caller.test", "shared");
  git("switch", "-q", "incoming");
  fs.appendFileSync("api", " // changed");
  fs.appendFileSync("shared", " more");
  commit("api", "shared");
  git("switch", "-q", "ours");
  runFork("init", init);
  expect(runFork("review")).toMatchObject({
    items: [
      { candidates: [] },
      {},
      { shared: [{ path: "shared" }] },
      { candidates: [{ common: ["checkContract"] }] },
      { shared: [{ path: "shared" }] },
    ],
  });
});

it("reads a legacy chain, disables Git filters and rejects unsafe ledger entries", () => {
  const base = git("rev-parse", init.base);
  ledger().append({
    type: "init",
    base,
    baseRef: init.base,
    ref: init.upstream,
    local: git("rev-parse", "HEAD"),
    upstream: git("rev-parse", init.upstream),
  });
  fs.writeFileSync(".gitattributes", "shared filter=probe\n");
  git("config", "filter.probe.clean", "touch EXECUTED && cat");
  git("config", "filter.probe.required", "true");
  fs.appendFileSync("shared", "dirty");
  expect(runFork("review")).toMatchObject({
    dirty: expect.arrayContaining([" M shared"]),
  });
  expect(fs.existsSync("EXECUTED")).toBe(false);
  const file = ".heap/fork/00000002.json";
  fs.linkSync(file, "alias");
  expect(() => runFork("review")).toThrow(/Unsafe/);
  fs.unlinkSync("alias");
  fs.renameSync(file, ".heap/fork/00000003.json");
  expect(() => runFork("review")).toThrow(/incomplete/);
});

it("keeps the first writer's record when another writer claims the same slot", () => {
  runFork("init", init);
  execFileSync("python3", [
    "-I",
    "-S",
    "-B",
    "-c",
    String.raw`
import runpy, sys
module = runpy.run_path(sys.argv[1])
stale = module["Ledger"]()
assert module["main"](["capture", "--reason", "first"]) == 0
try:
    stale.append({**stale.history[0], "version": "second"})
except FileExistsError:
    pass
else:
    raise AssertionError("stale write succeeded")
`,
    script,
  ]);
  expect(fs.readdirSync(".heap/fork").sort()).toEqual([
    "00000001.json",
    "00000002.json",
  ]);
  expect(ledger().history[1]).toMatchObject({
    type: "capture",
    annotation: { reason: "first" },
  });
});
