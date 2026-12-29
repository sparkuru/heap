import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chooseMonorepo,
  chooseSpecMode,
  chooseWorkflow,
  detectedToolLabel,
} from "../../src/commands/init-prompts.js";
import { validateInitPackages } from "../../src/commands/init-packages.js";
import { validatePrivatePackages } from "../../src/commands/private-packages.js";
import type { DetectedPackage } from "../../src/utils/project-detector.js";

const prompt = vi.hoisted(() => vi.fn());
vi.mock("inquirer", () => ({ default: { prompt } }));

const request = vi.fn<typeof fetch>();
let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "prompts-test-"));
  vi.stubGlobal("fetch", request);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("init prompts", () => {
  it("returns explicit workflow options without prompting", async () => {
    expect(
      await chooseWorkflow({
        workflow: "tdd",
        workflowSource: "gh:org/repo",
      }),
    ).toEqual({ workflow: "tdd", workflowSource: "gh:org/repo" });
    expect(prompt).not.toHaveBeenCalled();
  });

  it("offers native, tdd and channel offline and returns a workflow id", async () => {
    prompt.mockResolvedValueOnce({ choice: "tdd" });
    expect(await chooseWorkflow({})).toEqual({ workflow: "tdd" });
    const menu = prompt.mock.calls[0][0][0];
    expect(JSON.stringify(menu.choices)).toContain("Native — plan, implement, verify and wrap up");
    expect(JSON.stringify(menu.choices)).toContain("TDD — one failing behavior at a time");
    expect(JSON.stringify(menu.choices)).toContain("Heap Channel");
    expect(request).not.toHaveBeenCalled();
  });

  it("requires both a concrete workflow id and source for custom selections", async () => {
    request
      .mockResolvedValueOnce(
        Response.json({
          templates: [
            {
              id: "review",
              type: "workflow",
              name: "Review",
              path: "flows/review.md",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          templates: [
            {
              id: "review",
              type: "workflow",
              name: "Review",
              path: "flows/review.md",
            },
          ],
        }),
      );
    prompt
      .mockResolvedValueOnce({ choice: "custom" })
      .mockResolvedValueOnce({ source: "gh:org/repo" })
      .mockResolvedValueOnce({ choice: "review" });
    expect(await chooseWorkflow({})).toEqual({
      workflow: "review",
      workflowSource: "gh:org/repo",
    });
    expect(prompt).toHaveBeenCalledTimes(3);
  });

  it("describes marketplace workflows by their own name even when ids collide with bundled ones", async () => {
    request.mockResolvedValueOnce(
      Response.json({
        templates: [
          {
            id: "tdd",
            type: "workflow",
            name: "Custom TDD",
            description: "team process",
            path: "flows/tdd.md",
          },
        ],
      }),
    );
    prompt
      .mockResolvedValueOnce({ choice: "custom" })
      .mockResolvedValueOnce({ source: "gh:org/repo" })
      .mockResolvedValueOnce({ choice: "tdd" });
    expect(await chooseWorkflow({})).toEqual({
      workflow: "tdd",
      workflowSource: "gh:org/repo",
    });
    const choices = prompt.mock.calls[2][0][0].choices as {
      name: string;
      value: string;
    }[];
    expect(choices).toContainEqual({
      name: "Custom TDD — team process",
      value: "tdd",
    });
    expect(JSON.stringify(choices)).not.toContain(
      "TDD — one failing behavior at a time",
    );
  });

  it("rejects an unsafe custom workflow source before any request", async () => {
    prompt
      .mockResolvedValueOnce({ choice: "custom" })
      .mockResolvedValueOnce({ source: "gh:org/repo#--help" });
    await expect(chooseWorkflow({})).rejects.toThrow("Invalid registry ref");
    expect(request).not.toHaveBeenCalled();
  });

  it("offers per-package spec setup only for monorepos", async () => {
    prompt.mockResolvedValueOnce({ choice: "empty" });
    expect(await chooseSpecMode(false)).toBe("empty");
    const single = JSON.stringify(prompt.mock.calls[0][0][0].choices);
    expect(single).toContain("Built-in guidelines");
    expect(single).toContain("templates to fill in (offline)");
    expect(single).not.toContain("each package");
    prompt.mockResolvedValueOnce({ choice: "packages" });
    expect(await chooseSpecMode(true)).toBe("packages");
    expect(prompt.mock.calls[1][0][0].choices).toContainEqual({
      name: "Choose a source for each package",
      value: "packages",
    });
    expect(prompt.mock.calls[1][0][0].default).toBe("builtin");
  });

  it("prints package count and range before the monorepo choice", async () => {
    const packages: DetectedPackage[] = [
      {
        name: "web",
        path: "packages/web",
        type: "frontend",
        isSubmodule: false,
        isGitRepo: false,
      },
      {
        name: "api",
        path: "packages/api",
        type: "backend",
        isSubmodule: true,
        isGitRepo: false,
      },
    ];
    prompt.mockResolvedValueOnce({ useMonorepo: false });
    expect(await chooseMonorepo(packages)).toBe(false);
    const output = vi.mocked(console.log).mock.calls.flat().join("\n");
    expect(output).toContain("Detected monorepo packages (2)");
    expect(output).toContain("web (packages/web)");
    expect(output).toContain("api (packages/api)");
    expect(prompt.mock.calls[0][0][0]).toMatchObject({
      type: "confirm",
      message: "Enable monorepo mode?",
      default: true,
    });
  });

  it("labels locally detected hosts without running them", async () => {
    const bin = path.join(tmp, "bin");
    const project = path.join(tmp, "project");
    fs.mkdirSync(bin);
    fs.mkdirSync(path.join(project, ".opencode"), { recursive: true });
    fs.writeFileSync(path.join(bin, "codex"), "#!/bin/sh\nexit 99\n", {
      mode: 0o755,
    });
    fs.writeFileSync(path.join(bin, "claude"), "");
    vi.stubEnv("PATH", bin);
    vi.spyOn(process, "cwd").mockReturnValue(project);
    expect(detectedToolLabel("codex", "Codex")).toBe("Codex (detected)");
    expect(detectedToolLabel("claude", "Claude Code")).toBe("Claude Code");
    fs.chmodSync(path.join(bin, "claude"), 0o755);
    expect(detectedToolLabel("claude", "Claude Code")).toBe(
      "Claude Code (detected)",
    );
    expect(detectedToolLabel("opencode", "OpenCode")).toBe(
      "OpenCode (detected)",
    );
    expect(detectedToolLabel("copilot", "Copilot")).toBe("Copilot");
  });

  it("ignores linked project markers but accepts ordinary files and directories", () => {
    const project = path.join(tmp, "project");
    fs.mkdirSync(path.join(tmp, "target"), { recursive: true });
    fs.mkdirSync(project);
    fs.symlinkSync(path.join(tmp, "target"), path.join(project, ".opencode"), "dir");
    vi.stubEnv("PATH", "");
    vi.spyOn(process, "cwd").mockReturnValue(project);
    expect(detectedToolLabel("opencode", "OpenCode")).toBe("OpenCode");
    fs.unlinkSync(path.join(project, ".opencode"));
    const linkedGithub = path.join(tmp, "linked-github");
    fs.mkdirSync(linkedGithub);
    fs.writeFileSync(
      path.join(linkedGithub, "copilot-instructions.md"),
      "rules\n",
    );
    fs.symlinkSync(linkedGithub, path.join(project, ".github"), "dir");
    expect(detectedToolLabel("copilot", "Copilot")).toBe("Copilot");
    fs.unlinkSync(path.join(project, ".github"));
    fs.mkdirSync(path.join(project, ".github"), { recursive: true });
    fs.writeFileSync(
      path.join(project, ".github/copilot-instructions.md"),
      "rules\n",
    );
    expect(detectedToolLabel("copilot", "Copilot")).toBe(
      "Copilot (detected)",
    );
    fs.rmSync(path.join(project, ".github"), { recursive: true });
    fs.mkdirSync(path.join(project, ".opencode"));
    expect(detectedToolLabel("opencode", "OpenCode")).toBe(
      "OpenCode (detected)",
    );
  });
});

describe("init package validation", () => {
  it("normalizes detected packages for both init modes", () => {
    expect(
      validateInitPackages([
        {
          name: "@scope/web",
          path: "packages/web",
          type: "frontend",
          isSubmodule: false,
          isGitRepo: false,
        },
      ]),
    ).toEqual([
      {
        name: "web",
        path: "packages/web",
        type: "frontend",
        isSubmodule: false,
        isGitRepo: false,
      },
    ]);
    expect(validateInitPackages([])).toEqual([]);
  });

  it("rejects conflicting package types and unsafe metadata", () => {
    expect(() =>
      validateInitPackages([
        {
          name: "web",
          path: "packages/web",
          type: "unknown",
          isSubmodule: true,
          isGitRepo: true,
        },
      ]),
    ).toThrow("Conflicting package type");
    expect(() =>
      validateInitPackages([
        {
          name: "Guides",
          path: "packages/guides",
          type: "unknown",
          isSubmodule: false,
          isGitRepo: false,
        },
      ]),
    ).toThrow("Conflicting package spec path");
  });
});

describe("private package validation", () => {
  it("normalizes scoped package names and chooses a local default", () => {
    const result = validatePrivatePackages([
      {
        name: "@scope/web",
        path: "packages/web",
        type: "frontend",
        isSubmodule: true,
        isGitRepo: false,
      },
      {
        name: "api",
        path: "packages/api",
        type: "backend",
        isSubmodule: false,
        isGitRepo: true,
      },
    ]);
    expect(result.packages).toEqual([
      {
        name: "web",
        path: "packages/web",
        isSubmodule: true,
        isGitRepo: false,
      },
      {
        name: "api",
        path: "packages/api",
        isSubmodule: false,
        isGitRepo: true,
      },
    ]);
    expect(result.defaultPackage).toBe("api");
  });

  it.each([
    { name: "../escape", path: "packages/web" },
    { name: "guides", path: "packages/guides" },
    { name: "web", path: "../outside" },
    { name: "web", path: "/absolute" },
    { name: "web", path: "packages\\web" },
    { name: "web", path: "packages/./web" },
  ])("rejects unsafe package metadata %j", ({ name, path: pkgPath }) => {
    expect(() =>
      validatePrivatePackages([
        {
          name,
          path: pkgPath,
          type: "unknown",
          isSubmodule: false,
          isGitRepo: false,
        },
      ]),
    ).toThrow(/Unsafe|Conflicting/);
  });

  it("rejects duplicate package names after normalization", () => {
    expect(() =>
      validatePrivatePackages([
        {
          name: "@a/web",
          path: "packages/a",
          type: "unknown",
          isSubmodule: false,
          isGitRepo: false,
        },
        {
          name: "web",
          path: "packages/b",
          type: "unknown",
          isSubmodule: false,
          isGitRepo: false,
        },
      ]),
    ).toThrow(/Conflicting package name/);
  });
});
