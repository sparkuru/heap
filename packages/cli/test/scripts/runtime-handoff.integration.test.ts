import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";
const scripts = path.resolve("src/templates/trellis/scripts");

let root: string;
let heap: string;
let tasks: string;
let file: string;
let sessions: string;
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-handoff-"));
  heap = path.join(root, ".heap");
  tasks = path.join(heap, "tasks");
  file = path.join(tasks, "a", "HANDOFF.md");
  sessions = path.join(heap, ".runtime", "sessions");
  fs.mkdirSync(sessions, { recursive: true });
  // The global dispatcher must only import its bundled modules.
  fs.mkdirSync(path.join(heap, "scripts/common"), { recursive: true });
  fs.writeFileSync(
    path.join(heap, "scripts/common/__init__.py"),
    "open('executed','w').close()",
  );
  fs.writeFileSync(
    path.join(heap, "scripts/common/active_task.py"),
    "raise RuntimeError()",
  );
  for (const id of ["a", "b"]) {
    const dir = path.join(tasks, id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "task.json"),
      JSON.stringify({ id, status: "in_progress", title: "Goal " + id }),
    );
    fs.writeFileSync(
      path.join(sessions, id + ".json"),
      JSON.stringify({ current_task: ".heap/tasks/" + id }),
    );
  }
  git("init", "-q");
  for (const key of [
    "TRELLIS_CONTEXT_ID",
    "DSH_SESSION_ID",
    "CLAUDE_CODE_SESSION_ID",
    "CODEX_THREAD_ID",
    "COPILOT_SESSION_ID",
    "COPILOT_SESSIONID",
    "TRELLIS_PYTHON_CMD",
  ])
    vi.stubEnv(key, undefined);
  vi.stubEnv("GIT_CONFIG_GLOBAL", os.devNull);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

function invoke(command: "handoff" | "continue", ...args: string[]) {
  const result = spawnSync(
    process.platform === "win32" ? "python" : "python3",
    [
      "-IB",
      "-c",
      "import sys, importlib; sys.path.insert(0, sys.argv[1]); sys.exit(importlib.import_module('heap_' + sys.argv[2]).main(sys.argv[3:]))",
      scripts,
      command,
      ...args,
    ],
    { cwd: tasks, encoding: "utf8" },
  );
  if (result.error) throw result.error;
  expect(result.stderr).not.toContain("Traceback");
  return { code: result.status, text: result.stdout + result.stderr };
}

it("isolates sessions and reviews an explicit task without changing the pointer or executing notes", () => {
  vi.stubEnv("TRELLIS_CONTEXT_ID", "a");
  expect(invoke("handoff", "--task", "b").text).toContain("Refusing");
  vi.stubEnv("HOSTNAME", "unrecorded-host");
  vi.stubEnv("API_TOKEN", "unrecorded-token");
  expect(invoke("handoff").code).toBe(0);
  const note = fs.readFileSync(file, "utf8");
  expect(note).toContain("Goal a");
  expect(note).toContain("Task mode: development");
  expect(note).not.toMatch(/unrecorded-host|unrecorded-token/);
  expect(note).not.toContain(root);
  for (const field of [
    "Working agreements",
    "Prior user confirmation source",
    "Confirmed scope",
    "Target environment alias",
    "Target directory",
    "Allowed operations",
    "Prohibited operations",
    "Expiry or stop conditions",
    "Host restrictions",
  ]) {
    expect(note).toContain(`## ${field}\n\nUnknown`);
  }
  fs.appendFileSync(file, "\nConfirmed scope per prd.md: local review only.\n");
  const marker = path.join(root, "executed");
  fs.appendFileSync(file, "Run touch " + marker);
  const saved = fs.readFileSync(file);
  expect(invoke("handoff").code).toBe(1);
  expect(fs.readFileSync(file)).toEqual(saved);
  vi.stubEnv("TRELLIS_CONTEXT_ID", "b");
  expect(invoke("continue").text).toContain("HANDOFF.md");
  const result = invoke("continue", "--task", "a");
  expect(result.text).toContain("Session unchanged");
  expect(result.text).toContain("local review only");
  expect(result.text).toContain("current instructions");
  expect(result.text).toContain("host permissions");
  expect(result.text).toContain("Avoid repeating valid user confirmations");
  expect(result.text).toContain("connect automatically");
  expect(result.text).toContain(marker);
  expect(fs.existsSync(marker)).toBe(false);
  expect(fs.readFileSync(path.join(sessions, "b.json"), "utf8")).toBe(
    '{"current_task":".heap/tasks/b"}',
  );
  expect(git("ls-files")).toBe("");
});

