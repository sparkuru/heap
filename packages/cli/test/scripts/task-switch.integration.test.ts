import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const scripts = path.resolve(__dirname, "../../src/templates/trellis/scripts");
const shellHook = path.resolve(__dirname, "../../src/templates/shared-hooks/inject-shell-session-context.py");
const python = process.platform === "win32" ? "python" : "python3";

function sessionEnv(session: string | null): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !key.endsWith("_PROJECT_DIR") &&
        !/(?:^TRELLIS_CONTEXT_ID$|_SESSION_?ID$|_SESSIONID$|_CONVERSATION_?ID$|_TRANSCRIPT_PATH$|^CODEX_THREAD_ID$)/.test(
          key,
        ),
    ),
  );
  env.TRELLIS_DEVELOPER = "tester";
  if (session) env.TRELLIS_CONTEXT_ID = session;
  return env;
}

function runTask(repo: string, session: string | null, ...args: string[]) {
  return spawnSync(python, [".heap/scripts/task.py", ...args], {
    cwd: repo,
    encoding: "utf-8",
    env: sessionEnv(session),
    timeout: 10_000,
  });
}

function createTask(repo: string, session: string | null, slug: string, ...flags: string[]): string {
  const result = runTask(repo, session, "create", slug, "--description", "test task", "--slug", slug, ...flags);
  expect(result.status, result.stderr || String(result.error)).toBe(0);
  return result.stdout.trim();
}

function taskFile(repo: string, task: string): string {
  return path.join(repo, task, "task.json");
}

function writeStatus(repo: string, task: string, status: unknown): void {
  const file = taskFile(repo, task);
  const data = JSON.parse(fs.readFileSync(file, "utf-8")) as Record<string, unknown>;
  data.status = status;
  fs.writeFileSync(file, JSON.stringify(data));
}

function current(repo: string, session: string): string {
  const result = runTask(repo, session, "current", "--json");
  expect(result.status, result.stderr || String(result.error)).toBe(0);
  return (JSON.parse(result.stdout) as { current_task: { dir: string } }).current_task.dir;
}

