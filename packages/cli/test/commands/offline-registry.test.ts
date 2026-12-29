import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";

const mocks = vi.hoisted(() => ({
  listExtensions: vi.fn(),
  listExtensionSnapshots: vi.fn(),
  registerExtension: vi.fn(),
  readExtensionEntry: vi.fn(),
  readExtensionRegistry: vi.fn(),
  readExtensionSpec: vi.fn(),
  readExtensionAgent: vi.fn(),
  readExtensionContext: vi.fn(),
  readExtensionPlatform: vi.fn(),
  prompt: vi.fn(),
}));

vi.mock("../../src/extensions/registry.js", () => ({
  listExtensions: mocks.listExtensions,
  listExtensionSnapshots: mocks.listExtensionSnapshots,
  registerExtension: mocks.registerExtension,
  readExtensionEntry: mocks.readExtensionEntry,
  readExtensionRegistry: mocks.readExtensionRegistry,
  readExtensionSpec: mocks.readExtensionSpec,
  readExtensionAgent: mocks.readExtensionAgent,
  readExtensionContext: mocks.readExtensionContext,
  readExtensionPlatform: mocks.readExtensionPlatform,
}));

vi.mock("inquirer", () => ({ default: { prompt: mocks.prompt } }));

import { registerExtensionCommands } from "../../src/commands/extension.js";
import { runWorkflowCommand } from "../../src/commands/workflow.js";
import { PATHS } from "../../src/constants/paths.js";
import { loadHashes } from "../../src/utils/template-hash.js";

const registry = {
  fingerprint: "snapshot-1",
  resources: [
    {
      kind: "workflow" as const,
      alias: "review",
      entry: "review-flow",
      name: "Review",
      reference: "ext:tools/review-flow",
    },
    {
      kind: "spec" as const,
      alias: "backend",
      entry: "server",
      name: "Backend",
      reference: "ext:tools/server",
    },
  ],
};

function makeProject(): string {
  const project = fs.mkdtempSync(
    path.join(os.tmpdir(), "heap-offline-registry-"),
  );
  fs.mkdirSync(path.join(project, ".heap"));
  fs.writeFileSync(path.join(project, ".heap", "workflow.md"), "# Existing\n");
  return project;
}

async function runExtensionCli(args: string[]): Promise<void> {
  const program = new Command();
  program.exitOverride();
  registerExtensionCommands(program);
  await program.parseAsync(["node", "heap", ...args]);
}

