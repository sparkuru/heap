/**
 * Integration tests for `heap workflow` and the init/update hash boundary
 * for non-native workflow selection.
 *
 * Coverage:
 * - `heap workflow --template native`: writes bundled content, keeps hash.
 * - `heap workflow --template tdd`: writes marketplace content, removes hash.
 * - `heap init --workflow tdd`: marketplace content is written, hash removed.
 * - `heap update` after switch to tdd does NOT silently restore native.
 * - Non-interactive modified workflow.md fails without --force / --create-new.
 * - `--create-new` writes `.new` and leaves workflow.md + hash untouched.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import inquirer from "inquirer";

vi.mock("figlet", () => ({
  default: { textSync: vi.fn(() => "TRELLIS") },
}));

vi.mock("inquirer", () => ({
  default: { prompt: vi.fn().mockResolvedValue({ proceed: true }) },
}));

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execSync: vi.fn().mockImplementation((cmd: string) => {
    const py = process.platform === "win32" ? "python" : "python3";
    return cmd === `${py} --version` ? "Python 3.11.12" : "";
  }),
}));

import { init } from "../../src/commands/init.js";
import { update } from "../../src/commands/update.js";
import { runWorkflowCommand, WorkflowCommandError } from "../../src/commands/workflow.js";
import { PATHS } from "../../src/constants/paths.js";
import { loadHashes } from "../../src/utils/template-hash.js";
import { tddWorkflowTemplate, workflowMdTemplate } from "../../src/templates/trellis/index.js";
import { replacePythonCommandLiterals } from "../../src/configurators/shared.js";

// eslint-disable-next-line @typescript-eslint/no-empty-function
const noop = () => {};

/** TDD content stub returned by the marketplace fetch mock. */
const TDD_CONTENT = [
  "# TDD Workflow",
  "",
  "## Phase Index",
  "Phase 2.1 red → green → refactor.",
  "",
  "[workflow-state:in_progress]",
  "tdd in-progress breadcrumb",
  "[/workflow-state:in_progress]",
  "",
].join("\n");

function stubMarketplaceFetch(): void {
  const index = {
    version: 1,
    templates: [
      {
        id: "tdd",
        type: "workflow",
        name: "TDD Workflow",
        description: "red/green/refactor",
        path: "workflows/tdd/workflow.md",
      },
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/index.json")) {
        return new Response(JSON.stringify(index), { status: 200 });
      }
      if (url.endsWith("workflows/tdd/workflow.md")) {
        return new Response(TDD_CONTENT, { status: 200 });
      }
      return new Response("", { status: 404 });
    }),
  );
}

