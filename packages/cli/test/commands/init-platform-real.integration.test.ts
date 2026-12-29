import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stringify as stringifyYaml } from "yaml";

const prompt = vi.hoisted(() => vi.fn());
vi.mock("inquirer", () => ({ default: { prompt } }));
vi.mock("figlet", () => ({ default: { textSync: () => "HEAP" } }));
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execSync: vi.fn().mockImplementation((cmd: string) => {
    const python = process.platform === "win32" ? "python" : "python3";
    return cmd === `${python} --version` ? "Python 3.11.12" : "";
  }),
}));

import { init } from "../../src/commands/init.js";
import { applyExtensionPlatform } from "../../src/commands/extension-apply-platform.js";
import * as frontendTools from "../../src/commands/frontend-tools.js";
import { registerExtension } from "../../src/extensions/registry.js";
import { listConfiguredProjectPlatforms } from "../../src/platforms/project.js";
import {
  applyInitPlatforms,
  prepareInitPlatforms,
} from "../../src/commands/init-platforms.js";

describe("init with registered project platforms", () => {
  let root: string;
  let project: string;

  function git(...args: string[]): string {
    const result = spawnSync("git", args, { cwd: project, encoding: "utf8" });
    if (result.error || result.status !== 0) {
      throw result.error ?? new Error(result.stderr);
    }
    return result.stdout;
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-real-init-platform-"));
    const home = path.join(root, "home");
    const source = path.join(root, "source");
    project = path.join(root, "project");
    fs.mkdirSync(home);
    fs.mkdirSync(source);
    fs.mkdirSync(project);
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.stubEnv("GIT_CONFIG_GLOBAL", os.devNull);
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
    for (const key of [
      "GIT_DIR",
      "GIT_WORK_TREE",
      "GIT_INDEX_FILE",
      "GIT_COMMON_DIR",
      "GIT_OBJECT_DIRECTORY",
      "GIT_CONFIG_COUNT",
    ])
      vi.stubEnv(key, undefined);
    git("init", "-q");
    fs.writeFileSync(
      path.join(project, "prd.md"),
      "# Verify project platform initialization\n",
    );
    fs.writeFileSync(
      path.join(source, "manifest.yaml"),
      stringifyYaml({
        schema: 1,
        id: "tools",
        version: "1.0.0",
        description: "Project platforms",
        entries: [
          { kind: "platform", id: "demo", path: "demo.json" },
          { kind: "platform", id: "other", path: "other.json" },
        ],
      }),
    );
    for (const [name, configDir] of [
      ["demo", ".demo"],
      ["other", ".other"],
    ]) {
      fs.writeFileSync(
        path.join(source, `${name}.json`),
        JSON.stringify({
          schema: 1,
          displayName: name,
          configDir,
          instructions: "RULES.md",
        }),
      );
    }
    registerExtension(source, false);
    vi.spyOn(process, "cwd").mockReturnValue(project);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        throw new Error("Unexpected network call");
      }),
    );
    prompt.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("preserves user instructions and remains idempotent on explicit re-entry", async () => {
    const file = path.join(project, ".demo/RULES.md");
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, "# User instructions\n");
    await init({ yes: true, platform: "ext:tools/demo", emptySpec: true });
    const first = fs.readFileSync(file, "utf8");
    expect(first.startsWith("# User instructions\n")).toBe(true);
    expect(first.match(/HEAP:PLATFORM:START/g)).toHaveLength(1);
    expect(fs.existsSync(path.join(project, ".claude"))).toBe(false);

    await init({ yes: true, platform: "ext:tools/demo" });
    expect(fs.readFileSync(file, "utf8")).toBe(first);
    expect(
      listConfiguredProjectPlatforms(project).map((platform) => platform.id),
    ).toEqual(["ext:tools/demo"]);
  });

  it("applies both interactive selections with one project receipt", async () => {
    prompt.mockResolvedValue({ tools: ["ext:tools/demo", "ext:tools/other"] });
    await init({ user: "alice", emptySpec: true });

    expect(
      listConfiguredProjectPlatforms(project).map((platform) => platform.id),
    ).toEqual(["ext:tools/demo", "ext:tools/other"]);
    expect(
      fs.readFileSync(path.join(project, ".demo/RULES.md"), "utf8"),
    ).toContain("HEAP:PLATFORM:START");
    expect(
      fs.readFileSync(path.join(project, ".other/RULES.md"), "utf8"),
    ).toContain("HEAP:PLATFORM:START");
    expect(fs.existsSync(path.join(project, ".claude"))).toBe(false);
  });

  it("rolls back both real platform plans when a later application fails", () => {
    const plans = prepareInitPlatforms(project, [
      { reference: "ext:tools/demo" },
      { reference: "ext:tools/other" },
    ]);
    plans.push({
      reference: "ext:tools/failing",
      path: ".failing/RULES.md",
      verify: () => undefined,
      apply: () => {
        throw new Error("later application failed");
      },
      rollback: () => {
        throw new Error("unapplied plan was rolled back");
      },
    });

    expect(() => applyInitPlatforms(project, plans)).toThrow(
      "later application failed",
    );
    expect(fs.existsSync(path.join(project, ".demo/RULES.md"))).toBe(false);
    expect(fs.existsSync(path.join(project, ".other/RULES.md"))).toBe(false);
    expect(
      fs.existsSync(path.join(project, ".heap/project-platforms.json")),
    ).toBe(false);
  });

  it("preserves a concurrent edit if real platform rollback is unsafe", () => {
    const plans = prepareInitPlatforms(project, [
      { reference: "ext:tools/demo" },
      { reference: "ext:tools/other" },
    ]);
    const changed = path.join(project, ".other/RULES.md");
    plans.push({
      reference: "ext:tools/failing",
      path: ".failing/RULES.md",
      verify: () => undefined,
      apply: () => {
        fs.writeFileSync(changed, "concurrent user edit\n");
        throw new Error("later application failed");
      },
      rollback: () => {
        throw new Error("unapplied plan was rolled back");
      },
    });

    expect(() => applyInitPlatforms(project, plans)).toThrow(
      /later application failed.*rollback incomplete/i,
    );
    expect(fs.readFileSync(changed, "utf8")).toBe("concurrent user edit\n");
    expect(
      fs.existsSync(path.join(project, ".heap/project-platforms.json")),
    ).toBe(true);
  });

  it("offers only unconfigured project platforms when adding to an existing project", async () => {
    await init({ yes: true, platform: "ext:tools/demo", emptySpec: true });
    prompt.mockImplementation((questions: { name: string }[]) => {
      if (questions[0]?.name === "action")
        return Promise.resolve({ action: "add-platform" });
      if (questions[0]?.name === "tools")
        return Promise.resolve({ tools: ["ext:tools/other"] });
      throw new Error("Unexpected prompt");
    });
    await init({});

    const question = (
      prompt.mock.calls[1][0] as { choices: { value: string }[] }[]
    )[0];
    expect(question.choices.map((choice) => choice.value)).not.toContain(
      "ext:tools/demo",
    );
    expect(question.choices.map((choice) => choice.value)).toContain(
      "ext:tools/other",
    );
    expect(
      listConfiguredProjectPlatforms(project).map((platform) => platform.id),
    ).toEqual(["ext:tools/demo", "ext:tools/other"]);
  });

  it("leaves platform instructions and receipt absent when AGENTS.md is a directory", async () => {
    fs.mkdirSync(path.join(project, "AGENTS.md"));
    await expect(
      init({ yes: true, platform: "ext:tools/demo", emptySpec: true }),
    ).rejects.toThrow(/cannot safely initialize AGENTS\.md/i);
    expect(fs.existsSync(path.join(project, ".demo/RULES.md"))).toBe(false);
    expect(
      fs.existsSync(path.join(project, ".heap/project-platforms.json")),
    ).toBe(false);
    expect(fs.statSync(path.join(project, "AGENTS.md")).isDirectory()).toBe(
      true,
    );
  });

  it("leaves an existing project platform unapplied if a later reinit write fails", async () => {
    await init({ yes: true, coreOnly: true, emptySpec: true });
    const save = vi.fn(() => {
      throw new Error("frontend write failed");
    });
    vi.spyOn(frontendTools, "prepareFrontendGuide").mockReturnValueOnce(save);

    await expect(
      init({
        yes: true,
        platform: "ext:tools/demo",
        frontendTools: "impeccable",
      }),
    ).rejects.toThrow("frontend write failed");
    expect(save).toHaveBeenCalledOnce();
    expect(fs.existsSync(path.join(project, ".demo/RULES.md"))).toBe(false);
    expect(
      fs.existsSync(path.join(project, ".heap/project-platforms.json")),
    ).toBe(false);
  });

  it("rejects Private without changing the Git worktree or index", async () => {
    const status = git("status", "--porcelain=v1");
    const index = fs.existsSync(path.join(project, ".git/index"))
      ? fs.readFileSync(path.join(project, ".git/index"))
      : null;
    await expect(
      init({ yes: true, private: true, platform: "ext:tools/demo" }),
    ).rejects.toThrow(/Private mode/i);
    expect(git("status", "--porcelain=v1")).toBe(status);
    expect(
      fs.existsSync(path.join(project, ".git/index"))
        ? fs.readFileSync(path.join(project, ".git/index"))
        : null,
    ).toEqual(index);
    expect(fs.readFileSync(path.join(project, "prd.md"), "utf8")).toBe(
      "# Verify project platform initialization\n",
    );
  });

  it("rejects an existing legacy Private project even without an explicit Private flag", async () => {
    const heap = path.join(project, ".heap");
    fs.mkdirSync(heap);
    fs.writeFileSync(path.join(heap, ".private"), "legacy private\n");
    const status = git("status", "--porcelain=v1");

    await expect(
      init({ yes: true, platform: "ext:tools/demo" }),
    ).rejects.toThrow(/Private mode/i);
    expect(git("status", "--porcelain=v1")).toBe(status);
    expect(fs.readFileSync(path.join(heap, ".private"), "utf8")).toBe(
      "legacy private\n",
    );
    expect(fs.existsSync(path.join(project, ".demo"))).toBe(false);
  });

  it("rejects a skip-worktree platform target before any initialization writes", async () => {
    const target = path.join(project, ".demo/RULES.md");
    fs.mkdirSync(path.dirname(target));
    fs.writeFileSync(target, "# Tracked instructions\n");
    git("add", "-f", ".demo/RULES.md");
    git("update-index", "--skip-worktree", ".demo/RULES.md");
    fs.unlinkSync(target);
    expect(git("ls-files", "-t", "--", ".demo/RULES.md")).toBe(
      "S .demo/RULES.md\n",
    );
    const index = fs.readFileSync(path.join(project, ".git/index"));

    await expect(
      init({ yes: true, platform: "ext:tools/demo", emptySpec: true }),
    ).rejects.toThrow(/skip-worktree.*\.demo\/RULES\.md/i);
    expect(fs.existsSync(target)).toBe(false);
    expect(fs.existsSync(path.join(project, ".heap"))).toBe(false);
    expect(fs.readFileSync(path.join(project, ".git/index"))).toEqual(index);
  });

  it.each([".demo/RULES.md", ".heap/project-platforms.json"])(
    "rejects extension apply when a platform path is skip-worktree: %s",
    async (relative) => {
      await init({ yes: true, coreOnly: true, emptySpec: true });
      const file = path.join(project, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        relative.endsWith(".json")
          ? '{"schema":1,"platforms":[]}\n'
          : "# Tracked\n",
      );
      git("add", "-f", relative);
      git("update-index", "--skip-worktree", relative);
      fs.unlinkSync(file);
      expect(git("ls-files", "-t", "--", relative)).toBe(`S ${relative}\n`);
      const index = fs.readFileSync(path.join(project, ".git/index"));

      expect(() =>
        applyExtensionPlatform(
          {
            cwd: project,
            status: "shared",
            businessRoot: project,
            knowledgeRoot: path.join(project, ".heap"),
            configPath: path.join(project, ".heap/config.yaml"),
          },
          "ext:tools/demo",
        ),
      ).toThrow(/skip-worktree/i);
      expect(fs.existsSync(path.join(project, ".demo/RULES.md"))).toBe(false);
      expect(
        fs.existsSync(path.join(project, ".heap/project-platforms.json")),
      ).toBe(false);
      expect(fs.readFileSync(path.join(project, ".git/index"))).toEqual(index);
    },
  );
});
