/**
 * Command-layer tests for Pack extension sources (`ext:<bundle>/<entry>`).
 *
 * The extension registry and Pack stores are mocked so tests cover source
 * resolution, listing, initialization menus, previews and drift checks without
 * depending on a personal home directory.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  probePackLocation: vi.fn(),
  resolvePackTarget: vi.fn(),
  officialPacks: vi.fn(),
  readPack: vi.fn(),
  savePack: vi.fn(),
  installedPacks: vi.fn(),
  registerPack: vi.fn(),
  unregisterPack: vi.fn(),
  personalPacks: vi.fn(),
  readPersonalPack: vi.fn(),
  personalPackDir: vi.fn(),
  listExtensionSnapshots: vi.fn(),
  readExtensionPack: vi.fn(),
  capabilityIds: ["awesome-design-md"] as const,
  describeCapability: vi.fn(),
  probeCapability: vi.fn(),
  installCapability: vi.fn(),
  prompt: vi.fn(),
}));

vi.mock("../../src/cli/runtime.js", () => ({
  probePackLocation: mocks.probePackLocation,
  resolvePackTarget: mocks.resolvePackTarget,
}));

vi.mock("../../src/packs/store.js", () => ({
  officialPacks: mocks.officialPacks,
  readPack: mocks.readPack,
  savePack: mocks.savePack,
  installedPacks: mocks.installedPacks,
}));

vi.mock("../../src/packs/registry.js", () => ({
  registerPack: mocks.registerPack,
  unregisterPack: mocks.unregisterPack,
  personalPacks: mocks.personalPacks,
  readPersonalPack: mocks.readPersonalPack,
  personalPackDir: mocks.personalPackDir,
}));

vi.mock("../../src/extensions/registry.js", () => ({
  listExtensionSnapshots: mocks.listExtensionSnapshots,
  readExtensionPack: mocks.readExtensionPack,
}));

vi.mock("../../src/packs/capabilities.js", () => ({
  capabilityIds: mocks.capabilityIds,
  describeCapability: mocks.describeCapability,
  probeCapability: mocks.probeCapability,
  installCapability: mocks.installCapability,
}));

vi.mock("inquirer", () => ({
  default: { prompt: mocks.prompt },
}));

import {
  prepareInitPack,
  registerPackCommands,
  resolvePackSource,
} from "../../src/commands/pack.js";

const officialManifest = {
  schema: 1 as const,
  id: "frontend-design",
  version: "1.0.0",
  description: "Frontend design pack",
  workflow: "workflow.md",
  capabilities: [],
  files: ["notes.md"],
};

const officialPack = {
  manifest: officialManifest,
  documents: {
    "workflow.md": "# Frontend\n",
    "notes.md": "# Notes\n",
  },
};

const extensionManifest = {
  schema: 1 as const,
  id: "heap-rust",
  version: "1.0.0",
  description: "Rust project guidance",
  entries: [
    { kind: "pack", id: "rust-guide", path: "packs/rust-guide/pack.yaml" },
    { kind: "workflow", id: "review", path: "workflows/review.md" },
  ],
  fingerprint: "bundle-fp-1",
};

const extensionPack = {
  manifest: {
    schema: 1 as const,
    id: "rust-guide",
    version: "1.0.0",
    description: "Rust guidance pack",
    workflow: "workflow.md",
    capabilities: [],
    files: ["notes.md"],
  },
  documents: {
    "workflow.md": "# Rust workflow\n",
    "notes.md": "# Rust notes\n",
  },
};

function extensionSnapshot() {
  return {
    ...extensionPack,
    fingerprint: "bundle-fp-1",
  };
}

function outputFrom(spy: ReturnType<typeof vi.spyOn>): string {
  return spy.mock.calls
    .map((call) => call.map((part) => String(part ?? "")).join(" "))
    .join("\n");
}

describe("Pack extension command integration", () => {
  let tmpDir: string;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "heap-pack-ext-test-"));
    vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.exitCode = undefined;

    mocks.probePackLocation.mockReset();
    mocks.resolvePackTarget.mockReset();
    mocks.officialPacks.mockReset();
    mocks.readPack.mockReset();
    mocks.savePack.mockReset();
    mocks.installedPacks.mockReset();
    mocks.registerPack.mockReset();
    mocks.unregisterPack.mockReset();
    mocks.personalPacks.mockReset();
    mocks.readPersonalPack.mockReset();
    mocks.personalPackDir.mockReset();
    mocks.listExtensionSnapshots.mockReset();
    mocks.readExtensionPack.mockReset();
    mocks.describeCapability.mockReset();
    mocks.probeCapability.mockReset();
    mocks.installCapability.mockReset();
    mocks.prompt.mockReset();

    mocks.officialPacks.mockReturnValue([officialManifest]);
    mocks.readPack.mockReturnValue(officialPack);
    mocks.installedPacks.mockReturnValue([]);
    mocks.personalPacks.mockReturnValue({ packs: [], warnings: [] });
    mocks.readPersonalPack.mockReturnValue(officialPack);
    mocks.personalPackDir.mockImplementation((id: string) =>
      path.join(tmpDir, "home", ".heap", "extensions", "packs", id),
    );
    mocks.listExtensionSnapshots.mockReturnValue({
      extensions: [extensionManifest],
      warnings: [],
    });
    mocks.readExtensionPack.mockImplementation(() => extensionSnapshot());
    mocks.describeCapability.mockReturnValue({
      version: "awesome-design-md@1",
      source: "https://example.test/awesome-design-md",
      target: "/cache/awesome-design-md",
    });
    mocks.probeCapability.mockResolvedValue({
      ready: true,
      detail: "ready at /cache/awesome-design-md",
    });
    mocks.installCapability.mockResolvedValue(undefined);
    mocks.probePackLocation.mockReturnValue({
      status: "shared",
      businessRoot: tmpDir,
      knowledgeRoot: path.join(tmpDir, ".heap"),
    });
    mocks.resolvePackTarget.mockReturnValue({
      status: "shared",
      businessRoot: tmpDir,
      knowledgeRoot: path.join(tmpDir, ".heap"),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("resolves ext: references through the extension registry without path fallback", () => {
    const resolved = resolvePackSource("ext:heap-rust/rust-guide", tmpDir);
    expect(resolved.origin).toBe("extension");
    expect(resolved.displaySource).toBe("ext:heap-rust/rust-guide");
    expect(resolved.extensionReference).toBe("ext:heap-rust/rust-guide");
    expect(resolved.extensionFingerprint).toBe("bundle-fp-1");
    expect(resolved.pack).toEqual(extensionPack);
    expect(mocks.readExtensionPack).toHaveBeenCalledWith(
      "ext:heap-rust/rust-guide",
    );
    expect(mocks.readPack).not.toHaveBeenCalled();
    expect(mocks.readPersonalPack).not.toHaveBeenCalled();
  });

  it("rejects an invalid ext: reference instead of resolving a local path", () => {
    mocks.readExtensionPack.mockImplementation(() => {
      throw new Error("bundle has no pack entry 'rust-guide'");
    });
    expect(() =>
      resolvePackSource("ext:heap-rust/rust-guide", tmpDir),
    ).toThrow(/could not be resolved.*no pack entry/);
    expect(mocks.readPack).not.toHaveBeenCalled();
  });

  it("pack add ext: applies the extension Pack and clearly reports its source", async () => {
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(
      ["pack", "add", "ext:heap-rust/rust-guide"],
      { from: "user" },
    );

    expect(mocks.savePack).toHaveBeenCalledWith(
      path.join(tmpDir, ".heap"),
      extensionPack,
    );
    expect(mocks.readPack).not.toHaveBeenCalled();
    expect(mocks.installCapability).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
    expect(outputFrom(logSpy)).toContain(
      "Pack: rust-guide@1.0.0 (extension, ext:heap-rust/rust-guide)",
    );
  });

  it("pack add ext: rejects unknown capabilities before project writes", async () => {
    mocks.readExtensionPack.mockReturnValue({
      ...extensionSnapshot(),
      manifest: {
        ...extensionPack.manifest,
        capabilities: ["unknown-cap"],
      },
    });
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(
      ["pack", "add", "ext:heap-rust/rust-guide"],
      { from: "user" },
    );

    expect(mocks.savePack).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    expect(outputFrom(errorSpy)).toMatch(/unknown capability id/);
  });

  it("pack list enumerates extension packs from metadata without reading content", async () => {
    mocks.listExtensionSnapshots.mockReturnValue({
      extensions: [
        {
          ...extensionManifest,
          version: "2.0.0",
          fingerprint: "bundle-fp-2",
        },
      ],
      warnings: ["Ignoring broken extension at /home/.heap/extensions/bundles/x"],
    });
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "list"], { from: "user" });

    expect(mocks.readExtensionPack).not.toHaveBeenCalled();
    expect(mocks.probePackLocation).not.toHaveBeenCalled();
    const output = outputFrom(logSpy);
    expect(output).toContain("Official:");
    expect(output).toContain("frontend-design@1.0.0");
    expect(output).toContain("Personal: none");
    expect(output).toContain("Extensions:");
    expect(output).toContain(
      "ext:heap-rust/rust-guide@2.0.0 — Rust project guidance",
    );
    expect(output).not.toContain("ext:heap-rust/review");
    expect(output).toContain("Ignoring broken extension");
  });

  it("pack list keeps other sources visible when extension listing fails", async () => {
    mocks.listExtensionSnapshots.mockImplementation(() => {
      throw new Error("extension catalog unreadable");
    });
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "list"], { from: "user" });

    expect(process.exitCode).toBeUndefined();
    const output = outputFrom(logSpy);
    expect(output).toContain("frontend-design@1.0.0");
    expect(output).toContain("Extensions: none");
    expect(output).toContain("extension catalog unreadable");
  });

  it("interactive pack menu lists extension source while keeping skip as default", async () => {
    mocks.prompt.mockResolvedValueOnce({ source: "__skip__" });
    const cb = await prepareInitPack({}, true);
    expect(cb).toBeUndefined();
    expect(mocks.readExtensionPack).not.toHaveBeenCalled();
    const promptArg = mocks.prompt.mock.calls[0]?.[0] as {
      default: string;
      choices: { name: string; value: string }[];
    }[];
    expect(promptArg[0].default).toBe("__skip__");
    const labels = promptArg[0].choices.map((choice) => choice.name);
    const values = promptArg[0].choices.map((choice) => choice.value);
    expect(values[0]).toBe("__skip__");
    expect(values).toContain("__extension__:ext:heap-rust/rust-guide");
    expect(labels).toContain(
      "Extension: ext:heap-rust/rust-guide@1.0.0 — Rust project guidance",
    );
  });

  it("interactive extension selection previews and saves the nested Pack", async () => {
    mocks.prompt
      .mockResolvedValueOnce({ source: "__extension__:ext:heap-rust/rust-guide" })
      .mockResolvedValueOnce({ action: "configure-only" });

    const cb = await prepareInitPack({}, true);
    expect(cb).toBeTypeOf("function");
    expect(mocks.readExtensionPack).toHaveBeenCalledWith(
      "ext:heap-rust/rust-guide",
    );
    expect(mocks.savePack).not.toHaveBeenCalled();
    expect(outputFrom(logSpy)).toContain(
      "Pack: rust-guide@1.0.0 (extension, ext:heap-rust/rust-guide)",
    );

    await cb?.();
    expect(mocks.savePack).toHaveBeenCalledWith(
      path.join(tmpDir, ".heap"),
      extensionPack,
    );
    expect(mocks.installCapability).not.toHaveBeenCalled();
  });

  it("rejects an interactive extension replaced while the menu prompt is open", async () => {
    mocks.readExtensionPack.mockReturnValue({
      ...extensionSnapshot(),
      fingerprint: "bundle-fp-2",
    });
    mocks.prompt.mockResolvedValueOnce({
      source: "__extension__:ext:heap-rust/rust-guide",
    });

    await expect(prepareInitPack({}, true)).rejects.toThrow(
      /changed after it was listed/i,
    );
    expect(mocks.savePack).not.toHaveBeenCalled();
  });

  it("rejects an extension replaced during the interactive init action prompt before returning publish", async () => {
    mocks.prompt
      .mockResolvedValueOnce({ source: "__extension__:ext:heap-rust/rust-guide" })
      .mockImplementationOnce(async () => {
        mocks.readExtensionPack.mockReturnValue({
          ...extensionSnapshot(),
          fingerprint: "bundle-fp-2",
        });
        return { action: "configure-only" };
      });

    await expect(prepareInitPack({}, true)).rejects.toThrow(
      /changed after preview/,
    );
    expect(mocks.readExtensionPack).toHaveBeenCalledTimes(2);
    expect(mocks.savePack).not.toHaveBeenCalled();
  });

  it("aborts when the extension snapshot changes between preview and init publish", async () => {
    mocks.prompt
      .mockResolvedValueOnce({ source: "__extension__:ext:heap-rust/rust-guide" })
      .mockResolvedValueOnce({ action: "configure-only" });

    const cb = await prepareInitPack({}, true);
    expect(cb).toBeTypeOf("function");
    mocks.readExtensionPack.mockReturnValue({
      ...extensionSnapshot(),
      fingerprint: "bundle-fp-2",
    });

    await expect(cb?.()).rejects.toThrow(/changed after preview/);
    expect(mocks.savePack).not.toHaveBeenCalled();
  });

  it("aborts when the extension snapshot cannot be re-verified at publish", async () => {
    mocks.prompt
      .mockResolvedValueOnce({ source: "__extension__:ext:heap-rust/rust-guide" })
      .mockResolvedValueOnce({ action: "configure-only" });

    const cb = await prepareInitPack({}, true);
    expect(cb).toBeTypeOf("function");
    mocks.readExtensionPack.mockImplementation(() => {
      throw new Error("snapshot checksum mismatch");
    });

    await expect(cb?.()).rejects.toThrow(
      /changed after preview.*could not be re-verified|snapshot checksum mismatch/,
    );
    expect(mocks.savePack).not.toHaveBeenCalled();
  });

  it("aborts interactive pack add when the extension changes during approval", async () => {
    mocks.readExtensionPack
      .mockReturnValueOnce(extensionSnapshot())
      .mockReturnValueOnce({
        ...extensionSnapshot(),
        fingerprint: "bundle-fp-2",
      });
    mocks.prompt.mockResolvedValueOnce({ action: "configure-only" });
    const stdinTty = (process.stdin as unknown as { isTTY?: boolean }).isTTY;
    const stdoutTty = (process.stdout as unknown as { isTTY?: boolean }).isTTY;
    (process.stdin as unknown as { isTTY?: boolean }).isTTY = true;
    (process.stdout as unknown as { isTTY?: boolean }).isTTY = true;
    try {
      const program = new Command();
      program.exitOverride();
      registerPackCommands(program);
      await program.parseAsync(
        ["pack", "add", "ext:heap-rust/rust-guide"],
        { from: "user" },
      );
    } finally {
      (process.stdin as unknown as { isTTY?: boolean }).isTTY = stdinTty;
      (process.stdout as unknown as { isTTY?: boolean }).isTTY = stdoutTty;
    }

    expect(mocks.readExtensionPack).toHaveBeenCalledTimes(2);
    expect(mocks.savePack).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    expect(outputFrom(errorSpy)).toMatch(/changed after preview/);
  });

  it("prepareInitPack accepts an explicit ext: pack without dependency installs", async () => {
    const cb = await prepareInitPack(
      { pack: "ext:heap-rust/rust-guide" },
      false,
    );
    expect(cb).toBeTypeOf("function");
    expect(mocks.savePack).not.toHaveBeenCalled();

    await cb?.();
    expect(mocks.savePack).toHaveBeenCalledWith(
      path.join(tmpDir, ".heap"),
      extensionPack,
    );
    expect(mocks.installCapability).not.toHaveBeenCalled();
  });

  it("Private init preview resolves an ext: pack without checkout paths", async () => {
    mocks.resolvePackTarget.mockReturnValue({
      status: "unmanaged",
      businessRoot: tmpDir,
      knowledgeRoot: path.join(tmpDir, ".heap"),
    });
    const cb = await prepareInitPack(
      { pack: "ext:heap-rust/rust-guide", private: true },
      false,
    );
    expect(cb).toBeTypeOf("function");

    const output = outputFrom(logSpy);
    expect(output).toContain("private external knowledge root");
    expect(output).toContain(
      "Pack: rust-guide@1.0.0 (extension, ext:heap-rust/rust-guide)",
    );
    expect(output).not.toContain(
      `Knowledge root: ${path.join(tmpDir, ".heap")}`,
    );

    mocks.probePackLocation.mockReturnValue({
      status: "private",
      businessRoot: tmpDir,
      knowledgeRoot: path.join(tmpDir, "external-knowledge"),
    });
    await cb?.();
    expect(mocks.savePack).toHaveBeenCalledWith(
      path.join(tmpDir, "external-knowledge"),
      extensionPack,
    );
  });

  it("lists bundle version while keeping the nested Pack version in preview", async () => {
    mocks.listExtensionSnapshots.mockReturnValue({
      extensions: [
        {
          ...extensionManifest,
          version: "3.0.0",
          fingerprint: "bundle-fp-3",
        },
      ],
      warnings: [],
    });
    mocks.readExtensionPack.mockReturnValue({
      ...extensionSnapshot(),
      manifest: { ...extensionPack.manifest, version: "1.2.3" },
      fingerprint: "bundle-fp-3",
    });
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "list"], { from: "user" });
    expect(outputFrom(logSpy)).toContain("ext:heap-rust/rust-guide@3.0.0");
    expect(mocks.readExtensionPack).not.toHaveBeenCalled();

    logSpy.mockClear();
    const addProgram = new Command();
    addProgram.exitOverride();
    registerPackCommands(addProgram);
    await addProgram.parseAsync(
      ["pack", "add", "ext:heap-rust/rust-guide"],
      { from: "user" },
    );
    expect(outputFrom(logSpy)).toContain(
      "Pack: rust-guide@1.2.3 (extension, ext:heap-rust/rust-guide)",
    );
  });
});