describe("task.py active-task switch guard", () => {
  let repo: string;

  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-task-switch-"));
    fs.mkdirSync(path.join(repo, ".heap"), { recursive: true });
    fs.cpSync(scripts, path.join(repo, ".heap", "scripts"), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(repo, { recursive: true, force: true });
  });

  it.each(["planning", "in_progress", "review", "blocked", "unexpected", null])(
    "creates a task without replacing a %s current task",
    (status) => {
      const first = createTask(repo, "one", "first");
      writeStatus(repo, first, status);
      const result = runTask(repo, "one", "create", "second", "--description", "test task", "--slug", "second");
      expect(result.status, result.stderr || String(result.error)).toBe(0);
      expect(result.stderr).toContain("Kept current task");
      expect(result.stderr).toContain("--switch");
      expect(fs.existsSync(taskFile(repo, result.stdout.trim()))).toBe(true);
      expect(current(repo, "one")).toBe(first);
    },
  );

  it.each(["completed", "done"])("allows creation to replace a %s task", (status) => {
    const first = createTask(repo, "one", "first");
    writeStatus(repo, first, status);
    const second = createTask(repo, "one", "second");
    expect(current(repo, "one")).toBe(second);
  });

  it.each(["completed", "done"])("allows start after a %s task", (status) => {
    const first = createTask(repo, "one", "first");
    const second = createTask(repo, "one", "second", "--no-start");
    writeStatus(repo, first, status);
    const result = runTask(repo, "one", "start", second, "--allow-empty-context");
    expect(result.status, result.stderr || String(result.error)).toBe(0);
    expect(current(repo, "one")).toBe(second);
  });

  it.each(["missing", "malformed"])("protects a task with %s metadata", (kind) => {
    const first = createTask(repo, "one", "first");
    const file = taskFile(repo, first);
    if (kind === "missing") fs.unlinkSync(file);
    else fs.writeFileSync(file, "{");
    const second = createTask(repo, "one", "second");
    expect(current(repo, "one")).toBe(first);
    const result = runTask(repo, "one", "start", second, "--allow-empty-context");
    expect(result.status).toBe(1);
    expect(current(repo, "one")).toBe(first);
  });

  it("refuses a different task before status, branch, pointer, or after_start changes", () => {
    const first = createTask(repo, "one", "first");
    const second = createTask(repo, "one", "second");
    fs.writeFileSync(path.join(repo, "hook_probe.py"), "from pathlib import Path\nPath('hook.log').write_text('started')\n");
    fs.writeFileSync(path.join(repo, ".heap", "config.yaml"), `hooks:\n  after_start:\n    - "${python} hook_probe.py"\n`);
    const firstBefore = fs.readFileSync(taskFile(repo, first), "utf-8");
    const secondBefore = fs.readFileSync(taskFile(repo, second), "utf-8");
    const pointer = path.join(repo, ".heap", ".runtime", "sessions", "one.json");
    const pointerBefore = fs.readFileSync(pointer, "utf-8");

    const refused = runTask(repo, "one", "start", second, "--allow-empty-context");
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain(first);
    expect(refused.stderr).toContain("--switch");
    expect(fs.readFileSync(taskFile(repo, first), "utf-8")).toBe(firstBefore);
    expect(fs.readFileSync(taskFile(repo, second), "utf-8")).toBe(secondBefore);
    expect(fs.readFileSync(pointer, "utf-8")).toBe(pointerBefore);
    expect(fs.existsSync(path.join(repo, "hook.log"))).toBe(false);

    const switched = runTask(repo, "one", "start", second, "--switch", "--allow-empty-context");
    expect(switched.status, switched.stderr || String(switched.error)).toBe(0);
    expect(current(repo, "one")).toBe(second);
    expect(JSON.parse(fs.readFileSync(taskFile(repo, second), "utf-8")).status).toBe("in_progress");
    expect(fs.readFileSync(path.join(repo, "hook.log"), "utf-8")).toBe("started");
  });

  it("distinguishes project hook configuration from actual injection", () => {
    const task = createTask(repo, "one", "manual", "--no-start");
    fs.writeFileSync(path.join(repo, task, "implement.jsonl"), '{"file":"README.md"}\n');
    fs.writeFileSync(path.join(repo, "README.md"), "Project context");
    const started = runTask(repo, "one", "start", task);
    expect(started.status, started.stderr).toBe(0);
    expect(started.stdout).toContain("No known project hook configuration detected");
    expect(started.stdout).not.toContain("will now inject");
    expect(started.stdout).toContain(`${python} ./.heap/scripts/task.py list-context ${task}`);
    const listed = runTask(repo, "one", "list-context", task);
    expect(listed.status, listed.stderr).toBe(0);
    expect(listed.stdout).toContain("README.md");

    fs.mkdirSync(path.join(repo, ".codex"));
    fs.writeFileSync(path.join(repo, ".codex/hooks.json"), JSON.stringify({
      hooks: { SubagentStart: [{ hooks: [{ type: "command", command: "python .codex/hooks/inject-subagent-context.py" }] }] },
    }));
    const restarted = runTask(repo, "one", "start", task);
    expect(restarted.status, restarted.stderr).toBe(0);
    expect(restarted.stdout).toContain("Project hook configuration detected");
    expect(restarted.stdout).toContain("Host support, approval and context injection are unverified");
    expect(restarted.stdout).toContain(`list-context ${task}`);
    expect(restarted.stdout).not.toContain("will now inject");
  });

  it("restarts the same task through an absolute alias and keeps --no-start unchanged", () => {
    const first = createTask(repo, "one", "first");
    const restarted = runTask(repo, "one", "start", path.join(repo, first), "--allow-empty-context");
    expect(restarted.status, restarted.stderr || String(restarted.error)).toBe(0);
    const second = createTask(repo, "one", "second", "--no-start");
    expect(current(repo, "one")).toBe(first);
    expect(JSON.parse(fs.readFileSync(taskFile(repo, second), "utf-8")).status).toBe("planning");
  });

  it("still runs after_create while preserving the active task", () => {
    const first = createTask(repo, "one", "first");
    fs.writeFileSync(path.join(repo, "hook_probe.py"), "from pathlib import Path\nPath('hook.log').write_text('created')\n");
    fs.writeFileSync(path.join(repo, ".heap", "config.yaml"), `hooks:\n  after_create:\n    - "${python} hook_probe.py"\n`);
    createTask(repo, "one", "second");
    expect(current(repo, "one")).toBe(first);
    expect(fs.readFileSync(path.join(repo, "hook.log"), "utf-8")).toBe("created");
  });

  it("keeps the context manifest gate when --switch is supplied", () => {
    const first = createTask(repo, "one", "first");
    const second = createTask(repo, "one", "second", "--no-start");
    fs.writeFileSync(path.join(repo, second, "implement.jsonl"), "");
    const result = runTask(repo, "one", "start", second, "--switch");
    expect(result.status).toBe(1);
    expect(current(repo, "one")).toBe(first);
    expect(JSON.parse(fs.readFileSync(taskFile(repo, second), "utf-8")).status).toBe("planning");
  });

  it.each(["before", "after"])("retains shell-ticket identity with --switch %s the task", (position) => {
    const first = createTask(repo, "cursor_bridge", "first");
    const second = createTask(repo, "cursor_bridge", "second", "--no-start");
    const hook = path.join(repo, ".cursor", "hooks", "inject-shell-session-context.py");
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.copyFileSync(shellHook, hook);
    const args = position === "before"
      ? ["start", "--switch", second]
      : ["start", second, "--switch"];
    const command = `${python} .heap/scripts/task.py ${args.join(" ")}`;
    const payload = path.join(repo, "hook-input.json");
    fs.writeFileSync(payload, JSON.stringify({ session_id: "bridge", cwd: repo, command }));
    const inputFd = fs.openSync(payload, "r");
    let hookResult;
    try {
      hookResult = spawnSync(python, [hook], {
        cwd: repo,
        stdio: [inputFd, "pipe", "pipe"],
        encoding: "utf-8",
        env: sessionEnv(null),
        timeout: 10_000,
      });
    } finally {
      fs.closeSync(inputFd);
    }
    expect(hookResult.status, hookResult.stderr || String(hookResult.error)).toBe(0);
    const tickets = path.join(repo, ".heap", ".runtime", "shell-tickets");
    const ticket = JSON.parse(fs.readFileSync(path.join(tickets, fs.readdirSync(tickets)[0]), "utf-8")) as {
      context_key: string;
      subcommands: { task_ref?: string }[];
    };
    expect(ticket.context_key).toBe("cursor_bridge");
    expect(ticket.subcommands[0].task_ref).toBe(second);
    expect(current(repo, "cursor_bridge")).toBe(first);
    const result = runTask(repo, null, ...args);
    expect(result.status, result.stderr || String(result.error)).toBe(0);
    expect(result.stdout).toContain("Source: session:cursor_bridge");
    expect(current(repo, "cursor_bridge")).toBe(second);
  });

  it("replaces a stale pointer on creation and start", () => {
    const first = createTask(repo, "one", "first");
    fs.rmSync(path.join(repo, first), { recursive: true });
    const second = createTask(repo, "one", "second");
    expect(current(repo, "one")).toBe(second);
    const third = createTask(repo, "one", "third", "--no-start");
    fs.rmSync(path.join(repo, second), { recursive: true });
    const started = runTask(repo, "one", "start", third, "--allow-empty-context");
    expect(started.status, started.stderr || String(started.error)).toBe(0);
    expect(current(repo, "one")).toBe(third);
  });

  it("keeps sessions independent and does not infer a pointer without identity", () => {
    const first = createTask(repo, "one", "first");
    const third = createTask(repo, null, "third");
    const started = runTask(repo, null, "start", third, "--allow-empty-context");
    expect(started.status, started.stderr || String(started.error)).toBe(0);
    expect(started.stdout).toContain("degraded mode");
    expect(started.stdout).toContain(`list-context ${third}`);
    expect(current(repo, "one")).toBe(first);
    const second = createTask(repo, "two", "second");
    expect(current(repo, "one")).toBe(first);
    expect(current(repo, "two")).toBe(second);
  });
});
