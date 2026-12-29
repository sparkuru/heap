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
import {
  assertPrivateAssetsFresh,
  resolvePrivateAssets,
  resolvePrivateAssetsWithSummary,
} from "../../src/commands/private-assets.js";
import { registerExtension, unregisterExtension } from "../../src/extensions/registry.js";
import { PATHS } from "../../src/constants/paths.js";
import { loadHashes } from "../../src/utils/template-hash.js";

function writeSpecExtension(
  root: string,
  id: string,
  options: {
    dirName?: string;
    version?: string;
    entryId?: string;
    files?: Record<string, string>;
  } = {},
): string {
  const entryId = options.entryId ?? "backend";
  const files = options.files ?? {
    "backend/index.md": "# rust backend\n",
    "backend/api.md": "# rust api\n",
  };
  const dir = path.join(root, options.dirName ?? `${id}-${options.version ?? "1.0.0"}`);
  fs.mkdirSync(path.join(dir, "specs"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "manifest.yaml"),
    stringifyYaml({
      schema: 1,
      id,
      version: options.version ?? "1.0.0",
      description: "Rust project guidance",
      entries: [{ kind: "spec", id: entryId, path: "specs/spec.yaml" }],
    }),
  );
  fs.writeFileSync(
    path.join(dir, "specs/spec.yaml"),
    stringifyYaml({ schema: 1, files: Object.keys(files) }),
  );
  for (const [name, body] of Object.entries(files)) {
    const target = path.join(dir, "specs", ...name.split("/"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  }
  return dir;
}

function setupWorkspace(project: string): void {
  fs.writeFileSync(
    path.join(project, "pnpm-workspace.yaml"),
    "packages:\n  - 'packages/*'\n",
  );
  for (const [rel, name, files] of [
    ["packages/web", "@app/web", { "vite.config.ts": "" }],
    ["packages/api", "@app/api", { "go.mod": "" }],
  ] as const) {
    const dir = path.join(project, rel);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name }),
    );
    for (const [file, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, file), content);
    }
  }
}

async function withInteractiveTTY<T>(run: () => Promise<T>): Promise<T> {
  const stdin = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  const stdout = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
  Object.defineProperty(process.stdin, "isTTY", {
    configurable: true,
    value: true,
  });
  Object.defineProperty(process.stdout, "isTTY", {
    configurable: true,
    value: true,
  });
  try {
    return await run();
  } finally {
    if (stdin) Object.defineProperty(process.stdin, "isTTY", stdin);
    else Reflect.deleteProperty(process.stdin, "isTTY");
    if (stdout) Object.defineProperty(process.stdout, "isTTY", stdout);
    else Reflect.deleteProperty(process.stdout, "isTTY");
  }
}

