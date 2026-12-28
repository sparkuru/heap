/**
 * Command-layer tests for pack add/status and init-pack preflight.
 *
 * Store and capabilities are mocked so this test does not depend on
 * installed catalog layout or real capability downloads.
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
  capabilityIds: ["awesome-design-md", "ui-ux-pro-max", "impeccable", "gstack"] as const,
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

vi.mock("../../src/packs/capabilities.js", () => ({
  capabilityIds: mocks.capabilityIds,
  describeCapability: mocks.describeCapability,
  probeCapability: mocks.probeCapability,
  installCapability: mocks.installCapability,
}));

vi.mock("inquirer", () => ({
  default: { prompt: mocks.prompt },
}));

import { prepareInitPack, registerPackCommands, resolvePackSource } from "../../src/commands/pack.js";

const sampleManifest = {
  schema: 1 as const,
  id: "frontend-design",
  version: "1.0.0",
  description: "Frontend design pack",
  workflow: "workflow.md",
  capabilities: ["awesome-design-md", "impeccable"],
  files: ["notes.md"],
};

const samplePack = {
  manifest: sampleManifest,
  documents: {
    "workflow.md": "# Workflow\n",
    "notes.md": "# Notes\n",
  },
};

function makeTmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "heap-pack-test-"));
}

describe("pack command layer", () => {
  let tmpDir: string;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tmpDir = makeTmpDir();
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
    mocks.describeCapability.mockReset();
    mocks.probeCapability.mockReset();
    mocks.installCapability.mockReset();
    mocks.prompt.mockReset();

    mocks.officialPacks.mockReturnValue([sampleManifest]);
    mocks.readPack.mockReturnValue(samplePack);
    mocks.installedPacks.mockReturnValue([]);
    mocks.describeCapability.mockImplementation((id: string) => ({
      version: `${id}@1`,
      source: `https://example.test/${id}`,
      target: `/cache/${id}`,
    }));
    mocks.probeCapability.mockImplementation(async (id: string) => ({
      ready: false,
      detail: `${id} missing at /cache/${id}`,
    }));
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
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("registers pack add and status subcommands", () => {
    const program = new Command();
    registerPackCommands(program);
    const pack = program.commands.find((cmd) => cmd.name() === "pack");
    expect(pack).toBeDefined();
    const names = pack?.commands.map((cmd) => cmd.name()) ?? [];
    expect(names).toContain("add");
    expect(names).toContain("status");

    const add = pack?.commands.find((cmd) => cmd.name() === "add");
    expect(add?.options.map((opt) => opt.long)).toContain("--install-deps");
    expect(add?.options.map((opt) => opt.long)).toContain("--yes");
  });

  it("resolvePackSource accepts an existing local directory", () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);
    const resolved = resolvePackSource(local, tmpDir);
    expect(resolved.origin).toBe("local");
    expect(resolved.sourceDir).toBe(local);
  });

  it("resolvePackSource rejects unknown non-path source", () => {
    mocks.officialPacks.mockReturnValue([]);
    expect(() => resolvePackSource("nope", tmpDir)).toThrow(/Unknown official pack id/);
  });

  it("prepareInitPack returns undefined when no selection and non-interactive", async () => {
    const cb = await prepareInitPack({}, false);
    expect(cb).toBeUndefined();
    expect(mocks.savePack).not.toHaveBeenCalled();
  });

  it("prepareInitPack skips prompt when explicit preset exists", async () => {
    const cb = await prepareInitPack({ frontendTools: "gstack" }, true);
    expect(cb).toBeUndefined();
    expect(mocks.prompt).not.toHaveBeenCalled();
  });

  it("prepareInitPack can skip by default in interactive prompt", async () => {
    mocks.prompt.mockResolvedValueOnce({ source: "__skip__" });
    const cb = await prepareInitPack({}, true);
    expect(cb).toBeUndefined();
    expect(mocks.savePack).not.toHaveBeenCalled();
  });

  it("prepareInitPack non-interactive explicit --pack without --install-deps saves config only (no installs)", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);

    const cb = await prepareInitPack({ pack: local }, false);
    expect(cb).toBeTypeOf("function");
    expect(mocks.savePack).not.toHaveBeenCalled();
    expect(mocks.installCapability).not.toHaveBeenCalled();

    await cb?.();

    expect(mocks.savePack).toHaveBeenCalledWith(path.join(tmpDir, ".heap"), samplePack);
    expect(mocks.installCapability).not.toHaveBeenCalled();
  });

  it("prepareInitPack preflights explicit local pack and returns callback after approval", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);
    // interactive approval: choose configure only (single authorization)
    mocks.prompt.mockResolvedValueOnce({ action: "configure-only" });

    const cb = await prepareInitPack({ pack: local }, true);
    expect(cb).toBeTypeOf("function");
    expect(mocks.savePack).not.toHaveBeenCalled();
    expect(mocks.installCapability).not.toHaveBeenCalled();

    // simulate init completed; callback re-probes and saves to resolved root
    mocks.probePackLocation.mockReturnValue({
      status: "shared",
      businessRoot: tmpDir,
      knowledgeRoot: path.join(tmpDir, ".heap-real"),
    });
    await cb?.();

    expect(mocks.probePackLocation).toHaveBeenCalled();
    expect(mocks.savePack).toHaveBeenCalledWith(path.join(tmpDir, ".heap-real"), samplePack);
    expect(mocks.installCapability).not.toHaveBeenCalled();
  });

  it("prepareInitPack non-interactive --install-deps authorizes explicit isolated installs and saves after init", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);
    mocks.probeCapability.mockReset();
    mocks.probeCapability
      // preflight plan build
      .mockResolvedValueOnce({ ready: false, detail: "awesome-design-md missing" })
      .mockResolvedValueOnce({ ready: false, detail: "impeccable missing" })
      // callback rebuilds plan after init
      .mockResolvedValueOnce({ ready: false, detail: "awesome-design-md missing" })
      .mockResolvedValueOnce({ ready: false, detail: "impeccable missing" })
      // verify after each install
      .mockResolvedValueOnce({ ready: true, detail: "awesome-design-md ready at /cache/awesome-design-md" })
      .mockResolvedValueOnce({ ready: true, detail: "impeccable ready at /cache/impeccable" })
      // final recheck
      .mockResolvedValueOnce({ ready: true, detail: "awesome-design-md ready" })
      .mockResolvedValueOnce({ ready: true, detail: "impeccable ready" });

    const cb = await prepareInitPack({ pack: local, installDeps: true }, false);
    expect(cb).toBeTypeOf("function");
    expect(mocks.savePack).not.toHaveBeenCalled();
    expect(mocks.installCapability).not.toHaveBeenCalled();

    await cb?.();

    expect(mocks.savePack).toHaveBeenCalled();
    expect(mocks.installCapability).toHaveBeenCalledWith("awesome-design-md");
    expect(mocks.installCapability).toHaveBeenCalledWith("impeccable");
  });

  it("prepareInitPack -y does not authorize dependency installs (config-only save still happens for explicit pack)", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);

    const cb = await prepareInitPack({ pack: local, yes: true }, false);
    expect(cb).toBeTypeOf("function");
    await cb?.();

    expect(mocks.savePack).toHaveBeenCalled();
    expect(mocks.installCapability).not.toHaveBeenCalled();
  });

  it("pack status shows installed packs and capability state", async () => {
    mocks.installedPacks.mockReturnValue([sampleManifest]);
    mocks.probeCapability.mockResolvedValue({ ready: true, detail: "ready at /cache/x" });

    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "status"], { from: "user" });

    const output = logSpy.mock.calls.map((c) => String(c[0] ?? "")).join("\n");
    expect(output).toContain("Heap pack status");
    expect(output).toContain("frontend-design@1.0.0");
    expect(output).toContain("Workflow:");
    expect(output).toContain("ready at /cache/x");
    expect(output).toContain("pack.yaml");
  });

  it("pack status reports no packs", async () => {
    mocks.installedPacks.mockReturnValue([]);
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "status"], { from: "user" });
    const output = logSpy.mock.calls.map((c) => String(c[0] ?? "")).join("\n");
    expect(output).toContain("Installed packs: none");
  });

  it("pack add non-interactive without --install-deps saves config only (no installs)", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);

    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "add", local], { from: "user" });

    expect(mocks.savePack).toHaveBeenCalledWith(path.join(tmpDir, ".heap"), samplePack);
    expect(mocks.installCapability).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });

  it("pack add non-interactive with --install-deps saves and installs declared capabilities", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);
    mocks.probeCapability
      .mockResolvedValueOnce({ ready: false, detail: "missing" })
      .mockResolvedValueOnce({ ready: false, detail: "missing" })
      .mockResolvedValueOnce({ ready: true, detail: "ready at /cache/awesome-design-md" })
      .mockResolvedValueOnce({ ready: true, detail: "ready at /cache/impeccable" })
      .mockResolvedValueOnce({ ready: true, detail: "ready" })
      .mockResolvedValueOnce({ ready: true, detail: "ready" });

    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "add", local, "--install-deps"], { from: "user" });

    expect(mocks.savePack).toHaveBeenCalledWith(path.join(tmpDir, ".heap"), samplePack);
    expect(mocks.installCapability).toHaveBeenCalledTimes(2);
    expect(mocks.installCapability).toHaveBeenCalledWith("awesome-design-md");
    expect(mocks.installCapability).toHaveBeenCalledWith("impeccable");
  });

  it("pack add -y alone does not authorize dependency installs (config save allowed)", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);

    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "add", local, "-y"], { from: "user" });

    expect(mocks.savePack).toHaveBeenCalledWith(path.join(tmpDir, ".heap"), samplePack);
    expect(mocks.installCapability).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });

  it("bare official id does not load same-named cwd directory", () => {
    const local = path.join(tmpDir, "frontend-design");
    fs.mkdirSync(local);
    // Bare id must never resolve to same-named cwd directory.
    // It should resolve to official catalog (if present) or throw an official-id error.
    try {
      const resolved = resolvePackSource("frontend-design", tmpDir);
      expect(resolved.origin).toBe("official");
      expect(resolved.sourceDir).not.toBe(local);
    } catch (error) {
      expect(String(error)).toMatch(/Unknown official pack id|Use \.\/<path> for a local directory/);
    }
  });

  it("rejects unknown capability IDs before writes", async () => {
    const local = path.join(tmpDir, "bad-pack");
    fs.mkdirSync(local);
    mocks.readPack.mockReturnValue({
      manifest: { ...sampleManifest, capabilities: ["unknown-cap"] },
      documents: { "workflow.md": "# W\n" },
    });

    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "add", local], { from: "user" });

    expect(mocks.savePack).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    const errOut = errorSpy.mock.calls.map((c) => String(c[1] ?? c[0] ?? "")).join("\n");
    expect(errOut).toMatch(/unknown capability id/);
  });

  it("aborts if pack source changes before apply (captured bytes only)", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);
    mocks.prompt
      .mockResolvedValueOnce({ action: "configure-only" });

    const cb = await prepareInitPack({ pack: local }, true);
    expect(cb).toBeTypeOf("function");

    // mutate source after preview
    mocks.readPack.mockReturnValue({
      ...samplePack,
      manifest: { ...sampleManifest, version: "9.9.9" },
    });

    await expect(cb?.()).rejects.toThrow(/changed after preview/);
    expect(mocks.savePack).not.toHaveBeenCalled();
  });

  it("private init preview uses external placeholder (no checkout .heap path)", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);
    mocks.resolvePackTarget.mockReturnValue({
      status: "unmanaged",
      businessRoot: tmpDir,
      knowledgeRoot: path.join(tmpDir, ".heap"),
    });
    mocks.prompt.mockResolvedValueOnce({ action: "configure-only" });

    const cb = await prepareInitPack({ pack: local, private: true }, true);
    expect(cb).toBeTypeOf("function");

    const output = logSpy.mock.calls.map((c) => String(c[0] ?? "")).join("\n");
    expect(output).toContain("private external knowledge root");
    expect(output).not.toContain(`Knowledge root: ${path.join(tmpDir, ".heap")}`);
    expect(output).toContain("pack.yaml, workflow.md, notes.md");
  });

  it("aborts publish when effective scope differs from approved private scope", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);
    mocks.resolvePackTarget.mockReturnValue({
      status: "unmanaged",
      businessRoot: tmpDir,
      knowledgeRoot: path.join(tmpDir, ".heap"),
    });
    mocks.prompt.mockResolvedValueOnce({ action: "configure-only" });

    const cb = await prepareInitPack({ pack: local, private: true }, true);
    expect(cb).toBeTypeOf("function");

    // after init resolves to shared (mismatch)
    mocks.probePackLocation.mockReturnValue({
      status: "shared",
      businessRoot: tmpDir,
      knowledgeRoot: path.join(tmpDir, ".heap"),
    });

    await expect(cb?.()).rejects.toThrow(/approved for private scope/i);
    expect(mocks.savePack).not.toHaveBeenCalled();
  });

  it("pack add -y with TTY does not prompt (config-only)", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);
    const stdinTty = (process.stdin as unknown as { isTTY?: boolean }).isTTY;
    const stdoutTty = (process.stdout as unknown as { isTTY?: boolean }).isTTY;
    (process.stdin as unknown as { isTTY?: boolean }).isTTY = true;
    (process.stdout as unknown as { isTTY?: boolean }).isTTY = true;
    try {
      const program = new Command();
      program.exitOverride();
      registerPackCommands(program);
      await program.parseAsync(["pack", "add", local, "-y"], { from: "user" });
    } finally {
      (process.stdin as unknown as { isTTY?: boolean }).isTTY = stdinTty;
      (process.stdout as unknown as { isTTY?: boolean }).isTTY = stdoutTty;
    }

    expect(mocks.prompt).not.toHaveBeenCalled();
    expect(mocks.savePack).toHaveBeenCalled();
    expect(mocks.installCapability).not.toHaveBeenCalled();
  });
});
