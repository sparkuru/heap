import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stringify as stringifyYaml } from "yaml";

const prompt = vi.hoisted(() => vi.fn());
vi.mock("inquirer", () => ({ default: { prompt } }));
vi.mock("figlet", () => ({
  default: { textSync: vi.fn(() => "HEAP") },
}));
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execSync: vi.fn().mockImplementation((cmd: string) => {
    const py = process.platform === "win32" ? "python" : "python3";
    return cmd === `${py} --version` ? "Python 3.11.12" : "";
  }),
}));

import { init } from "../../src/commands/init.js";
import { runWorkflowCommand } from "../../src/commands/workflow.js";
import { chooseWorkflow } from "../../src/commands/init-prompts.js";
import { PATHS } from "../../src/constants/paths.js";
import { loadHashes } from "../../src/utils/template-hash.js";
import { replacePythonCommandLiterals } from "../../src/configurators/shared.js";
import { registerExtension } from "../../src/extensions/store.js";

function writeSource(
  root: string,
  name: string,
  options: {
    version?: string;
    content?: string;
    entryId?: string;
  } = {},
): string {
  const entryId = options.entryId ?? "review";
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, "workflows"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "manifest.yaml"),
    stringifyYaml({
      schema: 1,
      id: "heap-rust",
      version: options.version ?? "1.0.0",
      description: "Rust project guidance",
      entries: [
        {
          kind: "workflow",
          id: entryId,
          path: `workflows/${entryId}.md`,
        },
      ],
    }),
  );
  fs.writeFileSync(
    path.join(dir, `workflows/${entryId}.md`),
    options.content ?? "# heap-rust review\n",
  );
  return dir;
}

