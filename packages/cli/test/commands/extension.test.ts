/**
 * Command-layer tests for extension register/list/unregister.
 *
 * The registry snapshot layer is mocked so command parsing, path resolution,
 * output, and error handling are tested independently.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  registerExtension: vi.fn(),
  unregisterExtension: vi.fn(),
  listExtensions: vi.fn(),
  readExtensionSpec: vi.fn(),
  readExtensionAgent: vi.fn(),
  readExtensionContext: vi.fn(),
}));

vi.mock("../../src/extensions/registry.js", () => ({
  registerExtension: mocks.registerExtension,
  unregisterExtension: mocks.unregisterExtension,
  listExtensions: mocks.listExtensions,
  readExtensionSpec: mocks.readExtensionSpec,
  readExtensionAgent: mocks.readExtensionAgent,
  readExtensionContext: mocks.readExtensionContext,
}));

import { registerExtensionCommands } from "../../src/commands/extension.js";
import { scopeLabel } from "../../src/cli/help.js";

const sampleManifest = {
  schema: 1 as const,
  id: "heap-rust",
  version: "1.0.0",
  description: "Rust project guidance",
  entries: [{ kind: "workflow", id: "review", path: "workflows/review.md" }],
};

function makeTmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "heap-extension-test-"));
}

async function runCli(args: string[]): Promise<void> {
  const program = new Command();
  program.exitOverride();
  registerExtensionCommands(program);
  await program.parseAsync(["node", "heap", ...args]);
}

describe("extension command layer", () => {
  let tmpDir: string;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tmpDir = makeTmpDir();
    vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.exitCode = undefined;
    mocks.registerExtension.mockReset();
    mocks.unregisterExtension.mockReset();
    mocks.listExtensions.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function output(): string {
    return [...logSpy.mock.calls, ...errorSpy.mock.calls]
      .map((call) => call.map(String).join(" "))
      .join("\n");
  }

  it("declares extension management as a user and project scope command", () => {
    expect(scopeLabel("extension")).toBe(
      "Scope: User (register/list/unregister), Project (apply spec/agent/context)",
    );
  });

  it("registers an explicit relative directory and reports the ext reference", async () => {
    mocks.registerExtension.mockReturnValue(sampleManifest);
    await runCli(["extension", "register", "./my-extension"]);
    expect(mocks.registerExtension).toHaveBeenCalledWith(
      path.join(tmpDir, "my-extension"),
      false,
    );
    expect(output()).toContain(
      "Registered personal extension heap-rust@1.0.0.",
    );
    expect(output()).toContain(
      "heap workflow --template ext:heap-rust/review",
    );
    expect(output()).toContain("heap init --workflow ext:heap-rust/review");
    expect(process.exitCode).toBeUndefined();
  });

  it("suggests apply commands for spec, agent, and context extensions without workflow hints", async () => {
    mocks.registerExtension.mockReturnValue({
      schema: 1 as const,
      id: "heap-rust",
      version: "1.0.0",
      description: "Rust project guidance",
      entries: [
        { kind: "spec", id: "backend", path: "specs/spec.yaml" },
        { kind: "agent", id: "reviewer", path: "agents/reviewer.md" },
        { kind: "context", id: "adr", path: "contexts/adr.json" },
      ],
    });
    await runCli(["extension", "register", "./my-extension"]);
    expect(output()).toContain(
      "heap extension apply spec ext:heap-rust/backend",
    );
    expect(output()).toContain(
      "heap extension apply agent ext:heap-rust/reviewer",
    );
    expect(output()).toContain(
      "heap extension apply context ext:heap-rust/adr",
    );
    expect(output()).not.toContain("--workflow");
    expect(output()).not.toContain("--template");
  });

  it("suggests heap pack add for pack entries without an extension apply bypass", async () => {
    mocks.registerExtension.mockReturnValue({
      schema: 1 as const,
      id: "heap-rust",
      version: "1.0.0",
      description: "Rust project guidance",
      entries: [
        { kind: "workflow", id: "review", path: "workflows/review.md" },
        {
          kind: "pack",
          id: "rust-guide",
          path: "packs/rust-guide/pack.yaml",
        },
      ],
    });
    await runCli(["extension", "register", "./heap-rust"]);
    expect(output()).toContain("heap pack add ext:heap-rust/rust-guide");
    expect(output()).not.toContain("extension apply pack");
  });

  it("passes --replace through to the registry", async () => {
    mocks.registerExtension.mockReturnValue(sampleManifest);
    await runCli(["extension", "register", "./my-extension", "--replace"]);
    expect(mocks.registerExtension).toHaveBeenCalledWith(
      path.join(tmpDir, "my-extension"),
      true,
    );
  });

  it("rejects bare ids as register sources without calling the registry", async () => {
    await runCli(["extension", "register", "heap-rust"]);
    expect(mocks.registerExtension).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
    expect(output()).toContain("explicit local directory path");
    expect(process.exitCode).toBe(1);
  });

  it("lists registered extensions, entries, and warnings", async () => {
    mocks.listExtensions.mockReturnValue({
      extensions: [
        {
          ...sampleManifest,
          entries: [
            ...sampleManifest.entries,
            {
              kind: "pack",
              id: "rust-guide",
              path: "packs/rust-guide/pack.yaml",
            },
          ],
        },
      ],
      warnings: ["broken entry ignored"],
    });
    await runCli(["extension", "list"]);
    expect(output()).toContain("heap-rust@1.0.0 — Rust project guidance");
    expect(output()).toContain("ext:heap-rust/review [workflow]");
    expect(output()).toContain("ext:heap-rust/rust-guide [pack]");
    expect(output()).toContain("broken entry ignored");
  });

  it("lists an empty personal catalog with registration guidance", async () => {
    mocks.listExtensions.mockReturnValue({ extensions: [], warnings: [] });
    await runCli(["extension", "list"]);
    expect(output()).toContain("Personal: none");
    expect(output()).toContain("heap extension register");
  });

  it("unregisters by id and states project snapshots are unchanged", async () => {
    await runCli(["extension", "unregister", " heap-rust "]);
    expect(mocks.unregisterExtension).toHaveBeenCalledWith("heap-rust");
    expect(output()).toContain("Unregistered personal extension heap-rust.");
    expect(output()).toContain("task snapshots are unchanged");
  });

  it("reports registry errors with sanitized terminal text", async () => {
    mocks.registerExtension.mockImplementation(() => {
      throw new Error("bad\u001b[31m manifest");
    });
    await runCli(["extension", "register", "./my-extension"]);
    expect(output()).not.toContain("\u001b");
    expect(output()).toContain("bad?[31m manifest");
    expect(process.exitCode).toBe(1);
  });

  it("keeps structured error line breaks while sanitizing untrusted controls", async () => {
    mocks.registerExtension.mockImplementation(() => {
      throw new Error("header\u001b:\n  - field\u0007 value");
    });
    await runCli(["extension", "register", "./my-extension"]);
    expect(output()).toContain("header?:");
    expect(output()).toContain("\n  - field? value");
    expect(output()).not.toContain("\u001b");
    expect(output()).not.toContain("\u0007");
  });
});
