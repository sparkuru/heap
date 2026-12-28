import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyCodexAgentModelKeys,
  codexAgentPristineContent,
  extractCodexAgentModelKeys,
} from "../../src/configurators/codex.js";
import { planHosts } from "../../src/utils/migrate-hosts.js";
import {
  localTemplates,
  planMigration,
  receipt,
} from "../../src/utils/migrate-plan.js";
import { previousPath } from "../../src/utils/platform-paths.js";
import { computeHash } from "../../src/utils/template-hash.js";

function template(name: string): string {
  const content = localTemplates().get(name);
  if (content === undefined) throw new Error("Missing template " + name);
  return content;
}

const oldCodexAgent = fs.readFileSync(
  new URL("../fixtures/codex-404c7fbd-trellis-implement.toml", import.meta.url),
  "utf8",
);

function codexBaseline(pathName: string, content: string): string {
  const pristine = codexAgentPristineContent(pathName, content);
  if (pristine === undefined)
    throw new Error("Unrecognized fixture " + pathName);
  return computeHash(pristine);
}

function createProject(
  entries: Record<string, string | { content: string; baseline?: string }> = {},
) {
  const files = new Map<string, string>([[".trellis/.version", "0.6.17"]]);
  const hashes: Record<string, string> = {};
  for (const [name, content] of localTemplates()) {
    if (!name.startsWith(".trellis/scripts/")) continue;
    files.set(name, content);
    hashes[name] = computeHash(content);
  }
  for (const [name, value] of Object.entries(entries)) {
    const entry = typeof value === "string" ? { content: value } : value;
    files.set(name, entry.content);
    hashes[name] = entry.baseline ?? computeHash(entry.content);
  }
  files.set(receipt, JSON.stringify({ __version: 2, hashes }));
  const read = vi.fn((name: string) => files.get(name));
  function run() {
    const changes = planMigration("/project", [...files.keys()], read);
    const moves = new Map<string, string>();
    planHosts("/project", read, changes, moves);
    const raw = changes.get(receipt);
    if (raw === undefined) throw new Error("Missing planned receipt");
    const parsed = JSON.parse(raw) as { hashes: Record<string, string> };
    return { changes, moves, hashes: parsed.hashes };
  }
  return { files, hashes, read, run };
}

function warnings(warn: ReturnType<typeof vi.spyOn>): string[] {
  return warn.mock.calls.map((call) => call.map(String).join(" "));
}

