import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import openCodePlugin from "../../src/templates/opencode/plugins/inject-subagent-context.js";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, "../../../..");
const scripts = path.join(repoRoot, "packages/cli/src/templates/trellis/scripts");
const sharedHook = path.join(repoRoot, "packages/cli/src/templates/shared-hooks/inject-subagent-context.py");
const taskRef = ".heap/tasks/research-task";

type PluginHook = (input: unknown, output: { args: { subagent_type: string; prompt: string } }) => Promise<void>;

function session(root: string, key: string, task: string, workflow = ".heap") {
  const directory = path.join(root, workflow, ".runtime/sessions");
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, `${key}.json`), JSON.stringify({ current_task: task }));
}

function cleanEnv(): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !key.endsWith("_PROJECT_DIR") &&
    !/(?:^(?:HEAP|TRELLIS)_CONTEXT_ID$|_SESSION_?ID$|_SESSIONID$|_CONVERSATION_?ID$|_TRANSCRIPT_PATH$|^CODEX_THREAD_ID$)/.test(key),
  ));
  delete env.HEAP_HOOKS;
  delete env.HEAP_DISABLE_HOOKS;
  delete env.TRELLIS_HOOKS;
  delete env.TRELLIS_DISABLE_HOOKS;
  return env;
}

function runPythonHook(root: string, platform: "claude" | "codex", payload: object): string {
  const input = path.join(root, "hook-input.json");
  fs.writeFileSync(input, JSON.stringify(payload));
  const fd = fs.openSync(input, "r");
  try {
    const result = spawnSync(process.platform === "win32" ? "python" : "python3", [path.join(root, `.${platform}`, "hooks/inject-subagent-context.py")], {
      cwd: root, env: cleanEnv(), encoding: "utf-8", stdio: [fd, "pipe", "pipe"], timeout: 15000,
    });
    expect(result.status, result.stderr || String(result.error)).toBe(0);
    return result.stdout;
  } finally {
    fs.closeSync(fd);
  }
}

function claudePrompt(root: string, sessionId: string): string {
  const output = runPythonHook(root, "claude", {
    cwd: root, session_id: sessionId, tool_name: "Task",
    tool_input: { subagent_type: "trellis-research", prompt: "Find relevant sources" },
  });
  return (JSON.parse(output) as { hookSpecificOutput: { updatedInput: { prompt: string } } }).hookSpecificOutput.updatedInput.prompt;
}