describe("heap workflow integration", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-workflow-int-"));
    vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
    vi.spyOn(console, "log").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("lists bundled workflows offline without marketplace lookup", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    fs.mkdirSync(path.join(tmpDir, ".heap"));
    await runWorkflowCommand({ list: true, offline: true });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("native"));
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("tdd"));
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining("channel-driven-subagent-dispatch"),
    );

    await expect(runWorkflowCommand({ offline: true })).rejects.toThrow(
      "--offline requires --list",
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    await runWorkflowCommand({ list: true });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("init --workflow native keeps workflow.md hash-tracked", async () => {
    stubMarketplaceFetch();
    await init({ yes: true });

    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    expect(fs.existsSync(wfPath)).toBe(true);
    expect(fs.readFileSync(wfPath, "utf-8")).toBe(
      replacePythonCommandLiterals(workflowMdTemplate),
    );
    const hashes = loadHashes(tmpDir);
    expect(hashes[PATHS.WORKFLOW_GUIDE_FILE]).toBeTruthy();
  });

  it("saves a reusable marketplace workflow without changing the project workflow or receipt", async () => {
    await init({ yes: true });
    const projectWorkflow = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    const before = fs.readFileSync(projectWorkflow, "utf-8");
    const hashes = loadHashes(tmpDir);

    await runWorkflowCommand({ template: "tdd", saveAs: "test-driven" });

    const definition = path.join(tmpDir, ".heap/workflows/test-driven.md");
    expect(fs.readFileSync(definition, "utf-8")).toBe(
      replacePythonCommandLiterals(tddWorkflowTemplate),
    );
    expect(fs.readFileSync(projectWorkflow, "utf-8")).toBe(before);
    expect(loadHashes(tmpDir)).toEqual(hashes);
    await expect(runWorkflowCommand({ template: "native", saveAs: "test-driven" })).rejects.toThrow(/already exists/i);
    expect(fs.readFileSync(definition, "utf-8")).toBe(
      replacePythonCommandLiterals(tddWorkflowTemplate),
    );
    await runWorkflowCommand({ template: "native", saveAs: "test-driven", force: true });
    expect(fs.readFileSync(definition, "utf-8")).toBe(replacePythonCommandLiterals(workflowMdTemplate));
    expect(fs.readFileSync(projectWorkflow, "utf-8")).toBe(before);
    expect(loadHashes(tmpDir)).toEqual(hashes);
  });

  it.each(["../escape", ".", "some/name", "", "a".repeat(65)])("rejects an invalid reusable workflow name: %s", async (name) => {
    await init({ yes: true });
    await expect(runWorkflowCommand({ template: "native", saveAs: name })).rejects.toThrow(/--save-as/);
    expect(fs.existsSync(path.join(tmpDir, ".heap/workflows"))).toBe(false);
  });

  it("rejects incompatible reusable workflow options before creating definitions", async () => {
    await init({ yes: true });
    await expect(runWorkflowCommand({ template: "native", saveAs: "test", list: true })).rejects.toThrow(/cannot be combined/i);
    await expect(runWorkflowCommand({ template: "native", saveAs: "test", createNew: true })).rejects.toThrow(/cannot be combined/i);
    expect(fs.existsSync(path.join(tmpDir, ".heap/workflows"))).toBe(false);
  });

  it.skipIf(process.platform === "win32")("refuses a symlinked reusable workflow directory", async () => {
    await init({ yes: true });
    const external = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-workflow-outside-"));
    try {
      fs.symlinkSync(external, path.join(tmpDir, ".heap/workflows"), "dir");
      await expect(runWorkflowCommand({ template: "native", saveAs: "test", force: true })).rejects.toThrow(/symlink/i);
      expect(fs.readdirSync(external)).toEqual([]);
    } finally {
      fs.rmSync(external, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")("refuses to replace a symlinked reusable workflow file", async () => {
    await init({ yes: true });
    const outside = path.join(tmpDir, "outside.md");
    fs.writeFileSync(outside, "keep outside\n");
    const directory = path.join(tmpDir, ".heap/workflows");
    fs.mkdirSync(directory);
    fs.symlinkSync(outside, path.join(directory, "test.md"));
    await expect(runWorkflowCommand({ template: "native", saveAs: "test", force: true })).rejects.toThrow(/symlink/i);
    expect(fs.readFileSync(outside, "utf-8")).toBe("keep outside\n");
  });

  it("init --workflow tdd writes bundled content and removes the hash entry", async () => {
    await init({ yes: true, workflow: "tdd" } as Record<string, unknown>);

    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    const written = fs.readFileSync(wfPath, "utf-8");
    expect(written).toBe(replacePythonCommandLiterals(tddWorkflowTemplate));

    const hashes = loadHashes(tmpDir);
    expect(hashes[PATHS.WORKFLOW_GUIDE_FILE]).toBeUndefined();
  });

  it("init --workflow-source resolves custom workflow marketplace content", async () => {
    const index = {
      version: 1,
      templates: [
        {
          id: "custom",
          type: "workflow",
          name: "Custom Workflow",
          path: "workflows/custom/workflow.md",
        },
      ],
    };
    const customContent = "# Custom Workflow\n\n## Phase Index\nCustom phase.\n";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.endsWith("/index.json")) {
          return new Response(JSON.stringify(index), { status: 200 });
        }
        if (url.endsWith("workflows/custom/workflow.md")) {
          return new Response(customContent, { status: 200 });
        }
        return new Response("", { status: 404 });
      }),
    );

    await init({
      yes: true,
      workflow: "custom",
      workflowSource: "gh:example/workflows",
    } as Record<string, unknown>);

    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    expect(fs.readFileSync(wfPath, "utf-8")).toBe(
      replacePythonCommandLiterals(customContent),
    );
    expect(loadHashes(tmpDir)[PATHS.WORKFLOW_GUIDE_FILE]).toBeUndefined();
  });

  it("init --workflow missing-id rejects instead of exiting successfully", async () => {
    stubMarketplaceFetch();

    await expect(
      init({ yes: true, workflow: "missing-id" } as Record<string, unknown>),
    ).rejects.toThrow(/workflow template/i);
  });

  it("heap workflow --template native refreshes hash after switching from tdd", async () => {
    stubMarketplaceFetch();
    await init({ yes: true, workflow: "tdd" } as Record<string, unknown>);
    expect(
      loadHashes(tmpDir)[PATHS.WORKFLOW_GUIDE_FILE],
    ).toBeUndefined();

    // Switching FROM a non-native workflow requires --force because the file
    // has no stored hash → the resolver conservatively flags it as "modified",
    // and non-interactive mode must not silently overwrite user content.
    await runWorkflowCommand({ template: "native", force: true });

    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    expect(fs.readFileSync(wfPath, "utf-8")).toBe(
      replacePythonCommandLiterals(workflowMdTemplate),
    );
    // Switching back to native re-tracks the hash so update() can manage it.
    expect(loadHashes(tmpDir)[PATHS.WORKFLOW_GUIDE_FILE]).toBeTruthy();
  });

  it("checks receipt writability before replacing workflow.md", async () => {
    stubMarketplaceFetch();
    await init({ yes: true, workflow: "tdd" } as Record<string, unknown>);
    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    const receipt = path.join(tmpDir, ".heap", ".template-hashes.json");
    const original = fs.readFileSync(wfPath, "utf-8");
    const originalReceipt = fs.readFileSync(receipt, "utf-8");
    vi.stubEnv("PATH", path.join(tmpDir, "missing-bin"));

    await expect(runWorkflowCommand({ template: "native", force: true })).rejects.toThrow(/Python/i);
    expect(fs.readFileSync(wfPath, "utf-8")).toBe(original);
    expect(fs.readFileSync(receipt, "utf-8")).toBe(originalReceipt);
  });

  it("create-new does not require receipt preflight", async () => {
    await init({ yes: true });
    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    const before = fs.readFileSync(wfPath, "utf-8");
    vi.stubEnv("PATH", path.join(tmpDir, "missing-bin"));

    await expect(runWorkflowCommand({ template: "tdd", createNew: true })).resolves.toBeUndefined();
    expect(fs.readFileSync(wfPath, "utf-8")).toBe(before);
    expect(fs.readFileSync(wfPath + ".new", "utf-8")).toBe(
      replacePythonCommandLiterals(tddWorkflowTemplate),
    );
  });

  it("an interactive skip does not require receipt preflight", async () => {
    stubMarketplaceFetch();
    await init({ yes: true });
    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    fs.writeFileSync(wfPath, "# local changes\n");
    const tty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: true });
    vi.mocked(inquirer.prompt).mockResolvedValueOnce({ id: "native" }).mockResolvedValueOnce({ action: "skip" });
    vi.stubEnv("PATH", path.join(tmpDir, "missing-bin"));
    try {
      await expect(runWorkflowCommand({})).resolves.toBeUndefined();
      expect(fs.readFileSync(wfPath, "utf-8")).toBe("# local changes\n");
    } finally {
      if (tty) Object.defineProperty(process.stdin, "isTTY", tty);
      else Reflect.deleteProperty(process.stdin, "isTTY");
    }
  });

  it("heap workflow --template tdd writes bundled content and removes the hash", async () => {
    await init({ yes: true });
    expect(loadHashes(tmpDir)[PATHS.WORKFLOW_GUIDE_FILE]).toBeTruthy();

    await runWorkflowCommand({ template: "tdd" });

    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    expect(fs.readFileSync(wfPath, "utf-8")).toBe(
      replacePythonCommandLiterals(tddWorkflowTemplate),
    );
    expect(loadHashes(tmpDir)[PATHS.WORKFLOW_GUIDE_FILE]).toBeUndefined();
  });

  it("non-interactive run with a locally-modified workflow.md fails without --force", async () => {
    stubMarketplaceFetch();
    await init({ yes: true });

    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    fs.writeFileSync(wfPath, "# My custom edits", "utf-8");

    // Simulate non-interactive shell.
    const originalIsTTY = process.stdin.isTTY;
    Object.defineProperty(process.stdin, "isTTY", {
      configurable: true,
      value: false,
    });

    try {
      await expect(runWorkflowCommand({ template: "tdd" })).rejects.toThrow(
        WorkflowCommandError,
      );

      // File must remain untouched, and hash must not have been re-stamped.
      expect(fs.readFileSync(wfPath, "utf-8")).toBe("# My custom edits");
    } finally {
      Object.defineProperty(process.stdin, "isTTY", {
        configurable: true,
        value: originalIsTTY,
      });
    }
  });

  it("explicit --template run with a locally-modified workflow.md fails even when stdin is a TTY", async () => {
    stubMarketplaceFetch();
    await init({ yes: true });

    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    fs.writeFileSync(wfPath, "# My custom edits", "utf-8");

    const originalIsTTY = process.stdin.isTTY;
    Object.defineProperty(process.stdin, "isTTY", {
      configurable: true,
      value: true,
    });

    try {
      await expect(runWorkflowCommand({ template: "tdd" })).rejects.toThrow(
        WorkflowCommandError,
      );
      expect(fs.readFileSync(wfPath, "utf-8")).toBe("# My custom edits");
    } finally {
      Object.defineProperty(process.stdin, "isTTY", {
        configurable: true,
        value: originalIsTTY,
      });
    }
  });

  it("--create-new writes .new file and never touches workflow.md or hash", async () => {
    await init({ yes: true });

    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    const originalContent = fs.readFileSync(wfPath, "utf-8");
    const originalHash = loadHashes(tmpDir)[PATHS.WORKFLOW_GUIDE_FILE];

    await runWorkflowCommand({ template: "tdd", createNew: true });

    const newPath = `${wfPath}.new`;
    expect(fs.existsSync(newPath)).toBe(true);
    expect(fs.readFileSync(newPath, "utf-8")).toBe(
      replacePythonCommandLiterals(tddWorkflowTemplate),
    );
    // Active workflow file and hash must both be untouched.
    expect(fs.readFileSync(wfPath, "utf-8")).toBe(originalContent);
    expect(loadHashes(tmpDir)[PATHS.WORKFLOW_GUIDE_FILE]).toBe(originalHash);
  });

  it("heap update after switching to tdd does not silently restore native workflow", async () => {
    stubMarketplaceFetch();
    await init({ yes: true });
    await runWorkflowCommand({ template: "tdd" });

    const wfPath = path.join(tmpDir, PATHS.WORKFLOW_GUIDE_FILE);
    const beforeUpdate = fs.readFileSync(wfPath, "utf-8");

    // Non-interactive skip on conflicts — update should treat the user's
    // workflow as "modified" (no hash) and skip writing native bytes over it.
    await update({ skipAll: true });

    const afterUpdate = fs.readFileSync(wfPath, "utf-8");
    expect(afterUpdate).toBe(beforeUpdate);
    expect(afterUpdate).not.toBe(
      replacePythonCommandLiterals(workflowMdTemplate),
    );
  });
});
