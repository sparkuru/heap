import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Plugin {
  id: string;
  setup(context: unknown): Promise<void>;
}
interface TextPart { type: string; text?: string; metadata?: unknown }
interface Message { role: string; content: TextPart[] }
interface ContextEvent { sessionID: string; agent: string; messages: Message[] }
interface ToolEvent { tool: string; sessionID: string; agent: string; input: Record<string, string> }

const installedAgreementOnly = "All `heap agreement` subcommands use the trusted installed CLI, never the project-local launcher.";

async function loadPlugins(): Promise<Plugin[]> {
  return (await Promise.all([
    import("../../src/templates/opencode/plugins/session-start.js"),
    import("../../src/templates/opencode/plugins/inject-workflow-state.js"),
    import("../../src/templates/opencode/plugins/inject-subagent-context.js"),
  ])).map(module => module.default as unknown as Plugin);
}

describe("generated OpenCode v2 adapters", () => {
  let root: string;

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("TRELLIS_OPENCODE_MAJOR", "2");
    vi.stubEnv("HEAP_CONTEXT_ID", "");
    vi.stubEnv("HEAP_OPENCODE_MAJOR", "");
    vi.stubEnv("TRELLIS_CONTEXT_ID", "");
    vi.stubEnv("TRELLIS_HOOKS", "");
    vi.stubEnv("TRELLIS_DISABLE_HOOKS", "");
    vi.stubEnv("OPENCODE_NON_INTERACTIVE", "");
    root = mkdtempSync(join(tmpdir(), "trellis-opencode-v2-"));
    const task = join(root, ".heap/tasks/demo");
    const sessions = join(root, ".heap/.runtime/sessions");
    mkdirSync(task, { recursive: true });
    mkdirSync(sessions, { recursive: true });
    writeFileSync(join(task, "prd.md"), "# Unique task requirements");
    writeFileSync(join(task, "task.json"), JSON.stringify({ id: "demo", status: "in_progress" }));
    writeFileSync(join(task, "implement.jsonl"), "");
    writeFileSync(join(sessions, "opencode_parent.json"), JSON.stringify({ current_task: ".heap/tasks/demo" }));
    writeFileSync(join(root, ".heap/workflow.md"), "[workflow-state:in_progress]\nDO THE TASK\n[/workflow-state:in_progress]\n");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  async function handlers() {
    const contextHooks: ((event: ContextEvent) => void)[] = [];
    let toolHook: ((event: ToolEvent) => Promise<void>) | undefined;
    for (const plugin of await loadPlugins()) {
      await plugin.setup({
        location: { directory: root },
        session: { hook: (_name: string, handler: (event: ContextEvent) => void) => { contextHooks.push(handler); } },
        tool: { hook: (_name: string, handler: typeof toolHook) => { toolHook = handler; } },
      });
    }
    expect(contextHooks).toHaveLength(2);
    expect(toolHook).toBeDefined();
    if (!toolHook) throw new Error("missing tool hook");
    return { contextHooks, toolHook };
  }

  it("exports v2 definitions with unique IDs and registers only supported hooks", async () => {
    expect((await loadPlugins()).map(plugin => plugin.id).sort()).toEqual([
      "heap-inject-subagent-context", "heap-session-start", "heap-workflow-state",
    ]);
    await handlers();
  });

  it("retains the v1.2 loader's callable-only module exports", async () => {
    vi.stubEnv("TRELLIS_OPENCODE_MAJOR", "1");
    vi.resetModules();
    const modules = await Promise.all([
      import("../../src/templates/opencode/plugins/session-start.js"),
      import("../../src/templates/opencode/plugins/inject-workflow-state.js"),
      import("../../src/templates/opencode/plugins/inject-subagent-context.js"),
    ]);
    const loadedHooks: string[] = [];
    for (const module of modules) {
      expect(Object.keys(module)).toEqual(["default"]);
      expect(typeof module.default).toBe("function");
      const hooks = await (module.default as unknown as (input: object) => Promise<object>)({ directory: root });
      loadedHooks.push(...Object.keys(hooks));
    }
    expect(loadedHooks.filter(key => key === "experimental.chat.messages.transform")).toHaveLength(2);
    expect(loadedHooks.filter(key => key === "tool.execute.before")).toHaveLength(1);
  });

  it.each([false, true])("injects ephemeral request context in either hook order (reverse=%s)", async reverse => {
    const { contextHooks } = await handlers();
    const original = { role: "user", content: [{ type: "text", text: "ordinary question" }] };
    const event: ContextEvent = { sessionID: "parent", agent: "build", messages: [original] };
    for (const hook of reverse ? contextHooks.reverse() : contextHooks) hook(event);
    expect(original.content).toEqual([{ type: "text", text: "ordinary question" }]);
    expect(event.messages[0]).not.toBe(original);
    const texts = event.messages[0].content.map(part => part.text);
    expect(texts.some(text => text?.includes("<session-context>"))).toBe(true);
    expect(texts.some(text => text?.includes("<workflow-state>") && text.includes("demo"))).toBe(true);
    expect(texts.some(text => text?.includes("<workflow-state>") && text.includes("heap agreement check --json"))).toBe(true);
    for (const tag of ["<session-context>", "<workflow-state>"]) {
      const hint = texts.find(text => text?.includes(tag));
      expect(hint).toContain(installedAgreementOnly);
      expect(Buffer.byteLength(hint ?? "")).toBeLessThan(20_000);
    }
    expect(texts.at(-1)).toBe("ordinary question");
  });

  it("retains custom workflow guidance alongside the task mode", async () => {
    writeFileSync(join(root, ".heap/tasks/demo/task.json"), JSON.stringify({
      id: "demo", status: "in_progress", meta: { heap_mode: "creative" },
    }));
    const { contextHooks } = await handlers();
    const event: ContextEvent = { sessionID: "parent", agent: "build",
      messages: [{ role: "user", content: [{ type: "text", text: "resume" }] }] };
    for (const hook of contextHooks) hook(event);
    const state = event.messages[0].content.find(part => part.text?.includes("<workflow-state>"));
    expect(state?.text).toMatch(/Phase hints.*startup.*same session and checkout/i);
    expect(state?.text).toContain("Task mode: creative");
    expect(state?.text).toContain("MODE.md");
    expect(state?.text).toContain("DO THE TASK");
  });

  it("separates custom phases, invalid statuses and dangling session pointers", async () => {
    const { contextHooks } = await handlers();
    const hint = (sessionID: string) => {
      const event: ContextEvent = { sessionID, agent: "build",
        messages: [{ role: "user", content: [{ type: "text", text: "status?" }] }] };
      contextHooks.forEach(hook => hook(event));
      return event.messages[0].content.find(part => part.text?.includes("<workflow-state>"))?.text;
    };
    expect(hint("missing")).toContain("Status: no_task");
    if (process.platform !== "win32") {
      symlinkSync("absent", join(root, ".heap/.runtime/sessions/opencode_link.json"));
      expect(hint("link")).toContain("task_error");
    }
    const record = join(root, ".heap/tasks/demo/task.json");
    for (const status of ["no_task", "unknown", "unavailable", "task_error", "stale_session", "bad phase", "a".repeat(65)]) {
      writeFileSync(record, JSON.stringify({ status }));
      expect(hint("parent"), status).toContain("demo (task_error)");
    }
    writeFileSync(record, JSON.stringify({ status: "team-review" }));
    expect(hint("parent")).toContain("demo (team-review)");
  });

  it.each(["tasks/demo/task.json", ".runtime/sessions/opencode_parent.json"])(
    "keeps a broken %s out of no_task triage", async (file) => {
      writeFileSync(join(root, ".heap", file), "{");
      const { contextHooks } = await handlers();
      const event: ContextEvent = { sessionID: "parent", agent: "build",
        messages: [{ role: "user", content: [{ type: "text", text: "status?" }] }] };
      contextHooks.forEach(hook => hook(event));
      const state = event.messages[0].content.find(part => part.text?.includes("<workflow-state>"));
      expect(state?.text).toContain("task_error");
      expect(state?.text).not.toContain("Status: no_task");
    },
  );

  it("honors skip keywords, namespaced subagents, and hook-disable flags", async () => {
    const { contextHooks, toolHook } = await handlers();
    const skipped: ContextEvent = { sessionID: "parent", agent: "project/trellis-check", messages: [{ role: "user", content: [{ type: "text", text: "unchanged" }] }] };
    contextHooks.forEach(hook => hook(skipped));
    expect(skipped.messages[0].content).toEqual([{ type: "text", text: "unchanged" }]);
    const keyword: ContextEvent = { sessionID: "parent", agent: "build", messages: [{ role: "user", content: [{ type: "text", text: "no-heap question" }] }] };
    contextHooks.forEach(hook => hook(keyword));
    expect(keyword.messages[0].content.some(part => part.text?.includes("<workflow-state>"))).toBe(false);
    vi.stubEnv("TRELLIS_HOOKS", "0");
    const disabled: ContextEvent = { sessionID: "parent", agent: "build", messages: [{ role: "user", content: [{ type: "text", text: "unchanged" }] }] };
    contextHooks.forEach(hook => hook(disabled));
    expect(disabled.messages[0].content).toEqual([{ type: "text", text: "unchanged" }]);
    const shell: ToolEvent = { tool: "shell", sessionID: "parent", agent: "build", input: { command: "pwd" } };
    await toolHook(shell);
    expect(shell.input.command).toBe("pwd");
  });

  it("propagates the current session to shell commands and injects the chosen subagent task", async () => {
    const { toolHook } = await handlers();
    const shell: ToolEvent = { tool: "shell", sessionID: "parent", agent: "build", input: { command: "pwd" } };
    await toolHook(shell);
    expect(shell.input.command).toContain("HEAP_CONTEXT_ID=");
    expect(shell.input.command).toContain("opencode_parent");
    const task: ToolEvent = { tool: "subagent", sessionID: "parent", agent: "build", input: { agent: "project/heap-implement", prompt: "do it" } };
    await toolHook(task);
    expect(task.input.prompt).toContain("<!-- heap-hook-injected -->");
    expect(task.input.prompt).toContain("heap context --mode startup");
    expect(task.input.prompt).toContain("heap agreement check --json");
    expect(task.input.prompt).toContain(installedAgreementOnly);
    expect(Buffer.byteLength(task.input.prompt)).toBeLessThan(20_000);
    expect(task.input.prompt).toContain("Never expand delegation");
    expect(task.input.prompt).toContain("delegated scope");
    expect(task.input.prompt).toContain("Unique task requirements");
  });
});