describe("host platform migration", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("migrates Codex shared skills and agent profiles while preserving models", () => {
    const oldAgentPath = ".codex/agents/trellis-implement.toml";
    const newAgentPath = ".codex/agents/heap-implement.toml";
    const modelContent = oldCodexAgent.replace(
      'sandbox_mode = "workspace-write"\n',
      'sandbox_mode = "workspace-write"\nmodel = "gpt-test"\nmodel_reasoning_effort = "high"\n',
    );
    expect(modelContent).not.toBe(oldCodexAgent);
    const oldShared = ".agents/skills/trellis-before-dev/SKILL.md";
    const newShared = ".agents/skills/heap-before-dev/SKILL.md";
    const oldConfig = ".codex/config.toml";
    const oldHooks = ".codex/hooks.json";
    const oldHook = ".codex/hooks/session-start.py";
    const project = createProject({
      [oldAgentPath]: {
        content: modelContent,
        baseline: codexBaseline(oldAgentPath, modelContent),
      },
      [oldShared]: "old shared skill\n",
      [oldConfig]: "old codex config\n",
      [oldHooks]: '{"old":true}\n',
      [oldHook]: "old hook script\n",
    });

    const { changes, moves, hashes } = project.run();

    expect([...moves]).toEqual(
      expect.arrayContaining([
        [oldAgentPath, newAgentPath],
        [oldShared, newShared],
      ]),
    );
    expect(moves.size).toBe(2);
    const expectedAgent = applyCodexAgentModelKeys(
      template(newAgentPath),
      extractCodexAgentModelKeys(modelContent),
    );
    expect(changes.get(oldAgentPath)).toBe(expectedAgent);
    expect(changes.has(newAgentPath)).toBe(false);
    expect(changes.get(oldShared)).toBe(template(newShared));
    expect(changes.has(newShared)).toBe(false);
    expect(changes.get(oldConfig)).toBe(template(oldConfig));
    expect(changes.get(oldHooks)).toBe(template(oldHooks));
    expect(changes.get(oldHook)).toBe(template(oldHook));
    expect(hashes[oldAgentPath]).toBeUndefined();
    expect(hashes[newAgentPath]).toBe(computeHash(template(newAgentPath)));
    expect(hashes[oldShared]).toBeUndefined();
    expect(hashes[newShared]).toBe(computeHash(template(newShared)));
    expect(hashes[oldConfig]).toBe(computeHash(template(oldConfig)));
    expect(hashes[oldHooks]).toBe(computeHash(template(oldHooks)));
  });

  it("rolls back a hosted group when a customized file cannot be migrated", () => {
    const oldAgentPath = ".codex/agents/trellis-implement.toml";
    const customized = oldCodexAgent.replace(
      "You are the Trellis implementer agent.",
      "You are my custom implementer agent.",
    );
    expect(customized).not.toBe(oldCodexAgent);
    const oldHooks = ".codex/hooks.json";
    const oldConfig = ".codex/config.toml";
    const project = createProject({
      [oldAgentPath]: {
        content: customized,
        baseline: codexBaseline(oldAgentPath, oldCodexAgent),
      },
      [oldHooks]: '{"old":true}\n',
      [oldConfig]: "old codex config\n",
    });

    const { changes, moves, hashes } = project.run();

    expect(moves.size).toBe(0);
    expect(changes.has(oldAgentPath)).toBe(false);
    expect(changes.has(oldHooks)).toBe(false);
    expect(changes.has(oldConfig)).toBe(false);
    expect(hashes[oldAgentPath]).toBe(
      codexBaseline(oldAgentPath, oldCodexAgent),
    );
    expect(hashes[".codex/agents/heap-implement.toml"]).toBeUndefined();
    expect(hashes[oldHooks]).toBe(computeHash('{"old":true}\n'));
    expect(hashes[oldConfig]).toBe(computeHash("old codex config\n"));
    expect(hashes[".heap/scripts/task.py"]).toBe(
      computeHash(template(".trellis/scripts/task.py")),
    );
    expect(warnings(warn).some((line) => line.includes(oldAgentPath))).toBe(
      true,
    );
  });

  it("does not overwrite an existing target and keeps the host consistent", () => {
    const oldAgentPath = ".codex/agents/trellis-implement.toml";
    const target = ".codex/agents/heap-implement.toml";
    const oldHooks = ".codex/hooks.json";
    const project = createProject({
      [oldAgentPath]: {
        content: oldCodexAgent,
        baseline: codexBaseline(oldAgentPath, oldCodexAgent),
      },
      [oldHooks]: '{"old":true}\n',
    });
    project.files.set(target, "user target\n");

    const { changes, moves, hashes } = project.run();

    expect(moves.size).toBe(0);
    expect(changes.has(oldAgentPath)).toBe(false);
    expect(changes.has(target)).toBe(false);
    expect(changes.has(oldHooks)).toBe(false);
    expect(hashes[oldHooks]).toBe(computeHash('{"old":true}\n'));
    expect(hashes[target]).toBeUndefined();
    expect(project.files.get(target)).toBe("user target\n");
    expect(warnings(warn).some((line) => line.includes(target))).toBe(true);
  });

  it("preserves a missing managed file while migrating clean siblings", () => {
    const missing = ".codex/agents/trellis-check.toml";
    const missingHash = computeHash("missing old agent");
    const oldShared = ".agents/skills/trellis-before-dev/SKILL.md";
    const newShared = ".agents/skills/heap-before-dev/SKILL.md";
    const project = createProject({
      [missing]: { content: "unused", baseline: missingHash },
      [oldShared]: "old shared\n",
    });
    project.files.delete(missing);

    const { changes, moves, hashes } = project.run();

    expect(moves.has(oldShared)).toBe(true);
    expect(moves.get(oldShared)).toBe(newShared);
    expect(moves.has(missing)).toBe(false);
    expect(changes.get(oldShared)).toBe(template(newShared));
    expect(hashes[missing]).toBe(missingHash);
    expect(hashes[".codex/agents/heap-check.toml"]).toBeUndefined();
    expect(hashes[newShared]).toBe(computeHash(template(newShared)));
    expect(warnings(warn).some((line) => line.includes(missing))).toBe(true);
  });

  it.each([
    [
      "claude-code",
      ".claude/commands/trellis/continue.md",
      ".claude/commands/heap/continue.md",
    ],
    [
      "opencode",
      ".opencode/lib/trellis-context.js",
      ".opencode/lib/heap-context.js",
    ],
    [
      "omp",
      ".omp/commands/trellis-continue.md",
      ".omp/commands/heap-continue.md",
    ],
    [
      "dsh",
      ".dsh/skills/trellis-start/SKILL.md",
      ".dsh/skills/heap-start/SKILL.md",
    ],
  ])("migrates %s renamed assets", (_platform, oldPath, newPath) => {
    expect(previousPath(newPath)).toBe(oldPath);
    const project = createProject({ [oldPath]: "old platform file\n" });

    const { changes, moves, hashes } = project.run();

    expect(moves.get(oldPath)).toBe(newPath);
    expect(changes.get(oldPath)).toBe(template(newPath));
    expect(changes.has(newPath)).toBe(false);
    expect(hashes[oldPath]).toBeUndefined();
    expect(hashes[newPath]).toBe(computeHash(template(newPath)));
  });

  it("migrates Copilot hooks and prompt names together", () => {
    const oldConfig = ".github/copilot/hooks.json";
    const oldHooks = ".github/hooks/trellis.json";
    const newHooks = ".github/hooks/heap.json";
    const oldPrompt = ".github/prompts/continue.prompt.md";
    const newPrompt = ".github/prompts/heap-continue.prompt.md";
    expect(previousPath(newPrompt)).toBe(oldPrompt);
    const project = createProject({
      [oldConfig]: "old copilot hooks config\n",
      [oldHooks]: '{"old":true}\n',
      [oldPrompt]: "old prompt\n",
    });

    const { changes, moves, hashes } = project.run();

    expect(moves.get(oldHooks)).toBe(newHooks);
    expect(changes.get(oldHooks)).toBe(template(newHooks));
    expect(changes.get(oldConfig)).toBe(template(oldConfig));
    expect(changes.get(oldPrompt)).toBe(template(newPrompt));
    expect(hashes[oldHooks]).toBeUndefined();
    expect(hashes[newHooks]).toBe(computeHash(template(newHooks)));
    expect(hashes[oldPrompt]).toBeUndefined();
    expect(hashes[newPrompt]).toBe(computeHash(template(newPrompt)));
  });

  it("updates the OpenCode context library and its imports together", () => {
    const oldLib = ".opencode/lib/trellis-context.js";
    const newLib = ".opencode/lib/heap-context.js";
    const plugin = ".opencode/plugins/session-start.js";
    const oldPlugin =
      "import { TrellisContext } from '../lib/trellis-context.js'\n";
    const project = createProject({
      [oldLib]: "old context library\n",
      [plugin]: oldPlugin,
    });

    const { changes, moves } = project.run();

    expect(moves.get(oldLib)).toBe(newLib);
    expect(changes.get(oldLib)).toBe(template(newLib));
    expect(changes.get(plugin)).toContain("../lib/heap-context.js");
    expect(changes.get(plugin)).not.toContain("trellis-context.js");
  });

  it("adds new OpenCode plugin dependencies and receipt without enabling other hosts", () => {
    const oldLib = ".opencode/lib/trellis-context.js";
    const oldVisibility = ".opencode/lib/context-visibility.js";
    const oldSession = ".opencode/lib/session-utils.js";
    const plugin = ".opencode/plugins/session-start.js";
    const entrypoint = ".opencode/lib/opencode-entrypoint.js";
    const unowned = ".claude/commands/trellis/continue.md";
    const project = createProject({
      [oldLib]: "old context library\n",
      [oldVisibility]: "old visibility helper\n",
      [oldSession]: "old session helper\n",
      [plugin]: "import '../lib/trellis-context.js'\n",
    });
    project.files.set(unowned, "user claude command\n");

    const { changes, moves, hashes } = project.run();

    expect(moves.has(entrypoint)).toBe(false);
    expect(changes.get(entrypoint)).toBe(template(entrypoint));
    expect(hashes[entrypoint]).toBe(computeHash(template(entrypoint)));
    expect(hashes[oldLib]).toBeUndefined();
    expect(hashes[".opencode/lib/heap-context.js"]).toBe(
      computeHash(template(".opencode/lib/heap-context.js")),
    );
    expect(changes.get(plugin)).toContain("../lib/opencode-entrypoint.js");
    expect(changes.has(unowned)).toBe(false);
    expect([...moves.keys()].some((name) => name.startsWith(".claude/"))).toBe(
      false,
    );
    expect(
      Object.keys(hashes).some((name) => name.startsWith(".claude/")),
    ).toBe(false);
    expect(project.files.get(unowned)).toBe("user claude command\n");
  });

  it("does not overwrite an unmanaged same-name dependency", () => {
    const oldLib = ".opencode/lib/trellis-context.js";
    const oldVisibility = ".opencode/lib/context-visibility.js";
    const oldSession = ".opencode/lib/session-utils.js";
    const plugin = ".opencode/plugins/session-start.js";
    const entrypoint = ".opencode/lib/opencode-entrypoint.js";
    const project = createProject({
      [oldLib]: "old context library\n",
      [oldVisibility]: "old visibility helper\n",
      [oldSession]: "old session helper\n",
      [plugin]: "import '../lib/trellis-context.js'\n",
    });
    project.files.set(entrypoint, "user entrypoint\n");

    const { changes, moves, hashes } = project.run();

    expect(moves.size).toBe(0);
    expect(changes.has(plugin)).toBe(false);
    expect(changes.has(entrypoint)).toBe(false);
    expect(hashes[entrypoint]).toBeUndefined();
    expect(hashes[oldLib]).toBe(computeHash("old context library\n"));
    expect(project.files.get(entrypoint)).toBe("user entrypoint\n");
    expect(warnings(warn).some((line) => line.includes(entrypoint))).toBe(true);
  });

  it("blocks a partial OpenCode upgrade when a registered dependency is missing", () => {
    const oldLib = ".opencode/lib/trellis-context.js";
    const oldVisibility = ".opencode/lib/context-visibility.js";
    const oldSession = ".opencode/lib/session-utils.js";
    const plugin = ".opencode/plugins/session-start.js";
    const entrypoint = ".opencode/lib/opencode-entrypoint.js";
    const project = createProject({
      [oldLib]: "old context library\n",
      [oldVisibility]: "old visibility helper\n",
      [oldSession]: "old session helper\n",
      [plugin]: "import '../lib/trellis-context.js'\n",
    });
    project.files.delete(oldSession);

    const { changes, moves, hashes } = project.run();

    expect(moves.size).toBe(0);
    expect(changes.has(plugin)).toBe(false);
    expect(changes.has(entrypoint)).toBe(false);
    expect(hashes[oldSession]).toBe(computeHash("old session helper\n"));
    expect(hashes[oldLib]).toBe(computeHash("old context library\n"));
    expect(hashes[".opencode/lib/heap-context.js"]).toBeUndefined();
    expect(hashes[entrypoint]).toBeUndefined();
    expect(
      warnings(warn).some((line) =>
        line.includes("required platform dependency"),
      ),
    ).toBe(true);
  });

  it("blocks a partial Codex upgrade when a registered hook dependency is missing", () => {
    const oldAgent = ".codex/agents/trellis-implement.toml";
    const oldHooks = ".codex/hooks.json";
    const oldWorkflowHook = ".codex/hooks/inject-workflow-state.py";
    const oldSubagentHook = ".codex/hooks/inject-subagent-context.py";
    const project = createProject({
      [oldAgent]: {
        content: oldCodexAgent,
        baseline: codexBaseline(oldAgent, oldCodexAgent),
      },
      [oldHooks]: '{"old":true}\n',
      [oldWorkflowHook]: "old workflow hook\n",
      [oldSubagentHook]: "old subagent hook\n",
    });
    project.files.delete(oldWorkflowHook);

    const { changes, moves, hashes } = project.run();

    expect(moves.size).toBe(0);
    expect(changes.has(oldHooks)).toBe(false);
    expect(changes.has(oldWorkflowHook)).toBe(false);
    expect(hashes[oldHooks]).toBe(computeHash('{"old":true}\n'));
    expect(hashes[oldWorkflowHook]).toBe(computeHash("old workflow hook\n"));
    expect(hashes[".codex/agents/heap-implement.toml"]).toBeUndefined();
    expect(warnings(warn).some((line) => line.includes(oldWorkflowHook))).toBe(
      true,
    );
  });

  it("keeps Codex and shared skills together when dsh also owns the shared root", () => {
    const oldAgent = ".codex/agents/trellis-implement.toml";
    const oldDsh = ".dsh/skills/trellis-start/SKILL.md";
    const oldShared = ".agents/skills/trellis-before-dev/SKILL.md";
    const newShared = ".agents/skills/heap-before-dev/SKILL.md";
    const project = createProject({
      [oldAgent]: {
        content: oldCodexAgent,
        baseline: codexBaseline(oldAgent, oldCodexAgent),
      },
      [oldDsh]: "old dsh skill\n",
      [oldShared]: "old shared skill\n",
    });

    const { moves, hashes } = project.run();

    expect(moves.get(oldAgent)).toBe(".codex/agents/heap-implement.toml");
    expect(moves.get(oldDsh)).toBe(".dsh/skills/heap-start/SKILL.md");
    expect(moves.get(oldShared)).toBe(newShared);
    expect(hashes[newShared]).toBe(computeHash(template(newShared)));
  });

  it("leaves shared skills and host entries alone when ownership is ambiguous", () => {
    const oldAgent = ".codex/agents/trellis-implement.toml";
    const oldShared = ".agents/skills/trellis-before-dev/SKILL.md";
    const oldHooks = ".codex/hooks.json";
    const retired = ".gemini/settings.json";
    const project = createProject({
      [oldAgent]: {
        content: oldCodexAgent,
        baseline: codexBaseline(oldAgent, oldCodexAgent),
      },
      [oldShared]: "old shared skill\n",
      [oldHooks]: '{"old":true}\n',
      [retired]: "old gemini config\n",
    });

    const { changes, moves, hashes } = project.run();

    expect(moves.size).toBe(0);
    expect(changes.has(oldAgent)).toBe(false);
    expect(changes.has(oldHooks)).toBe(false);
    expect(hashes[oldAgent]).toBe(codexBaseline(oldAgent, oldCodexAgent));
    expect(hashes[oldShared]).toBe(computeHash("old shared skill\n"));
    expect(hashes[".agents/skills/heap-before-dev/SKILL.md"]).toBeUndefined();
    expect(hashes[oldHooks]).toBe(computeHash('{"old":true}\n'));
    expect(hashes[retired]).toBe(computeHash("old gemini config\n"));
    expect(warnings(warn).some((line) => /ambiguous|retired/i.test(line))).toBe(
      true,
    );
  });

  it("preserves a mixed Claude settings file without splitting its host", () => {
    const oldCommand = ".claude/commands/trellis/continue.md";
    const settings = ".claude/settings.json";
    const mixed = '{"env":{"USER_SETTING":"1"}}\n';
    const project = createProject({
      [oldCommand]: "old claude command\n",
      [settings]: { content: mixed, baseline: computeHash('{"old":true}\n') },
    });

    const { changes, moves, hashes } = project.run();

    expect(moves.size).toBe(0);
    expect(changes.has(oldCommand)).toBe(false);
    expect(changes.has(settings)).toBe(false);
    expect(hashes[".claude/commands/heap/continue.md"]).toBeUndefined();
    expect(hashes[oldCommand]).toBe(computeHash("old claude command\n"));
    expect(hashes[settings]).toBe(computeHash('{"old":true}\n'));
    expect(project.files.get(settings)).toBe(mixed);
    expect(warnings(warn).some((line) => line.includes(settings))).toBe(true);
  });

  it("preserves the opt-in Claude status line when updating settings", () => {
    const oldCommand = ".claude/commands/trellis/continue.md";
    const settings = ".claude/settings.json";
    const current = JSON.parse(template(settings)) as Record<string, unknown>;
    delete current.enabledPlugins;
    current.statusLine = { type: "command", command: "old-status" };
    const oldSettings = `${JSON.stringify(current, null, 2)}\n`;
    const project = createProject({
      [oldCommand]: "old claude command\n",
      [settings]: oldSettings,
    });

    const { changes, hashes } = project.run();

    const updated = changes.get(settings);
    expect(updated).toBeDefined();
    const parsed = JSON.parse(updated ?? "{}") as Record<string, unknown>;
    expect(parsed.statusLine).toEqual({
      type: "command",
      command: "old-status",
    });
    expect(parsed.enabledPlugins).toEqual({});
    expect(hashes[settings]).toBe(computeHash(updated ?? ""));
  });
});
