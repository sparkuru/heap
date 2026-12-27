import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getHooksConfig } from "../../src/templates/codex/index.js";

const scripts = path.resolve(__dirname, "../../src/templates/trellis/scripts");
const sharedHooks = path.resolve(__dirname, "../../src/templates/shared-hooks");
const python = process.platform === "win32" ? "python" : "python3";

type HookEvent = "UserPromptSubmit" | "SubagentStart";
interface HookConfig {
  hooks: Record<HookEvent, { hooks: { command: string }[] }[]>;
}

function testEnv(): NodeJS.ProcessEnv {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !key.endsWith("_PROJECT_DIR") &&
        !/(?:^(?:HEAP|TRELLIS)_CONTEXT_ID$|_SESSION_?ID$|_SESSIONID$|_CONVERSATION_?ID$|_TRANSCRIPT_PATH$|^CODEX_THREAD_ID$)/.test(key),
    ),
  );
  delete env.HEAP_HOOKS;
  delete env.HEAP_DISABLE_HOOKS;
  delete env.TRELLIS_HOOKS;
  delete env.TRELLIS_DISABLE_HOOKS;
  return env;
}

function setupProject(root: string, marker: string): HookConfig {
  const workflow = path.join(root, ".heap");
  fs.mkdirSync(workflow, { recursive: true });
  fs.cpSync(scripts, path.join(workflow, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(workflow, "workflow.md"), `[workflow-state:in_progress]\nFLOW_${marker}\n[/workflow-state:in_progress]\n`);
  const task = path.join(workflow, "tasks", "hook-task");
  fs.mkdirSync(task, { recursive: true });
  fs.writeFileSync(path.join(task, "task.json"), JSON.stringify({ id: "hook-task", status: "in_progress" }));
  fs.writeFileSync(path.join(task, "prd.md"), `# PRD\nCONTEXT_${marker}\n`);
  for (const key of ["codex_hook-session", "claude_hook-session"]) {
    const session = path.join(workflow, ".runtime", "sessions", `${key}.json`);
    fs.mkdirSync(path.dirname(session), { recursive: true });
    fs.writeFileSync(session, JSON.stringify({ current_task: ".heap/tasks/hook-task" }));
  }
  const hookDir = path.join(root, ".codex", "hooks");
  fs.mkdirSync(hookDir, { recursive: true });
  for (const name of ["inject-workflow-state.py", "inject-subagent-context.py"]) {
    fs.copyFileSync(path.join(sharedHooks, name), path.join(hookDir, name));
  }
  const config = JSON.parse(getHooksConfig().replaceAll("{{PYTHON_CMD}}", python)) as HookConfig;
  fs.writeFileSync(path.join(root, ".codex", "hooks.json"), JSON.stringify(config));
  return config;
}

function runCommand(command: string, cwd: string, payload: object) {
  const input = path.join(cwd, ".hook-input.json");
  fs.writeFileSync(input, JSON.stringify(payload));
  const inputFd = fs.openSync(input, "r");
  try {
    return spawnSync(command, {
      cwd,
      shell: true,
      stdio: [inputFd, "pipe", "pipe"],
      encoding: "utf-8",
      env: testEnv(),
      timeout: 15_000,
    });
  } finally {
    fs.closeSync(inputFd);
  }
}

function eventPayload(event: HookEvent, cwd: string, session = "hook-session") {
  return {
    hook_event_name: event,
    cwd,
    session_id: session,
    ...(event === "SubagentStart" ? { agent_type: "heap-implement" } : { prompt: "test" }),
  };
}

function commandFor(config: HookConfig, event: HookEvent): string {
  return config.hooks[event][0].hooks[0].command;
}

describe("hook root resolution", () => {
  let tmp: string;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "trellis hook root "));
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("runs both Codex hooks from the install root and nested Git directories", () => {
    const root = path.join(tmp, "project");
    const config = setupProject(root, "ROOT");
    fs.writeFileSync(path.join(root, "AGENTS.md"), "DO_NOT_INJECT");
    const nested = path.join(root, "packages", "nested repo", "src");
    fs.mkdirSync(nested, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: path.dirname(nested), stdio: "ignore" });
    for (const event of ["UserPromptSubmit", "SubagentStart"] as const) {
      for (const cwd of [root, nested]) {
        const result = runCommand(commandFor(config, event), cwd, eventPayload(event, nested));
        expect(result.status, result.stderr || String(result.error)).toBe(0);
        expect(result.stdout).toContain(event === "UserPromptSubmit" ? "FLOW_ROOT" : "CONTEXT_ROOT");
        expect(result.stdout).toContain("heap context --mode startup");
        expect(result.stdout).not.toContain("DO_NOT_INJECT");
      }
    }
    const other = runCommand(commandFor(config, "SubagentStart"), nested, eventPayload("SubagentStart", nested, "other-session"));
    expect(other.status).toBe(0);
    expect(other.stdout).toBe("");
  });

  it("finds an install inside a larger Git checkout and prefers the nearest heap root", () => {
    const outer = path.join(tmp, "outer repo");
    fs.mkdirSync(outer, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: outer, stdio: "ignore" });
    setupProject(outer, "OUTER");
    const inner = path.join(outer, "packages", "inner project");
    const config = setupProject(inner, "INNER");
    const nested = path.join(inner, "src");
    fs.mkdirSync(nested, { recursive: true });
    for (const event of ["UserPromptSubmit", "SubagentStart"] as const) {
      const result = runCommand(commandFor(config, event), nested, eventPayload(event, nested));
      expect(result.status, result.stderr || String(result.error)).toBe(0);
      expect(result.stdout).toContain(event === "UserPromptSubmit" ? "FLOW_INNER" : "CONTEXT_INNER");
      expect(result.stdout).not.toContain("OUTER");
    }
  });

  it("does not choose an outer hook when the nearer installation lacks one", () => {
    const config = setupProject(tmp, "OUTER");
    const nested = path.join(tmp, "nested");
    fs.mkdirSync(path.join(nested, ".heap"), { recursive: true });
    for (const event of ["UserPromptSubmit", "SubagentStart"] as const) {
      const result = runCommand(commandFor(config, event), nested, eventPayload(event, nested));
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(".codex");
      expect(result.stdout).not.toContain("OUTER");
    }
  });

  it("uses the nearest installation even when only the outer project has hook configuration", () => {
    const config = setupProject(tmp, "OUTER");
    const inner = path.join(tmp, "nested-project");
    setupProject(inner, "INNER");
    const nested = path.join(inner, "src");
    fs.mkdirSync(nested);
    const hook = path.join(inner, ".codex", "hooks", "inject-workflow-state.py");
    fs.writeFileSync(hook, "print('NEAREST_EXECUTABLE')\n");
    fs.unlinkSync(path.join(inner, ".codex", "hooks.json"));
    expect(fs.existsSync(path.join(inner, ".codex", "hooks.json"))).toBe(false);
    const result = runCommand(commandFor(config, "UserPromptSubmit"), nested, eventPayload("UserPromptSubmit", nested));
    expect(result.status, result.stderr || String(result.error)).toBe(0);
    expect(result.stdout.trim()).toBe("NEAREST_EXECUTABLE");
  });

  it("skips an invalid marker and leaves a missing installation as a no-op for the shared hook", () => {
    const project = path.join(tmp, "project");
    const config = setupProject(project, "VALID");
    const nested = path.join(project, "nested");
    fs.mkdirSync(nested);
    fs.writeFileSync(path.join(nested, ".heap"), "not a directory");
    const result = runCommand(commandFor(config, "SubagentStart"), nested, eventPayload("SubagentStart", nested));
    expect(result.status, result.stderr || String(result.error)).toBe(0);
    expect(result.stdout).toContain("CONTEXT_VALID");

    const outside = path.join(tmp, "outside");
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, ".heap"), "not a directory");
    const hook = path.join(project, ".codex", "hooks", "inject-subagent-context.py");
    const missing = runCommand(`${python} "${hook}"`, outside, eventPayload("SubagentStart", outside));
    expect(missing.status).toBe(0);
    expect(missing.stdout).toBe("");
  });

  it("forwards stdin, stdout, stderr and the child exit status", () => {
    const config = setupProject(tmp, "ROOT");
    const nested = path.join(tmp, "nested path");
    fs.mkdirSync(nested);
    const probe = "import sys\nprint(sys.stdin.read())\nprint('probe-stderr', file=sys.stderr)\nsys.exit(37)\n";
    for (const event of ["UserPromptSubmit", "SubagentStart"] as const) {
      const script = event === "UserPromptSubmit" ? "inject-workflow-state.py" : "inject-subagent-context.py";
      fs.writeFileSync(path.join(tmp, ".codex", "hooks", script), probe);
      const result = runCommand(commandFor(config, event), nested, { canary: "stdin-value" });
      expect(result.status).toBe(37);
      expect(result.stdout).toContain("stdin-value");
      expect(result.stderr).toContain("probe-stderr");
    }
  });

  it("does not select an executable using the JSON payload cwd", () => {
    const root = path.join(tmp, "first");
    const other = path.join(tmp, "second");
    const config = setupProject(root, "FIRST");
    setupProject(other, "SECOND");
    fs.writeFileSync(path.join(root, ".codex", "hooks", "inject-workflow-state.py"), "print('FIRST_EXECUTABLE')\n");
    fs.writeFileSync(path.join(other, ".codex", "hooks", "inject-workflow-state.py"), "print('SECOND_EXECUTABLE')\n");
    const result = runCommand(commandFor(config, "UserPromptSubmit"), root, eventPayload("UserPromptSubmit", other));
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("FIRST_EXECUTABLE");
  });

  it("resolves Claude subagent context past a nested Git repository", () => {
    setupProject(tmp, "CLAUDE");
    const nested = path.join(tmp, "packages", "app");
    fs.mkdirSync(nested, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: nested, stdio: "ignore" });
    const hookDir = path.join(tmp, ".claude", "hooks");
    fs.mkdirSync(hookDir, { recursive: true });
    const hook = path.join(hookDir, "inject-subagent-context.py");
    fs.copyFileSync(path.join(sharedHooks, "inject-subagent-context.py"), hook);
    const result = runCommand(`${python} "${hook}"`, tmp, {
      cwd: nested,
      session_id: "hook-session",
      tool_name: "Task",
      tool_input: { subagent_type: "trellis-implement", prompt: "test" },
    });
    expect(result.status, result.stderr || String(result.error)).toBe(0);
    expect(result.stdout).toContain("CONTEXT_CLAUDE");
  });

  it("works in a real Git worktree with a .git file", () => {
    const repo = path.join(tmp, "source");
    const worktree = path.join(tmp, "linked worktree");
    fs.mkdirSync(repo);
    execFileSync("git", ["init", "-q"], { cwd: repo, stdio: "ignore" });
    execFileSync("git", ["-c", "user.name=Tester", "-c", "user.email=test@example.test", "commit", "--allow-empty", "-qm", "fixture"], { cwd: repo, stdio: "ignore" });
    execFileSync("git", ["worktree", "add", "-q", "--detach", worktree, "HEAD"], { cwd: repo, stdio: "ignore" });
    expect(fs.statSync(path.join(worktree, ".git")).isFile()).toBe(true);
    const config = setupProject(worktree, "WORKTREE");
    const nested = path.join(worktree, "src");
    fs.mkdirSync(nested);
    for (const event of ["UserPromptSubmit", "SubagentStart"] as const) {
      const result = runCommand(commandFor(config, event), nested, eventPayload(event, nested));
      expect(result.status, result.stderr || String(result.error)).toBe(0);
      expect(result.stdout).toContain(event === "UserPromptSubmit" ? "FLOW_WORKTREE" : "CONTEXT_WORKTREE");
    }
  });

  it.skipIf(process.platform === "win32")("accepts a symlinked .heap directory", () => {
    const root = path.join(tmp, "project");
    const config = setupProject(root, "SYMLINK");
    const storage = path.join(tmp, "workflow-storage");
    fs.renameSync(path.join(root, ".heap"), storage);
    fs.symlinkSync(storage, path.join(root, ".heap"), "dir");
    const nested = path.join(root, "src");
    fs.mkdirSync(nested);
    const result = runCommand(commandFor(config, "SubagentStart"), nested, eventPayload("SubagentStart", nested));
    expect(result.status, result.stderr || String(result.error)).toBe(0);
    expect(result.stdout).toContain("CONTEXT_SYMLINK");
  });
});