describe("OpenCode host entrypoint selection", () => {
  const originalExecPath = process.execPath;
  const server = async () => ({ legacy: true });
  const plugin = { id: "test", server, setup: async () => undefined };

  afterEach(() => {
    process.execPath = originalExecPath;
    vi.doUnmock("node:child_process");
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each([
    ["1.2.0", 1],
    ["opencode v2.2.6", 2],
    ["garbage 2.2.6", 1],
    ["3.0.0", 1],
  ])("accepts only a supported host version: %s", async (version, expected) => {
    vi.resetModules();
    vi.stubEnv("TRELLIS_OPENCODE_MAJOR", "");
    process.execPath = "/test/opencode";
    const run = vi.fn(() => version);
    vi.doMock("node:child_process", async original => ({ ...await original<object>(), execFileSync: run }));
    const { selectOpenCodeEntrypoint } = await import("../../src/templates/opencode/lib/opencode-entrypoint.js");
    const selected = selectOpenCodeEntrypoint(plugin);
    expect(selected).toBe(expected === 2 ? plugin : server);
    expect(selectOpenCodeEntrypoint(plugin)).toBe(selected);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith("/test/opencode", ["--version"], expect.objectContaining({ timeout: 3000, maxBuffer: 4096 }));
  });

  it("keeps the v1 factory when probing fails and permits an explicit v2 override", async () => {
    vi.resetModules();
    vi.stubEnv("TRELLIS_OPENCODE_MAJOR", "");
    process.execPath = "/test/opencode";
    vi.doMock("node:child_process", async original => ({ ...await original<object>(), execFileSync: () => { throw new Error("unavailable"); } }));
    let helper = await import("../../src/templates/opencode/lib/opencode-entrypoint.js");
    expect(helper.selectOpenCodeEntrypoint(plugin)).toBe(server);
    vi.resetModules();
    vi.stubEnv("TRELLIS_OPENCODE_MAJOR", "2");
    helper = await import("../../src/templates/opencode/lib/opencode-entrypoint.js");
    expect(helper.selectOpenCodeEntrypoint(plugin)).toBe(plugin);
  });
});