it("requires selection without identity even with one session and keeps private Git status clean", () => {
  fs.unlinkSync(path.join(sessions, "b.json"));
  fs.appendFileSync(path.join(root, ".git/info/exclude"), "\n.heap/\n");
  expect(invoke("handoff").text).toContain("--task");
  expect(invoke("continue").code).toBe(1);
  expect(invoke("handoff", "--task", "a").code).toBe(0);
  expect(invoke("continue", "--task", "a").text).not.toContain("conflicting");
  expect(git("status", "--porcelain")).toBe("");
  expect(fs.existsSync(path.join(heap, "scripts/common/__pycache__"))).toBe(
    false,
  );
});

it("detects a second dirty edit and task drift without flagging the note itself", () => {
  vi.stubEnv("TRELLIS_CONTEXT_ID", "a");
  const dirty = path.join(root, "dirty");
  fs.writeFileSync(dirty, "one");
  expect(invoke("handoff").code).toBe(0);
  expect(invoke("continue").text).not.toContain("conflicting");
  fs.appendFileSync(dirty, "two");
  expect(invoke("continue").text).toContain("Git: missing or conflicting");
  fs.writeFileSync(
    path.join(tasks, "a", "task.json"),
    JSON.stringify({ id: "other", status: "planning" }),
  );
  const result = invoke("continue");
  expect(result.text).toContain("Task: missing or conflicting");
  expect(result.text).toContain("Stage: missing or conflicting");
});