describe("offline extension registry commands", () => {
  let project: string;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    project = makeProject();
    vi.spyOn(process, "cwd").mockReturnValue(project);
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.exitCode = undefined;
    mocks.listExtensions.mockReset();
    mocks.listExtensionSnapshots.mockReset();
    mocks.registerExtension.mockReset();
    mocks.readExtensionEntry.mockReset();
    mocks.readExtensionRegistry.mockReset();
    mocks.readExtensionRegistry.mockReturnValue(registry);
    mocks.prompt.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    fs.rmSync(project, { recursive: true, force: true });
  });

  function output(): string {
    return [...logSpy.mock.calls, ...errorSpy.mock.calls]
      .map((call) => call.map(String).join(" "))
      .join("\n");
  }

  it("lists only the selected registry and groups workflow and spec aliases", async () => {
    await runExtensionCli([
      "extension",
      "list",
      "--registry",
      "ext:tools/offline",
    ]);

    expect(output()).toContain("Heap extension registry ext:tools/offline");
    expect(output()).toContain("Workflows:");
    expect(output()).toContain("review — Review (ext:tools/review-flow)");
    expect(output()).toContain("Specs:");
    expect(output()).toContain("backend — Backend (ext:tools/server)");
    expect(mocks.readExtensionRegistry).toHaveBeenCalledWith(
      "ext:tools/offline",
    );
    expect(mocks.listExtensions).not.toHaveBeenCalled();
  });

  it("suggests a distinct next step for workspace, registry, and detector entries", async () => {
    mocks.registerExtension.mockReturnValue({
      schema: 1,
      id: "heap-tools",
      version: "1.0.0",
      description: "Heap tools",
      entries: [
        {
          kind: "workspace",
          id: "modules",
          path: "workspace.json",
        },
        {
          kind: "registry",
          id: "catalog",
          path: "registry.json",
        },
        {
          kind: "detector",
          id: "flutter",
          path: "detectors/flutter.json",
        },
      ],
    });

    await runExtensionCli(["extension", "register", "./heap-tools"]);

    expect(output()).toContain("heap init --workspace ext:heap-tools/modules");
    expect(output()).toContain(
      "heap extension list --registry ext:heap-tools/catalog",
    );
    expect(output()).toContain(
      "detector can suggest its linked spec during the first interactive Spec choice in `heap init`",
    );
    expect(output()).not.toMatch(/\n\s+- heap extension list\n/);
  });

  it("lists only workflow aliases for an explicit workflow registry", async () => {
    await runWorkflowCommand({
      list: true,
      marketplace: "ext:tools/offline",
    });

    expect(output()).toContain("review");
    expect(output()).not.toContain("native");
    expect(output()).not.toContain("backend");
    expect(mocks.readExtensionRegistry).toHaveBeenCalledWith(
      "ext:tools/offline",
    );
  });

  it("keeps offline Git marketplace listing limited to bundled workflows", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    await runWorkflowCommand({
      list: true,
      offline: true,
      marketplace: "gh:org/repo/marketplace",
    });

    expect(output()).toContain("native");
    expect(output()).not.toContain("review");
    expect(mocks.readExtensionRegistry).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects combining --offline with an explicit extension registry", async () => {
    await expect(
      runWorkflowCommand({
        list: true,
        offline: true,
        marketplace: "ext:tools/offline",
      }),
    ).rejects.toThrow(/cannot be combined with an ext: registry source/i);
    expect(mocks.readExtensionRegistry).not.toHaveBeenCalled();
  });

  it("applies an explicit alias through the local extension entry", async () => {
    fs.writeFileSync(
      path.join(project, ".heap", "workflow.md"),
      "# Review workflow\n",
    );
    mocks.readExtensionEntry.mockReturnValue({
      manifest: {
        id: "tools",
        version: "1.0.0",
        description: "Tooling",
      },
      entry: {
        kind: "workflow",
        id: "review-flow",
        path: "workflows/review.md",
      },
      files: { "workflows/review.md": "# Review workflow\n" },
      fingerprint: "snapshot-1",
    });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    await runWorkflowCommand({
      template: "review",
      marketplace: "ext:tools/offline",
    });

    expect(output()).toContain('already matches "review"');
    expect(mocks.readExtensionEntry).toHaveBeenCalledTimes(2);
    expect(mocks.readExtensionEntry).toHaveBeenCalledWith(
      "workflow",
      "ext:tools/review-flow",
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not track an extension alias named native as the bundled workflow", async () => {
    fs.writeFileSync(
      path.join(project, ".heap", "workflow.md"),
      "# Review workflow\n",
    );
    mocks.readExtensionRegistry.mockReturnValue({
      ...registry,
      resources: [{ ...registry.resources[0], alias: "native" }],
    });
    mocks.readExtensionEntry.mockReturnValue({
      manifest: {
        id: "tools",
        version: "1.0.0",
        description: "Tooling",
      },
      entry: {
        kind: "workflow",
        id: "review-flow",
        path: "workflows/review.md",
      },
      files: { "workflows/review.md": "# Review workflow\n" },
      fingerprint: "snapshot-1",
    });

    await runWorkflowCommand({
      template: "native",
      marketplace: "ext:tools/offline",
    });

    expect(loadHashes(project)[PATHS.WORKFLOW_GUIDE_FILE]).toBeUndefined();
  });

  it("rejects unattended registry selection without an alias", async () => {
    await expect(
      runWorkflowCommand({ marketplace: "ext:tools/offline" }),
    ).rejects.toThrow(/requires --template <alias>/i);
  });

  it("rejects a registry changed while the workflow menu is open", async () => {
    const changedRegistry = {
      ...registry,
      fingerprint: "snapshot-2",
    };
    let registryReads = 0;
    mocks.readExtensionRegistry.mockImplementation(() => {
      registryReads += 1;
      return registryReads === 1 ? registry : changedRegistry;
    });
    mocks.readExtensionEntry.mockReturnValue({
      manifest: {
        id: "tools",
        version: "1.0.0",
        description: "Tooling",
      },
      entry: {
        kind: "workflow",
        id: "review-flow",
        path: "workflows/review.md",
      },
      files: { "workflows/review.md": "# Review\n" },
      fingerprint: "snapshot-2",
    });
    mocks.prompt.mockResolvedValueOnce({ id: "review" });
    const stdinDescriptor = Object.getOwnPropertyDescriptor(
      process.stdin,
      "isTTY",
    );
    Object.defineProperty(process.stdin, "isTTY", {
      configurable: true,
      value: true,
    });
    try {
      await expect(
        runWorkflowCommand({ marketplace: "ext:tools/offline" }),
      ).rejects.toThrow(/changed after it was listed/i);
      const choices = mocks.prompt.mock.calls[0]?.[0]?.[0]?.choices as
        | { name?: string; type?: string; line?: string; value?: string }[]
        | undefined;
      expect(choices).toContainEqual({
        type: "separator",
        line: "Offline registry: ext:tools/offline",
      });
      expect(choices).toContainEqual({
        name: "review — Review",
        value: "review",
      });
      expect(
        fs.readFileSync(path.join(project, ".heap", "workflow.md"), "utf-8"),
      ).toBe("# Existing\n");
    } finally {
      if (stdinDescriptor) {
        Object.defineProperty(process.stdin, "isTTY", stdinDescriptor);
      } else {
        Reflect.deleteProperty(process.stdin, "isTTY");
      }
    }
  });

  it("does not turn a broken explicit registry into the personal catalog", async () => {
    mocks.readExtensionRegistry.mockImplementation(() => {
      throw new Error("registry snapshot is invalid");
    });

    await expect(
      runWorkflowCommand({
        list: true,
        marketplace: "ext:tools/offline",
      }),
    ).rejects.toThrow(/registry snapshot is invalid/);
    expect(mocks.listExtensions).not.toHaveBeenCalled();
    expect(mocks.listExtensionSnapshots).not.toHaveBeenCalled();
  });
});
