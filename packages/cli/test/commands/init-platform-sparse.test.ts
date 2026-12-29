import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prepare: vi.fn(),
  checkIdentity: vi.fn(),
  spawn: vi.fn(),
}));
vi.mock("../../src/platforms/project.js", () => ({
  listAvailableProjectPlatforms: vi.fn(),
  prepareProjectPlatform: mocks.prepare,
}));
vi.mock("../../src/commands/extension-apply-common.js", () => ({
  assertExtensionProjectTargetCurrent: mocks.checkIdentity,
  sanitizeExtensionText: (value: string) => value,
}));
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  spawnSync: mocks.spawn,
}));

import { applyExtensionPlatform } from "../../src/commands/extension-apply-platform.js";

describe("extension platform sparse-checkout guard", () => {
  let root: string;
  let project: string;
  let verify: ReturnType<typeof vi.fn>;
  let apply: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-platform-sparse-"));
    project = path.join(root, "project");
    const home = path.join(root, "home");
    fs.mkdirSync(project);
    fs.mkdirSync(home);
    fs.mkdirSync(path.join(project, ".git"));
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.stubEnv("GIT_DIR", undefined);
    vi.stubEnv("GIT_INDEX_FILE", undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    verify = vi.fn();
    apply = vi.fn();
    mocks.prepare
      .mockReset()
      .mockReturnValue({ path: ".demo/RULES.md", verify, apply });
    mocks.checkIdentity.mockReset();
    mocks.spawn.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function run(): void {
    applyExtensionPlatform(
      {
        cwd: project,
        status: "shared",
        businessRoot: project,
        knowledgeRoot: path.join(project, ".heap"),
        configPath: path.join(project, ".heap/config.yaml"),
      },
      "ext:tools/demo",
    );
  }

  it.each([".demo/RULES.md", ".heap/project-platforms.json"])(
    "refuses a skip-worktree target or receipt: %s",
    (skipped) => {
      mocks.spawn.mockReturnValue({
        status: 0,
        stdout: `S ${skipped}\0`,
        stderr: "",
      });
      expect(run).toThrow(/skip-worktree/i);
      expect(apply).not.toHaveBeenCalled();
      const args = mocks.spawn.mock.calls[0][1] as string[];
      expect(args).toContain(".demo/RULES.md");
      expect(args).toContain(".heap/project-platforms.json");
      expect(fs.readdirSync(project)).toEqual([".git"]);
    },
  );

  it("rechecks Git immediately before applying after snapshot verification", () => {
    mocks.spawn
      .mockReturnValueOnce({ status: 0, stdout: "", stderr: "" })
      .mockReturnValueOnce({
        status: 0,
        stdout: "S .demo/RULES.md\0",
        stderr: "",
      });
    expect(run).toThrow(/skip-worktree/i);
    expect(verify).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();
  });

  it("applies after both sparse and snapshot checks succeed", () => {
    mocks.spawn.mockReturnValue({ status: 0, stdout: "", stderr: "" });
    run();
    expect(mocks.spawn).toHaveBeenCalledTimes(2);
    expect(verify).toHaveBeenCalledOnce();
    expect(apply).toHaveBeenCalledOnce();
    expect(verify.mock.invocationCallOrder[0]).toBeLessThan(
      apply.mock.invocationCallOrder[0],
    );
  });
});
