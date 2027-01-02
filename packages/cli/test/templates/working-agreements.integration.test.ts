import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { collectPlatformTemplates } from "../../src/configurators/index.js";
import { agentsMdContent } from "../../src/templates/markdown/index.js";
import { computeHash, isTemplateModified } from "../../src/utils/template-hash.js";
import {
  channelDrivenSubagentDispatchWorkflowTemplate,
  tddWorkflowTemplate,
  workflowMdTemplate,
} from "../../src/templates/trellis/index.js";
import { MESSAGES_TRANSFORM_HOOK } from "../../src/templates/opencode/lib/context-visibility.js";
import { TrellisContext } from "../../src/templates/opencode/lib/trellis-context.js";
import { buildSessionContext } from "../../src/templates/opencode/lib/session-utils.js";
import injectSubagentContext from "../../src/templates/opencode/plugins/inject-subagent-context.js";
import injectWorkflowState from "../../src/templates/opencode/plugins/inject-workflow-state.js";

const secret = "SYNTHETIC_LOCAL_ONLY_VALUE_9381";
const check = "heap agreement check --json";
const installedAgreementOnly = "All `heap agreement` subcommands use the trusted installed CLI, never the project-local launcher.";
const pythonName = process.platform === "win32" ? "python" : "python3";
const python = spawnSync(pythonName, ["-c", "import sys; print(sys.executable)"], {
  encoding: "utf8",
}).stdout.trim();

type Host = "codex" | "claude" | "opencode";

function generated(host: Host): Map<string, string> {
  const templates = collectPlatformTemplates(host === "claude" ? "claude-code" : host);
  if (!templates) throw new Error(`No templates for ${host}`);
  return templates;
}

function required(templates: Map<string, string>, name: string): string {
  const content = templates.get(name);
  if (content === undefined) throw new Error(`Missing generated template ${name}`);
  return content;
}

function write(root: string, relative: string, content: string): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

describe("working agreements in generated host guidance", () => {
  it("keeps the no-hook entry and each bundled workflow actionable", () => {
    for (const content of [agentsMdContent, workflowMdTemplate, tddWorkflowTemplate, channelDrivenSubagentDispatchWorkflowTemplate]) {
      expect(content).toContain(check);
      expect(content).toContain(installedAgreementOnly);
      expect(content).toContain("heap agreement add");
      expect(content).toMatch(/one-time consent/i);
      expect(content).toMatch(/partial coverage/i);
      expect(content).toMatch(/local-only/i);
      expect(content).toMatch(/host permissions/i);
      expect(content).toMatch(/ask only for an alias, never the value/i);
      expect(content).toContain("heap agreement local prepare <alias>");
      expect(content).toContain("heap agreement local import <alias>");
      expect(content).toMatch(/never read or display the input file/i);
      expect(content).toMatch(/same-user processes can read/i);
      expect(content).toMatch(/sent to a cloud service cannot be recalled/i);
    }
  });

  it.each<Host>(["codex", "claude", "opencode"])("retains the check in %s child profiles without hooks", (host) => {
    const templates = generated(host);
    const extension = host === "codex" ? "toml" : "md";
    for (const role of ["implement", "check", "research"]) {
      const content = required(templates, `.${host}/agents/heap-${role}.${extension}`);
      expect(content).toContain(check);
      if (host === "opencode") expect(content).toContain(installedAgreementOnly);
      expect(content).toMatch(/do not expand the delegated scope/i);
      expect(content).toMatch(/if checking is unavailable/i);
      expect(content).toMatch(/ask only for an alias, never the value/i);
      expect(content).toContain("heap agreement local prepare <alias>");
      expect(content).toContain("heap agreement local import <alias>");
      expect(content).toMatch(/never read or display the file/i);
      expect(content).toMatch(/same-user processes can read/i);
      expect(content).toMatch(/sent to a cloud service cannot be recalled/i);
    }
    const resume = host === "codex"
      ? ".agents/skills/heap-continue/SKILL.md"
      : `.${host}/commands/heap/continue.md`;
    expect(required(templates, resume)).toContain(check);
  });
});

