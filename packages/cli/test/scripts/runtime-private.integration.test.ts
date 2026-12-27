import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { init } from "../../src/commands/init.js";

const entry = path.resolve("src/templates/trellis/scripts/heap.py");
let tmp: string, cwd: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "heap-private-"));
  cwd = path.join(tmp, "business");
  fs.mkdirSync(cwd);
  vi.stubEnv("HOME", tmp);
  vi.stubEnv("USERPROFILE", tmp);
  vi.stubEnv("HEAP_CONTEXT_ID", undefined);
  vi.stubEnv("TRELLIS_CONTEXT_ID", undefined);
  vi.stubEnv("DSH_SESSION_ID", undefined);
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", undefined);
  vi.stubEnv("CODEX_THREAD_ID", "native");
  vi.spyOn(process, "cwd").mockReturnValue(cwd);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function run(...args: string[]) {
  return spawnSync("python3", ["-IS", entry, "--distribution", ...args], {
    cwd,
    encoding: "utf8",
  });
}

function heap(...args: string[]) {
  const result = run(...args);
  expect(result.status, result.stderr + result.stdout).toBe(0);
  return result.stdout.trim();
}

function minimal(id: string) {
  return JSON.parse(
    heap("context", "--minimal", "--json", "--host", "codex", "--session", id),
  );
}