describe("personal extension workflows", () => {
  let root: string;
  let home: string;
  let sources: string;
  let project: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-wf-ext-"));
    home = path.join(root, "home");
    sources = path.join(root, "sources");
    project = path.join(root, "project");
    fs.mkdirSync(home);
    fs.mkdirSync(sources);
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
    ]) {
      vi.stubEnv(key, undefined);
    }
    vi.spyOn(process, "cwd").mockReturnValue(project);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    prompt.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("offers personal workflows grouped by source while keeping Native default", async () => {
    registerExtension(writeSource(sources, "rust"), false);
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    prompt.mockResolvedValueOnce({ choice: "ext:heap-rust/review" });

    expect(await chooseWorkflow({})).toMatchObject({
      workflow: "ext:heap-rust/review",
      workflowTemplate: {
        source: "extension",
        extensionVersion: "1.0.0",
      },
    });
    const menu = prompt.mock.calls[0][0][0] as {
      choices: {
        value?: string;
        name?: string;
        type?: string;
        line?: string;
      }[];
    };
    expect(menu.choices[0]).toMatchObject({ value: "native" });
    expect(menu.choices).toContainEqual({
      type: "separator",
      line: "Personal extension: heap-rust@1.0.0",
    });
    expect(menu.choices).toContainEqual({
      name: "ext:heap-rust/review — Rust project guidance",
      value: "ext:heap-rust/review",
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects a menu selection replaced while the prompt is open", async () => {
    registerExtension(writeSource(sources, "rust"), false);
    const v2 = writeSource(sources, "rust-v2", {
      version: "1.0.1",
      content: "# changed during menu\n",
    });
    prompt.mockImplementationOnce(async () => {
      registerExtension(v2, true);
      return { choice: "ext:heap-rust/review" };
    });
    await expect(chooseWorkflow({})).rejects.toThrow(
      /changed after it was listed/i,
    );
  });

  it("rejects an interactive workflow replaced during the Pack prompt before writes", async () => {
    registerExtension(writeSource(sources, "rust"), false);
    const v2 = writeSource(sources, "rust-v2", {
      version: "1.0.1",
      content: "# changed during pack\n",
    });
    const stdinDesc = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    const stdoutDesc = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
    Object.defineProperty(process.stdin, "isTTY", {
      configurable: true,
      value: true,
    });
    Object.defineProperty(process.stdout, "isTTY", {
      configurable: true,
      value: true,
    });
    prompt.mockImplementation(async (questions: { message?: string }[]) => {
      const question = questions[0];
      if (question?.message === "How should Heap guide each task (Workflow)?") {
        return { choice: "ext:heap-rust/review" };
      }
      if (question?.message?.startsWith("Optional pack")) {
        registerExtension(v2, true);
        return { source: "__skip__" };
      }
      if (question?.message === "Select AI tools to configure:") {
        return { tools: [] };
      }
      throw new Error(`Unexpected prompt: ${question?.message ?? "unknown"}`);
    });
    try {
      await expect(
        init({ coreOnly: true, user: "reviewer", emptySpec: true }),
      ).rejects.toThrow(/changed after preview/i);
      expect(
        fs.existsSync(path.join(project, PATHS.WORKFLOW_GUIDE_FILE)),
      ).toBe(false);
    } finally {
      if (stdinDesc) Object.defineProperty(process.stdin, "isTTY", stdinDesc);
      else Reflect.deleteProperty(process.stdin, "isTTY");
      if (stdoutDesc)
        Object.defineProperty(process.stdout, "isTTY", stdoutDesc);
      else Reflect.deleteProperty(process.stdout, "isTTY");
    }
  });

  it("rejects an explicit extension workflow replaced during the Pack prompt before writes", async () => {
    registerExtension(writeSource(sources, "rust"), false);
    const v2 = writeSource(sources, "rust-v2", {
      version: "1.0.1",
      content: "# changed explicit during pack\n",
    });
    const stdinDesc = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    const stdoutDesc = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
    Object.defineProperty(process.stdin, "isTTY", {
      configurable: true,
      value: true,
    });
    Object.defineProperty(process.stdout, "isTTY", {
      configurable: true,
      value: true,
    });
    prompt.mockImplementation(async (questions: { message?: string }[]) => {
      const question = questions[0];
      if (question?.message?.startsWith("Optional pack")) {
        registerExtension(v2, true);
        return { source: "__skip__" };
      }
      if (question?.message === "Select AI tools to configure:") {
        return { tools: [] };
      }
      throw new Error(`Unexpected prompt: ${question?.message ?? "unknown"}`);
    });
    try {
      await expect(
        init({
          coreOnly: true,
          user: "reviewer",
          emptySpec: true,
          workflow: "ext:heap-rust/review",
        }),
      ).rejects.toThrow(/changed after preview/i);
      expect(
        fs.existsSync(path.join(project, PATHS.WORKFLOW_GUIDE_FILE)),
      ).toBe(false);
    } finally {
      if (stdinDesc) Object.defineProperty(process.stdin, "isTTY", stdinDesc);
      else Reflect.deleteProperty(process.stdin, "isTTY");
      if (stdoutDesc)
        Object.defineProperty(process.stdout, "isTTY", stdoutDesc);
      else Reflect.deleteProperty(process.stdout, "isTTY");
    }
  });

  it("refuses linked or hard-linked active and new Shared workflow files", async () => {
    registerExtension(writeSource(sources, "rust"), false);
    await init({ yes: true });
    const workflow = path.join(project, PATHS.WORKFLOW_GUIDE_FILE);
    const sentinel = path.join(root, "sentinel-shared.txt");
    fs.writeFileSync(sentinel, "sentinel shared\n");
    fs.unlinkSync(workflow);
    fs.symlinkSync(sentinel, workflow);
    await expect(
      runWorkflowCommand({
        template: "ext:heap-rust/review",
        force: true,
      }),
    ).rejects.toThrow(/symlink/i);
    expect(fs.readFileSync(sentinel, "utf-8")).toBe("sentinel shared\n");

    fs.unlinkSync(workflow);
    fs.linkSync(sentinel, workflow);
    await expect(
      runWorkflowCommand({
        template: "ext:heap-rust/review",
        force: true,
      }),
    ).rejects.toThrow(/hard[- ]?link/i);
    expect(fs.readFileSync(sentinel, "utf-8")).toBe("sentinel shared\n");

    fs.unlinkSync(workflow);
    fs.copyFileSync(sentinel, workflow);
    const sentinelNew = path.join(root, "sentinel-new.txt");
    fs.writeFileSync(sentinelNew, "sentinel new\n");
    fs.symlinkSync(sentinelNew, `${workflow}.new`);
    await expect(
      runWorkflowCommand({
        template: "ext:heap-rust/review",
        createNew: true,
      }),
    ).rejects.toThrow(/symlink/i);
    expect(fs.readFileSync(sentinelNew, "utf-8")).toBe("sentinel new\n");
  });

  it("initializes Shared with an explicit extension workflow and removes the native hash", async () => {
    registerExtension(writeSource(sources, "rust"), false);
    await init({
      yes: true,
      workflow: "ext:heap-rust/review",
    } as Record<string, unknown>);

    const workflow = path.join(project, PATHS.WORKFLOW_GUIDE_FILE);
    expect(fs.readFileSync(workflow, "utf-8")).toBe(
      replacePythonCommandLiterals("# heap-rust review\n"),
    );
    expect(loadHashes(project)[PATHS.WORKFLOW_GUIDE_FILE]).toBeUndefined();
  });

  it("switches, saves, and writes create-new from a personal workflow with file protection", async () => {
    registerExtension(writeSource(sources, "rust"), false);
    await init({ yes: true });
    const workflow = path.join(project, PATHS.WORKFLOW_GUIDE_FILE);
    const initialHash = loadHashes(project)[PATHS.WORKFLOW_GUIDE_FILE];
    expect(initialHash).toBeTruthy();

    await runWorkflowCommand({ template: "ext:heap-rust/review" });
    expect(fs.readFileSync(workflow, "utf-8")).toBe(
      replacePythonCommandLiterals("# heap-rust review\n"),
    );
    expect(loadHashes(project)[PATHS.WORKFLOW_GUIDE_FILE]).toBeUndefined();

    fs.writeFileSync(workflow, "# local edits\n");
    await expect(
      runWorkflowCommand({ template: "ext:heap-rust/review" }),
    ).rejects.toThrow(/local edits/);
    expect(fs.readFileSync(workflow, "utf-8")).toBe("# local edits\n");

    await runWorkflowCommand({
      template: "ext:heap-rust/review",
      createNew: true,
    });
    expect(fs.readFileSync(`${workflow}.new`, "utf-8")).toBe(
      replacePythonCommandLiterals("# heap-rust review\n"),
    );
    expect(fs.readFileSync(workflow, "utf-8")).toBe("# local edits\n");
    expect(loadHashes(project)[PATHS.WORKFLOW_GUIDE_FILE]).toBeUndefined();

    await runWorkflowCommand({
      template: "ext:heap-rust/review",
      force: true,
    });
    expect(fs.readFileSync(workflow, "utf-8")).toBe(
      replacePythonCommandLiterals("# heap-rust review\n"),
    );

    fs.writeFileSync(workflow, "# project workflow stays\n");
    const beforeSave = fs.readFileSync(workflow, "utf-8");
    const beforeHashes = loadHashes(project);
    await runWorkflowCommand({
      template: "ext:heap-rust/review",
      saveAs: "saved-review",
    });
    const definition = path.join(project, ".heap/workflows/saved-review.md");
    expect(fs.readFileSync(definition, "utf-8")).toBe(
      replacePythonCommandLiterals("# heap-rust review\n"),
    );
    expect(fs.readFileSync(workflow, "utf-8")).toBe(beforeSave);
    expect(loadHashes(project)).toEqual(beforeHashes);
    await expect(
      runWorkflowCommand({
        template: "ext:heap-rust/review",
        saveAs: "saved-review",
      }),
    ).rejects.toThrow(/already exists/);
    await runWorkflowCommand({
      template: "ext:heap-rust/review",
      saveAs: "saved-review",
      force: true,
    });
  });

  it("rejects selection drift between preview and write and keeps the old workflow", async () => {
    registerExtension(writeSource(sources, "rust"), false);
    await init({ yes: true });
    const workflow = path.join(project, PATHS.WORKFLOW_GUIDE_FILE);
    const before = fs.readFileSync(workflow, "utf-8");
    const beforeHashes = loadHashes(project);
    const v2 = writeSource(sources, "rust-v2", {
      version: "1.0.1",
      content: "# changed content\n",
    });

    const pending = runWorkflowCommand({
      template: "ext:heap-rust/review",
      force: true,
    });
    registerExtension(v2, true);
    await expect(pending).rejects.toThrow(/changed after preview/i);
    expect(fs.readFileSync(workflow, "utf-8")).toBe(before);
    expect(loadHashes(project)).toEqual(beforeHashes);

    const v3 = writeSource(sources, "rust-v3", {
      version: "1.0.2",
      content: "# changed again\n",
    });
    const pendingSave = runWorkflowCommand({
      template: "ext:heap-rust/review",
      saveAs: "drifted",
      force: true,
    });
    registerExtension(v3, true);
    await expect(pendingSave).rejects.toThrow(/changed after preview/i);
    expect(
      fs.existsSync(path.join(project, ".heap/workflows/drifted.md")),
    ).toBe(false);
    expect(fs.readFileSync(workflow, "utf-8")).toBe(before);
    expect(loadHashes(project)).toEqual(beforeHashes);
  });

  it("rejects an extension reference with --marketplace before network access", async () => {
    registerExtension(writeSource(sources, "rust"), false);
    await init({ yes: true });
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await expect(
      runWorkflowCommand({
        template: "ext:heap-rust/review",
        marketplace: "gh:org/market",
      }),
    ).rejects.toThrow(/cannot be combined/i);
    expect(request).not.toHaveBeenCalled();
  });

  it("initializes Private outside the checkout and switches the external workflow", async () => {
    fs.writeFileSync(path.join(project, "source.txt"), "base\n");
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: project, stdio: "pipe" });
    git("init", "-q");
    git("add", "source.txt");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "base",
    );
    const snapshot = () => [
      fs.readFileSync(path.join(project, ".git/index")),
      execFileSync("git", ["status", "--porcelain", "-uall"], {
        cwd: project,
        encoding: "utf8",
      }),
      fs.readFileSync(path.join(project, "source.txt"), "utf8"),
    ];
    const before = snapshot();
    registerExtension(writeSource(sources, "rust"), false);

    await init({
      private: true,
      user: "alice",
      workflow: "ext:heap-rust/review",
      emptySpec: true,
    });
    expect(fs.existsSync(path.join(project, ".heap"))).toBe(false);
    expect(snapshot()).toEqual(before);

    const projects = path.join(home, ".heap/projects");
    const ids = fs.readdirSync(projects);
    expect(ids).toHaveLength(1);
    const targetId = ids.at(0) ?? "";
    expect(targetId).not.toBe("");
    const knowledge = path.join(projects, targetId, "knowledge");
    const workflow = path.join(knowledge, "workflow.md");
    expect(fs.readFileSync(workflow, "utf-8")).toBe(
      replacePythonCommandLiterals("# heap-rust review\n"),
    );

    registerExtension(
      writeSource(sources, "rust-v2", {
        version: "1.0.1",
        content: "# changed review\n",
      }),
      true,
    );
    await runWorkflowCommand({
      template: "ext:heap-rust/review",
      force: true,
    });
    expect(fs.readFileSync(workflow, "utf-8")).toBe(
      replacePythonCommandLiterals("# changed review\n"),
    );

    await runWorkflowCommand({
      template: "ext:heap-rust/review",
      createNew: true,
    });
    expect(fs.readFileSync(`${workflow}.new`, "utf-8")).toBe(
      replacePythonCommandLiterals("# changed review\n"),
    );

    await runWorkflowCommand({
      template: "ext:heap-rust/review",
      saveAs: "private-saved",
      force: true,
    });
    expect(
      fs.readFileSync(
        path.join(knowledge, "workflows/private-saved.md"),
        "utf-8",
      ),
    ).toBe(replacePythonCommandLiterals("# changed review\n"));

    const privateSentinel = path.join(root, "private-sentinel.txt");
    fs.writeFileSync(privateSentinel, "private sentinel\n");
    const newPath = `${workflow}.new`;
    fs.unlinkSync(newPath);
    fs.symlinkSync(privateSentinel, newPath);
    await expect(
      runWorkflowCommand({
        template: "ext:heap-rust/review",
        createNew: true,
      }),
    ).rejects.toThrow(/symlink/i);
    expect(fs.readFileSync(privateSentinel, "utf-8")).toBe(
      "private sentinel\n",
    );

    fs.unlinkSync(newPath);
    fs.linkSync(privateSentinel, newPath);
    await expect(
      runWorkflowCommand({
        template: "ext:heap-rust/review",
        createNew: true,
      }),
    ).rejects.toThrow(/hard[- ]?link/i);
    expect(fs.readFileSync(privateSentinel, "utf-8")).toBe(
      "private sentinel\n",
    );
    fs.unlinkSync(newPath);

    const activeBackup = path.join(root, "active-workflow-backup.md");
    fs.renameSync(workflow, activeBackup);
    fs.symlinkSync(privateSentinel, workflow);
    await expect(
      runWorkflowCommand({
        template: "ext:heap-rust/review",
        force: true,
      }),
    ).rejects.toThrow(/symlink/i);
    expect(fs.readFileSync(privateSentinel, "utf-8")).toBe(
      "private sentinel\n",
    );

    fs.unlinkSync(workflow);
    fs.linkSync(privateSentinel, workflow);
    await expect(
      runWorkflowCommand({
        template: "ext:heap-rust/review",
        force: true,
      }),
    ).rejects.toThrow(/hard[- ]?link/i);
    expect(fs.readFileSync(privateSentinel, "utf-8")).toBe(
      "private sentinel\n",
    );

    expect(fs.existsSync(path.join(project, ".heap"))).toBe(false);
    expect(snapshot()).toEqual(before);
  });
});
