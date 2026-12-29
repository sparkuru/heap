import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resolvePrivateAssets,
  resolvePrivateAssetsWithSummary,
} from "../../src/commands/private-assets.js";

const prompt = vi.hoisted(() => vi.fn());
vi.mock("inquirer", () => ({ default: { prompt } }));

const request = vi.fn<typeof fetch>();
const entry = { id: "web", type: "spec", name: "Web", path: "specs/web" };
const workflow = {
  id: "review",
  type: "workflow",
  name: "Review",
  path: "flows/review.md",
};
const registry = "gh:example/private";
let tmp: string;

function index(...templates: (typeof entry)[]): Response {
  return Response.json({ templates });
}

// Exercise the actual checkout, installer and cleanup without network access.
function fixture(unsafe?: string, prepare?: (repo: string) => void): void {
  const repo = path.join(tmp, "registry");
  const dir = path.join(repo, entry.path, "backend");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.md"), "规范\n");
  if (unsafe === "link") fs.symlinkSync("index.md", path.join(dir, "other.md"));
  if (unsafe === "script")
    fs.writeFileSync(path.join(dir, "setup.js"), "throw Error()");
  if (unsafe === "encoding")
    fs.writeFileSync(path.join(dir, "bad.md"), Buffer.from([255]));
  function git(...args: string[]): void {
    execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  }
  prepare?.(repo);
  git("init", "-b", "main");
  git("add", ".");
  git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-m",
    "fixture",
  );
  vi.stubEnv("GIT_CONFIG_COUNT", "3");
  for (const [i, name] of [
    "https://github.com/example/private.git",
    "https://github.com/mindfold-ai/marketplace.git",
    "https://fixture.invalid/example/market.git",
  ].entries()) {
    vi.stubEnv(`GIT_CONFIG_KEY_${i}`, `url.${repo}.insteadOf`);
    vi.stubEnv(`GIT_CONFIG_VALUE_${i}`, name);
  }
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assets-test-"));
  vi.stubEnv("TMPDIR", tmp);
  vi.stubEnv("HOME", tmp);
  vi.stubEnv("GIT_ALLOW_PROTOCOL", "file");
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("external private assets", () => {
  it("keeps defaults, native and empty offline", async () => {
    expect(await resolvePrivateAssets({}, false)).toEqual({});
    expect(
      await resolvePrivateAssets(
        { workflow: "native", emptySpec: true },
        false,
      ),
    ).toEqual({ spec: {} });
    expect(prompt).not.toHaveBeenCalled();
    prompt
      .mockResolvedValueOnce({ choice: "native" })
      .mockResolvedValueOnce({ choice: "empty" });
    expect(await resolvePrivateAssets({}, true)).toEqual({ spec: {} });
    expect(request).not.toHaveBeenCalled();
  });
  it.each([
    { overwrite: true },
    { append: true },
    { emptySpec: true, registry },
    { emptySpec: true, template: "web" },
    { workflowSource: registry },
    { workflowSource: registry, workflow: "native" },
    { workflow: " " },
    { registry: "gh:org/repo/../other" },
    { registry: "gh:org/repo#--help" },
  ])("rejects unsupported options %j", async (options) => {
    await expect(resolvePrivateAssets(options, false)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
  it("stops on cancellation before fetching", async () => {
    prompt.mockRejectedValueOnce(new Error("cancel"));
    await expect(resolvePrivateAssets({}, true)).rejects.toThrow("cancel");
    expect(request).not.toHaveBeenCalled();
  });
  it("resolves explicit registry Spec and custom Workflow", async () => {
    fixture();
    request
      .mockResolvedValueOnce(index(workflow))
      .mockResolvedValueOnce(new Response("# Review"))
      .mockResolvedValueOnce(index(entry));
    expect(
      await resolvePrivateAssets(
        {
          registry,
          template: "web",
          append: true,
          workflow: "review",
          workflowSource: registry,
        },
        false,
      ),
    ).toEqual({ spec: { "backend/index.md": "规范\n" }, workflow: "# Review" });
    expect(prompt).not.toHaveBeenCalled();
    expect(fs.readdirSync(tmp)).toEqual(["registry"]);
  });
  it("browses custom Spec and custom Workflow only after selection", async () => {
    fixture();
    for (const answer of [
      { choice: "custom" },
      { source: registry },
      { choice: "review" },
      { choice: "custom" },
      { source: registry },
      { choice: "web" },
    ])
      prompt.mockResolvedValueOnce(answer);
    request
      .mockResolvedValueOnce(index(workflow))
      .mockResolvedValueOnce(index(workflow))
      .mockResolvedValueOnce(new Response("Review"))
      .mockResolvedValueOnce(index(entry, workflow));
    expect(await resolvePrivateAssets({}, true)).toEqual({
      spec: { "backend/index.md": "规范\n" },
      workflow: "Review",
    });
    expect(prompt.mock.invocationCallOrder[1]).toBeLessThan(
      request.mock.invocationCallOrder[0],
    );
    expect(prompt.mock.invocationCallOrder[0]).toBeLessThan(
      prompt.mock.invocationCallOrder[3],
    );
  });
  it("uses direct registry only for missing index without an explicit template", async () => {
    fixture();
    request
      .mockResolvedValueOnce(index(entry))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(resolvePrivateAssets({ registry }, false)).rejects.toThrow(
      "--template",
    );
    await expect(
      resolvePrivateAssets({ registry, template: "web" }, false),
    ).rejects.toThrow("index.json");
    expect(
      await resolvePrivateAssets({ registry: registry + "/specs/web" }, false),
    ).toEqual({ spec: { "backend/index.md": "规范\n" } });
  });
  it.each(["script", "link", "encoding"])(
    "rejects %s and cleans up",
    async (unsafe) => {
      fixture(unsafe);
      request.mockResolvedValueOnce(index(entry));
      await expect(
        resolvePrivateAssets({ registry, template: "web" }, false),
      ).rejects.toThrow();
      expect(fs.readdirSync(tmp)).toEqual(["registry"]);
    },
  );
  it("refuses index traversal, missing IDs and network errors", async () => {
    request
      .mockResolvedValueOnce(index({ ...entry, path: "../escape" }))
      .mockResolvedValueOnce(index(workflow))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(
      resolvePrivateAssets({ registry, template: "web" }, false),
    ).rejects.toThrow("Unsafe");
    await expect(
      resolvePrivateAssets({ registry, template: "web" }, false),
    ).rejects.toThrow("web");
    await expect(resolvePrivateAssets({ registry }, false)).rejects.toThrow(
      "503",
    );
  });
});

it("resolves bundled workflow offline without validating internal bundled path", async () => {
  const result = await resolvePrivateAssets({ workflow: "tdd" }, false);
  expect(result.workflow).toContain("# Development Workflow");
  expect(request).not.toHaveBeenCalled();
});

it("rejects escaping workflow files", async () => {
  request.mockResolvedValueOnce(index({ ...workflow, path: "../review.md" }));
  await expect(
    resolvePrivateAssets({ workflow: "review", workflowSource: "gh:example/private" }, false),
  ).rejects.toThrow("marketplace root");
  expect(request).toHaveBeenCalledTimes(1);
});

function workspaceProject(): string {
  const project = path.join(tmp, "project");
  for (const [dir, name] of [
    ["packages/web", "@scope/web"],
    ["packages/api", "api"],
  ]) {
    fs.mkdirSync(path.join(project, dir), { recursive: true });
    fs.writeFileSync(
      path.join(project, dir, "package.json"),
      JSON.stringify({ name, dependencies: { react: "18" } }),
    );
  }
  fs.writeFileSync(
    path.join(project, "pnpm-workspace.yaml"),
    "packages:\n  - packages/*\n",
  );
  return project;
}

describe("private monorepo assets", () => {
  it("requires a detected layout for explicit monorepo mode", async () => {
    const project = path.join(tmp, "empty");
    fs.mkdirSync(project);
    await expect(
      resolvePrivateAssets(
        { workflow: "native", monorepo: true },
        false,
        { cwd: project },
      ),
    ).rejects.toThrow("--monorepo requires a multi-package layout");
  });

  it("skips package detection with --no-monorepo", async () => {
    const project = workspaceProject();
    expect(
      await resolvePrivateAssets(
        { workflow: "native", emptySpec: true, monorepo: false },
        false,
        { cwd: project },
      ),
    ).toEqual({ spec: {} });
  });

  it("keeps non-interactive Private single-repo unless --monorepo is explicit", async () => {
    const project = workspaceProject();
    expect(
      await resolvePrivateAssets(
        { workflow: "native" },
        false,
        { cwd: project },
      ),
    ).toEqual({});
    expect(
      await resolvePrivateAssets(
        { workflow: "native", yes: true },
        false,
        { cwd: project },
      ),
    ).toEqual({});
  });

  it("writes a complete built-in package spec map and safe package metadata", async () => {
    const project = workspaceProject();
    const { assets, summary } = await resolvePrivateAssetsWithSummary(
      { workflow: "native", monorepo: true },
      false,
      { cwd: project },
    );
    expect(assets.packages?.map((pkg) => pkg.name).sort()).toEqual([
      "api",
      "web",
    ]);
    expect(
      assets.packages?.every(
        (pkg) =>
          pkg.isSubmodule === false &&
          pkg.isGitRepo === false &&
          pkg.path === `packages/${pkg.name}`,
      ),
    ).toBe(true);
    expect(assets.defaultPackage).toBe(assets.packages?.[0].name);
    expect(Object.keys(assets.spec ?? {})).toContain("guides/index.md");
    expect(Object.keys(assets.spec ?? {})).toContain("web/frontend/index.md");
    expect(Object.keys(assets.spec ?? {})).toContain("api/frontend/index.md");
    expect(Object.keys(assets.spec ?? {})).not.toContain("frontend/index.md");
    expect(summary).toEqual({
      spec: "built-in package guidelines",
      workflow: "Native",
    });
    expect(Object.keys(assets)).not.toContain("summary");
  });

  it("supports unified custom templates for every package", async () => {
    fixture();
    const project = workspaceProject();
    request.mockResolvedValueOnce(index(entry));
    const { assets, summary } = await resolvePrivateAssetsWithSummary(
      { workflow: "native", registry, template: "web", monorepo: true },
      false,
      { cwd: project },
    );
    expect(assets.spec?.["guides/index.md"]).toBeTruthy();
    expect(assets.spec?.["web/backend/index.md"]).toBe("规范\n");
    expect(assets.spec?.["api/backend/index.md"]).toBe("规范\n");
    expect(assets.spec?.["backend/index.md"]).toBeUndefined();
    expect(summary.spec).toBe("downloaded package guidelines");
    expect(summary.workflow).toBe("Native");
  });

  it("reports accurate workflow labels without changing plan fields", async () => {
    const tdd = await resolvePrivateAssetsWithSummary(
      { workflow: "tdd", emptySpec: true },
      false,
    );
    expect(tdd.summary.workflow).toBe("TDD");
    expect(Object.keys(tdd.assets).sort()).toEqual(["spec", "workflow"]);
    const channel = await resolvePrivateAssetsWithSummary(
      { workflow: "channel-driven-subagent-dispatch", emptySpec: true },
      false,
    );
    expect(channel.summary.workflow).toBe("Channel");
    const native = await resolvePrivateAssetsWithSummary(
      { workflow: "native", emptySpec: true },
      false,
    );
    expect(native.summary.workflow).toBe("Native");
    expect(Object.keys(native.assets)).toEqual(["spec"]);
    fixture(undefined, (repo) => {
      fs.mkdirSync(path.join(repo, "flows"), { recursive: true });
      fs.writeFileSync(
        path.join(repo, "index.json"),
        JSON.stringify({ templates: [workflow] }),
      );
      fs.writeFileSync(path.join(repo, workflow.path), "# Review\n");
    });
    const custom = await resolvePrivateAssetsWithSummary(
      {
        workflow: "review",
        workflowSource: "https://fixture.invalid/example/market",
        emptySpec: true,
      },
      false,
    );
    expect(custom.summary.workflow).toContain("custom");
    expect(custom.summary.workflow).toContain(
      "https://fixture.invalid/example/market",
    );
    expect(custom.summary.workflow).toContain("review");
  });

  it("prompts for monorepo mode and supports per-package builtin and empty specs", async () => {
    const project = workspaceProject();
    prompt.mockImplementation((questions: { message?: string }[]) => {
      const question = questions[0];
      if (question.message === "Enable monorepo mode?")
        return Promise.resolve({ useMonorepo: true });
      if (question.message?.startsWith("Spec setup for web"))
        return Promise.resolve({ choice: "builtin" });
      if (question.message?.startsWith("Spec setup for api"))
        return Promise.resolve({ choice: "empty" });
      return Promise.resolve({ choice: "packages" });
    });
    const { assets, summary } = await resolvePrivateAssetsWithSummary(
      { workflow: "native" },
      true,
      { cwd: project },
    );
    expect(assets.packages?.map((pkg) => pkg.name).sort()).toEqual([
      "api",
      "web",
    ]);
    expect(Object.keys(assets.spec ?? {})).toContain("guides/index.md");
    expect(Object.keys(assets.spec ?? {})).toContain("web/frontend/index.md");
    expect(
      Object.keys(assets.spec ?? {}).some((file) => file.startsWith("api/")),
    ).toBe(false);
    expect(summary.spec).toBe("per-package guidelines");
  });

  it("supports per-package custom specs alongside empty packages", async () => {
    fixture();
    const project = workspaceProject();
    request.mockResolvedValueOnce(index(entry));
    prompt.mockImplementation((questions: { message?: string }[]) => {
      const question = questions[0];
      if (question.message === "Enable monorepo mode?")
        return Promise.resolve({ useMonorepo: true });
      if (question.message?.startsWith("Spec setup for web"))
        return Promise.resolve({ choice: "custom" });
      if (question.message?.startsWith("Spec setup for api"))
        return Promise.resolve({ choice: "empty" });
      if (question.message?.startsWith("Registry source"))
        return Promise.resolve({ source: registry });
      if (question.message?.startsWith("Which guidelines"))
        return Promise.resolve({ choice: "web" });
      return Promise.resolve({ choice: "packages" });
    });
    const assets = await resolvePrivateAssets(
      { workflow: "native" },
      true,
      { cwd: project },
    );
    expect(assets.spec?.["web/backend/index.md"]).toBe("规范\n");
    expect(assets.spec?.["guides/index.md"]).toBeTruthy();
    expect(
      Object.keys(assets.spec ?? {}).some((file) => file.startsWith("api/")),
    ).toBe(false);
  });

  it("can decline monorepo mode and stay single-repo", async () => {
    const project = workspaceProject();
    prompt
      .mockResolvedValueOnce({ choice: "native" })
      .mockResolvedValueOnce({ useMonorepo: false })
      .mockResolvedValueOnce({ choice: "builtin" });
    const assets = await resolvePrivateAssets({}, true, { cwd: project });
    expect(assets).toEqual({});
    expect(assets.packages).toBeUndefined();
  });
});

describe("self-hosted Git workflows", () => {
  const source = "https://fixture.invalid/example/market";
  function resolve(subdir = ""): ReturnType<typeof resolvePrivateAssets> {
    return resolvePrivateAssets(
      { workflow: "review", workflowSource: source + subdir },
      false,
    );
  }

  it.each(["", "/catalog"])(
    "reads regular Markdown from the registry root or subdirectory %s",
    async (subdir) => {
      fixture(undefined, (repo) => {
        const root = path.join(repo, subdir);
        fs.mkdirSync(path.join(root, "flows"), { recursive: true });
        fs.writeFileSync(
          path.join(root, "index.json"),
          JSON.stringify({ templates: [workflow] }),
        );
        fs.writeFileSync(path.join(root, workflow.path), "# 审查\n");
      });
      expect(await resolve(subdir)).toEqual({ workflow: "# 审查\n" });
      expect(request).not.toHaveBeenCalled();
      expect(fs.readdirSync(tmp)).toEqual(["registry"]);
    },
  );

  it.each(["file", "parent", "registry", "directory"])(
    "refuses unsafe %s entries",
    async (kind) => {
      fixture(undefined, (repo) => {
        const root = path.join(repo, "catalog");
        fs.mkdirSync(path.join(root, "real"), { recursive: true });
        fs.writeFileSync(
          path.join(root, "index.json"),
          JSON.stringify({ templates: [workflow] }),
        );
        fs.writeFileSync(path.join(root, "real", "review.md"), "linked");
        if (kind === "registry")
          fs.symlinkSync("catalog", path.join(repo, "alias"), "dir");
        const flows = path.join(root, "flows");
        if (kind === "parent") fs.symlinkSync("real", flows, "dir");
        else {
          fs.mkdirSync(flows);
          const target = path.join(root, workflow.path);
          if (kind === "directory") {
            fs.mkdirSync(target);
            fs.writeFileSync(path.join(target, "file"), "x");
          } else fs.symlinkSync("../real/review.md", target);
        }
      });
      await expect(
        resolve(kind === "registry" ? "/alias" : "/catalog"),
      ).rejects.toThrow(kind === "directory" ? "regular Markdown" : "symlink");
      expect(fs.readdirSync(tmp)).toEqual(["registry"]);
    },
  );

  it("rejects escaping registry subdirectories", async () => {
    await expect(resolve("/../outside")).rejects.toThrow("Unsafe");
  });
});

describe("registry Git isolation", () => {
  function snapshot(root: string): Map<string, unknown> {
    const tree = new Map<string, unknown>();
    for (const name of fs.readdirSync(root, {
      recursive: true,
      encoding: "utf8",
    })) {
      const file = path.join(root, name);
      const stat = fs.lstatSync(file);
      tree.set(name, {
        mode: stat.mode,
        mtime: stat.mtimeMs,
        content: stat.isFile() ? fs.readFileSync(file) : undefined,
      });
    }
    return tree;
  }

  it.each(["GIT_DIR", "GIT_INDEX_FILE", "combined"])(
    "keeps the caller repository intact with %s",
    async (context) => {
      fixture(undefined, (repo) => {
        fs.writeFileSync(
          path.join(repo, "index.json"),
          JSON.stringify({ templates: [entry, workflow] }),
        );
        fs.mkdirSync(path.join(repo, "flows"));
        fs.writeFileSync(path.join(repo, workflow.path), "# Review\n");
      });
      const project = path.join(tmp, "project");
      fs.mkdirSync(project);
      function git(...args: string[]): void {
        execFileSync("git", args, { cwd: project, stdio: "pipe" });
      }
      git("init", "-b", "main");
      git("config", "core.autocrlf", "true");
      fs.writeFileSync(path.join(project, "notes.md"), "staged");
      git("add", "notes.md");
      fs.writeFileSync(path.join(project, "notes.md"), "unstaged");
      const metadata = path.join(project, ".git");
      const overrides = {
        GIT_DIR: metadata,
        GIT_INDEX_FILE: path.join(metadata, "index"),
        GIT_WORK_TREE: project,
        GIT_COMMON_DIR: metadata,
        GIT_OBJECT_DIRECTORY: path.join(metadata, "objects"),
        GIT_CONFIG: path.join(metadata, "config"),
      };
      for (const [name, value] of Object.entries(overrides)) {
        if (context === "combined" || name === context) vi.stubEnv(name, value);
      }
      const before = snapshot(project);
      const source = "https://fixture.invalid/example/market";
      try {
        expect(
          await resolvePrivateAssets(
            {
              registry: source,
              template: "web",
              workflowSource: source,
              workflow: "review",
            },
            false,
          ),
        ).toEqual({
          spec: { "backend/index.md": "规范\n" },
          workflow: "# Review\n",
        });
      } finally {
        expect(snapshot(project)).toEqual(before);
      }
      expect(request).not.toHaveBeenCalled();
      expect(fs.readdirSync(tmp).sort()).toEqual(["project", "registry"]);
    },
  );
});