describe("working agreements in synthetic hook events", () => {
  let root: string;
  let fakeBin: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-agreement-hooks-"));
    fakeBin = path.join(root, "bin");
    fs.mkdirSync(fakeBin);
    fs.mkdirSync(path.join(root, "home"));
    write(root, "bin/heap", "#!/bin/sh\nprintf invoked > \"$HOME/unexpected-heap-call\"\nexit 1\n");
    fs.chmodSync(path.join(fakeBin, "heap"), 0o755);
    write(root, ".heap/context/WORKSPACE.md", secret);
    write(root, ".heap/tasks/demo/prd.md", "# Synthetic task\n");
    write(root, ".heap/workflow.md", "## Phase Index\n[workflow-state:no_task]\nNo task.\n[/workflow-state:no_task]\n## Phase 1: Plan\n");
    write(root, ".heap/scripts/common/__init__.py", "");
    write(root, ".heap/scripts/common/active_task.py", [
      "from types import SimpleNamespace",
      "def resolve_context_key(data=None, **kwargs):",
      "    return None",
      "def resolve_active_task(root, data=None, **kwargs):",
      "    task = '.heap/tasks/demo' if isinstance(data, dict) and data.get('session_id') == 'parent' else None",
      "    return SimpleNamespace(task_path=task, context_key=None, stale=False, source='session', source_type='session')",
      "",
    ].join("\n"));
    write(root, ".heap/scripts/common/task_workflow.py", [
      "def resolve_workflow_path(root, **kwargs):",
      "    return root / '.heap' / 'workflow.md'",
      "",
    ].join("\n"));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function hook(host: "codex" | "claude", name: string, payload: object): Record<string, unknown> {
    const relative = `.${host}/hooks/${name}`;
    write(root, relative, required(generated(host), relative));
    const input = path.join(root, "event.json");
    fs.writeFileSync(input, JSON.stringify({ cwd: root, ...payload }));
    const fd = fs.openSync(input, "r");
    let result;
    try {
      result = spawnSync(python, ["-B", path.join(root, relative)], {
        cwd: root,
        encoding: "utf8",
        stdio: [fd, "pipe", "pipe"],
        timeout: 10_000,
        env: { HOME: path.join(root, "home"), PATH: fakeBin, PYTHONDONTWRITEBYTECODE: "1" },
      });
    } finally {
      fs.closeSync(fd);
    }
    expect(result.status, result.stderr || String(result.error)).toBe(0);
    expect(result.stdout).not.toContain(secret);
    expect(fs.existsSync(path.join(root, "home/unexpected-heap-call"))).toBe(false);
    return JSON.parse(result.stdout) as Record<string, unknown>;
  }

  it.each(["codex", "claude"] as const)("reminds %s on a normal user turn without consulting the CLI", (host) => {
    const output = hook(host, "inject-workflow-state.py", { hook_event_name: "UserPromptSubmit", prompt: "continue" });
    const event = output.hookSpecificOutput as { additionalContext: string; permissionDecision?: string };
    expect(event.additionalContext).toContain(check);
    expect(event.additionalContext).toMatch(/reminder grants no permission/i);
    expect(event.permissionDecision).toBeUndefined();
  });

  it.each(["codex", "claude"] as const)("keeps %s startup reminders bounded and redacted", (host) => {
    for (const workflow of [workflowMdTemplate, tddWorkflowTemplate, channelDrivenSubagentDispatchWorkflowTemplate]) {
      write(root, ".heap/workflow.md", workflow);
      const output = hook(host, "session-start.py", { hook_event_name: "SessionStart", source: "compact", session_id: "other" });
      const event = output.hookSpecificOutput as { additionalContext: string; permissionDecision?: string };
      expect(event.additionalContext).toContain(check);
      expect(Buffer.byteLength(event.additionalContext)).toBeLessThan(20_000);
      expect(event.permissionDecision).toBeUndefined();
    }
  });

  it("recognizes user edits to generated hook and workflow templates", () => {
    const samples = [
      [".codex/hooks/inject-workflow-state.py", required(generated("codex"), ".codex/hooks/inject-workflow-state.py")],
      [".claude/hooks/inject-subagent-context.py", required(generated("claude"), ".claude/hooks/inject-subagent-context.py")],
      [".opencode/plugins/inject-workflow-state.js", required(generated("opencode"), ".opencode/plugins/inject-workflow-state.js")],
      [".heap/workflow.md", workflowMdTemplate],
    ];
    for (const [file, original] of samples) {
      write(root, file, original);
      const receipt = { [file]: computeHash(original) };
      expect(isTemplateModified(root, file, receipt)).toBe(false);
      write(root, file, `${original}\nuser customization\n`);
      expect(isTemplateModified(root, file, receipt)).toBe(true);
      expect(fs.readFileSync(path.join(root, file), "utf8")).toContain("user customization");
    }
  });

  it.each(["codex", "claude"] as const)("reminds a dispatched %s child without granting tool permission", (host) => {
    const payload = host === "codex"
      ? { hook_event_name: "SubagentStart", agent_type: "heap-research", session_id: "parent" }
      : { hook_event_name: "PreToolUse", tool_name: "Task", session_id: "parent", tool_input: { subagent_type: "heap-research", prompt: "Research safely" } };
    const output = hook(host, "inject-subagent-context.py", payload);
    const event = output.hookSpecificOutput as { additionalContext?: string; updatedInput?: { prompt: string }; permissionDecision?: string };
    expect(event.additionalContext ?? event.updatedInput?.prompt).toContain(check);
    expect(event.additionalContext ?? event.updatedInput?.prompt).toMatch(/never expand delegation/i);
    expect(event.permissionDecision).toBeUndefined();
    if (host === "claude") expect(event.updatedInput?.prompt).toContain("Research safely");
  });

  it("reminds OpenCode on a turn and child dispatch without reading local-only data", async () => {
    vi.stubEnv("PATH", fakeBin);
    vi.stubEnv("HOME", path.join(root, "home"));
    for (const workflow of [workflowMdTemplate, tddWorkflowTemplate, channelDrivenSubagentDispatchWorkflowTemplate]) {
      write(root, ".heap/workflow.md", workflow);
      const startup = buildSessionContext(new TrellisContext(root), { sessionID: "parent" });
      expect(startup).toContain(check);
      expect(startup).toContain(installedAgreementOnly);
      expect(startup).not.toContain(secret);
      expect(Buffer.byteLength(startup)).toBeLessThan(20_000);
    }
    const transform = await injectWorkflowState({ directory: root }) as {
      [MESSAGES_TRANSFORM_HOOK]: (input: object, output: { messages: unknown[] }) => Promise<void>;
    };
    const messages = [{ info: { role: "user", sessionID: "parent", agent: "build" }, parts: [{ type: "text", text: "continue" }] }];
    await transform[MESSAGES_TRANSFORM_HOOK]({}, { messages });
    const rendered = JSON.stringify(messages);
    expect(rendered).toContain(check);
    expect(rendered).toContain(installedAgreementOnly);
    expect(rendered).not.toContain(secret);
    expect(Buffer.byteLength(rendered)).toBeLessThan(20_000);

    const plugin = await injectSubagentContext({ directory: root, platform: "linux", env: {} }) as {
      "tool.execute.before": (input: object, output: { args: { subagent_type: string; prompt: string } }) => Promise<void>;
    };
    const output = { args: { subagent_type: "heap-research", prompt: "Research safely" } };
    await plugin["tool.execute.before"]({ tool: "task", sessionID: "parent" }, output);
    expect(output.args.prompt).toContain(check);
    expect(output.args.prompt).toContain(installedAgreementOnly);
    expect(output.args.prompt).toMatch(/never expand delegation/i);
    expect(output.args.prompt).not.toContain(secret);
    expect(Buffer.byteLength(output.args.prompt)).toBeLessThan(20_000);
    expect(fs.existsSync(path.join(root, "home/unexpected-heap-call"))).toBe(false);
  });
});
