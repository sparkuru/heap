/** Integration tests for Claude Code shared hook output. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TEMPLATE_SCRIPTS = path.resolve(
  __dirname,
  "../../src/templates/trellis/scripts",
);
const SHARED_HOOKS = path.resolve(
  __dirname,
  "../../src/templates/shared-hooks",
);

function hasPython(): boolean {
  try {
    execFileSync("python3", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function setupRepo(tmp: string): void {
  fs.mkdirSync(path.join(tmp, ".heap", "scripts"), { recursive: true });
  fs.cpSync(TEMPLATE_SCRIPTS, path.join(tmp, ".heap", "scripts"), {
    recursive: true,
  });
  // workflow.md with a no_task breadcrumb so the body is deterministic.
  fs.writeFileSync(
    path.join(tmp, ".heap", "workflow.md"),
    [
      "# Workflow",
      "",
      "## Phase Index",
      "",
      "[workflow-state:no_task]",
      "No active task. Classify the turn before creating a heap task.",
      "[/workflow-state:no_task]",
      "",
      "## Phase 1: Plan",
      "",
    ].join("\n"),
  );
}

function runHook(
  tmp: string,
  script: string,
  platformEnvVar: string,
  overrides: NodeJS.ProcessEnv = {},
): { stdout: string; status: number | null } {
  const r = spawnSync("python3", [path.join(SHARED_HOOKS, script)], {
    cwd: tmp,
    encoding: "utf-8",
    input: JSON.stringify({
      hook_event_name: "userPromptSubmit",
      cwd: tmp,
      session_id: "test-session",
      prompt: "hi",
    }),
    env: { ...process.env, [platformEnvVar]: tmp, ...overrides },
  });
  return { stdout: r.stdout, status: r.status };
}

const describeFn = hasPython() ? describe : describe.skip;

describeFn("Claude Code hook output", () => {
  let tmp: string;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-claude-hook-"));
    setupRepo(tmp);
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("inject-workflow-state.py emits JSON context", () => {
    const { stdout, status } = runHook(
      tmp,
      "inject-workflow-state.py",
      "CLAUDE_PROJECT_DIR",
    );
    expect(status).toBe(0);
    const parsed = JSON.parse(stdout) as {
      hookSpecificOutput?: { additionalContext?: string };
    };
    expect(parsed.hookSpecificOutput?.additionalContext).toMatch(
      /Phase hints.*startup.*same session and checkout/i,
    );
    expect(parsed.hookSpecificOutput?.additionalContext).toContain(
      "<workflow-state>",
    );
  });

  it("reports a broken session without suggesting creation or cleanup", () => {
    const sessions = path.join(tmp, ".heap/.runtime/sessions");
    fs.mkdirSync(sessions, { recursive: true });
    const pointer = path.join(sessions, "claude_test-session.json");
    fs.writeFileSync(pointer, "{");
    for (const script of ["session-start.py", "inject-workflow-state.py"]) {
      const { stdout } = runHook(tmp, script, "CLAUDE_PROJECT_DIR");
      expect(stdout).toMatch(/task_error/i);
      expect(stdout).not.toMatch(/Status: no_task|task.py finish/i);
    }
    expect(fs.readFileSync(pointer, "utf8")).toBe("{");
  });

  it("rejects pseudo-statuses without losing custom phases", () => {
    const task = path.join(tmp, ".heap/tasks/demo");
    const sessions = path.join(tmp, ".heap/.runtime/sessions");
    fs.mkdirSync(task, { recursive: true });
    fs.mkdirSync(sessions, { recursive: true });
    fs.writeFileSync(path.join(sessions, "claude_test-session.json"),
      JSON.stringify({ current_task: ".heap/tasks/demo" }));
    const hint = (status: string) => {
      fs.writeFileSync(path.join(task, "task.json"), JSON.stringify({ status }));
      return runHook(tmp, "inject-workflow-state.py", "CLAUDE_PROJECT_DIR").stdout;
    };
    for (const status of ["no_task", "unknown", "unavailable", "task_error", "stale_session", "bad phase", "a".repeat(65)]) {
      const result = hint(status);
      expect(result, status).toContain("demo (task_error)");
      expect(result).not.toContain("No active task");
    }
    expect(hint("team-review")).toContain("demo (team-review)");
  });

  it("routes learning to evidence review without the development flow", () => {
    const task = path.join(tmp, ".heap/tasks/demo");
    const sessions = path.join(tmp, ".heap/.runtime/sessions");
    fs.mkdirSync(task, { recursive: true });
    fs.mkdirSync(sessions, { recursive: true });
    fs.copyFileSync(
      path.resolve(TEMPLATE_SCRIPTS, "../workflow.md"),
      path.join(tmp, ".heap/workflow.md"),
    );
    fs.writeFileSync(
      path.join(sessions, "claude_test-session.json"),
      JSON.stringify({ current_task: ".heap/tasks/demo" }),
    );
    fs.writeFileSync(
      path.join(task, "task.json"),
      JSON.stringify({
        id: "demo",
        status: "in_progress",
        meta: { heap_mode: "learning" },
      }),
    );
    const { stdout } = runHook(
      tmp,
      "inject-workflow-state.py",
      "CLAUDE_PROJECT_DIR",
    );
    expect(stdout).toContain("Task mode: learning");
    expect(stdout).toContain("MODE.md");
    expect(stdout).toContain("task.py testing");
    expect(stdout).not.toContain("Phase 3.4");
  });

  it("exports the preferred identity once and preserves legacy shell settings", () => {
    const file = path.join(tmp, "claude.env");
    fs.writeFileSync(file, "export TRELLIS_CONTEXT_ID=old\n");
    for (const id of ["preferred", "preferred", " "]) {
      const result = runHook(tmp, "session-start.py", "CLAUDE_PROJECT_DIR", {
        CLAUDE_ENV_FILE: file,
        HEAP_CONTEXT_ID: id,
        TRELLIS_CONTEXT_ID: "legacy",
      });
      expect(result.status).toBe(0);
    }
    expect(fs.readFileSync(file, "utf8")).toBe(
      "export TRELLIS_CONTEXT_ID=old\nexport HEAP_CONTEXT_ID=preferred\nexport HEAP_CONTEXT_ID=legacy\n",
    );
  });

  it.each([
    ["session-start.py", "startup"],
    ["session-start.py", "compact"],
    ["../copilot/hooks/session-start.py", "resume"],
    ["../codex/hooks/session-start.py", "compact"],
  ])("offers discovery without embedding project text in %s (%s)", (script, source) => {
    fs.mkdirSync(path.join(tmp, ".heap/context"));
    fs.writeFileSync(path.join(tmp, ".heap/context/PROJECT.md"), "PROJECT_SECRET");
    fs.writeFileSync(path.join(tmp, "AGENTS.md"), "RULE_SECRET");
    const result = spawnSync("python3", [path.join(SHARED_HOOKS, script)], {
      cwd: tmp,
      encoding: "utf8",
      input: JSON.stringify({
        hook_event_name: "SessionStart",
        cwd: tmp,
        source,
        session_id: "unbound",
      }),
    });
    expect(result.status, result.stderr).toBe(0);
    const output = JSON.parse(result.stdout).hookSpecificOutput;
    expect(output.hookEventName).toBe("SessionStart");
    expect(output.additionalContext).toMatch(/read-only.*without asking/i);
    expect(output.additionalContext).not.toContain("Simple conversation");
    expect(output.additionalContext).toContain("<session-context>");
    expect(output.additionalContext).toContain("heap context --mode startup");
    expect(output.additionalContext).not.toMatch(/PROJECT_SECRET|RULE_SECRET/);
  });
});
