import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const scripts = path.resolve(__dirname, "../../src/templates/trellis/scripts");

function hasPython(): boolean {
  try {
    execFileSync("python3", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!hasPython())(
  "shared runtime with six built-in platforms",
  () => {
    let project: string;

    beforeEach(() => {
      project = fs.mkdtempSync(
        path.join(os.tmpdir(), "heap-platform-runtime-"),
      );
    });

    afterEach(() => {
      fs.rmSync(project, { recursive: true, force: true });
    });

    function runPython(source: string): unknown {
      const env: NodeJS.ProcessEnv = { ...process.env, PYTHONPATH: scripts };
      for (const name of [
        "HEAP_PLATFORM",
        "HEAP_CONTEXT_ID",
        "TRELLIS_PLATFORM",
        "TRELLIS_CONTEXT_ID",
        "DSH_SESSION_ID",
        "CLAUDE_CODE_SESSION_ID",
        "CODEX_THREAD_ID",
        "COPILOT_SESSION_ID",
        "COPILOT_SESSIONID",
      ]) {
        env[name] = undefined;
      }
      const result = spawnSync("python3", ["-c", source], {
        cwd: project,
        encoding: "utf-8",
        env,
      });
      expect(result.status, result.stderr).toBe(0);
      return JSON.parse(result.stdout);
    }

    it("detects the six built-ins and rejects retired platform adapters", () => {
      const result = runPython(`
import json, tempfile
from pathlib import Path
from common.cli_adapter import detect_platform, get_cli_adapter
names = {"claude": ".claude", "codex": ".codex", "copilot": ".github/copilot", "opencode": ".opencode", "dsh": ".dsh", "omp": ".omp"}
found = {}
for name, directory in names.items():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root / directory).mkdir(parents=True)
        adapter = get_cli_adapter(name)
        found[name] = [adapter.config_dir_name, adapter.cli_name, detect_platform(root)]
try:
    get_cli_adapter("kiro")
    retired = "accepted"
except ValueError:
    retired = "rejected"
print(json.dumps({"platforms": found, "retired": retired}))
`);
      expect(result).toEqual({
        platforms: {
          claude: [".claude", "claude", "claude"],
          codex: [".codex", "codex", "codex"],
          copilot: [".github/copilot", "copilot", "copilot"],
          opencode: [".opencode", "opencode", "opencode"],
          dsh: [".dsh", "dsh", "dsh"],
          omp: [".omp", "omp", "omp"],
        },
        retired: "rejected",
      });
    });

    it("uses the generated paths for DSH, OMP and Copilot", () => {
      const result = runPython(`
import json
from pathlib import Path
from common.cli_adapter import get_cli_adapter
root = Path("/example")
print(json.dumps({
    "dsh_start": get_cli_adapter("dsh").get_trellis_command_path("start"),
    "dsh_check": get_cli_adapter("dsh").get_trellis_command_path("check"),
    "omp_start": str(get_cli_adapter("omp").get_commands_path(root, "trellis", "start.md")),
    "copilot_agent": str(get_cli_adapter("copilot").get_agent_path("heap-check", root)),
}))
`);
      expect(result).toEqual({
        dsh_start: ".dsh/skills/heap-start/SKILL.md",
        dsh_check: ".agents/skills/heap-check/SKILL.md",
        omp_start: "/example/.omp/commands/heap-start.md",
        copilot_agent: "/example/.github/agents/heap-check.agent.md",
      });
    });

    it("keeps explicit context identity and workflow routing available", () => {
      const result = runPython(`
import json, os
from common.active_task import resolve_context_key
from common.workflow_phase import resolve_effective_platform
custom = resolve_context_key({"platform": "my-tool", "session_id": "s1"}, allow_environment_context=False)
os.environ["TRELLIS_CONTEXT_ID"] = "my-tool-context"
override = resolve_context_key()
os.environ["HEAP_CONTEXT_ID"] = "new-context"
preferred = resolve_context_key()
os.environ["HEAP_CONTEXT_ID"] = "  "
fallback = resolve_context_key()
os.environ.pop("TRELLIS_CONTEXT_ID")
os.environ["DSH_SESSION_ID"] = "dsh-id"
os.environ["CODEX_THREAD_ID"] = "parent-id"
print(json.dumps({
    "custom": custom,
    "override": override, "preferred": preferred, "fallback": fallback,
    "dsh_precedence": resolve_context_key(),
    "dsh_label": resolve_effective_platform("dsh", {}),
    "omp_label": resolve_effective_platform("omp", {}),
    "codex_auto": resolve_effective_platform("codex", {}),
    "codex_inline": resolve_effective_platform("codex", {"codex": {"dispatch_mode": "inline"}}),
}))
`);
      expect(result).toEqual({
        custom: "my-tool_s1",
        override: "my-tool-context",
        preferred: "new-context",
        fallback: "my-tool-context",
        dsh_precedence: "dsh_dsh-id",
        dsh_label: "DeepSeek Harness",
        omp_label: "Oh My Pi",
        codex_auto: "codex-sub-agent",
        codex_inline: "codex-inline",
      });
    });

    it("routes all six platforms in every bundled workflow", () => {
      const repoRoot = path.resolve(__dirname, "../../../..");
      const workflows = [
        path.join(repoRoot, "packages/cli/src/templates/trellis/workflow.md"),
        ...["native", "tdd", "channel-driven-subagent-dispatch"].map((name) =>
          path.join(repoRoot, "marketplace/workflows", name, "workflow.md"),
        ),
      ];
      const result = runPython(`
import json
from pathlib import Path
from common.workflow_phase import filter_platform, resolve_effective_platform
paths = ${JSON.stringify(workflows)}
result = {}
for path in paths:
    text = Path(path).read_text()
    start = text.index("#### 2.1 Implement")
    end = text.find("#### 2.2", start)
    section = text[start:end] if end >= 0 else text[start:]
    result[Path(path).parent.name] = {}
    for platform in ("claude", "codex", "copilot", "opencode", "dsh", "omp"):
        filtered = filter_platform(section, resolve_effective_platform(platform, {}))
        result[Path(path).parent.name][platform] = bool(
            "heap-implement" in filtered or "heap-before-dev" in filtered or "heap channel" in filtered
        )
print(json.dumps(result))
`);
      for (const routes of Object.values(
        result as Record<string, Record<string, boolean>>,
      )) {
        expect(routes).toEqual({
          claude: true,
          codex: true,
          copilot: true,
          opencode: true,
          dsh: true,
          omp: true,
        });
      }
    });
  },
);
