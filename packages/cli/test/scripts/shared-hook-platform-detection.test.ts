import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const hooksDir = path.resolve(__dirname, "../../src/templates/shared-hooks");
const hooks = [
  "session-start.py",
  "inject-workflow-state.py",
  "inject-subagent-context.py",
];
const probe = `
import importlib.util, json, os, sys
hook, invoked_as, payload, values = sys.argv[1:]
for key in ("HEAP_PLATFORM", "TRELLIS_PLATFORM", "CLAUDE_PROJECT_DIR", "COPILOT_PROJECT_DIR"):
    os.environ.pop(key, None)
os.environ.update(json.loads(values))
spec = importlib.util.spec_from_file_location("trellis_hook_probe", hook)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
sys.argv[0] = invoked_as
print(module._detect_platform(json.loads(payload)) or "none")
`;

const hasPython = spawnSync("python3", ["--version"], {
  stdio: "ignore",
  timeout: 5000,
}).status === 0;

function detect(
  hook: string,
  invokedAs: string,
  payload: Record<string, string> = {},
  env: Record<string, string> = {},
): string {
  const result = spawnSync(
    "python3",
    ["-c", probe, path.join(hooksDir, hook), invokedAs, JSON.stringify(payload), JSON.stringify(env)],
    { encoding: "utf8", timeout: 5000 },
  );
  expect(result.status, result.stderr || result.error?.message).toBe(0);
  return result.stdout.trim();
}

describe.skipIf(!hasPython)("shared hook platform detection", () => {
  it.each(hooks)("%s uses the actual built-in hook path before inherited environment aliases", (hook) => {
    expect(detect(hook, path.join("project", ".codex", "hooks", hook), {}, { CLAUDE_PROJECT_DIR: "project" })).toBe("codex");
    expect(detect(hook, path.join("project", ".github", "copilot", "hooks", hook), {}, { CLAUDE_PROJECT_DIR: "project" })).toBe("copilot");
    expect(detect(hook, path.join("project", ".claude", "hooks", hook))).toBe("claude");
  });

  it.each(hooks)("%s accepts an explicit project-local integration identity", (hook) => {
    const invokedAs = path.join("project", ".claude", "hooks", hook);
    expect(detect(hook, invokedAs, {}, { HEAP_PLATFORM: "local-agent", TRELLIS_PLATFORM: "old" })).toBe("local-agent");
    expect(detect(hook, invokedAs, {}, { TRELLIS_PLATFORM: "local-agent" })).toBe("local-agent");
    expect(detect(hook, invokedAs, { trellis_platform: "custom-agent" }, { CLAUDE_PROJECT_DIR: "project" })).toBe("custom-agent");
  });

  it("recognizes the Codex SubagentStart event", () => {
    expect(detect("inject-subagent-context.py", "hook.py", { hook_event_name: "SubagentStart" })).toBe("codex");
  });
});