it("keeps business Git unchanged and scopes private history and native sessions", async () => {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8" });
  git("init", "-q");
  git("remote", "add", "origin", "https://example.invalid/test");
  const file = path.join(cwd, "prd.md");
  fs.writeFileSync(file, "base");
  git("add", ".");
  git(
    "-c",
    "user.name=T",
    "-c",
    "user.email=t@example.invalid",
    "commit",
    "-qm",
    "base",
  );
  fs.writeFileSync(file, "staged");
  git("add", ".");
  fs.writeFileSync(file, "dirty");
  fs.writeFileSync(path.join(cwd, "AGENTS.md"), "mine");
  const snapshot = () => [
    git("rev-parse", "HEAD"),
    git("remote", "-v"),
    git("status", "--porcelain=v2"),
    ...[".git/index", ".git/info/exclude", "prd.md", "AGENTS.md"].map((f) =>
      fs.readFileSync(path.join(cwd, f)),
    ),
    fs.readdirSync(cwd),
  ];
  const before = snapshot();
  await init({ private: true, user: "tester", codex: true });
  await expect(init({ yes: true })).rejects.toThrow("Shared");
  const { knowledge_root: knowledge, state_root: state } = JSON.parse(
    heap("probe"),
  );
  expect(fs.existsSync(path.join(state, ".developer"))).toBe(true);
  expect(fs.existsSync(path.join(knowledge, "spec/backend/index.md"))).toBe(
    true,
  );
  expect(heap("context", "--mode", "phase")).toContain("Phase");
  expect(
    fs.readFileSync(path.join(knowledge, "workflow.md"), "utf8"),
  ).toContain("heap context --mode packages");
  const task = heap(
    "task",
    "create",
    "secret",
    "--description",
    "private work",
  );
  heap("task", "start", task, "--allow-empty-context");
  expect(minimal("native")).toEqual({
    status: "private",
    phase: "in_progress",
    bound: true,
  });
  expect(minimal("fresh")).toEqual({
    status: "private",
    phase: "no_task",
    bound: false,
  });
  heap("todo", "add", "other");
  heap("handoff");
  expect(heap("continue")).toContain("secret");
  const older = path.join(knowledge, "workspace/tester/journal-0.md");
  fs.writeFileSync(older, "unrelated draft");
  heap("session", "--title", "record");
  heap("task", "archive", task, "--skip-branch-validation");
  expect(minimal("native").bound).toBe(false);
  const history = heap("history", "log");
  expect(history.match(/Business-HEAD:/g)).toHaveLength(3);
  expect(history).toContain(git("rev-parse", "HEAD").trim());
  expect(heap("history", "status")).toMatch(/^\?\? todo\//);
  expect(heap("history", "status")).toContain(
    "?? workspace/tester/journal-0.md",
  );
  expect(snapshot()).toEqual(before);
}, 20000);

it("distinguishes unavailable private bindings from absent pointers without disclosing records", async () => {
  await init({ private: true, user: "tester" });
  const { knowledge_root: knowledge, state_root: state } = JSON.parse(
    heap("probe"),
  );
  const task = heap("task", "create", "secret", "--description", "private");
  heap("task", "start", task, "--allow-empty-context");
  const pointer = path.join(state, "sessions", "codex_native.json");
  const original = fs.readFileSync(pointer, "utf8");
  const ref = JSON.parse(original).current_task;
  const record = path.join(knowledge, "tasks", path.basename(ref), "task.json");
  const unavailable = () => {
    const result = run(
      "context",
      "--minimal",
      "--json",
      "--host",
      "codex",
      "--session",
      "native",
    );
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toEqual({
      status: "unavailable",
      phase: "unknown",
      bound: false,
    });
  };
  for (const content of [
    "{secret",
    "[]",
    "{}",
    '{"current_task":null}',
    '{"current_task":".heap/tasks/../secret"}',
    '{"current_task":".heap/tasks/missing"}',
    `{"current_task":null,"current_task":${JSON.stringify(ref)}}`,
  ]) {
    fs.writeFileSync(pointer, content);
    unavailable();
    expect(fs.readFileSync(pointer, "utf8")).toBe(content);
  }
  fs.writeFileSync(pointer, original);
  for (const content of [
    "{secret",
    "{}",
    '{"status":"secret"}',
    '{"status":"no_task"}',
    '{"status":"secret","status":"planning"}',
  ]) {
    fs.writeFileSync(record, content);
    unavailable();
    expect(fs.readFileSync(record, "utf8")).toBe(content);
  }
  fs.unlinkSync(record);
  unavailable();
  expect(fs.readFileSync(pointer, "utf8")).toBe(original);
  fs.unlinkSync(pointer);
  expect(minimal("native")).toEqual({
    status: "private",
    phase: "no_task",
    bound: false,
  });
}, 15000);

it("keeps unknown directories read-only and rejects links and pending history failures", async () => {
  fs.writeFileSync(path.join(cwd, "sitecustomize.py"), "raise SystemExit(77)");
  expect(minimal("new").status).toBe("unmanaged");
  expect(fs.existsSync(path.join(tmp, ".heap"))).toBe(false);
  await init({ private: true });
  const { knowledge_root: knowledge } = JSON.parse(heap("probe"));
  const lock = path.join(knowledge, ".git/index.lock");
  fs.writeFileSync(lock, "");
  expect(run("session", "--title", "pending").status).toBe(1);
  fs.unlinkSync(lock);
  heap("history", "retry");
  expect(heap("history", "log")).toContain("record journal");
  fs.symlinkSync(cwd, path.join(knowledge, "tasks", "linked"), "junction");
  expect(run("task", "create", "unsafe", "--description", "test").status).toBe(
    1,
  );
  expect(fs.readdirSync(cwd)).toEqual(["sitecustomize.py"]);
}, 15000);

it("prints only the external workflow from a nested directory and refuses links", async () => {
  await init({ private: true });
  const knowledge = JSON.parse(heap("probe")).knowledge_root;
  const workflow = path.join(knowledge, "workflow.md");
  const nested = path.join(cwd, "nested");
  fs.mkdirSync(nested);
  cwd = nested;
  const content = "# Custom workflow\n\n私有流程\n";
  fs.writeFileSync(workflow, content);
  const before = heap("history", "status");
  const result = run("workflow");
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toBe(content);
  expect(heap("history", "status")).toBe(before);
  expect(fs.readdirSync(cwd)).toEqual([]);
  fs.unlinkSync(workflow);
  fs.symlinkSync(path.join(knowledge, "spec/backend/index.md"), workflow);
  const linked = run("workflow");
  expect(linked.status).toBe(1);
  expect(linked.stdout).toBe("");
}, 15000);

it("isolates lossy private overrides and preserves native bindings", async () => {
  await init({ private: true, user: "tester" });
  const task = heap("task", "create", "isolated", "--description", "work");
  const start = (id: string) => {
    vi.stubEnv("TRELLIS_CONTEXT_ID", id);
    heap("task", "start", task, "--allow-empty-context");
  };
  const current = (id: string) => {
    vi.stubEnv("TRELLIS_CONTEXT_ID", id);
    const result = run("task", "current", "--json");
    return JSON.parse(result.stdout).current_task;
  };

  start("dev:1");
  expect(current("dev_1")).toBeNull();
  expect(current("dev/1")).toBeNull();
  expect(current("dev:1")?.title).toBe("isolated");
  vi.stubEnv("HEAP_CONTEXT_ID", "dev:1");
  expect(current("dev_1")?.title).toBe("isolated");
  vi.stubEnv("HEAP_CONTEXT_ID", "  ");
  expect(current("dev_1")).toBeNull();
  start("dev_1");
  expect(current("dev/1")).toBeNull();
  expect(current(" dev_1 ")).toBeNull();

  const prefix = "x".repeat(160);
  start(prefix + "a");
  expect(current(prefix)).toBeNull();
  expect(current(prefix + "b")).toBeNull();
  expect(current(prefix + "a")?.title).toBe("isolated");

  start("codex_native");
  expect(current("")?.title).toBe("isolated");
  expect(current("  ")?.title).toBe("isolated");
  start("opencode_ses_123");
  vi.stubEnv("HEAP_CONTEXT_ID", undefined);
  vi.stubEnv("TRELLIS_CONTEXT_ID", undefined);
  expect(
    JSON.parse(
      heap(
        "context",
        "--minimal",
        "--json",
        "--host",
        "opencode",
        "--session",
        "ses_123",
      ),
    ).bound,
  ).toBe(true);
}, 15000);