function codexPrompt(root: string, sessionId: string): string {
  const output = runPythonHook(root, "codex", {
    cwd: root, session_id: sessionId, hook_event_name: "SubagentStart", agent_type: "trellis-research",
  });
  return output ? (JSON.parse(output) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext : "";
}

describe("research output and tools", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-research-scope-"));
    const workflow = path.join(root, ".heap");
    fs.mkdirSync(path.join(workflow, "tasks/research-task"), { recursive: true });
    fs.cpSync(scripts, path.join(workflow, "scripts"), { recursive: true });
    for (const platform of ["claude", "codex"]) {
      const dir = path.join(root, `.${platform}/hooks`);
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(sharedHook, path.join(dir, "inject-subagent-context.py"));
    }
    vi.stubEnv("HEAP_CONTEXT_ID", "");
    vi.stubEnv("TRELLIS_CONTEXT_ID", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("guides Claude and native Codex to persist only within the exact task", () => {
    session(root, "claude_parent", taskRef);
    session(root, "codex_parent", taskRef);
    for (const prompt of [claudePrompt(root, "parent"), codexPrompt(root, "parent")]) {
      expect(prompt).toContain(`${taskRef}/research/`);
      expect(prompt).toContain("Do not modify code, specs");
      expect(prompt).not.toContain("mcp__exa__");
      expect(prompt).not.toMatch(/^- Modify any files\s*$/m);
    }
  });

  it("normalizes supported relative task references before selecting the output scope", () => {
    for (const ref of [`./${taskRef}`, "tasks/research-task", "research-task"]) {
      session(root, "claude_parent", ref);
      expect(claudePrompt(root, "parent")).toContain(`${taskRef}/research/`);
    }
  });

  it.each(["heap-implement", "heap-check", "trellis-implement", "trellis-check"])(
    "only injects Claude %s context for the matching session",
    (role) => {
      session(root, "claude_parent", taskRef);
      fs.writeFileSync(path.join(root, taskRef, "prd.md"), "private task content");
      const invoke = (session_id?: string) => runPythonHook(root, "claude", {
        cwd: root, session_id, tool_name: "Task",
        tool_input: { subagent_type: role, prompt: "Work on the task" },
      });
      expect(invoke()).toBe("");
      expect(invoke("unrelated")).toBe("");
      expect(invoke("parent")).toContain("private task content");
    },
  );

  it("does not borrow a sole other session's task for Claude research", () => {
    session(root, "claude_other", taskRef);
    const prompt = claudePrompt(root, "missing");
    expect(prompt).toContain("No validated active task");
    expect(prompt).not.toContain(`${taskRef}/research/`);
    expect(prompt).toContain("do not write files until the destination is resolved");
    expect(codexPrompt(root, "missing")).toBe("");
  });

  it("does not present stale or outside-task paths as research destinations", () => {
    fs.mkdirSync(path.join(root, "outside"));
    session(root, "claude_parent", ".heap/tasks/../../outside");
    let prompt = claudePrompt(root, "parent");
    expect(prompt).toContain("No validated active task");
    expect(prompt).not.toContain("outside/research/");
    session(root, "claude_parent", ".heap/tasks/missing");
    prompt = claudePrompt(root, "parent");
    expect(prompt).toContain("No validated active task");
  });

  it.skipIf(process.platform === "win32")("accepts a symlinked workflow but rejects a symlinked research directory", () => {
    const workflow = path.join(root, ".heap");
    const storage = path.join(root, "workflow-storage");
    fs.renameSync(workflow, storage);
    fs.symlinkSync(storage, workflow, "dir");
    session(root, "claude_parent", taskRef);
    expect(claudePrompt(root, "parent")).toContain(`${taskRef}/research/`);
    fs.mkdirSync(path.join(root, "outside"));
    fs.symlinkSync(path.join(root, "outside"), path.join(workflow, "tasks/research-task/research"), "dir");
    expect(claudePrompt(root, "parent")).toContain("No validated active task");
  });

  async function invokeOpenCode(prompt: string, id: string) {
    const hooks = await openCodePlugin({ directory: root }) as { "tool.execute.before": PluginHook };
    const output = { args: { subagent_type: "trellis-research", prompt } };
    await hooks["tool.execute.before"]({ tool: "task", sessionID: id }, output);
    return output.args.prompt;
  }

  it("uses OpenCode's exact task and available-tool guidance without requiring Exa", async () => {
    session(root, "opencode_parent", taskRef);
    const prompt = await invokeOpenCode("Find relevant sources", "parent");
    expect(prompt).toContain(`${taskRef}/research/`);
    expect(prompt).toContain("available, configured web search or documentation tools");
    expect(prompt).not.toContain("mcp__exa__");
    expect(prompt).not.toContain("criticize implementation, modify files");
  });

  it("rejects OpenCode's sole-other-session fallback while accepting an explicit valid hint", async () => {
    session(root, "opencode_other", taskRef);
    const missing = await invokeOpenCode("Find relevant sources", "missing");
    expect(missing).toContain("No validated active task");
    expect(missing).not.toContain(`${taskRef}/research/`);
    const hinted = await invokeOpenCode(`Active task: ${taskRef}\nFind relevant sources`, "missing");
    expect(hinted).toContain(`${taskRef}/research/`);
  });

  it.skipIf(process.platform === "win32")("refuses control characters in task paths for both hook implementations", async () => {
    const unsafe = ".heap/tasks/name\nwith-newline";
    fs.mkdirSync(path.join(root, unsafe));
    session(root, "claude_parent", unsafe);
    session(root, "opencode_parent", unsafe);
    expect(claudePrompt(root, "parent")).toContain("No validated active task");
    expect(await invokeOpenCode("Find relevant sources", "parent")).toContain("No validated active task");
  });

  it.skipIf(process.platform === "win32")("accepts an OpenCode task hint through a symlinked workflow", async () => {
    const workflow = path.join(root, ".heap");
    const storage = path.join(root, "workflow-storage");
    fs.renameSync(workflow, storage);
    fs.symlinkSync(storage, workflow, "dir");
    const prompt = await invokeOpenCode(`Active task: ${taskRef}\nFind relevant sources`, "missing");
    expect(prompt).toContain(`${taskRef}/research/`);
  });

  it.skipIf(process.platform === "win32")("keeps the live OpenCode v2 adapter and validates research symlinks", async () => {
    // The repository's live adapter manages the migrated .heap workspace.
    const liveTask = ".heap/tasks/research-task";
    fs.mkdirSync(path.join(root, liveTask), { recursive: true });
    session(root, "opencode_parent", liveTask);
    vi.stubEnv("HEAP_OPENCODE_MAJOR", "2");
    const live = await import("../../../../.opencode/plugins/inject-subagent-context.js") as {
      default: { setup(ctx: object): Promise<void> };
    };
    let handler: ((event: { tool: string; sessionID: string; input: { agent: string; prompt: string } }) => Promise<void>) | undefined;
    await live.default.setup({
      location: { directory: root },
      tool: { hook: (_name: string, fn: typeof handler) => { handler = fn; } },
    });
    expect(handler).toBeDefined();
    const event = { tool: "subagent", sessionID: "parent", input: { agent: "heap-research", prompt: "Find relevant sources" } };
    await handler?.(event);
    expect(event.input.prompt).toContain(`${liveTask}/research/`);
    fs.mkdirSync(path.join(root, "outside"));
    fs.symlinkSync(path.join(root, "outside"), path.join(root, liveTask, "research"), "dir");
    const invalid = { tool: "subagent", sessionID: "parent", input: { agent: "heap-research", prompt: "Find relevant sources" } };
    await handler?.(invalid);
    expect(invalid.input.prompt).toContain("No validated active task");
  });

  it("removes obsolete Exa permissions while retaining existing tool permissions", () => {
    const agentFolders = [
      { folder: "packages/cli/src/templates/opencode/agents", prefix: "trellis-" },
      { folder: ".opencode/agents", prefix: "heap-" },
    ];
    for (const { folder, prefix } of agentFolders) {
      for (const role of ["implement", "check", "research"]) {
        const content = fs.readFileSync(path.join(repoRoot, folder, `${prefix}${role}.md`), "utf-8");
        const frontmatter = content.split("---\n")[1] ?? "";
        expect(frontmatter).not.toContain("mcp__exa__");
        expect(frontmatter).toMatch(/^\s*read:\s*allow\s*$/m);
        expect(frontmatter).not.toMatch(/^\s*mcp__\*:\s*allow\s*$/m);
        if (role === "research") {
          expect(frontmatter).toMatch(/^\s*write:\s*allow\s*$/m);
          expect(frontmatter).toMatch(/^\s*edit:\s*allow\s*$/m);
          expect(frontmatter).toContain("mcp__chrome-devtools__*: allow");
        }
      }
    }
  });
});