describe("init extension specs", () => {
  let root: string;
  let home: string;
  let sources: string;
  let project: string;
  const request = vi.fn<typeof fetch>();

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-spec-ext-"));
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
    vi.stubGlobal("fetch", request);
    vi.spyOn(process, "cwd").mockReturnValue(project);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    prompt.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("applies an explicit personal spec template offline and keeps applied files after unregister", async () => {
    registerExtension(writeSpecExtension(sources, "heap-rust"), false);
    await init({
      yes: true,
      coreOnly: true,
      template: "ext:heap-rust/backend",
    });

    expect(
      fs.readFileSync(
        path.join(project, PATHS.SPEC, "backend/index.md"),
        "utf-8",
      ),
    ).toBe("# rust backend\n");
    expect(
      fs.readFileSync(
        path.join(project, PATHS.SPEC, "backend/api.md"),
        "utf-8",
      ),
    ).toBe("# rust api\n");
    expect(loadHashes(project)[`${PATHS.SPEC}/backend/index.md`]).toBeUndefined();
    expect(request).not.toHaveBeenCalled();

    unregisterExtension("heap-rust");
    expect(
      fs.readFileSync(
        path.join(project, PATHS.SPEC, "backend/api.md"),
        "utf-8",
      ),
    ).toBe("# rust api\n");
  });

  it("offers personal specs in the first interactive spec menu and applies the selected snapshot", async () => {
    registerExtension(writeSpecExtension(sources, "heap-rust"), false);
    prompt.mockImplementation((questions: { message?: string; name?: string }[]) => {
      const question = questions[0];
      if (question?.name === "tools") return Promise.resolve({ tools: [] });
      if (question?.message?.includes("Workflow")) {
        return Promise.resolve({ choice: "native" });
      }
      if (question?.message?.includes("guidelines (Spec) start")) {
        return Promise.resolve({ choice: "ext:heap-rust/backend" });
      }
      if (question?.message?.startsWith("Optional pack")) {
        return Promise.resolve({ source: "__skip__" });
      }
      throw new Error(`Unexpected prompt: ${question?.message ?? "unknown"}`);
    });

    await withInteractiveTTY(() =>
      init({ coreOnly: true, user: "alice" }),
    );

    expect(
      fs.readFileSync(
        path.join(project, PATHS.SPEC, "backend/index.md"),
        "utf-8",
      ),
    ).toBe("# rust backend\n");
    const specPrompt = prompt.mock.calls.find((call) =>
      String((call[0] as { message?: string }[])[0]?.message).includes(
        "guidelines (Spec) start",
      ),
    );
    expect(
      JSON.stringify((specPrompt?.[0] as { choices?: unknown }[])[0]?.choices),
    ).toContain("ext:heap-rust/backend");
    expect(request).not.toHaveBeenCalled();
  });

  it("applies a unified extension spec to every package in explicit monorepo mode", async () => {
    setupWorkspace(project);
    registerExtension(writeSpecExtension(sources, "heap-rust"), false);
    await init({
      yes: true,
      coreOnly: true,
      monorepo: true,
      template: "ext:heap-rust/backend",
    });

    for (const name of ["api", "web"]) {
      expect(
        fs.readFileSync(
          path.join(project, PATHS.SPEC, name, "backend/index.md"),
          "utf-8",
        ),
      ).toBe("# rust backend\n");
      expect(
        fs.readFileSync(
          path.join(project, PATHS.SPEC, name, "backend/api.md"),
          "utf-8",
        ),
      ).toBe("# rust api\n");
    }
    expect(
      fs.existsSync(path.join(project, PATHS.SPEC, "guides/index.md")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(project, PATHS.SPEC, "backend/index.md")),
    ).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it("supports per-package extension selection without touching other packages", async () => {
    setupWorkspace(project);
    registerExtension(writeSpecExtension(sources, "heap-rust"), false);
    prompt.mockImplementation((questions: { message?: string; name?: string }[]) => {
      const question = questions[0];
      if (question?.name === "tools") return Promise.resolve({ tools: [] });
      if (question?.message?.includes("Workflow")) {
        return Promise.resolve({ choice: "native" });
      }
      if (question?.message === "Enable monorepo mode?") {
        return Promise.resolve({ useMonorepo: true });
      }
      if (question?.message?.includes("guidelines (Spec) start")) {
        return Promise.resolve({ choice: "packages" });
      }
      if (question?.message?.includes("Spec setup for api")) {
        return Promise.resolve({ choice: "ext:heap-rust/backend" });
      }
      if (question?.message?.includes("Spec setup for web")) {
        return Promise.resolve({ choice: "builtin" });
      }
      if (question?.message?.startsWith("Optional pack")) {
        return Promise.resolve({ source: "__skip__" });
      }
      throw new Error(`Unexpected prompt: ${question?.message ?? "unknown"}`);
    });

    await withInteractiveTTY(() =>
      init({ coreOnly: true, user: "alice" }),
    );

    expect(
      fs.readFileSync(
        path.join(project, PATHS.SPEC, "api", "backend/api.md"),
        "utf-8",
      ),
    ).toBe("# rust api\n");
    expect(
      fs.existsSync(
        path.join(project, PATHS.SPEC, "api", "backend/directory-structure.md"),
      ),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(project, PATHS.SPEC, "web", "frontend/index.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(project, PATHS.SPEC, "web", "backend/index.md")),
    ).toBe(false);
    expect(
      fs.existsSync(path.join(project, PATHS.SPEC, "guides/index.md")),
    ).toBe(true);
    expect(request).not.toHaveBeenCalled();
  });

  it("re-init preserves existing spec edits and only adds missing extension files", async () => {
    registerExtension(
      writeSpecExtension(sources, "heap-rust", {
        files: { "backend/index.md": "# rust backend v1\n" },
      }),
      false,
    );
    await init({
      yes: true,
      coreOnly: true,
      template: "ext:heap-rust/backend",
    });
    const existing = path.join(project, PATHS.SPEC, "backend/index.md");
    fs.writeFileSync(existing, "# user edit\n");

    registerExtension(
      writeSpecExtension(sources, "heap-rust", {
        dirName: "heap-rust-v2",
        version: "2.0.0",
        files: {
          "backend/index.md": "# rust backend v2\n",
          "backend/api.md": "# rust api v2\n",
        },
      }),
      true,
    );
    await init({
      yes: true,
      coreOnly: true,
      template: "ext:heap-rust/backend",
    });

    expect(fs.readFileSync(existing, "utf-8")).toBe("# user edit\n");
    expect(
      fs.readFileSync(
        path.join(project, PATHS.SPEC, "backend/api.md"),
        "utf-8",
      ),
    ).toBe("# rust api v2\n");
    expect(loadHashes(project)[`${PATHS.SPEC}/backend/api.md`]).toBeUndefined();
  });

  it("rejects unknown references, --overwrite and --registry before writes", async () => {
    registerExtension(writeSpecExtension(sources, "heap-rust"), false);
    await expect(
      init({
        yes: true,
        coreOnly: true,
        template: "ext:missing/backend",
      }),
    ).rejects.toThrow(/could not be resolved/i);
    await expect(
      init({
        yes: true,
        coreOnly: true,
        template: "ext:heap-rust/backend",
        overwrite: true,
      }),
    ).rejects.toThrow(/--overwrite/);
    await expect(
      init({
        yes: true,
        coreOnly: true,
        registry: "gh:example/specs",
        template: "ext:heap-rust/backend",
      }),
    ).rejects.toThrow(/cannot be combined/);
    expect(fs.existsSync(path.join(project, ".heap"))).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it("fails the extension portion atomically on unsafe destination conflicts", async () => {
    registerExtension(writeSpecExtension(sources, "heap-rust"), false);
    await init({ yes: true, coreOnly: true });
    const specDir = path.join(project, PATHS.SPEC, "backend");
    const target = path.join(specDir, "index.md");
    const sentinel = path.join(root, "sentinel.md");
    fs.writeFileSync(sentinel, "sentinel\n");
    fs.rmSync(target);
    fs.symlinkSync(sentinel, target);

    await expect(
      init({
        yes: true,
        coreOnly: true,
        template: "ext:heap-rust/backend",
      }),
    ).rejects.toThrow(/symlink/i);
    expect(fs.readFileSync(sentinel, "utf-8")).toBe("sentinel\n");
    expect(fs.existsSync(path.join(specDir, "api.md"))).toBe(false);
  });

  it("aborts when the selected extension changes during the Pack prompt", async () => {
    registerExtension(writeSpecExtension(sources, "heap-rust"), false);
    const v2 = writeSpecExtension(sources, "heap-rust", {
      dirName: "heap-rust-v2",
      version: "2.0.1",
      files: { "backend/index.md": "# changed during pack\n" },
    });
    prompt.mockImplementation((questions: { message?: string; name?: string }[]) => {
      const question = questions[0];
      if (question?.name === "tools") return Promise.resolve({ tools: [] });
      if (question?.message?.includes("Workflow")) {
        return Promise.resolve({ choice: "native" });
      }
      if (question?.message?.includes("guidelines (Spec) start")) {
        return Promise.resolve({ choice: "ext:heap-rust/backend" });
      }
      if (question?.message?.startsWith("Optional pack")) {
        registerExtension(v2, true);
        return Promise.resolve({ source: "__skip__" });
      }
      throw new Error(`Unexpected prompt: ${question?.message ?? "unknown"}`);
    });

    await expect(
      withInteractiveTTY(() => init({ coreOnly: true, user: "alice" })),
    ).rejects.toThrow(/changed after preview/i);
    expect(
      fs.existsSync(path.join(project, PATHS.SPEC, "backend/index.md")),
    ).toBe(false);
  });
});

describe("private extension specs", () => {
  let root: string;
  let home: string;
  let sources: string;
  let project: string;
  const request = vi.fn<typeof fetch>();

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-private-spec-ext-"));
    home = path.join(root, "home");
    sources = path.join(root, "sources");
    project = path.join(root, "project");
    fs.mkdirSync(home);
    fs.mkdirSync(sources);
    fs.mkdirSync(project);
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.stubGlobal("fetch", request);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    prompt.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("resolves explicit and interactive private extension specs offline", async () => {
    registerExtension(writeSpecExtension(sources, "heap-rust"), false);
    expect(
      await resolvePrivateAssets(
        { workflow: "native", template: "ext:heap-rust/backend" },
        false,
        { cwd: project },
      ),
    ).toEqual({
      spec: {
        "backend/index.md": "# rust backend\n",
        "backend/api.md": "# rust api\n",
      },
    });
    prompt.mockResolvedValueOnce({ choice: "ext:heap-rust/backend" });
    expect(
      await resolvePrivateAssets({ workflow: "native" }, true, {
        cwd: project,
      }),
    ).toEqual({
      spec: {
        "backend/index.md": "# rust backend\n",
        "backend/api.md": "# rust api\n",
      },
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("resolves unified and per-package private extension specs", async () => {
    setupWorkspace(project);
    registerExtension(writeSpecExtension(sources, "heap-rust"), false);
    const unified = await resolvePrivateAssetsWithSummary(
      { workflow: "native", template: "ext:heap-rust/backend", monorepo: true },
      false,
      { cwd: project },
    );
    expect(unified.assets.spec?.["guides/index.md"]).toBeTruthy();
    expect(unified.assets.spec?.["api/backend/index.md"]).toBe(
      "# rust backend\n",
    );
    expect(unified.assets.spec?.["web/backend/api.md"]).toBe("# rust api\n");

    prompt.mockImplementation((questions: { message?: string }[]) => {
      const question = questions[0];
      if (question?.message === "Enable monorepo mode?") {
        return Promise.resolve({ useMonorepo: true });
      }
      if (question?.message?.includes("guidelines (Spec) start")) {
        return Promise.resolve({ choice: "packages" });
      }
      if (question?.message?.includes("Spec setup for api")) {
        return Promise.resolve({ choice: "ext:heap-rust/backend" });
      }
      if (question?.message?.includes("Spec setup for web")) {
        return Promise.resolve({ choice: "builtin" });
      }
      throw new Error(`Unexpected prompt: ${question?.message ?? "unknown"}`);
    });
    const perPackage = await resolvePrivateAssets(
      { workflow: "native" },
      true,
      { cwd: project },
    );
    expect(perPackage.spec?.["api/backend/api.md"]).toBe("# rust api\n");
    expect(perPackage.spec?.["api/backend/directory-structure.md"]).toBeUndefined();
    expect(perPackage.spec?.["web/frontend/index.md"]).toBeTruthy();
    expect(perPackage.spec?.["web/backend/index.md"]).toBeUndefined();
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects preview drift and replaced menu selections before publishing", async () => {
    registerExtension(writeSpecExtension(sources, "heap-rust"), false);
    const assets = await resolvePrivateAssets(
      { workflow: "native", template: "ext:heap-rust/backend" },
      false,
      { cwd: project },
    );
    const v2 = writeSpecExtension(sources, "heap-rust", {
      dirName: "heap-rust-v2",
      version: "2.0.2",
      files: { "backend/index.md": "# changed after preview\n" },
    });
    registerExtension(v2, true);
    expect(() => assertPrivateAssetsFresh(assets)).toThrow(
      /changed after preview/i,
    );

    registerExtension(
      writeSpecExtension(sources, "heap-rust", {
        dirName: "heap-rust-v3",
        version: "2.0.3",
        files: { "backend/index.md": "# v3 baseline\n" },
      }),
      true,
    );
    const v4 = writeSpecExtension(sources, "heap-rust", {
      dirName: "heap-rust-v4",
      version: "2.0.4",
      files: { "backend/index.md": "# changed during menu\n" },
    });
    prompt.mockImplementationOnce(() => {
      registerExtension(v4, true);
      return Promise.resolve({ choice: "ext:heap-rust/backend" });
    });
    await expect(
      resolvePrivateAssets({ workflow: "native" }, true, { cwd: project }),
    ).rejects.toThrow(/changed after it was listed/i);
  });

  it("rejects combining a private extension spec with a registry", async () => {
    registerExtension(writeSpecExtension(sources, "heap-rust"), false);
    await expect(
      resolvePrivateAssets(
        {
          workflow: "native",
          registry: "gh:example/private",
          template: "ext:heap-rust/backend",
        },
        false,
        { cwd: project },
      ),
    ).rejects.toThrow(/cannot be combined/);
    expect(request).not.toHaveBeenCalled();
  });
});
