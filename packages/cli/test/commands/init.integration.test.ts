/**
 * Integration tests for the init() command.
 *
 * Tests the full init flow in real temp directories with minimal mocking.
 * Only external dependencies are mocked: figlet, inquirer, child_process.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// === External dependency mocks (hoisted by vitest) ===

vi.mock("figlet", () => ({
  default: { textSync: vi.fn(() => "TRELLIS") },
}));

vi.mock("inquirer", () => ({
  default: { prompt: vi.fn().mockResolvedValue({}) },
}));

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execSync: vi.fn().mockReturnValue(""),
}));

const registryDownload = vi.hoisted(() => ({
  files: new Map<string, string>(),
  filesBySource: new Map<string, Map<string, string>>(),
}));

vi.mock("giget", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  return {
    downloadTemplate: vi.fn(
      async (source: string, options: { dir: string }) => {
        for (const [relativePath, content] of registryDownload.filesBySource.get(source) ?? registryDownload.files) {
          const targetPath = path.join(options.dir, relativePath);
          fs.mkdirSync(path.dirname(targetPath), { recursive: true });
          fs.writeFileSync(targetPath, content, "utf-8");
        }
      },
    ),
  };
});

// === Imports ===

import { init } from "../../src/commands/init.js";
import { update } from "../../src/commands/update.js";
import { VERSION } from "../../src/constants/version.js";
import { DIR_NAMES, FILE_NAMES, PATHS } from "../../src/constants/paths.js";
import { collectPlatformTemplates } from "../../src/configurators/index.js";
import {
  computeHash,
  isTemplateModified,
  loadHashes,
  removeHash,
  saveHashes,
} from "../../src/utils/template-hash.js";
import {
  COPILOT_INSTRUCTIONS_PATH,
  getCopilotInstructions,
} from "../../src/templates/copilot/index.js";
import { configYamlTemplate } from "../../src/templates/trellis/index.js";
import { execSync } from "node:child_process";

// eslint-disable-next-line @typescript-eslint/no-empty-function
const noop = () => {};

describe("init() integration", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-init-int-"));
    vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
    vi.spyOn(console, "log").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
    registryDownload.files.clear();
    registryDownload.filesBySource.clear();
    vi.mocked(execSync).mockClear();
    vi.mocked(execSync).mockImplementation(((cmd: string) => {
      const expectedPythonCmd =
        process.platform === "win32" ? "python" : "python3";
      if (cmd === `${expectedPythonCmd} --version`) {
        return "Python 3.11.12";
      }
      return "";
    }) as typeof execSync);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("#1 creates expected directory structure with defaults", async () => {
    await init({ yes: true });

    // Core workflow structure
    expect(fs.existsSync(path.join(tmpDir, DIR_NAMES.WORKFLOW))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, PATHS.SCRIPTS))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, PATHS.WORKSPACE))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, PATHS.TASKS))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, PATHS.SPEC))).toBe(true);

    // Default platforms: cursor + claude
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".codex"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".agents", "skills"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".agent", "workflows"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".kiro", "skills"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".gemini"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".qoder"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".codebuddy"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".devin", "workflows"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".github", "copilot"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".factory"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".pi"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".kimi-code"))).toBe(false);

    // Root files
    expect(fs.existsSync(path.join(tmpDir, "AGENTS.md"))).toBe(true);

    // Built-in multi-file skills are installed for default platforms.
    expect(
      fs.existsSync(
        path.join(tmpDir, ".claude", "skills", "trellis-meta", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          tmpDir,
          ".claude",
          "skills",
          "trellis-spec-bootstrap",
          "SKILL.md",
        ),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          tmpDir,
          ".cursor",
          "skills",
          "trellis-meta",
          "references",
          "local-architecture",
          "overview.md",
        ),
      ),
    ).toBe(true);
  });

  it("initializes an empty spec without contacting a supplied registry", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("unexpected network"));
    vi.stubGlobal("fetch", fetchMock);

    await init({ yes: true, cursor: true, user: "alice", emptySpec: true, registry: "invalid registry" });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".trellis/workflow.md"))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".trellis/scripts/get_context.py"))).toBe(true);
    expect(Object.keys(loadHashes(tmpDir)).some((key) => key.startsWith(".trellis/spec/"))).toBe(false);
    const task = path.join(tmpDir, ".trellis/tasks/00-bootstrap-guidelines");
    const prd = fs.readFileSync(path.join(task, "prd.md"), "utf-8");
    const metadata = JSON.parse(fs.readFileSync(path.join(task, "task.json"), "utf-8")) as { relatedFiles: string[] };
    expect(prd).toContain("Missing specs are valid");
    expect(prd).toContain("trellis-spec-bootstrap");
    expect(prd).not.toContain(".trellis/spec/backend/");
    expect(metadata.relatedFiles).toEqual([]);
    expect(fs.readFileSync(path.join(tmpDir, ".trellis/config.yaml"), "utf-8")).not.toMatch(/^registry:\s*$/m);

    await update({ force: true });
    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec"))).toBe(false);
  });

  it("keeps existing specs and registry configuration on forced empty re-init", async () => {
    await init({ yes: true, cursor: true, user: "alice" });
    const custom = path.join(tmpDir, ".trellis/spec/custom.md");
    fs.writeFileSync(custom, "user conventions\n");
    const config = path.join(tmpDir, ".trellis/config.yaml");
    fs.appendFileSync(config, "\nregistry:\n  spec:\n    source: gitlab:local/registry/spec\n");
    const fetchMock = vi.fn().mockRejectedValue(new Error("unexpected network"));
    vi.stubGlobal("fetch", fetchMock);

    await init({ yes: true, cursor: true, user: "alice", force: true, emptySpec: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(fs.readFileSync(custom, "utf-8")).toBe("user conventions\n");
    expect(fs.readFileSync(config, "utf-8")).toContain("source: gitlab:local/registry/spec");
  });

  it.each([
    { template: "remote" },
    { append: true },
    { overwrite: true },
  ])("rejects empty spec with contradictory remote options before writes: %o", async (conflict) => {
    await expect(init({ yes: true, cursor: true, user: "alice", emptySpec: true, ...conflict })).rejects.toThrow(/empty-spec/i);
    expect(fs.readdirSync(tmpDir)).toEqual([]);
  });

  it("offers empty spec interactively even when the default marketplace is offline", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const inquirer = (await import("inquirer")).default;
    let offeredEmpty = false;
    vi.mocked(inquirer.prompt).mockImplementation(((questions: unknown) => {
      const q = (Array.isArray(questions) ? questions[0] : questions) as { name?: string; choices?: { value: string }[] };
      if (q.name === "template") {
        offeredEmpty = q.choices?.some((choice) => choice.value === "__empty_spec__") ?? false;
        return Promise.resolve({ template: "__empty_spec__" });
      }
      throw new Error(`Unexpected prompt: ${q.name}`);
    }) as never);

    await init({ cursor: true, user: "alice" });

    expect(offeredEmpty).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec"))).toBe(false);
  });

  it.each(["marketplace", "direct", "offline"] as const)("offers empty spec with a %s registry", async (mode) => {
    const index = JSON.stringify({ version: 1, templates: [{ id: "remote", type: "spec", name: "Remote", path: "spec" }] });
    vi.stubGlobal("fetch", mode === "offline"
      ? vi.fn().mockRejectedValue(new Error("offline"))
      : vi.fn().mockResolvedValue(mode === "direct"
        ? { status: 404, ok: false }
        : { status: 200, ok: true, text: () => Promise.resolve(index) }));
    registryDownload.files.set("should-not-install.md", "remote");
    const inquirer = (await import("inquirer")).default;
    vi.mocked(inquirer.prompt).mockImplementation(((questions: unknown) => {
      const q = (Array.isArray(questions) ? questions[0] : questions) as { name?: string };
      if (q.name === "template") return Promise.resolve({ template: "__empty_spec__" });
      if (q.name === "registryChoice") return Promise.resolve({ registryChoice: "__empty_spec__" });
      throw new Error(`Unexpected prompt: ${q.name}`);
    }) as never);

    await init({ cursor: true, user: "alice", registry: "gitlab:local/registry/spec" });

    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".trellis/workflow.md"))).toBe(true);
  });

  it("supports an interactive empty spec for the whole monorepo", async () => {
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/web", name: "@app/web" },
      { rel: "packages/api", name: "@app/api" },
    ]);
    const fetchMock = vi.fn().mockRejectedValue(new Error("unexpected network"));
    vi.stubGlobal("fetch", fetchMock);
    const inquirer = (await import("inquirer")).default;
    vi.mocked(inquirer.prompt).mockImplementation(((questions: unknown) => {
      const q = (Array.isArray(questions) ? questions[0] : questions) as { name?: string };
      if (q.name === "specMode") return Promise.resolve({ specMode: "__empty_spec__" });
      throw new Error(`Unexpected prompt: ${q.name}`);
    }) as never);

    await init({ cursor: true, user: "alice", monorepo: true, registry: "gitlab:local/registry/spec" });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec"))).toBe(false);
    expect(fs.readFileSync(path.join(tmpDir, ".trellis/config.yaml"), "utf-8")).toContain("packages:");
  });

  it("supports unattended empty spec in a monorepo", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    const fetchMock = vi.fn().mockRejectedValue(new Error("unexpected network"));
    vi.stubGlobal("fetch", fetchMock);

    await init({ yes: true, cursor: true, user: "alice", monorepo: true, emptySpec: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec"))).toBe(false);
    const metadata = JSON.parse(fs.readFileSync(path.join(tmpDir, ".trellis/tasks/00-bootstrap-guidelines/task.json"), "utf-8")) as { relatedFiles: string[] };
    expect(metadata.relatedFiles).toEqual([]);
    expect(fs.readFileSync(path.join(tmpDir, ".trellis/config.yaml"), "utf-8")).toContain("packages:");
  });

  it("preserves existing monorepo specs on forced empty re-init", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    await init({ yes: true, cursor: true, user: "alice", monorepo: true });
    const specDir = path.join(tmpDir, ".trellis/spec");
    const custom = path.join(specDir, "web", "conventions.md");
    fs.mkdirSync(path.dirname(custom), { recursive: true });
    fs.writeFileSync(custom, "monorepo conventions\n");
    const beforeEntries = fs.readdirSync(specDir).sort();
    const beforeSpecHashes = Object.entries(loadHashes(tmpDir)).filter(([key]) => key.startsWith(".trellis/spec/"));
    const fetchMock = vi.fn().mockRejectedValue(new Error("unexpected network"));
    vi.stubGlobal("fetch", fetchMock);

    await init({ yes: true, cursor: true, user: "alice", monorepo: true, force: true, emptySpec: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(fs.readFileSync(custom, "utf-8")).toBe("monorepo conventions\n");
    expect(fs.readdirSync(specDir).sort()).toEqual(beforeEntries);
    const afterHashes = loadHashes(tmpDir);
    for (const [key, hash] of beforeSpecHashes) expect(afterHashes[key]).toEqual(hash);
  });

  it("allows empty spec after entering a custom registry in the picker", async () => {
    const index = { version: 1, templates: [{ id: "remote", type: "spec", name: "Remote", path: "spec" }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      json: () => Promise.resolve(index),
      text: () => Promise.resolve(JSON.stringify(index)),
    }));
    const readline = (await import("node:readline")).default;
    vi.spyOn(readline, "createInterface").mockReturnValue({
      question: (_prompt: string, answer: (value: string) => void) => answer("gitlab:local/registry/spec"),
      close: () => undefined,
    } as unknown as ReturnType<typeof readline.createInterface>);
    const inquirer = (await import("inquirer")).default;
    let templatePrompts = 0;
    vi.mocked(inquirer.prompt).mockImplementation(((questions: unknown) => {
      const q = (Array.isArray(questions) ? questions[0] : questions) as { name?: string };
      if (q.name === "template") return Promise.resolve({ template: ++templatePrompts === 1 ? "__custom__" : "__empty_spec__" });
      throw new Error(`Unexpected prompt: ${q.name}`);
    }) as never);

    await init({ cursor: true, user: "alice" });

    expect(templatePrompts).toBe(2);
    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec"))).toBe(false);
    expect(fs.readFileSync(path.join(tmpDir, ".trellis/config.yaml"), "utf-8")).not.toMatch(/^registry:\s*$/m);
  });

  it("fresh init with Python checks skipped fails before project creation if metadata helper is unavailable", async () => {
    vi.stubEnv("TRELLIS_SKIP_PYTHON_CHECK", "1");
    vi.stubEnv("PATH", path.join(tmpDir, "empty-bin"));
    await expect(init({ yes: true, workflow: "native" })).rejects.toThrow(/Python/i);
    expect(fs.readdirSync(tmpDir)).toEqual([]);
  });

  it("#1a writes .gitattributes with the journal merge=union rule (#415)", async () => {
    await init({ yes: true });

    const gitattributes = fs.readFileSync(
      path.join(tmpDir, ".gitattributes"),
      "utf-8",
    );
    expect(gitattributes).toContain(
      ".trellis/workspace/*/journal-*.md merge=union",
    );
    expect(gitattributes).not.toContain("index.md merge=union");
  });

  it("#1b does not print the promotional pain-point block", async () => {
    await init({ yes: true });

    const logOutput = vi
      .mocked(console.log)
      .mock.calls.flat()
      .filter((part): part is string => typeof part === "string")
      .join("\n");

    expect(logOutput).not.toContain("Sound familiar?");
    expect(logOutput).not.toContain("You'll never say these again!!");
    expect(logOutput).not.toContain("Wrote CLAUDE.md, AI ignored it");
  });

  it("#2 single platform creates only that platform directory", async () => {
    await init({ yes: true, claude: true });

    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".opencode"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".codex"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".agents", "skills"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".agent", "workflows"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".kiro", "skills"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".gemini"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".qoder"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".codebuddy"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".devin", "workflows"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".github", "copilot"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".factory"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".pi"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".kimi-code"))).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".claude", "skills", "trellis-meta", "SKILL.md"),
      ),
    ).toBe(true);
  });

  it("#3 multi platform creates all selected platform directories", async () => {
    await init({ yes: true, claude: true, cursor: true, opencode: true });

    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".opencode"))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".codex"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".agents", "skills"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".agent", "workflows"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".kiro", "skills"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".gemini"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".qoder"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".codebuddy"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".devin", "workflows"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".github", "copilot"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".pi"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".kimi-code"))).toBe(false);
  });

  it("#3b codex platform creates skills plus .codex assets", async () => {
    await init({ yes: true, codex: true });

    expect(fs.existsSync(path.join(tmpDir, ".agents", "skills"))).toBe(true);
    // Codex SessionStart hook was removed (de-recursion fix); the
    // <trellis-bootstrap> notice in inject-workflow-state.py invokes
    // `$trellis-start` to load workflow context, so the skill is emitted.
    expect(
      fs.existsSync(
        path.join(tmpDir, ".agents", "skills", "trellis-start", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          tmpDir,
          ".agents",
          "skills",
          "trellis-finish-work",
          "SKILL.md",
        ),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".agents", "skills", "trellis-continue", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".agents", "skills", "trellis-meta", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          tmpDir,
          ".agents",
          "skills",
          "trellis-meta",
          "references",
          "local-architecture",
          "overview.md",
        ),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".codex", "skills", "trellis-meta", "SKILL.md"),
      ),
    ).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".codex", "config.toml"))).toBe(
      true,
    );
    expect(
      fs.existsSync(
        path.join(tmpDir, ".codex", "agents", "trellis-check.toml"),
      ),
    ).toBe(true);
    // parallel skill removed — platform-native worktree features used instead
    expect(fs.existsSync(path.join(tmpDir, ".codex", "hooks.json"))).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".codex", "hooks", "session-start.py")),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".gemini"))).toBe(false);

    const hashFile = path.join(
      tmpDir,
      DIR_NAMES.WORKFLOW,
      ".template-hashes.json",
    );
    const hashesFile = JSON.parse(fs.readFileSync(hashFile, "utf-8")) as {
      __version?: number;
      hashes?: Record<string, string>;
    };
    const hashes = hashesFile.hashes ?? {};
    const trackedPaths = Object.keys(hashes).map((p) => p.replace(/\\/g, "/"));
    expect(trackedPaths).toContain(".agents/skills/trellis-meta/SKILL.md");
    expect(trackedPaths).toContain(
      ".agents/skills/trellis-meta/references/local-architecture/overview.md",
    );
    expect(trackedPaths).toContain(
      ".agents/skills/trellis-spec-bootstrap/SKILL.md",
    );
    expect(trackedPaths).toContain(
      ".agents/skills/trellis-spec-bootstrap/references/spec-writing.md",
    );
  });

  it("#3c kiro platform creates .kiro/skills", async () => {
    await init({ yes: true, kiro: true });

    expect(fs.existsSync(path.join(tmpDir, ".kiro", "skills"))).toBe(true);
    // Kiro is agent-capable → trellis-start skill not emitted.
    expect(
      fs.existsSync(
        path.join(tmpDir, ".kiro", "skills", "trellis-start", "SKILL.md"),
      ),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".kiro", "skills", "trellis-finish-work", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".kiro", "skills", "trellis-continue", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".kiro", "skills", "trellis-check", "SKILL.md"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);
  });

  it("#3d antigravity platform creates .agent/workflows", async () => {
    await init({ yes: true, antigravity: true });

    expect(fs.existsSync(path.join(tmpDir, ".agent", "workflows"))).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".agent", "workflows", "start.md")),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".gemini"))).toBe(false);
  });

  it("#3f devin platform creates .devin/workflows", async () => {
    await init({ yes: true, devin: true });

    expect(fs.existsSync(path.join(tmpDir, ".devin", "workflows"))).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".devin", "workflows", "trellis-start.md"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);
  });

  it("#3f-alias deprecated --windsurf still configures Devin (.devin/workflows)", async () => {
    // Windsurf was renamed to Devin; --windsurf remains a deprecated alias.
    await init({ yes: true, windsurf: true });

    expect(fs.existsSync(path.join(tmpDir, ".devin", "workflows"))).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".devin", "workflows", "trellis-start.md"),
      ),
    ).toBe(true);
    // Should NOT write the old .windsurf/ directory.
    expect(fs.existsSync(path.join(tmpDir, ".windsurf", "workflows"))).toBe(
      false,
    );
  });

  it("#3g qoder platform creates .qoder/commands + .qoder/skills", async () => {
    await init({ yes: true, qoder: true });

    expect(
      fs.existsSync(
        path.join(tmpDir, ".qoder", "commands", "trellis-finish-work.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".qoder", "skills", "trellis-brainstorm", "SKILL.md"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);
  });

  it("#3h codebuddy platform creates .codebuddy/commands/trellis", async () => {
    await init({ yes: true, codebuddy: true });

    expect(
      fs.existsSync(path.join(tmpDir, ".codebuddy", "commands", "trellis")),
    ).toBe(true);
    // CodeBuddy is agent-capable → start.md not emitted.
    expect(
      fs.existsSync(
        path.join(tmpDir, ".codebuddy", "commands", "trellis", "start.md"),
      ),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(
          tmpDir,
          ".codebuddy",
          "commands",
          "trellis",
          "finish-work.md",
        ),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".codebuddy", "commands", "trellis", "continue.md"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);
  });

  it("#3i copilot platform creates .github/copilot hooks and discovery config", async () => {
    await init({ yes: true, copilot: true });

    expect(fs.existsSync(path.join(tmpDir, ".github", "prompts"))).toBe(true);
    // Copilot is agent-capable → start.prompt.md not emitted.
    expect(
      fs.existsSync(path.join(tmpDir, ".github", "prompts", "start.prompt.md")),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".github", "prompts", "finish-work.prompt.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".github", "prompts", "continue.prompt.md"),
      ),
    ).toBe(true);

    expect(
      fs.existsSync(path.join(tmpDir, ".github", "copilot", "hooks")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".github", "copilot", "hooks", "session-start.py"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".github", "copilot", "hooks.json")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".github", "hooks", "trellis.json")),
    ).toBe(true);
    const copilotInstructionsPath = path.join(
      tmpDir,
      ...COPILOT_INSTRUCTIONS_PATH.split("/"),
    );
    expect(fs.existsSync(copilotInstructionsPath)).toBe(true);
    expect(fs.readFileSync(copilotInstructionsPath, "utf-8")).toBe(
      getCopilotInstructions(),
    );

    const hashFile = path.join(
      tmpDir,
      DIR_NAMES.WORKFLOW,
      ".template-hashes.json",
    );
    const hashesFile = JSON.parse(fs.readFileSync(hashFile, "utf-8")) as {
      __version?: number;
      hashes?: Record<string, string>;
    };
    const hashes = hashesFile.hashes ?? {};
    const trackedPaths = Object.keys(hashes).map((p) => p.replace(/\\/g, "/"));
    expect(trackedPaths).not.toContain(".github/prompts/start.prompt.md");
    expect(trackedPaths).toContain(".github/prompts/finish-work.prompt.md");
    expect(trackedPaths).toContain(".github/prompts/continue.prompt.md");
    expect(trackedPaths).toContain(COPILOT_INSTRUCTIONS_PATH);
    expect(trackedPaths).toContain(".github/copilot/hooks.json");
    expect(trackedPaths).toContain(".github/hooks/trellis.json");

    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);
  });

  it("#3e gemini platform creates .gemini/commands/trellis", async () => {
    await init({ yes: true, gemini: true });
    expect(
      fs.existsSync(path.join(tmpDir, ".gemini", "commands", "trellis")),
    ).toBe(true);
    // Gemini is agent-capable → start.toml not emitted.
    expect(
      fs.existsSync(
        path.join(tmpDir, ".gemini", "commands", "trellis", "start.toml"),
      ),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".gemini", "commands", "trellis", "finish-work.toml"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".gemini", "commands", "trellis", "continue.toml"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);
  });

  it("#3j droid platform creates commands + skills", async () => {
    await init({ yes: true, droid: true });
    // Droid is agent-capable → start.md not emitted.
    expect(
      fs.existsSync(
        path.join(tmpDir, ".factory", "commands", "trellis", "start.md"),
      ),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".factory", "commands", "trellis", "finish-work.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".factory", "commands", "trellis", "continue.md"),
      ),
    ).toBe(true);
    // Skills (trellis- prefix)
    expect(
      fs.existsSync(
        path.join(tmpDir, ".factory", "skills", "trellis-check", "SKILL.md"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);
  });

  it("#3k pi platform creates extension-backed prompts, skills, and agents", async () => {
    await init({ yes: true, pi: true });

    expect(fs.existsSync(path.join(tmpDir, ".pi", "settings.json"))).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".pi", "prompts", "trellis-start.md")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".pi", "prompts", "trellis-finish-work.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".pi", "prompts", "trellis-continue.md")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".agents", "skills", "trellis-check", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".pi", "agents", "trellis-implement.md")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".pi", "extensions", "trellis", "index.ts"),
      ),
    ).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".pi", "hooks"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);

    const hashFile = path.join(
      tmpDir,
      DIR_NAMES.WORKFLOW,
      ".template-hashes.json",
    );
    const hashesFile = JSON.parse(fs.readFileSync(hashFile, "utf-8")) as {
      __version?: number;
      hashes?: Record<string, string>;
    };
    const hashes = hashesFile.hashes ?? {};
    const trackedPaths = Object.keys(hashes).map((p) => p.replace(/\\/g, "/"));
    const piTemplates = collectPlatformTemplates("pi");
    expect(piTemplates).toBeInstanceOf(Map);
    if (!piTemplates) {
      throw new Error("Expected Pi templates to be collectable");
    }
    const expectedPiPaths = [...piTemplates.keys()];
    expect(trackedPaths).toEqual(expect.arrayContaining(expectedPiPaths));
  });

  it("#3m kimi platform creates shared skills and .kimi-code skills", async () => {
    await init({ yes: true, kimi: true });

    // Shared workflow + bundled skills → .agents/skills/
    expect(
      fs.existsSync(
        path.join(tmpDir, ".agents", "skills", "trellis-check", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".agents", "skills", "trellis-meta", "SKILL.md"),
      ),
    ).toBe(true);

    // Kimi-private skills: commands-as-skills + agent prompts
    expect(
      fs.existsSync(
        path.join(tmpDir, ".kimi-code", "skills", "trellis-start", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          tmpDir,
          ".kimi-code",
          "skills",
          "trellis-continue",
          "SKILL.md",
        ),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          tmpDir,
          ".kimi-code",
          "skills",
          "trellis-finish-work",
          "SKILL.md",
        ),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          tmpDir,
          ".kimi-code",
          "skills",
          "trellis-implement",
          "SKILL.md",
        ),
      ),
    ).toBe(true);

    // Custom sub-agent definitions → .kimi-code/agents/
    for (const name of [
      "trellis-implement",
      "trellis-check",
      "trellis-research",
    ]) {
      expect(
        fs.existsSync(path.join(tmpDir, ".kimi-code", "agents", `${name}.md`)),
      ).toBe(true);
    }

    // Kimi has no project-level hooks/settings surface.
    expect(fs.existsSync(path.join(tmpDir, ".kimi-code", "hooks"))).toBe(false);
    expect(
      fs.existsSync(path.join(tmpDir, ".kimi-code", "settings.json")),
    ).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".cursor"))).toBe(false);

    const hashFile = path.join(
      tmpDir,
      DIR_NAMES.WORKFLOW,
      ".template-hashes.json",
    );
    const hashesFile = JSON.parse(fs.readFileSync(hashFile, "utf-8")) as {
      __version?: number;
      hashes?: Record<string, string>;
    };
    const hashes = hashesFile.hashes ?? {};
    const trackedPaths = Object.keys(hashes).map((p) => p.replace(/\\/g, "/"));
    const kimiTemplates = collectPlatformTemplates("kimi");
    expect(kimiTemplates).toBeInstanceOf(Map);
    if (!kimiTemplates) {
      throw new Error("Expected Kimi templates to be collectable");
    }
    const expectedKimiPaths = [...kimiTemplates.keys()];
    expect(trackedPaths).toEqual(expect.arrayContaining(expectedKimiPaths));
  });

  it("#3l trae platform writes hooks, commands, agents, and tracked templates", async () => {
    await init({ yes: true, trae: true });

    // Trae is agentCapable && hasHooks, so trellis-start is filtered like other
    // SessionStart-backed platforms. The generated agents are still pull-based
    // for sub-agent task context because Trae hooks cannot mutate sub-agent prompts.
    expect(fs.existsSync(path.join(tmpDir, ".trae", "hooks.json"))).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".trae", "hooks", "session-start.py")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".trae", "hooks", "inject-workflow-state.py"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".trae", "commands", "trellis-finish-work.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".trae", "commands", "trellis-start.md")),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".trae", "agents", "trellis-implement.md"),
      ),
    ).toBe(true);
    expect(
      fs.readFileSync(
        path.join(tmpDir, ".trae", "agents", "trellis-implement.md"),
        "utf-8",
      ),
    ).toContain("Load Trellis Context First");

    const hashFile = path.join(
      tmpDir,
      DIR_NAMES.WORKFLOW,
      ".template-hashes.json",
    );
    const hashesFile = JSON.parse(fs.readFileSync(hashFile, "utf-8")) as {
      hashes?: Record<string, string>;
    };
    const trackedPaths = Object.keys(hashesFile.hashes ?? {}).map((p) =>
      p.replace(/\\/g, "/"),
    );
    const traeTemplates = collectPlatformTemplates("trae");
    expect(traeTemplates).toBeInstanceOf(Map);
    if (!traeTemplates) {
      throw new Error("Expected Trae templates to be collectable");
    }
    expect(trackedPaths).toEqual(
      expect.arrayContaining([...traeTemplates.keys()]),
    );
  });

  it("#3m zcode platform filters start command and writes hooks (hasHooks=true)", async () => {
    await init({ yes: true, zcode: true });

    // ZCode owns its private .zcode surface. Commands remain commands, while
    // .zcode/skills contains workflow/bundled skills only. Since ZCode is
    // agentCapable && hasHooks, the start command is filtered out (SessionStart
    // hook injects equivalent context) and hook assets are written.
    expect(fs.existsSync(path.join(tmpDir, ".agents", "skills"))).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".agents", "skills", "trellis-start", "SKILL.md"),
      ),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".zcode", "commands", "trellis", "start.md"),
      ),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".zcode", "skills", "trellis-start", "SKILL.md"),
      ),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".zcode", "skills", "trellis-continue", "SKILL.md"),
      ),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(
          tmpDir,
          ".zcode",
          "skills",
          "trellis-finish-work",
          "SKILL.md",
        ),
      ),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".zcode", "skills", "trellis-check", "SKILL.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".zcode", "agents", "trellis-implement.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(tmpDir, ".zcode", "agents", "trellis-check.md")),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".zcode", "agents", "trellis-research.md"),
      ),
    ).toBe(true);
  });

  it("[issue-zcode-plugin-hint] zcode init prints a concise bilingual plugin hint", async () => {
    const originalVitest = process.env.VITEST;
    const originalQuiet = process.env.TRELLIS_QUIET;
    const originalWrite = process.stderr.write.bind(process.stderr);
    const stderr: string[] = [];
    process.stderr.write = ((chunk: string) => {
      stderr.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    delete process.env.VITEST;
    delete process.env.TRELLIS_QUIET;

    try {
      await init({ yes: true, zcode: true });
    } finally {
      process.stderr.write = originalWrite;
      if (originalVitest === undefined) delete process.env.VITEST;
      else process.env.VITEST = originalVitest;
      if (originalQuiet === undefined) delete process.env.TRELLIS_QUIET;
      else process.env.TRELLIS_QUIET = originalQuiet;
    }

    expect(stderr.join("")).toBe(
      "ℹ️  ZCode: if project Hooks are disabled, install trellis-bridge, then start a new session.\n" +
        "   ZCode：若项目 Hooks 被禁用，请安装 trellis-bridge，然后新建会话。\n" +
        "   请手动在 ZCode 插件市场中添加 https://github.com/CNHLAIA/ZCode-Trellis-Plugin.git，并手动安装 ZCode 补丁插件 trellis-bridge\n",
    );
  });

  it("#3n opencode platform emits start slash command", async () => {
    await init({ yes: true, opencode: true });

    // OpenCode is agentCapable && !hasHooks per registry (plugins/session-start.js
    // provides equivalent injection, but the user-invocable /trellis:start is
    // still emitted as fallback for plugin failures / manual reload).
    expect(
      fs.existsSync(
        path.join(tmpDir, ".opencode", "commands", "trellis", "start.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(tmpDir, ".opencode", "commands", "trellis", "finish-work.md"),
      ),
    ).toBe(true);
  });

  it("#3o reasonix platform emits trellis-start skill without runAs:subagent", async () => {
    await init({ yes: true, reasonix: true });

    // Reasonix is agentCapable && !hasHooks → trellis-start ships as a plain
    // user-invocable skill. It must NOT carry the `runAs: subagent` frontmatter
    // — that field is reserved for trellis-implement / trellis-check which run
    // as isolated subagent loops.
    const startSkill = path.join(
      tmpDir,
      ".reasonix",
      "skills",
      "trellis-start",
      "SKILL.md",
    );
    expect(fs.existsSync(startSkill)).toBe(true);
    expect(fs.readFileSync(startSkill, "utf-8")).not.toContain(
      "runAs: subagent",
    );
  });

  it("#4 force mode overwrites previously modified files", async () => {
    await init({ yes: true, force: true });

    const workflowMd = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    const original = fs.readFileSync(workflowMd, "utf-8");
    fs.writeFileSync(workflowMd, "user modified content");

    await init({ yes: true, force: true });

    expect(fs.readFileSync(workflowMd, "utf-8")).toBe(original);
  });

  it("#5 skip mode preserves previously modified files", async () => {
    await init({ yes: true, force: true });

    const workflowMd = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    fs.writeFileSync(workflowMd, "user modified content");

    await init({ yes: true, skipExisting: true });

    expect(fs.readFileSync(workflowMd, "utf-8")).toBe("user modified content");
  });

  it("#6 re-init with force produces identical file set", async () => {
    await init({ yes: true, force: true });

    const collectFiles = (dir: string): string[] => {
      const files: string[] = [];
      const walk = (d: string) => {
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, entry.name);
          if (entry.isDirectory()) walk(full);
          else files.push(path.relative(tmpDir, full));
        }
      };
      walk(dir);
      return files.sort();
    };

    const first = collectFiles(tmpDir);
    await init({ yes: true, force: true });
    const second = collectFiles(tmpDir);

    expect(second).toEqual(first);
  });

  it("#7 passes developer name to init_developer script", async () => {
    await init({ yes: true, user: "testdev" });

    const calls = vi.mocked(execSync).mock.calls;
    const match = calls.find(
      ([cmd]) => typeof cmd === "string" && cmd.includes("init_developer.py"),
    );
    expect(match).toBeDefined();
    const command = String((match as [unknown])[0]);
    const expectedPythonCmd =
      process.platform === "win32" ? "python" : "python3";
    expect(command).toContain(`${expectedPythonCmd} "`);
    expect(command).toContain('"testdev"');
  });

  it("#7b throws when the selected Python command is below 3.9", async () => {
    // v0.5.7: init now tries a fallback chain (#236). Mock every candidate to
    // return the same too-old version so all candidates fail uniformly.
    vi.mocked(execSync).mockImplementation(
      (() => "Python 3.8.18") as typeof execSync,
    );

    await expect(init({ yes: true, claude: true })).rejects.toThrow(
      /No supported Python command found.*Python 3\.8\.18 \(< 3\.9\)/s,
    );
    expect(fs.existsSync(path.join(tmpDir, DIR_NAMES.WORKFLOW))).toBe(false);
  });

  it("#7c throws when the selected Python command is missing", async () => {
    // v0.5.7: init now tries a fallback chain (#236). Mock every candidate to
    // throw "not found" so all candidates fail.
    vi.mocked(execSync).mockImplementation((() => {
      throw new Error("not found");
    }) as typeof execSync);

    await expect(init({ yes: true, claude: true })).rejects.toThrow(
      /No supported Python command found.*not found/s,
    );
    expect(fs.existsSync(path.join(tmpDir, DIR_NAMES.WORKFLOW))).toBe(false);
  });

  it("#7d renders the platform Python command into generated config and logs the adaptation", async () => {
    const expectedPythonCmd =
      process.platform === "win32" ? "python" : "python3";

    await init({ yes: true, claude: true });

    const settings = fs.readFileSync(
      path.join(tmpDir, ".claude", "settings.json"),
      "utf-8",
    );
    expect(settings).toContain(
      `"${expectedPythonCmd} .claude/hooks/session-start.py"`,
    );
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining(
        `Trellis rendered Python commands as "${expectedPythonCmd}" in generated hooks, settings, and help text`,
      ),
    );
  });

  it("#8 writes correct version file", async () => {
    await init({ yes: true });

    const content = fs.readFileSync(
      path.join(tmpDir, DIR_NAMES.WORKFLOW, ".version"),
      "utf-8",
    );
    expect(content).toBe(VERSION);
  });

  it("#9 initializes template hash tracking file", async () => {
    await init({ yes: true });

    const hashPath = path.join(
      tmpDir,
      DIR_NAMES.WORKFLOW,
      ".template-hashes.json",
    );
    expect(fs.existsSync(hashPath)).toBe(true);
    const hashesFile = JSON.parse(fs.readFileSync(hashPath, "utf-8")) as {
      hashes?: Record<string, string>;
    };
    const hashes = hashesFile.hashes ?? {};
    const agentsContent = fs.readFileSync(
      path.join(tmpDir, FILE_NAMES.AGENTS),
      "utf-8",
    );
    expect(hashes[FILE_NAMES.AGENTS]).toBe(computeHash(agentsContent));
    expect(Object.keys(hashes).length).toBeGreaterThan(0);
  });

  it("#10 creates spec templates for backend, frontend, and guides", async () => {
    await init({ yes: true });

    const specDir = path.join(tmpDir, PATHS.SPEC);
    expect(fs.existsSync(path.join(specDir, "backend", "index.md"))).toBe(true);
    expect(fs.existsSync(path.join(specDir, "frontend", "index.md"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(specDir, "guides", "index.md"))).toBe(true);
  });

  it("#11 backend project init skips frontend spec templates", async () => {
    // go.mod triggers detectProjectType → "backend"
    fs.writeFileSync(path.join(tmpDir, "go.mod"), "module example.com/app\n");

    await init({ yes: true });

    const specDir = path.join(tmpDir, PATHS.SPEC);
    expect(fs.existsSync(path.join(specDir, "backend", "index.md"))).toBe(true);
    expect(fs.existsSync(path.join(specDir, "frontend"))).toBe(false);
    expect(fs.existsSync(path.join(specDir, "guides", "index.md"))).toBe(true);
  });

  it("#12 frontend project init skips backend spec templates", async () => {
    // vite.config.ts triggers detectProjectType → "frontend"
    fs.writeFileSync(
      path.join(tmpDir, "vite.config.ts"),
      "export default {}\n",
    );

    await init({ yes: true });

    const specDir = path.join(tmpDir, PATHS.SPEC);
    expect(fs.existsSync(path.join(specDir, "frontend", "index.md"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(specDir, "backend"))).toBe(false);
    expect(fs.existsSync(path.join(specDir, "guides", "index.md"))).toBe(true);
  });

  // ===========================================================================
  // Monorepo integration tests
  // ===========================================================================

  /** Helper: set up a pnpm workspace with two packages */
  function setupPnpmWorkspace(
    dir: string,
    packages: { rel: string; name: string; files?: Record<string, string> }[],
  ): void {
    fs.writeFileSync(
      path.join(dir, "pnpm-workspace.yaml"),
      "packages:\n  - 'packages/*'\n",
    );
    for (const pkg of packages) {
      const pkgDir = path.join(dir, pkg.rel);
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(
        path.join(pkgDir, "package.json"),
        JSON.stringify({ name: pkg.name }),
      );
      if (pkg.files) {
        for (const [name, content] of Object.entries(pkg.files)) {
          fs.writeFileSync(path.join(pkgDir, name), content);
        }
      }
    }
  }

  it("#13 monorepo: creates per-package spec directories", async () => {
    // @app/web: vite.config.ts → frontend (package.json also present → still frontend)
    // @app/api: package.json + go.mod → fullstack (both indicators present)
    setupPnpmWorkspace(tmpDir, [
      {
        rel: "packages/web",
        name: "@app/web",
        files: { "vite.config.ts": "" },
      },
      { rel: "packages/api", name: "@app/api", files: { "go.mod": "" } },
    ]);

    await init({ yes: true });

    const specDir = path.join(tmpDir, PATHS.SPEC);
    // Per-package spec dirs created with sanitized names (scope stripped)
    expect(fs.existsSync(path.join(specDir, "web"))).toBe(true);
    expect(fs.existsSync(path.join(specDir, "api"))).toBe(true);

    // web: frontend (vite.config.ts) → has frontend/, no backend/
    expect(
      fs.existsSync(path.join(specDir, "web", "frontend", "index.md")),
    ).toBe(true);
    expect(fs.existsSync(path.join(specDir, "web", "backend"))).toBe(false);

    // api: fullstack (package.json + go.mod) → has both backend/ and frontend/
    expect(
      fs.existsSync(path.join(specDir, "api", "backend", "index.md")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(specDir, "api", "frontend", "index.md")),
    ).toBe(true);

    // Guides still created (shared)
    expect(fs.existsSync(path.join(specDir, "guides", "index.md"))).toBe(true);

    // Global backend/frontend should NOT exist (monorepo mode)
    expect(fs.existsSync(path.join(specDir, "backend"))).toBe(false);
    expect(fs.existsSync(path.join(specDir, "frontend"))).toBe(false);
  });

  it("#14 monorepo: writes packages section to config.yaml", async () => {
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/cli", name: "@trellis/cli" },
      { rel: "packages/docs", name: "@trellis/docs" },
    ]);

    await init({ yes: true });

    const configPath = path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml");
    expect(fs.existsSync(configPath)).toBe(true);

    const configContent = fs.readFileSync(configPath, "utf-8");
    expect(configContent).toContain("packages:");
    expect(configContent).toContain("cli:");
    expect(configContent).toContain("path: packages/cli");
    expect(configContent).toContain("docs:");
    expect(configContent).toContain("path: packages/docs");
    expect(configContent).toContain("default_package:");
  });

  function projectSnapshot(): string {
    const entries: Record<string, string> = {};
    const walk = (dir: string): void => {
      for (const name of fs.readdirSync(dir).sort()) {
        const item = path.join(dir, name);
        const relative = path.relative(tmpDir, item);
        const stat = fs.lstatSync(item);
        const metadata = `${stat.mode}:${stat.uid}:${stat.gid}:${stat.ino}:${stat.nlink}`;
        if (stat.isSymbolicLink()) entries[relative] = `${metadata}:link:${fs.readlinkSync(item)}`;
        else if (stat.isDirectory()) {
          entries[relative] = `${metadata}:directory`;
          walk(item);
        } else entries[relative] = `${metadata}:file:${fs.readFileSync(item).toString("base64")}`;
      }
    };
    walk(tmpDir);
    return createHash("sha256").update(JSON.stringify(entries)).digest("hex");
  }

  it.each([
    ["hardlink", "explicit"], ["hardlink", "auto"],
    ["symlink", "explicit"], ["symlink", "auto"],
  ] as const)("rejects a %s monorepo config before any project write (%s detection)", async (kind, detection) => {
    await init({ yes: true, cursor: true, user: "alice", monorepo: false });
    const config = path.join(tmpDir, ".trellis", "config.yaml");
    if (kind === "hardlink") fs.linkSync(config, path.join(tmpDir, "shared-config.yaml"));
    else {
      fs.renameSync(config, path.join(tmpDir, "shared-config.yaml"));
      fs.symlinkSync(path.relative(path.dirname(config), path.join(tmpDir, "shared-config.yaml")), config);
    }
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/cli", name: "@trellis/cli" },
      { rel: "packages/docs", name: "@trellis/docs" },
    ]);
    const before = projectSnapshot();

    await expect(init({ yes: true, skipExisting: true, codex: true, user: "alice", ...(detection === "explicit" ? { monorepo: true } : {}) })).rejects.toThrow(kind === "hardlink" ? /hard.?link/i : /symlink/i);
    expect(projectSnapshot()).toEqual(before);
    expect(fs.existsSync(path.join(tmpDir, ".codex"))).toBe(false);
  });

  it.each(["hardlink", "symlink"] as const)("does not preflight a %s config when monorepo packages already exist and config is skipped", async (kind) => {
    await init({ yes: true, cursor: true, user: "alice", monorepo: false });
    const config = path.join(tmpDir, ".trellis", "config.yaml");
    fs.appendFileSync(config, "\npackages:\n  cli:\n    path: packages/cli\n");
    const before = fs.readFileSync(config, "utf-8");
    if (kind === "hardlink") fs.linkSync(config, path.join(tmpDir, "shared-config.yaml"));
    else {
      fs.renameSync(config, path.join(tmpDir, "shared-config.yaml"));
      fs.symlinkSync(path.relative(path.dirname(config), path.join(tmpDir, "shared-config.yaml")), config);
    }
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/cli", name: "@trellis/cli" },
      { rel: "packages/docs", name: "@trellis/docs" },
    ]);

    await expect(init({ yes: true, skipExisting: true, codex: true, user: "alice", monorepo: true })).resolves.toBeUndefined();
    expect(fs.readFileSync(config, "utf-8")).toBe(before);
    expect(fs.existsSync(path.join(tmpDir, ".codex"))).toBe(true);
  });

  it.each(["hardlink", "symlink"] as const)("preflights a %s config with packages during an interactive reinit", async (kind) => {
    await init({ yes: true, cursor: true, user: "alice", monorepo: false });
    const config = path.join(tmpDir, ".trellis", "config.yaml");
    fs.appendFileSync(config, "\npackages:\n  cli:\n    path: packages/cli\n");
    if (kind === "hardlink") fs.linkSync(config, path.join(tmpDir, "shared-config.yaml"));
    else {
      fs.renameSync(config, path.join(tmpDir, "shared-config.yaml"));
      fs.symlinkSync(path.relative(path.dirname(config), path.join(tmpDir, "shared-config.yaml")), config);
    }
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/cli", name: "@trellis/cli" },
      { rel: "packages/docs", name: "@trellis/docs" },
    ]);
    const before = projectSnapshot();

    // `template` skips the re-init fast path; write mode remains interactive
    // ("ask"), where a later overwrite prompt could otherwise replace files
    // before the linked config is rejected.
    await expect(init({
      cursor: true,
      user: "alice",
      monorepo: true,
      template: "blank",
    })).rejects.toThrow(kind === "hardlink" ? /hard.?link/i : /symlink/i);
    expect(projectSnapshot()).toBe(before);
  });

  it("fresh monorepo init writes config once and keeps the template hash baseline on unverified filesystems", async () => {
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/cli", name: "@trellis/cli" },
      { rel: "packages/docs", name: "@trellis/docs" },
    ]);
    const actual = fs.statfsSync(tmpDir);
    const statfs = vi.spyOn(fs, "statfsSync").mockReturnValue({
      ...actual,
      type: 0xdeadbeef,
    });

    try {
      await expect(
        init({ yes: true, cursor: true, user: "alice", monorepo: true }),
      ).resolves.toBeUndefined();
    } finally {
      statfs.mockRestore();
    }

    const configPath = path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml");
    const config = fs.readFileSync(configPath, "utf-8");
    expect(config).toContain("packages:");
    expect(config).toContain("path: packages/cli");
    // The project-specific section must not become the update baseline.
    expect(loadHashes(tmpDir)[".trellis/config.yaml"]).toBe(
      computeHash(configYamlTemplate),
    );
    expect(loadHashes(tmpDir)[".trellis/config.yaml"]).not.toBe(
      computeHash(config),
    );
  });

  it("preflights a linked config with packages when forced reinit will overwrite it", async () => {
    await init({ yes: true, cursor: true, user: "alice", monorepo: false });
    const config = path.join(tmpDir, ".trellis", "config.yaml");
    fs.appendFileSync(config, "\npackages:\n  cli:\n    path: packages/cli\n");
    fs.linkSync(config, path.join(tmpDir, "shared-config.yaml"));
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/cli", name: "@trellis/cli" },
      { rel: "packages/docs", name: "@trellis/docs" },
    ]);
    const before = projectSnapshot();

    await expect(init({ yes: true, force: true, codex: true, user: "alice", monorepo: true })).rejects.toThrow(/hard.?link/i);
    expect(projectSnapshot()).toBe(before);
  });

  it("does not require monorepo config preflight when monorepo mode is disabled", async () => {
    await init({ yes: true, cursor: true, user: "alice", monorepo: false });
    const config = path.join(tmpDir, ".trellis", "config.yaml");
    const before = fs.readFileSync(config, "utf-8");
    fs.linkSync(config, path.join(tmpDir, "shared-config.yaml"));
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/cli", name: "@trellis/cli" },
      { rel: "packages/docs", name: "@trellis/docs" },
    ]);

    await expect(init({ yes: true, skipExisting: true, codex: true, user: "alice", monorepo: false })).resolves.toBeUndefined();
    expect(fs.readFileSync(config, "utf-8")).toBe(before);
    expect(fs.existsSync(path.join(tmpDir, ".codex"))).toBe(true);
  });

  it("allows a missing existing-project config to be created for monorepo mode", async () => {
    await init({ yes: true, cursor: true, user: "alice", monorepo: false });
    const config = path.join(tmpDir, ".trellis", "config.yaml");
    fs.unlinkSync(config);
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/cli", name: "@trellis/cli" },
      { rel: "packages/docs", name: "@trellis/docs" },
    ]);

    await expect(init({ yes: true, skipExisting: true, codex: true, user: "alice", monorepo: true })).resolves.toBeUndefined();
    expect(fs.readFileSync(config, "utf-8")).toContain("path: packages/cli");
  });

  it.skipIf(process.platform === "win32")(
    "#620 monorepo augmentation preserves existing config permissions",
    async () => {
      await init({ yes: true, cursor: true, user: "alice" });
      const configPath = path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml");
      fs.chmodSync(configPath, 0o600);
      setupPnpmWorkspace(tmpDir, [
        { rel: "packages/cli", name: "@trellis/cli" },
        { rel: "packages/docs", name: "@trellis/docs" },
      ]);

      await init({ yes: true, cursor: true, user: "alice", skipExisting: true });

      expect(fs.readFileSync(configPath, "utf-8")).toContain(
        "# Auto-detected monorepo packages",
      );
      expect(fs.statSync(configPath).mode & 0o777).toBe(0o600);
    },
  );

  it.skipIf(process.platform === "win32").each(["relative", "absolute"])(
    "#620 monorepo augmentation refuses a %s config symlink without modifying it",
    async (linkType) => {
      await init({ yes: true, cursor: true, user: "alice" });
      const configPath = path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml");
      const targetPath = path.join(tmpDir, "shared-config.yaml");
      fs.renameSync(configPath, targetPath);
      const original = fs.readFileSync(targetPath, "utf-8");
      const linkTarget =
        linkType === "relative"
          ? path.relative(path.dirname(configPath), targetPath)
          : targetPath;
      fs.symlinkSync(linkTarget, configPath);
      setupPnpmWorkspace(tmpDir, [
        { rel: "packages/cli", name: "@trellis/cli" },
        { rel: "packages/docs", name: "@trellis/docs" },
      ]);

      await expect(
        init({ yes: true, cursor: true, user: "alice", skipExisting: true }),
      ).rejects.toThrow(/symlink/i);

      expect(fs.lstatSync(configPath).isSymbolicLink()).toBe(true);
      expect(fs.readFileSync(targetPath, "utf-8")).toBe(original);
    },
  );

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "#620 monorepo augmentation does not replace a read-only config",
    async () => {
      await init({ yes: true, cursor: true, user: "alice" });
      const configPath = path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml");
      const original = fs.readFileSync(configPath, "utf-8");
      fs.chmodSync(configPath, 0o400);
      setupPnpmWorkspace(tmpDir, [
        { rel: "packages/cli", name: "@trellis/cli" },
        { rel: "packages/docs", name: "@trellis/docs" },
      ]);

      await expect(
        init({ yes: true, cursor: true, user: "alice", skipExisting: true }),
      ).rejects.toThrow(/read-only/i);

      expect(fs.readFileSync(configPath, "utf-8")).toBe(original);
      expect(fs.statSync(configPath).mode & 0o777).toBe(0o400);
    },
  );

  it.skipIf(process.platform === "win32")(
    "#620 monorepo augmentation refuses existing hard links without splitting them",
    async () => {
      await init({ yes: true, cursor: true, user: "alice", monorepo: false });
      const configPath = path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml");
      const linkedPath = path.join(tmpDir, "linked-config.yaml");
      fs.linkSync(configPath, linkedPath);
      const original = fs.readFileSync(configPath, "utf-8");
      setupPnpmWorkspace(tmpDir, [
        { rel: "packages/cli", name: "@trellis/cli" },
        { rel: "packages/docs", name: "@trellis/docs" },
      ]);

      await expect(
        init({ yes: true, cursor: true, user: "alice", skipExisting: true }),
      ).rejects.toThrow(/hard.?link/i);

      expect(fs.statSync(configPath).ino).toBe(fs.statSync(linkedPath).ino);
      expect(fs.readFileSync(linkedPath, "utf-8")).toBe(original);
    },
  );

  it.each(["fresh init", "forced reinit"])(
    "#620 %s keeps generated monorepo configuration after update",
    async (scenario) => {
      setupPnpmWorkspace(tmpDir, [
        { rel: "packages/cli", name: "@trellis/cli" },
        { rel: "packages/docs", name: "@trellis/docs" },
      ]);
      await init({ yes: true, cursor: true, user: "alice" });
      if (scenario === "forced reinit") {
        await init({ yes: true, cursor: true, user: "alice", force: true });
      }
      const configPath = path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml");
      const before = fs.readFileSync(configPath, "utf-8");
      expect(before).toContain("path: packages/cli");
      expect(before).toContain("path: packages/docs");
      expect(before).toContain("default_package:");

      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
      await update({ skipAll: true });

      expect(fs.readFileSync(configPath, "utf-8")).toBe(before);
    },
  );

  it("#620 monorepo registry metadata survives a non-forced update", async () => {
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/cli", name: "@trellis/cli" },
      { rel: "packages/docs", name: "@trellis/docs" },
    ]);
    registryDownload.files.set("index.md", "# remote spec\n");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ status: 404, ok: false }),
    );
    await init({
      yes: true,
      cursor: true,
      user: "alice",
      registry: "gitlab:local/registry/spec",
      append: true,
    });
    const configPath = path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml");
    const before = fs.readFileSync(configPath, "utf-8");
    expect(before).toContain("path: packages/cli");
    expect(before).toContain("path: packages/docs");
    expect(before).toContain("source: gitlab:local/registry/spec");

    await update({ skipAll: true });

    expect(fs.readFileSync(configPath, "utf-8")).toBe(before);
  });

  it("#15 monorepo: bootstrap task references per-package spec paths", async () => {
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/core", name: "core" },
      { rel: "packages/ui", name: "ui" },
    ]);

    await init({ yes: true, user: "dev" });

    const taskDir = path.join(tmpDir, PATHS.TASKS, "00-bootstrap-guidelines");
    expect(fs.existsSync(taskDir)).toBe(true);

    const taskJson = JSON.parse(
      fs.readFileSync(path.join(taskDir, "task.json"), "utf-8"),
    );

    // task.json.subtasks is canonical string[] (child task dir names);
    // per-package checklist items now live in prd.md as markdown checkboxes.
    expect(Array.isArray(taskJson.subtasks)).toBe(true);
    expect(taskJson.subtasks).toEqual([]);

    // Canonical shape: legacy current_phase / next_action must NOT appear
    expect(taskJson.current_phase).toBeUndefined();
    expect(taskJson.next_action).toBeUndefined();

    // relatedFiles point to spec/<name>/
    expect(taskJson.relatedFiles).toContain(".trellis/spec/core/");
    expect(taskJson.relatedFiles).toContain(".trellis/spec/ui/");

    // prd.md mentions packages + renders per-package checklist items
    const prd = fs.readFileSync(path.join(taskDir, "prd.md"), "utf-8");
    const expectedPythonCmd =
      process.platform === "win32" ? "python" : "python3";
    expect(prd).toContain("core");
    expect(prd).toContain("ui");
    expect(prd).toContain("spec/");
    expect(prd).toContain("- [ ] Fill guidelines for core");
    expect(prd).toContain("- [ ] Fill guidelines for ui");
    expect(prd).toContain(
      `${expectedPythonCmd} ./.trellis/scripts/task.py finish`,
    );
    expect(prd).toContain(
      `${expectedPythonCmd} ./.trellis/scripts/task.py archive 00-bootstrap-guidelines`,
    );
  });

  it("#16 --no-monorepo skips detection even with workspace config", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/a", name: "a" }]);

    await init({ yes: true, monorepo: false });

    const specDir = path.join(tmpDir, PATHS.SPEC);
    // Single-repo spec (global backend + frontend), no per-package dirs
    expect(fs.existsSync(path.join(specDir, "backend", "index.md"))).toBe(true);
    expect(fs.existsSync(path.join(specDir, "frontend", "index.md"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(specDir, "a"))).toBe(false);

    // config.yaml should NOT have packages: section
    const configContent = fs.readFileSync(
      path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml"),
      "utf-8",
    );
    expect(configContent).not.toMatch(/^packages\s*:/m);
  });

  it("#17 --monorepo without workspace config exits with error", async () => {
    // Empty directory — no workspace configs
    const logSpy = vi.mocked(console.log);

    await init({ yes: true, monorepo: true });

    // Should log error about missing multi-package layout
    const errorCall = logSpy.mock.calls.find(
      ([msg]) =>
        typeof msg === "string" &&
        msg.includes("no multi-package layout detected"),
    );
    expect(errorCall).toBeDefined();

    // Should also print the manual config.yaml example as guidance
    const guideCall = logSpy.mock.calls.find(
      ([msg]) => typeof msg === "string" && msg.includes("git: true"),
    );
    expect(guideCall).toBeDefined();

    // Should NOT create .trellis/ (early return)
    expect(fs.existsSync(path.join(tmpDir, DIR_NAMES.WORKFLOW))).toBe(false);
  });

  it("#20 -y --registry aborts on probe failure instead of direct download fallback", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    await init({
      yes: true,
      registry: "bitbucket:myorg/registry/spec",
    });

    const logOutput = vi
      .mocked(console.log)
      .mock.calls.flat()
      .filter((part): part is string => typeof part === "string")
      .join("\n");

    expect(logOutput).toContain("Error: Could not reach registry index");
    expect(fs.existsSync(path.join(tmpDir, DIR_NAMES.WORKFLOW))).toBe(false);
  });

  it("#21 -y --registry records direct spec registry source and tracks downloaded spec files", async () => {
    registryDownload.files.set("index.md", "# remote spec\n");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        status: 404,
        ok: false,
      }),
    );

    await init({
      yes: true,
      registry: `gitlab:local/registry/spec`,
      overwrite: true,
    });

    const config = fs.readFileSync(
      path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml"),
      "utf-8",
    );
    expect(config).toContain("registry:");
    expect(config).toContain("spec:");
    expect(config).toContain("source: gitlab:local/registry/spec");

    const hashFile = JSON.parse(
      fs.readFileSync(
        path.join(tmpDir, DIR_NAMES.WORKFLOW, ".template-hashes.json"),
        "utf-8",
      ),
    ) as { hashes?: Record<string, string> };
    expect(hashFile.hashes?.[".trellis/spec/index.md"]).toBe(
      computeHash("# remote spec\n"),
    );
  });

  it("#22 -y --registry --template records marketplace template source and tracks downloaded spec files", async () => {
    registryDownload.files.set("index.md", "# golang spec\n");
    const index = JSON.stringify({
      version: 1,
      templates: [
        {
          id: "golang-spec",
          type: "spec",
          name: "Golang",
          path: "backend",
        },
      ],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(index),
      }),
    );

    await init({
      yes: true,
      registry: "gitlab:local/registry/marketplace",
      template: "golang-spec",
      overwrite: true,
    });

    const config = fs.readFileSync(
      path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml"),
      "utf-8",
    );
    expect(config).toContain("registry:");
    expect(config).toContain("spec:");
    expect(config).toContain("source: gitlab:local/registry/marketplace");
    expect(config).toContain("template: golang-spec");

    const hashFile = JSON.parse(
      fs.readFileSync(
        path.join(tmpDir, DIR_NAMES.WORKFLOW, ".template-hashes.json"),
        "utf-8",
      ),
    ) as { hashes?: Record<string, string> };
    expect(hashFile.hashes?.[".trellis/spec/index.md"]).toBe(
      computeHash("# golang spec\n"),
    );
  });

  it("#23 existing project --registry --template still refreshes spec and records source", async () => {
    await init({ yes: true, user: "alice" });

    registryDownload.files.set("index.md", "# refreshed golang spec\n");
    const index = JSON.stringify({
      version: 1,
      templates: [
        {
          id: "golang-spec",
          type: "spec",
          name: "Golang",
          path: "backend",
        },
      ],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(index),
      }),
    );

    await init({
      yes: true,
      user: "alice",
      registry: "gitlab:local/registry/marketplace",
      template: "golang-spec",
      overwrite: true,
    });

    const config = fs.readFileSync(
      path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml"),
      "utf-8",
    );
    expect(config).toContain("source: gitlab:local/registry/marketplace");
    expect(config).toContain("template: golang-spec");
    expect(
      fs.readFileSync(path.join(tmpDir, PATHS.SPEC, "index.md"), "utf-8"),
    ).toBe("# refreshed golang spec\n");

    const hashFile = JSON.parse(
      fs.readFileSync(
        path.join(tmpDir, DIR_NAMES.WORKFLOW, ".template-hashes.json"),
        "utf-8",
      ),
    ) as { hashes?: Record<string, string> };
    expect(hashFile.hashes?.[".trellis/spec/index.md"]).toBe(
      computeHash("# refreshed golang spec\n"),
    );
  });

  it("#620 registry append preserves existing spec baselines across repeated init", async () => {
    await init({ yes: true, cursor: true, user: "alice" });

    const specDir = path.join(tmpDir, PATHS.SPEC);
    const trackedSpec = ".trellis/spec/existing.md";
    const userSpec = ".trellis/spec/user-only.md";
    const newSpec = ".trellis/spec/new.md";
    fs.writeFileSync(path.join(specDir, "existing.md"), "# local edit\n");
    fs.writeFileSync(path.join(specDir, "user-only.md"), "# user owned\n");
    const before = loadHashes(tmpDir);
    before[trackedSpec] = computeHash("# old remote template\n");
    saveHashes(tmpDir, before);

    registryDownload.files.set("existing.md", "# new remote template\n");
    registryDownload.files.set("new.md", "# remote new\n");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ status: 404, ok: false }),
    );
    const options = {
      yes: true,
      cursor: true,
      user: "alice",
      registry: "gitlab:local/registry/spec",
      append: true,
    };
    await init(options);

    let hashes = loadHashes(tmpDir);
    expect(hashes[trackedSpec]).toBe(computeHash("# old remote template\n"));
    expect(hashes).not.toHaveProperty(userSpec);
    expect(hashes[newSpec]).toBe(computeHash("# remote new\n"));
    expect(fs.readFileSync(path.join(specDir, "existing.md"), "utf-8")).toBe(
      "# local edit\n",
    );

    fs.writeFileSync(path.join(specDir, "new.md"), "# another local edit\n");
    registryDownload.files.set("later.md", "# later addition\n");
    await init(options);
    hashes = loadHashes(tmpDir);
    expect(hashes[trackedSpec]).toBe(computeHash("# old remote template\n"));
    expect(hashes[newSpec]).toBe(computeHash("# remote new\n"));
    expect(hashes[".trellis/spec/later.md"]).toBe(computeHash("# later addition\n"));
    expect(isTemplateModified(tmpDir, newSpec, hashes)).toBe(true);
  });

  it("#620 registry skip leaves existing spec baselines unchanged", async () => {
    await init({ yes: true, cursor: true, user: "alice" });
    const spec = ".trellis/spec/existing.md";
    fs.writeFileSync(path.join(tmpDir, spec), "# user edit\n");
    const before = loadHashes(tmpDir);
    before[spec] = computeHash("# original template\n");
    saveHashes(tmpDir, before);
    registryDownload.files.set("new.md", "# remote\n");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ status: 404, ok: false }),
    );

    await init({
      yes: true,
      cursor: true,
      user: "alice",
      registry: "gitlab:local/registry/spec",
    });

    expect(loadHashes(tmpDir)[spec]).toBe(computeHash("# original template\n"));
    expect(fs.existsSync(path.join(tmpDir, PATHS.SPEC, "new.md"))).toBe(false);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "#620 registry skip does not read an unrelated inaccessible spec directory",
    async () => {
      await init({ yes: true, cursor: true, user: "alice" });
      const restricted = path.join(tmpDir, PATHS.SPEC, "restricted");
      fs.mkdirSync(restricted);
      fs.chmodSync(restricted, 0o000);
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({ status: 404, ok: false }),
      );

      try {
        await expect(
          init({
            yes: true,
            cursor: true,
            user: "alice",
            registry: "gitlab:local/registry/spec",
          }),
        ).resolves.toBeUndefined();
      } finally {
        fs.chmodSync(restricted, 0o700);
      }
    },
  );

  it("#620 interactive append tracks packages created earlier with skip", async () => {
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/web", name: "@app/web" },
      { rel: "packages/api", name: "@app/api" },
    ]);
    const existing = ".trellis/spec/api/user.md";
    fs.mkdirSync(path.dirname(path.join(tmpDir, existing)), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, existing), "# local spec\n");
    saveHashes(tmpDir, { [existing]: computeHash("# old template\n") });
    registryDownload.files.set("index.md", "# downloaded spec\n");
    const index = JSON.stringify({
      version: 1,
      templates: [
        { id: "example", type: "spec", name: "Example", path: "backend" },
      ],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(index),
        json: () => Promise.resolve(JSON.parse(index)),
      }),
    );
    const inquirer = (await import("inquirer")).default;
    vi.mocked(inquirer.prompt).mockImplementation(((questions: unknown) => {
      const question = (Array.isArray(questions) ? questions[0] : questions) as {
        name?: string;
        message?: string;
      };
      if (question.name === "specMode") return Promise.resolve({ specMode: "packages" });
      if (question.name === "specSource") {
        return Promise.resolve({
          specSource: question.message?.includes("web") ? "remote" : "blank",
        });
      }
      if (question.name === "templateId") return Promise.resolve({ templateId: "example" });
      if (question.name === "action") return Promise.resolve({ action: "append" });
      throw new Error(`Unexpected prompt: ${question.name}`);
    }) as never);

    await init({
      monorepo: true,
      cursor: true,
      user: "alice",
      skipExisting: true,
      registry: "gitlab:local/registry/spec",
    });

    const hashes = loadHashes(tmpDir);
    expect(hashes[existing]).toBe(computeHash("# old template\n"));
    expect(fs.readFileSync(path.join(tmpDir, existing), "utf-8")).toBe("# local spec\n");
    expect(hashes[".trellis/spec/web/index.md"]).toBe(computeHash("# downloaded spec\n"));
    expect(hashes[".trellis/spec/index.md"]).toBe(computeHash("# downloaded spec\n"));
  });

  it("#620 monorepo template append snapshots specs before per-package downloads", async () => {
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/web", name: "@app/web" },
      { rel: "packages/api", name: "@app/api" },
    ]);
    await init({ yes: true, cursor: true, user: "alice" });
    const existing = ".trellis/spec/web/index.md";
    fs.writeFileSync(path.join(tmpDir, existing), "# local web spec\n");
    const before = loadHashes(tmpDir);
    before[existing] = computeHash("# previous web template\n");
    saveHashes(tmpDir, before);

    registryDownload.files.set("index.md", "# remote spec\n");
    registryDownload.files.set("new.md", "# remote addition\n");
    const index = JSON.stringify({
      version: 1,
      templates: [
        { id: "golang-spec", type: "spec", name: "Golang", path: "backend" },
      ],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(index),
      }),
    );

    await init({
      yes: true,
      cursor: true,
      user: "alice",
      registry: "gitlab:local/registry/marketplace",
      template: "golang-spec",
      append: true,
    });

    const hashes = loadHashes(tmpDir);
    expect(hashes[existing]).toBe(computeHash("# previous web template\n"));
    expect(fs.readFileSync(path.join(tmpDir, existing), "utf-8")).toBe(
      "# local web spec\n",
    );
    expect(hashes[".trellis/spec/web/new.md"]).toBe(
      computeHash("# remote addition\n"),
    );
    expect(hashes[".trellis/spec/api/index.md"]).toBe(
      computeHash("# remote spec\n"),
    );
    expect(hashes[".trellis/spec/index.md"]).toBe(computeHash("# remote spec\n"));
  });

  it("tracks per-package remote specs without a top-level registry download", async () => {
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/web", name: "@app/web" },
      { rel: "packages/api", name: "@app/api" },
    ]);
    registryDownload.files.set("index.md", "# per-package remote spec\n");
    const index = JSON.stringify({
      version: 1,
      templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }],
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(index),
      json: () => Promise.resolve(JSON.parse(index)),
    }));

    await init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example" });

    const hashes = loadHashes(tmpDir);
    for (const pkg of ["web", "api"]) {
      const file = `.trellis/spec/${pkg}/index.md`;
      expect(fs.readFileSync(path.join(tmpDir, file), "utf-8")).toBe("# per-package remote spec\n");
      expect(hashes[file]).toBe(computeHash("# per-package remote spec\n"));
    }
    const receipt = JSON.parse(fs.readFileSync(path.join(tmpDir, ".trellis/.template-hashes.json"), "utf-8")) as { packageSpecRoots: string[] };
    expect(receipt.packageSpecRoots).toEqual([".trellis/spec/api", ".trellis/spec/web"]);
  });

  it("tracks independently selected package sources without inventing a global registry", async () => {
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/web", name: "@app/web" },
      { rel: "packages/api", name: "@app/api" },
    ]);
    registryDownload.filesBySource.set("gh:mindfold-ai/marketplace/specs/web", new Map([["index.md", "# web source\n"]]));
    registryDownload.filesBySource.set("gh:mindfold-ai/marketplace/specs/api", new Map([["index.md", "# api source\n"]]));
    const index = JSON.stringify({ version: 1, templates: [
      { id: "web-spec", type: "spec", name: "Web", path: "specs/web" },
      { id: "api-spec", type: "spec", name: "API", path: "specs/api" },
    ] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve(index), json: () => Promise.resolve(JSON.parse(index)) }));
    const inquirer = (await import("inquirer")).default;
    vi.mocked(inquirer.prompt).mockImplementation(((questions: unknown) => {
      const question = (Array.isArray(questions) ? questions[0] : questions) as { name?: string; message?: string };
      if (question.name === "specMode") return Promise.resolve({ specMode: "packages" });
      if (question.name === "specSource") return Promise.resolve({ specSource: "remote" });
      if (question.name === "templateId") return Promise.resolve({ templateId: question.message?.includes("web") ? "web-spec" : "api-spec" });
      throw new Error(`Unexpected prompt: ${question.name}`);
    }) as never);

    await init({ cursor: true, user: "alice", monorepo: true });

    const hashes = loadHashes(tmpDir);
    expect(hashes[".trellis/spec/web/index.md"]).toBe(computeHash("# web source\n"));
    expect(hashes[".trellis/spec/api/index.md"]).toBe(computeHash("# api source\n"));
    expect(fs.readFileSync(path.join(tmpDir, ".trellis/config.yaml"), "utf-8")).not.toMatch(/^registry:\s*$/m);
  });

  it("tracks a configured-registry package when the separate top-level download is skipped", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    registryDownload.files.set("index.md", "# registry package\n");
    const index = JSON.stringify({ version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve(index), json: () => Promise.resolve(JSON.parse(index)) }));

    await init({ yes: true, cursor: true, user: "alice", monorepo: true, registry: "gitlab:local/registry/marketplace", template: "example" });

    expect(loadHashes(tmpDir)[".trellis/spec/web/index.md"]).toBe(computeHash("# registry package\n"));
    const receipt = JSON.parse(fs.readFileSync(path.join(tmpDir, ".trellis/.template-hashes.json"), "utf-8")) as { packageSpecRoots: string[] };
    expect(receipt.packageSpecRoots).toEqual([".trellis/spec/web"]);
    expect(fs.readFileSync(path.join(tmpDir, ".trellis/config.yaml"), "utf-8")).not.toMatch(/^registry:\s*$/m);
  });

  it("does not adopt an existing package directory skipped by the downloader", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    const dir = path.join(tmpDir, ".trellis/spec/web");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.md"), "# user spec\n");
    registryDownload.files.set("remote.md", "# should not appear\n");
    const index = JSON.stringify({ version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(JSON.parse(index)) }));

    await init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example" });

    expect(loadHashes(tmpDir)).not.toHaveProperty(".trellis/spec/web/index.md");
    expect(fs.existsSync(path.join(dir, "remote.md"))).toBe(false);
    const receipt = JSON.parse(fs.readFileSync(path.join(tmpDir, ".trellis/.template-hashes.json"), "utf-8")) as { packageSpecRoots?: string[] };
    expect(receipt.packageSpecRoots).toBeUndefined();
  });

  it.skipIf(process.platform === "win32")("refuses package append through a symlink before downloading", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    const spec = path.join(tmpDir, ".trellis/spec");
    const outside = path.join(tmpDir, "outside");
    fs.mkdirSync(spec, { recursive: true });
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "user.md"), "# preserve\n");
    fs.symlinkSync(outside, path.join(spec, "web"), "dir");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    await expect(init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example", append: true })).rejects.toThrow(/symlinked package spec/);
    expect(fetch).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(outside, "user.md"), "utf-8")).toBe("# preserve\n");
    expect(fs.readdirSync(outside)).toEqual(["user.md"]);
  });

  it.skipIf(process.platform === "win32")("leaves a skipped symlinked package directory entirely untouched", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    const spec = path.join(tmpDir, ".trellis/spec");
    const outside = path.join(tmpDir, "outside");
    fs.mkdirSync(spec, { recursive: true });
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "user.md"), "# preserve\n");
    fs.symlinkSync(outside, path.join(spec, "web"), "dir");
    const index = { version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(index) }));

    await init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example" });

    expect(fs.readdirSync(outside)).toEqual(["user.md"]);
    expect(fs.readFileSync(path.join(outside, "user.md"), "utf-8")).toBe("# preserve\n");
    expect(loadHashes(tmpDir)).not.toHaveProperty(".trellis/spec/web/user.md");
  });

  it.skipIf(process.platform === "win32")("aborts package append when a nested destination is a symlink", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    await init({ yes: true, cursor: true, user: "alice", monorepo: true });
    const before = loadHashes(tmpDir);
    const spec = path.join(tmpDir, ".trellis/spec/web");
    const outside = path.join(tmpDir, "outside");
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(spec, "nested"), "dir");
    registryDownload.files.set("nested/escaped.md", "remote");
    const index = { version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(index) }));

    await expect(init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example", append: true })).rejects.toThrow(/symlink/i);

    expect(fs.readdirSync(outside)).toEqual([]);
    expect(loadHashes(tmpDir)).toEqual(before);
  });

  it.skipIf(process.platform === "win32")("does not generate monorepo guides through a symlink after a remote append", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    await init({ yes: true, cursor: true, user: "alice", monorepo: true });
    const before = loadHashes(tmpDir);
    const guides = path.join(tmpDir, ".trellis/spec/guides");
    const outside = path.join(tmpDir, "outside");
    fs.rmSync(guides, { recursive: true });
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, guides, "dir");
    registryDownload.files.set("remote.md", "remote");
    const index = { version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(index) }));

    await expect(init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example", append: true })).rejects.toThrow(/symlink/i);

    expect(fs.readdirSync(outside)).toEqual([]);
    expect(loadHashes(tmpDir)).toEqual(before);
  });

  it.skipIf(process.platform === "win32")("checks generated monorepo guides after a direct registry append", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    await init({ yes: true, cursor: true, user: "alice", monorepo: true });
    const guides = path.join(tmpDir, ".trellis/spec/guides");
    const outside = path.join(tmpDir, "outside");
    fs.rmSync(guides, { recursive: true });
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, guides, "dir");
    registryDownload.files.set("remote.md", "remote");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 404, ok: false }));

    await expect(init({ yes: true, cursor: true, user: "alice", monorepo: true, registry: "gitlab:local/registry/spec", append: true })).rejects.toThrow(/symlink/i);

    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("tracks only written files when an append skips a dangling link", async () => {
    await init({ yes: true, cursor: true, user: "alice" });
    const spec = path.join(tmpDir, ".trellis/spec");
    const outside = path.join(tmpDir, "outside");
    fs.mkdirSync(outside);
    fs.symlinkSync(path.join(outside, "escaped.md"), path.join(spec, "linked.md"));
    registryDownload.files.set("linked.md", "must not be written");
    registryDownload.files.set("new.md", "remote addition");
    const index = { version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(index) }));

    await init({ yes: true, cursor: true, user: "alice", template: "example", append: true });

    expect(fs.readdirSync(outside)).toEqual([]);
    expect(fs.lstatSync(path.join(spec, "linked.md")).isSymbolicLink()).toBe(true);
    expect(loadHashes(tmpDir)).not.toHaveProperty(".trellis/spec/linked.md");
    expect(loadHashes(tmpDir)[".trellis/spec/new.md"]).toBe(computeHash("remote addition"));
  });

  it("does not adopt a partial failed package append after a later global download", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    await init({ yes: true, cursor: true, user: "alice", monorepo: true });
    registryDownload.files.set("a.md", "package partial");
    registryDownload.files.set("b.md", "second file");
    const index = { version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve(JSON.stringify(index)), json: () => Promise.resolve(index) }));
    const realOpen = fs.promises.open.bind(fs.promises);
    const blockedFile = path.join(tmpDir, ".trellis/spec/web/b.md");
    vi.spyOn(fs.promises, "open").mockImplementation(async (file, flags, mode) => {
      if (String(file) === blockedFile && flags === "wx") throw new Error("injected copy failure");
      return realOpen(file, flags, mode);
    });

    await init({ yes: true, cursor: true, user: "alice", monorepo: true, registry: "gitlab:local/registry/marketplace", template: "example", append: true });

    expect(fs.readFileSync(path.join(tmpDir, ".trellis/spec/web/a.md"), "utf-8")).toBe("package partial");
    expect(loadHashes(tmpDir)).not.toHaveProperty(".trellis/spec/web/a.md");
    expect(loadHashes(tmpDir)[".trellis/spec/a.md"]).toBe(computeHash("package partial"));
  });

  it.skipIf(process.platform === "win32")("does not generate blank specs through a skipped spec root link", async () => {
    const workflow = path.join(tmpDir, ".trellis");
    const outside = path.join(tmpDir, "outside");
    fs.mkdirSync(workflow);
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(workflow, "spec"), "dir");
    const index = { version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(index) }));

    await init({ yes: true, cursor: true, user: "alice", template: "example" });

    expect(fs.readdirSync(outside)).toEqual([]);
    expect(loadHashes(tmpDir)).not.toHaveProperty(".trellis/spec/backend/index.md");
  });

  it("preserves untouched package baselines under append and repeated skip", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    await init({ yes: true, cursor: true, user: "alice", monorepo: true });
    const existing = ".trellis/spec/web/index.md";
    const userOnly = ".trellis/spec/web/user-only.md";
    const added = ".trellis/spec/web/remote.md";
    fs.writeFileSync(path.join(tmpDir, existing), "# user edit\n");
    fs.writeFileSync(path.join(tmpDir, userOnly), "# user only\n");
    saveHashes(tmpDir, { ...loadHashes(tmpDir), [existing]: computeHash("# previous baseline\n") });
    registryDownload.files.set("index.md", "# remote template\n");
    registryDownload.files.set("remote.md", "# new remote\n");
    const index = JSON.stringify({ version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve(index), json: () => Promise.resolve(JSON.parse(index)) }));

    await init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example", append: true });
    let hashes = loadHashes(tmpDir);
    expect(hashes[existing]).toBe(computeHash("# previous baseline\n"));
    expect(hashes).not.toHaveProperty(userOnly);
    expect(hashes[added]).toBe(computeHash("# new remote\n"));
    fs.writeFileSync(path.join(tmpDir, added), "# later edit\n");
    await init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example" });
    hashes = loadHashes(tmpDir);
    expect(hashes[added]).toBe(computeHash("# new remote\n"));
    expect(fs.readFileSync(path.join(tmpDir, added), "utf-8")).toBe("# later edit\n");
    registryDownload.files.set("later.md", "# later addition\n");
    await init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example", append: true });
    hashes = loadHashes(tmpDir);
    expect(hashes[added]).toBe(computeHash("# new remote\n"));
    expect(hashes[".trellis/spec/web/later.md"]).toBe(computeHash("# later addition\n"));
  });

  it("records package-only overwrites without adopting unrelated spec files", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    await init({ yes: true, cursor: true, user: "alice", monorepo: true });
    const unrelated = ".trellis/spec/unrelated.md";
    fs.writeFileSync(path.join(tmpDir, unrelated), "# user only\n");
    fs.writeFileSync(path.join(tmpDir, ".trellis/spec/web/index.md"), "# old user edit\n");
    registryDownload.files.set("index.md", "# explicitly replaced\n");
    const index = JSON.stringify({ version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(JSON.parse(index)) }));

    await init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example", overwrite: true });

    expect(loadHashes(tmpDir)[".trellis/spec/web/index.md"]).toBe(computeHash("# explicitly replaced\n"));
    expect(loadHashes(tmpDir)).not.toHaveProperty(unrelated);
    expect(fs.readFileSync(path.join(tmpDir, unrelated), "utf-8")).toBe("# user only\n");
  });

  it("records only the final files when package names share a destination and overwrite is explicit", async () => {
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/a", name: "@a/shared" },
      { rel: "packages/b", name: "@b/shared" },
    ]);
    registryDownload.filesBySource.set("gh:mindfold-ai/marketplace/specs/first", new Map([["old.md", "# first\n"]]));
    registryDownload.filesBySource.set("gh:mindfold-ai/marketplace/specs/second", new Map([["new.md", "# second\n"]]));
    const index = { version: 1, templates: [
      { id: "first", type: "spec", name: "First", path: "specs/first" },
      { id: "second", type: "spec", name: "Second", path: "specs/second" },
    ] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(index) }));
    const inquirer = (await import("inquirer")).default;
    vi.mocked(inquirer.prompt).mockImplementation(((questions: unknown) => {
      const question = (Array.isArray(questions) ? questions[0] : questions) as { name?: string; message?: string };
      if (question.name === "specMode") return Promise.resolve({ specMode: "packages" });
      if (question.name === "specSource") return Promise.resolve({ specSource: "remote" });
      if (question.name === "templateId") return Promise.resolve({ templateId: question.message?.includes("@a/") ? "first" : "second" });
      throw new Error(`Unexpected prompt: ${question.name}`);
    }) as never);

    await init({ cursor: true, user: "alice", monorepo: true, overwrite: true });

    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec/shared/old.md"))).toBe(false);
    expect(loadHashes(tmpDir)).not.toHaveProperty(".trellis/spec/shared/old.md");
    expect(loadHashes(tmpDir)[".trellis/spec/shared/new.md"]).toBe(computeHash("# second\n"));
  });

  it.skipIf(process.platform === "win32" || process.platform === "darwin")("retains both baselines for case-distinct package directories on a case-sensitive filesystem", async () => {
    setupPnpmWorkspace(tmpDir, [
      { rel: "packages/a", name: "Web" },
      { rel: "packages/b", name: "web" },
    ]);
    registryDownload.files.set("index.md", "# remote\n");
    const index = { version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(index) }));

    await init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example", overwrite: true });

    expect(loadHashes(tmpDir)[".trellis/spec/Web/index.md"]).toBe(computeHash("# remote\n"));
    expect(loadHashes(tmpDir)[".trellis/spec/web/index.md"]).toBe(computeHash("# remote\n"));
  });

  it("rejects malformed package source metadata before an overwrite downloads anything", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    await init({ yes: true, cursor: true, user: "alice", monorepo: true });
    const file = path.join(tmpDir, ".trellis/spec/web/index.md");
    fs.writeFileSync(file, "# preserved\n");
    const receipt = path.join(tmpDir, ".trellis/.template-hashes.json");
    fs.writeFileSync(receipt, JSON.stringify({ __version: 2, hashes: loadHashes(tmpDir), packageSpecRoots: ["../outside"] }));
    registryDownload.files.set("index.md", "# would replace\n");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    await expect(init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example", overwrite: true })).rejects.toThrow(/Invalid packageSpecRoots/);
    expect(fetch).not.toHaveBeenCalled();
    expect(fs.readFileSync(file, "utf-8")).toBe("# preserved\n");
  });

  it("does not let a project registry update replace or add files inside independent package specs", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    registryDownload.files.set("index.md", "# package source\n");
    const index = JSON.stringify({ version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
      ok: true,
      text: () => Promise.resolve(index),
      json: () => Promise.resolve(url.includes("registry.npmjs.org") ? { version: VERSION } : JSON.parse(index)),
    })));
    await init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example" });
    const config = path.join(tmpDir, ".trellis/config.yaml");
    fs.appendFileSync(config, "\nregistry:\n  spec:\n    source: gitlab:local/registry/marketplace\n    template: example\n");
    registryDownload.files.clear();
    registryDownload.files.set("web/index.md", "# unrelated global source\n");
    registryDownload.files.set("web/extra.md", "# unrelated new file\n");
    registryDownload.files.set("WEB/variant.md", "# conservatively excluded\n");
    registryDownload.files.set("shared.md", "# global file\n");

    await update({ skipAll: true });

    expect(fs.readFileSync(path.join(tmpDir, ".trellis/spec/web/index.md"), "utf-8")).toBe("# package source\n");
    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec/web/extra.md"))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec/WEB/variant.md"))).toBe(false);
    expect(fs.readFileSync(path.join(tmpDir, ".trellis/spec/shared.md"), "utf-8")).toBe("# global file\n");
    expect(loadHashes(tmpDir)[".trellis/spec/web/index.md"]).toBe(computeHash("# package source\n"));
    const receipt = JSON.parse(fs.readFileSync(path.join(tmpDir, ".trellis/.template-hashes.json"), "utf-8")) as { packageSpecRoots: string[] };
    expect(receipt.packageSpecRoots).toContain(".trellis/spec/web");
    await update({ force: true });
    expect(fs.readFileSync(path.join(tmpDir, ".trellis/spec/web/index.md"), "utf-8")).toBe("# package source\n");
    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec/web/extra.md"))).toBe(false);
  });

  it("clears package-source markers when a later top-level overwrite replaces the spec tree", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/web", name: "@app/web" }]);
    registryDownload.files.set("index.md", "# package source\n");
    const index = JSON.stringify({ version: 1, templates: [{ id: "example", type: "spec", name: "Example", path: "backend" }] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve(index), json: () => Promise.resolve(JSON.parse(index)) }));
    await init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example" });
    registryDownload.files.set("index.md", "# global replacement\n");

    await init({ yes: true, cursor: true, user: "alice", monorepo: true, template: "example", registry: "gitlab:local/registry/marketplace", overwrite: true });

    const receipt = JSON.parse(fs.readFileSync(path.join(tmpDir, ".trellis/.template-hashes.json"), "utf-8")) as { packageSpecRoots?: string[] };
    expect(receipt.packageSpecRoots).toBeUndefined();
    expect(fs.existsSync(path.join(tmpDir, ".trellis/spec/web/index.md"))).toBe(false);
    expect(fs.readFileSync(path.join(tmpDir, ".trellis/spec/index.md"), "utf-8")).toBe("# global replacement\n");
  });

  it("#19 polyrepo: writes git: true for sibling .git packages", async () => {
    // Two sibling .git directories — polyrepo fallback should pick them up
    fs.mkdirSync(path.join(tmpDir, "frontend", ".git"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "backend", ".git"), { recursive: true });

    await init({ yes: true });

    const configPath = path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml");
    expect(fs.existsSync(configPath)).toBe(true);

    const configContent = fs.readFileSync(configPath, "utf-8");
    // Slice off only the auto-generated section so commented-out template
    // examples (which legitimately mention `type: submodule`) do not pollute
    // the assertion.
    const generatedIdx = configContent.indexOf(
      "# Auto-detected monorepo packages",
    );
    expect(generatedIdx).toBeGreaterThanOrEqual(0);
    const generated = configContent.slice(generatedIdx);

    expect(generated).toContain("packages:");
    expect(generated).toContain("frontend:");
    expect(generated).toContain("backend:");
    expect(generated).toContain("path: frontend");
    expect(generated).toContain("path: backend");
    // Polyrepo packages should be marked git: true, NOT type: submodule
    expect(generated).toContain("git: true");
    expect(generated).not.toContain("type: submodule");
  });

  it("#18 monorepo: re-init does not duplicate packages in config.yaml", async () => {
    setupPnpmWorkspace(tmpDir, [{ rel: "packages/lib", name: "lib" }]);

    await init({ yes: true, force: true });
    await init({ yes: true, force: true });

    const configContent = fs.readFileSync(
      path.join(tmpDir, DIR_NAMES.WORKFLOW, "config.yaml"),
      "utf-8",
    );
    // packages: should appear exactly once
    const matches = configContent.match(/^packages\s*:/gm);
    expect(matches).toHaveLength(1);
  });

  // GitHub issue #267 — Windows users silently lose SessionStart injection
  // because Python cold start exceeds the historical 10s timeout. Defaults
  // were bumped to 30s (SessionStart) / 15s (UserPromptSubmit). This guards
  // against future drift on the most common install path.
  it("#19 init writes bumped hook timeouts (issue #267)", async () => {
    await init({ yes: true, claude: true });

    const settings = JSON.parse(
      fs.readFileSync(path.join(tmpDir, ".claude", "settings.json"), "utf-8"),
    ) as {
      hooks: {
        SessionStart: { hooks: { timeout: number }[] }[];
        UserPromptSubmit: { hooks: { timeout: number }[] }[];
      };
    };

    for (const entry of settings.hooks.SessionStart) {
      for (const hook of entry.hooks) {
        expect(hook.timeout).toBeGreaterThanOrEqual(30);
      }
    }
    for (const entry of settings.hooks.UserPromptSubmit) {
      for (const hook of entry.hooks) {
        expect(hook.timeout).toBeGreaterThanOrEqual(15);
      }
    }
  });

  // ===========================================================================
  // Claude Code statusLine interactive opt-in (--with-statusline)
  // ===========================================================================

  /** Install an inquirer mock that answers the tools checkbox with claude and
   *  the statusLine confirm with the given answer. Records every statusLine
   *  confirm question so tests can assert it fired (or not) and its default. */
  async function installStatuslinePromptMock(
    withStatusline: boolean,
  ): Promise<{ confirms: { name?: string; default?: boolean }[] }> {
    const inquirer = (await import("inquirer")).default;
    const confirms: { name?: string; default?: boolean }[] = [];
    vi.mocked(inquirer.prompt).mockImplementation(((questions: unknown) => {
      const q = Array.isArray(questions) ? questions[0] : questions;
      const question = q as { name?: string; default?: boolean };
      if (question.name === "tools") {
        return Promise.resolve({ tools: ["claude"] });
      }
      if (question.name === "withStatusline") {
        confirms.push(question);
        return Promise.resolve({ withStatusline });
      }
      return Promise.resolve({});
    }) as never);
    return { confirms };
  }

  it("#24 interactive init: statusLine confirm Yes installs statusline artifacts", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const { confirms } = await installStatuslinePromptMock(true);

    await init({ user: "alice" });

    // Asked exactly once, defaulting to No
    expect(confirms).toHaveLength(1);
    expect(confirms[0].default).toBe(false);
    expect(
      fs.existsSync(path.join(tmpDir, ".claude", "hooks", "statusline.py")),
    ).toBe(true);
    const settings = JSON.parse(
      fs.readFileSync(path.join(tmpDir, ".claude", "settings.json"), "utf-8"),
    ) as Record<string, unknown>;
    expect(settings).toHaveProperty("statusLine");
  });

  it("#25 interactive init: statusLine confirm No (default) installs nothing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const { confirms } = await installStatuslinePromptMock(false);

    await init({ user: "alice" });

    expect(confirms).toHaveLength(1);
    expect(
      fs.existsSync(path.join(tmpDir, ".claude", "hooks", "statusline.py")),
    ).toBe(false);
    const settings = JSON.parse(
      fs.readFileSync(path.join(tmpDir, ".claude", "settings.json"), "utf-8"),
    ) as Record<string, unknown>;
    expect(settings).not.toHaveProperty("statusLine");
  });

  it("#26 -y mode never shows the statusLine confirm", async () => {
    const { confirms } = await installStatuslinePromptMock(true);

    await init({ yes: true, claude: true });

    expect(confirms).toHaveLength(0);
    expect(
      fs.existsSync(path.join(tmpDir, ".claude", "hooks", "statusline.py")),
    ).toBe(false);
  });

  it("#27 --with-statusline skips the confirm and installs", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    // Would answer No if (wrongly) asked — flag must win without prompting
    const { confirms } = await installStatuslinePromptMock(false);

    await init({ user: "alice", claude: true, withStatusline: true });

    expect(confirms).toHaveLength(0);
    expect(
      fs.existsSync(path.join(tmpDir, ".claude", "hooks", "statusline.py")),
    ).toBe(true);
  });

  it("#28 reinit add-platform: statusLine confirm fires for newly added claude", async () => {
    // user is required so the bootstrap task is created — otherwise the second
    // init routes through the aborted-init recovery instead of handleReinit
    await init({ yes: true, cursor: true, user: "alice" });
    expect(fs.existsSync(path.join(tmpDir, ".claude"))).toBe(false);

    const { confirms } = await installStatuslinePromptMock(true);
    await init({ claude: true });

    expect(confirms).toHaveLength(1);
    expect(confirms[0].default).toBe(false);
    expect(
      fs.existsSync(path.join(tmpDir, ".claude", "hooks", "statusline.py")),
    ).toBe(true);
    const settings = JSON.parse(
      fs.readFileSync(path.join(tmpDir, ".claude", "settings.json"), "utf-8"),
    ) as Record<string, unknown>;
    expect(settings).toHaveProperty("statusLine");
  });

  it.each(["readonly", "symlink", "hardlink"] as const)("reinit rejects a %s receipt before adding a platform", async (kind) => {
    await init({ yes: true, cursor: true, user: "alice" });
    const receipt = path.join(tmpDir, ".trellis", ".template-hashes.json");
    const before = fs.readFileSync(receipt, "utf-8");
    if (kind === "readonly") fs.chmodSync(receipt, 0o444);
    else if (kind === "symlink") {
      fs.renameSync(receipt, receipt + ".original");
      fs.symlinkSync(path.basename(receipt) + ".original", receipt);
    } else fs.linkSync(receipt, receipt + ".hardlink");

    await expect(init({ yes: true, opencode: true })).rejects.toThrow();
    expect(fs.existsSync(path.join(tmpDir, ".opencode"))).toBe(false);
    expect(fs.readFileSync(receipt, "utf-8")).toBe(before);
  });

  it("full reinit checks the receipt before touching files", async () => {
    await init({ yes: true, cursor: true, user: "alice" });
    const receipt = path.join(tmpDir, ".trellis", ".template-hashes.json");
    const before = fs.readFileSync(receipt, "utf-8");
    const script = path.join(tmpDir, PATHS.SCRIPTS, "task.py");
    fs.writeFileSync(script, "# local content\n");
    fs.chmodSync(receipt, 0o444);

    await expect(init({ yes: true, force: true, opencode: true })).rejects.toThrow(/read-only/i);
    expect(fs.readFileSync(script, "utf-8")).toBe("# local content\n");
    expect(fs.readFileSync(receipt, "utf-8")).toBe(before);
    expect(fs.existsSync(path.join(tmpDir, ".opencode"))).toBe(false);
  });

  it.each(["add-platform", "full"] as const)("%s reinit checks future writes when the receipt is missing", async (scenario) => {
    await init({ yes: true, cursor: true, user: "alice" });
    const receipt = path.join(tmpDir, ".trellis", ".template-hashes.json");
    fs.unlinkSync(receipt);
    const before = fs.readFileSync(path.join(tmpDir, ".trellis", "workflow.md"), "utf-8");
    vi.stubEnv("TRELLIS_SKIP_PYTHON_CHECK", "1");
    vi.stubEnv("PATH", path.join(tmpDir, "empty-bin"));

    await expect(init({ yes: true, opencode: true, force: scenario === "full" })).rejects.toThrow(/Python/i);
    expect(fs.existsSync(receipt)).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, ".opencode"))).toBe(false);
    expect(fs.readFileSync(path.join(tmpDir, ".trellis", "workflow.md"), "utf-8")).toBe(before);
  });

  it("already-configured reinit does not rewrite or preflight a read-only receipt", async () => {
    await init({ yes: true, cursor: true, user: "alice" });
    const receipt = path.join(tmpDir, ".trellis", ".template-hashes.json");
    const before = fs.statSync(receipt);
    fs.chmodSync(receipt, 0o444);
    await expect(init({ yes: true, cursor: true })).resolves.toBeUndefined();
    expect(fs.statSync(receipt).ino).toBe(before.ino);
  });

  it("#28a issue #500: reinit configures Claude when native .claude settings already exist", async () => {
    const nativeSettingsPath = path.join(tmpDir, ".claude", "settings.json");
    fs.mkdirSync(path.dirname(nativeSettingsPath), { recursive: true });
    fs.writeFileSync(nativeSettingsPath, '{"permissions":{"allow":[]}}\n');

    await init({ yes: true, codex: true, user: "alice" });
    expect(
      fs.existsSync(
        path.join(tmpDir, ".claude", "skills", "trellis-meta", "SKILL.md"),
      ),
    ).toBe(false);

    await init({ yes: true, claude: true });

    expect(
      fs.existsSync(
        path.join(tmpDir, ".claude", "skills", "trellis-meta", "SKILL.md"),
      ),
    ).toBe(true);
    expect(fs.readFileSync(nativeSettingsPath, "utf-8")).toBe(
      '{"permissions":{"allow":[]}}\n',
    );
  });

  it("#620 adding a platform preserves customized and untracked workflow baselines", async () => {
    await init({ yes: true, cursor: true, user: "alice" });
    const before = loadHashes(tmpDir);
    const config = ".trellis/config.yaml";
    const workflow = ".trellis/workflow.md";
    const script = ".trellis/scripts/task.py";
    for (const relativePath of [config, script]) {
      expect(before[relativePath]).toBeDefined();
      fs.appendFileSync(path.join(tmpDir, relativePath), "\n# local edit\n");
    }
    removeHash(tmpDir, workflow);
    fs.writeFileSync(path.join(tmpDir, workflow), "# user workflow\n");
    fs.writeFileSync(
      path.join(tmpDir, ".trellis", "hooks.local.json"),
      '{"local":true}\n',
    );

    await init({ yes: true, dsh: true });

    const hashes = loadHashes(tmpDir);
    for (const relativePath of [config, script]) {
      expect(hashes[relativePath]).toBe(before[relativePath]);
      expect(isTemplateModified(tmpDir, relativePath, hashes)).toBe(true);
      expect(fs.readFileSync(path.join(tmpDir, relativePath), "utf-8")).toContain(
        "# local edit",
      );
    }
    expect(hashes).not.toHaveProperty(workflow);
    expect(hashes).not.toHaveProperty(".trellis/hooks.local.json");
    expect(fs.readFileSync(path.join(tmpDir, workflow), "utf-8")).toBe(
      "# user workflow\n",
    );
    const newPlatformPaths = Object.keys(hashes).filter((key) =>
      key.startsWith(".dsh/"),
    );
    expect(newPlatformPaths.length).toBeGreaterThan(0);
    expect(hashes[".cursor/hooks.json"]).toBe(before[".cursor/hooks.json"]);
  });

  it("#620 full init with --skip-existing preserves prior workflow and platform hashes", async () => {
    await init({ yes: true, cursor: true, user: "alice" });
    const before = loadHashes(tmpDir);
    const config = ".trellis/config.yaml";
    expect(before[config]).toBeDefined();
    fs.appendFileSync(path.join(tmpDir, config), "\n# local edit\n");

    await init({ yes: true, dsh: true, user: "alice", skipExisting: true });

    const hashes = loadHashes(tmpDir);
    expect(hashes[config]).toBe(before[config]);
    expect(isTemplateModified(tmpDir, config, hashes)).toBe(true);
    expect(hashes[".cursor/hooks.json"]).toBe(before[".cursor/hooks.json"]);
    expect(Object.keys(hashes).some((key) => key.startsWith(".dsh/"))).toBe(
      true,
    );
  });

  it("#620 aborted-init recovery preserves existing workflow baselines", async () => {
    await init({ yes: true, cursor: true, user: "alice" });
    const before = loadHashes(tmpDir);
    const config = ".trellis/config.yaml";
    fs.appendFileSync(path.join(tmpDir, config), "\n# local edit\n");
    fs.rmSync(path.join(tmpDir, PATHS.TASKS), { recursive: true, force: true });

    await init({ yes: true, dsh: true, user: "alice" });

    const hashes = loadHashes(tmpDir);
    expect(hashes[config]).toBe(before[config]);
    expect(isTemplateModified(tmpDir, config, hashes)).toBe(true);
    expect(fs.readdirSync(path.join(tmpDir, PATHS.TASKS)).length).toBeGreaterThan(
      0,
    );
  });

  it("#620 force reinit records actual overwrites without discarding untouched platforms", async () => {
    await init({ yes: true, cursor: true, user: "alice" });
    const before = loadHashes(tmpDir);
    const config = ".trellis/config.yaml";
    fs.appendFileSync(path.join(tmpDir, config), "\n# local edit\n");

    await init({ yes: true, dsh: true, user: "alice", force: true });

    const hashes = loadHashes(tmpDir);
    const content = fs.readFileSync(path.join(tmpDir, config), "utf-8");
    expect(content).not.toContain("# local edit");
    expect(hashes[config]).toBe(computeHash(content));
    expect(hashes[".cursor/hooks.json"]).toBe(before[".cursor/hooks.json"]);
  });

  it("#29 reinit add-platform: no confirm when claude is already configured", async () => {
    await init({ yes: true, claude: true, user: "alice" });

    const { confirms } = await installStatuslinePromptMock(true);
    // Re-running with --claude skips the already-configured platform — the
    // confirm must be pre-filtered out, not asked and then silently ignored
    await init({ claude: true });

    expect(confirms).toHaveLength(0);
    expect(
      fs.existsSync(path.join(tmpDir, ".claude", "hooks", "statusline.py")),
    ).toBe(false);
    const settings = JSON.parse(
      fs.readFileSync(path.join(tmpDir, ".claude", "settings.json"), "utf-8"),
    ) as Record<string, unknown>;
    expect(settings).not.toHaveProperty("statusLine");
  });
});
