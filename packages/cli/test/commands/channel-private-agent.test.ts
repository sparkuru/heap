import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadAgent } from "../../src/commands/channel/agent-loader.js";
import { assembleContext } from "../../src/commands/channel/context-loader.js";
import { resolveTrustedRoots } from "../../src/commands/channel/context-trust.js";

const scripts = path.resolve("src/templates/trellis/scripts");
const isWin = process.platform === "win32";

let home: string;
let cwd: string;
let knowledge: string;

function registerPrivate(): string {
  const result = spawnSync(
    "python3",
    [
      "-ISB",
      "-c",
      `
import sys
sys.path.insert(0, sys.argv[1])
from common.private_history import initialize, roots
from common.project_identity import checked_write, manage
with checked_write(manage("register")) as project:
    root, state = roots(project)
    (root / "workflow.md").write_text("workflow")
    initialize(project)
    print(root)
`,
      scripts,
    ],
    { cwd, encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}

function writePrivateAgent(name: string, body: string): string {
  const dir = path.join(knowledge, "agents");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${name}.md`);
  fs.writeFileSync(file, body, { mode: 0o600 });
  return file;
}

const reviewer = [
  "---",
  "name: reviewer",
  "description: Review changes",
  "provider: codex",
  "model: gpt-5",
  "---",
  "",
  "Review the change carefully.",
].join("\n");

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-private-agent-"));
  cwd = path.join(home, "business");
  fs.mkdirSync(cwd);
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.stubEnv("GIT_OPTIONAL_LOCKS", "0");
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
  ])
    vi.stubEnv(key, undefined);
  knowledge = registerPrivate();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

describe("Private applied channel agents", () => {
  it("loads agents/<id>.md from the validated Private knowledge root", () => {
    const file = writePrivateAgent("reviewer", reviewer);
    const agent = loadAgent("reviewer", cwd);
    expect(agent.name).toBe("reviewer");
    expect(agent.description).toBe("Review changes");
    expect(agent.provider).toBe("codex");
    expect(agent.model).toBe("gpt-5");
    expect(agent.systemPrompt).toBe("Review the change carefully.");
    expect(agent.filePath).toBe(file);
  });

  it("does not trust the Private knowledge root for --file or --jsonl context", () => {
    const file = writePrivateAgent("reviewer", reviewer);
    const trusted = resolveTrustedRoots(cwd);
    expect(trusted).toEqual([]);
    const context = assembleContext(cwd, [file], [], trusted);
    expect(context.prompt).toBe("");
    expect(context.paths).toEqual([]);
  });

  it("only accepts the exact agents/<id>.md path", () => {
    const dir = path.join(knowledge, "agents");
    fs.mkdirSync(path.join(dir, "nested"), { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      path.join(dir, "nested", "architect.md"),
      reviewer,
      { mode: 0o600 },
    );
    fs.mkdirSync(path.join(dir, "planner"), { mode: 0o700 });
    fs.writeFileSync(path.join(dir, "planner", "AGENT.md"), reviewer, {
      mode: 0o600,
    });
    expect(() => loadAgent("architect", cwd)).toThrow(/not found/);
    expect(() => loadAgent("planner", cwd)).toThrow(/not found/);
    expect(() => loadAgent("../reviewer", cwd)).toThrow(/not allowed/);
  });

  it.skipIf(isWin)("refuses a linked role file or linked agents directory", () => {
    const outside = path.join(home, "outside.md");
    fs.writeFileSync(outside, reviewer, { mode: 0o600 });
    const dir = path.join(knowledge, "agents");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.symlinkSync(outside, path.join(dir, "linked.md"));
    expect(() => loadAgent("linked", cwd)).toThrow(/not found/);

    fs.rmSync(dir, { recursive: true, force: true });
    const outsideDir = path.join(home, "outside-agents");
    fs.mkdirSync(outsideDir, { mode: 0o700 });
    fs.writeFileSync(path.join(outsideDir, "linked.md"), reviewer, {
      mode: 0o600,
    });
    fs.symlinkSync(outsideDir, dir);
    expect(() => loadAgent("linked", cwd)).toThrow(/not found/);
  });
});