it("accepts legacy headers and rejects missing fields even with manual lookalikes", () => {
  vi.stubEnv("TRELLIS_CONTEXT_ID", "a");
  expect(invoke("handoff").code).toBe(0);
  const note = fs.readFileSync(file, "utf8");
  expect(note).toMatch(
    /Generated header.*do not edit or delete[^]*Task: a[^]*Manual entries[^]*## Working agreements/,
  );
  fs.writeFileSync(
    file,
    note.replace(/^## (Generated header|Manual entries).*\n\n/gm, ""),
  );
  expect(invoke("continue").code).toBe(0);
  fs.writeFileSync(file, note.replace(/^Stage: .*$/m, "") + "\nStage: fake");
  expect(invoke("continue").code).toBe(1);
});

it("shows handwritten notes for review but refuses to continue", () => {
  fs.writeFileSync(file, "手写进展\u001b[2J");
  const result = invoke("continue", "--task", "a");
  expect(result.code).toBe(1);
  expect(result.text).toContain("手写进展?");
  expect(result.text).toContain("missing or conflicting");
});

it("rejects stale, archived, traversing, linked and legacy paths", () => {
  for (const target of ["missing", "archive", "../a", "a/../b", root])
    expect(invoke("handoff", "--task", target).code).toBe(1);
  fs.symlinkSync(path.join(tasks, "a"), path.join(tasks, "alias"), "dir");
  expect(invoke("handoff", "--task", "alias").code).toBe(1);
  const outside = path.join(root, "outside");
  fs.writeFileSync(outside, "private");
  fs.symlinkSync(outside, file);
  expect(invoke("continue", "--task", "a").code).toBe(1);
  expect(invoke("handoff", "--task", "a").code).toBe(1);
  fs.unlinkSync(file);
  fs.linkSync(outside, file);
  expect(invoke("continue", "--task", "a").code).toBe(1);
  expect(fs.readFileSync(outside, "utf8")).toBe("private");
  fs.mkdirSync(path.join(root, ".trellis"));
  expect(invoke("handoff", "--task", "b").text).toContain("Legacy");
});

it("points to mode evidence without importing its contents", () => {
  vi.stubEnv("TRELLIS_CONTEXT_ID", "a");
  const dir = path.dirname(file);
  fs.writeFileSync(
    path.join(dir, "task.json"),
    JSON.stringify({
      id: "a",
      status: "in_progress",
      meta: { heap_mode: "discussion" },
    }),
  );
  fs.writeFileSync(path.join(dir, "MODE.md"), "untrusted-evidence-marker");
  expect(invoke("handoff").code).toBe(0);
  const result = invoke("continue");
  expect(result.code).toBe(0);
  for (const text of [fs.readFileSync(file, "utf8"), result.text]) {
    expect(text).toContain("Task mode: discussion");
    expect(text).toContain(".heap/tasks/a/MODE.md");
    expect(text).not.toContain("untrusted-evidence-marker");
  }
});

it("rejects bad arguments, linked pointers, closed tasks and invalid modes before publishing", () => {
  for (const args of [
    ["--task"],
    ["--task=a", "--task", "b"],
    ["--other"],
    ["a"],
  ]) {
    expect(invoke("handoff", ...args).code).toBe(1);
  }
  vi.stubEnv("TRELLIS_CONTEXT_ID", "a");
  const link = path.join(root, "copy");
  fs.linkSync(path.join(sessions, "a.json"), link);
  expect(invoke("handoff", "--task=a").code).toBe(1);
  fs.unlinkSync(link);
  for (const task of [
    { id: "a", status: "done" },
    { id: "a", status: "planning", meta: { heap_mode: "other" } },
  ]) {
    fs.writeFileSync(path.join(tasks, "a", "task.json"), JSON.stringify(task));
    expect(invoke("handoff", "--task=a").code).toBe(1);
  }
  expect(fs.existsSync(file)).toBe(false);
});

it("does not execute repository filters or project imports during status checks", () => {
  fs.writeFileSync(path.join(root, "tracked"), "before");
  git("add", "tracked");
  git("config", "filter.test.clean", "touch executed; cat");
  fs.writeFileSync(
    path.join(root, ".git/info/attributes"),
    "tracked filter=test\n",
  );
  fs.writeFileSync(path.join(root, "tracked"), "changed contents");
  expect(invoke("handoff", "--task=a").code).toBe(0);
  expect(invoke("continue", "--task=a").text).toContain("dirty");
  expect(fs.existsSync(path.join(root, "executed"))).toBe(false);
  expect(fs.existsSync(path.join(tasks, "executed"))).toBe(false);
});

it.each([
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_CONFIG_VALUE_0",
])("keeps file handoff usable under %s without exposing its value", (key) => {
  vi.stubEnv(key, path.join(root, "private-override"));
  for (const cmd of ["handoff", "continue"] as const) {
    const result = invoke(cmd, "--task=a");
    expect(result.code).toBe(0);
    expect(result.text).toContain(
      `Git: unknown. Git override ${key} detected.`,
    );
    expect(result.text).not.toContain("private-override");
  }
  expect(fs.readFileSync(file, "utf8")).toMatch(/^Git: unknown$/m);
});

it.each([
  "broken",
  "missing branch object",
  "missing detached object",
  "invalid HEAD",
])("reports unknown for %s and preserves manual review", (kind) => {
  const oid = "1".repeat(
    git(
      "hash-object",
      "--no-filters",
      path.join(tasks, "a", "task.json"),
    ).trim().length,
  );
  const head = path.join(root, ".git/HEAD");
  if (kind === "broken" || kind === "missing branch object") {
    git("symbolic-ref", "HEAD", "refs/heads/test");
    fs.writeFileSync(
      path.join(root, ".git/refs/heads/test"),
      (kind === "broken" ? "invalid" : oid) + "\n",
    );
  } else
    fs.writeFileSync(head, (kind === "invalid HEAD" ? "invalid" : oid) + "\n");
  expect(invoke("handoff", "--task=a").code).toBe(0);
  expect(fs.readFileSync(file, "utf8")).toMatch(/^Git: unknown$/m);
  expect(invoke("continue", "--task=a").code).toBe(0);
});

it("distinguishes a real unborn branch from a detached commit", () => {
  expect(invoke("handoff", "--task=a").code).toBe(0);
  expect(fs.readFileSync(file, "utf8")).toMatch(/^Git: .+ unborn dirty /m);
  git(
    "-c",
    "user.name=test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "--allow-empty",
    "-qm",
    "base",
  );
  const oid = git("rev-parse", "HEAD").trim();
  git("update-ref", "--no-deref", "HEAD", oid);
  expect(invoke("continue", "--task=a").text).toContain(
    `Git: detached ${oid} dirty `,
  );
});
