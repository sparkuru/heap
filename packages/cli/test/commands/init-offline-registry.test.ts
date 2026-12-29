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
  execSync: vi.fn().mockImplementation((command: string) => {
    const python = process.platform === "win32" ? "python" : "python3";
    return command === `${python} --version` ? "Python 3.11.12" : "";
  }),
}));

import { init } from "../../src/commands/init.js";
import { chooseWorkflow } from "../../src/commands/init-prompts.js";
import {
  assertPrivateAssetsFresh,
  resolvePrivateAssetsWithSummary,
} from "../../src/commands/private-assets.js";
import { registerExtension } from "../../src/extensions/registry.js";
import { PATHS } from "../../src/constants/paths.js";
import { loadHashes } from "../../src/utils/template-hash.js";

interface RegistryResourceInput {
  kind: "workflow" | "spec";
  alias: string;
  entry: string;
  name: string;
}

const registryReference = "ext:offline-tools/catalog";

function writeExtension(
  sources: string,
  options: {
    version?: string;
    workflowAlias?: string;
    specAlias?: string;
    specName?: string;
  } = {},
): string {
  const workflowAlias = options.workflowAlias ?? "review";
  const specAlias = options.specAlias ?? "backend";
  const resources: RegistryResourceInput[] = [
    {
      kind: "workflow",
      alias: workflowAlias,
      entry: "review-flow",
      name: "Review",
    },
    {
      kind: "spec",
      alias: specAlias,
      entry: "server",
      name: options.specName ?? "Backend",
    },
  ];
  const dir = path.join(sources, `offline-tools-${options.version ?? "1.0.0"}`);
  const entries = [
    { kind: "registry", id: "catalog", path: "indexes/catalog.json" },
    { kind: "workflow", id: "review-flow", path: "workflows/review.md" },
    { kind: "spec", id: "server", path: "specs/server.yaml" },
  ];
  const files: Record<string, string> = {
    "indexes/catalog.json": JSON.stringify({ schema: 1, resources }),
    "workflows/review.md": "# Offline review workflow\n",
    "specs/server.yaml":
      "schema: 1\nfiles:\n  - backend/index.md\n  - backend/api.md\n",
    "specs/backend/index.md": "# Offline backend rules\n",
    "specs/backend/api.md": "# Offline API rules\n",
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "manifest.yaml"),
    stringifyYaml({
      schema: 1,
      id: "offline-tools",
      version: options.version ?? "1.0.0",
      description: "Offline init fixtures",
      entries,
    }),
  );
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(dir, ...relative.split("/"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return dir;
}

describe("init offline registry", () => {
  let root: string;
  let home: string;
  let sources: string;
  let project: string;
  const request = vi.fn<typeof fetch>();

  beforeEach(() => {
    root = fs.mkdtempSync(
      path.join(os.tmpdir(), "heap-init-offline-registry-"),
    );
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

  function register(
    version = "1.0.0",
    aliases: {
      workflowAlias?: string;
      specAlias?: string;
      specName?: string;
    } = {},
  ): void {
    const source = writeExtension(sources, { version, ...aliases });
    registerExtension(source, version !== "1.0.0");
    fs.rmSync(source, { recursive: true, force: true });
  }

  it("resolves Shared registry aliases to local extension entries without network", async () => {
    register("1.0.0", { workflowAlias: "native" });

    await init({
      yes: true,
      coreOnly: true,
      user: "alice",
      registry: registryReference,
      template: "backend",
      workflowSource: registryReference,
      workflow: "native",
    });

    expect(
      fs.readFileSync(
        path.join(project, PATHS.WORKFLOW, "workflow.md"),
        "utf-8",
      ),
    ).toBe("# Offline review workflow\n");
    expect(
      fs.readFileSync(
        path.join(project, PATHS.SPEC, "backend/index.md"),
        "utf-8",
      ),
    ).toBe("# Offline backend rules\n");
    expect(
      fs.readFileSync(
        path.join(project, PATHS.SPEC, "backend/api.md"),
        "utf-8",
      ),
    ).toBe("# Offline API rules\n");
    expect(loadHashes(project)[PATHS.WORKFLOW_GUIDE_FILE]).toBeUndefined();
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps an offline registry alias named native as an extension workflow choice", async () => {
    register("1.0.0", { workflowAlias: "native" });
    prompt.mockResolvedValueOnce({ choice: "native" });

    const selected = await chooseWorkflow({
      workflowSource: registryReference,
    });

    expect(selected.workflow).toBe("ext:offline-tools/review-flow");
    expect(selected.workflowTemplate).toMatchObject({
      id: "native",
      source: "extension",
      content: "# Offline review workflow\n",
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps Private alias selection tied to the registry snapshot until write preflight", async () => {
    register("1.0.0", { workflowAlias: "native" });
    const { assets } = await resolvePrivateAssetsWithSummary(
      {
        registry: registryReference,
        template: "backend",
        workflowSource: registryReference,
        workflow: "native",
      },
      false,
      { first: false, cwd: project },
    );

    expect(assets.workflow).toBe("# Offline review workflow\n");
    expect(assets.spec).toEqual({
      "backend/index.md": "# Offline backend rules\n",
      "backend/api.md": "# Offline API rules\n",
    });
    expect(() => assertPrivateAssetsFresh(assets)).not.toThrow();

    register("2.0.0", { specName: "Backend v2" });
    expect(() => assertPrivateAssetsFresh(assets)).toThrow(
      /changed after preview/i,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("shows only the requested resource kinds when an interactive source omits an alias", async () => {
    register();
    const questions: { message?: string; choices?: { value: string }[] }[] = [];
    prompt.mockImplementation(
      async (items: { message?: string; choices?: { value: string }[] }[]) => {
        const question = items[0];
        if (!question) throw new Error("Expected a registry resource prompt.");
        questions.push(question);
        return {
          choice: question?.message?.startsWith("Which workflow")
            ? "review"
            : "backend",
        };
      },
    );

    const { assets } = await resolvePrivateAssetsWithSummary(
      { registry: registryReference, workflowSource: registryReference },
      true,
      { first: false, cwd: project },
    );

    expect(questions).toHaveLength(2);
    expect(questions[0]?.choices?.map((choice) => choice.value)).toEqual([
      "review",
    ]);
    expect(questions[1]?.choices?.map((choice) => choice.value)).toEqual([
      "backend",
    ]);
    expect(assets.workflow).toBe("# Offline review workflow\n");
    expect(assets.spec?.["backend/index.md"]).toBe("# Offline backend rules\n");
    expect(request).not.toHaveBeenCalled();
  });

  it("aborts an interactive choice if its registry changes while the menu is open", async () => {
    register();
    prompt.mockImplementationOnce(() => {
      register("2.0.0", { specAlias: "api" });
      return Promise.resolve({ choice: "backend" });
    });

    await expect(
      resolvePrivateAssetsWithSummary(
        { registry: registryReference, workflow: "native" },
        true,
        { first: false, cwd: project },
      ),
    ).rejects.toThrow(/changed after it was listed/i);
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects missing or cross-kind aliases and direct references combined with a source", async () => {
    register();

    await expect(
      init({ yes: true, coreOnly: true, registry: registryReference }),
    ).rejects.toThrow(/requires --template <alias>/i);
    await expect(
      init({ yes: true, coreOnly: true, workflowSource: registryReference }),
    ).rejects.toThrow(/requires --workflow <alias>/i);
    await expect(
      init({
        yes: true,
        coreOnly: true,
        registry: registryReference,
        template: "review",
      }),
    ).rejects.toThrow(/Spec alias "review" was not found/i);
    await expect(
      init({
        yes: true,
        coreOnly: true,
        registry: registryReference,
        template: "ext:offline-tools/server",
      }),
    ).rejects.toThrow(/cannot be combined with --registry/i);
    await expect(
      resolvePrivateAssetsWithSummary(
        { workflowSource: registryReference },
        false,
        { first: false, cwd: project },
      ),
    ).rejects.toThrow(/requires --workflow <alias>/i);
    await expect(
      resolvePrivateAssetsWithSummary(
        { workflowSource: registryReference, workflow: "backend" },
        false,
        { first: false, cwd: project },
      ),
    ).rejects.toThrow(/Workflow alias "backend" was not found/i);
    await expect(
      resolvePrivateAssetsWithSummary(
        {
          workflowSource: registryReference,
          workflow: "ext:offline-tools/review-flow",
        },
        false,
        { first: false, cwd: project },
      ),
    ).rejects.toThrow(/cannot be combined with --workflow-source/i);

    expect(fs.existsSync(path.join(project, PATHS.WORKFLOW))).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });
});
