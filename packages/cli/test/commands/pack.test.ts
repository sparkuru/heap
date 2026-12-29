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
  registerPack: vi.fn(),
  unregisterPack: vi.fn(),
  personalPacks: vi.fn(),
  readPersonalPack: vi.fn(),
  personalPackDir: vi.fn(),
  listExtensionSnapshots: vi.fn(),
  readExtensionPack: vi.fn(),
  capabilityIds: [
    "awesome-design-md",
    "ui-ux-pro-max",
    "impeccable",
    "gstack",
  ] as const,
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

    mocks.officialPacks.mockReturnValue([sampleManifest]);
    mocks.readPack.mockReturnValue(samplePack);
    mocks.installedPacks.mockReturnValue([]);
    mocks.registerPack.mockReturnValue(sampleManifest);
    mocks.unregisterPack.mockReturnValue(undefined);
    mocks.personalPacks.mockReturnValue({ packs: [], warnings: [] });
    mocks.readPersonalPack.mockReturnValue(samplePack);
    mocks.personalPackDir.mockImplementation((id: string) =>
      path.join(tmpDir, "home", ".heap", "extensions", "packs", id),
    );
    mocks.listExtensionSnapshots.mockReturnValue({
      extensions: [],
      warnings: [],
    });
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
    expect(names).toContain("register");
    expect(names).toContain("list");
    expect(names).toContain("unregister");

    const add = pack?.commands.find((cmd) => cmd.name() === "add");
    expect(add?.options.map((opt) => opt.long)).toContain("--install-deps");
    expect(add?.options.map((opt) => opt.long)).toContain("--yes");

    const register = pack?.commands.find((cmd) => cmd.name() === "register");
    expect(register?.options.map((opt) => opt.long)).toContain("--replace");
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
    expect(() => resolvePackSource("nope", tmpDir)).toThrow(
      /Unknown official pack id/,
    );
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

    expect(mocks.savePack).toHaveBeenCalledWith(
      path.join(tmpDir, ".heap"),
      samplePack,
    );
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
    expect(mocks.savePack).toHaveBeenCalledWith(
      path.join(tmpDir, ".heap-real"),
      samplePack,
    );
    expect(mocks.installCapability).not.toHaveBeenCalled();
  });

  it("prepareInitPack non-interactive --install-deps authorizes explicit isolated installs and saves after init", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);
    mocks.probeCapability.mockReset();
    mocks.probeCapability
      // preflight plan build
      .mockResolvedValueOnce({
        ready: false,
        detail: "awesome-design-md missing",
      })
      .mockResolvedValueOnce({ ready: false, detail: "impeccable missing" })
      // callback rebuilds plan after init
      .mockResolvedValueOnce({
        ready: false,
        detail: "awesome-design-md missing",
      })
      .mockResolvedValueOnce({ ready: false, detail: "impeccable missing" })
      // verify after each install
      .mockResolvedValueOnce({
        ready: true,
        detail: "awesome-design-md ready at /cache/awesome-design-md",
      })
      .mockResolvedValueOnce({
        ready: true,
        detail: "impeccable ready at /cache/impeccable",
      })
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
    mocks.probeCapability.mockResolvedValue({
      ready: true,
      detail: "ready at /cache/x",
    });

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

    expect(mocks.savePack).toHaveBeenCalledWith(
      path.join(tmpDir, ".heap"),
      samplePack,
    );
    expect(mocks.installCapability).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });

  it("pack add non-interactive with --install-deps saves and installs declared capabilities", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);
    mocks.probeCapability
      .mockResolvedValueOnce({ ready: false, detail: "missing" })
      .mockResolvedValueOnce({ ready: false, detail: "missing" })
      .mockResolvedValueOnce({
        ready: true,
        detail: "ready at /cache/awesome-design-md",
      })
      .mockResolvedValueOnce({
        ready: true,
        detail: "ready at /cache/impeccable",
      })
      .mockResolvedValueOnce({ ready: true, detail: "ready" })
      .mockResolvedValueOnce({ ready: true, detail: "ready" });

    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "add", local, "--install-deps"], {
      from: "user",
    });

    expect(mocks.savePack).toHaveBeenCalledWith(
      path.join(tmpDir, ".heap"),
      samplePack,
    );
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

    expect(mocks.savePack).toHaveBeenCalledWith(
      path.join(tmpDir, ".heap"),
      samplePack,
    );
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
      expect(String(error)).toMatch(
        /Unknown official pack id|Use \.\/<path> for a local directory/,
      );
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
    const errOut = errorSpy.mock.calls
      .map((c) => String(c[1] ?? c[0] ?? ""))
      .join("\n");
    expect(errOut).toMatch(/unknown capability id/);
  });

  it("aborts if pack source changes before apply (captured bytes only)", async () => {
    const local = path.join(tmpDir, "my-pack");
    fs.mkdirSync(local);
    mocks.prompt.mockResolvedValueOnce({ action: "configure-only" });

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
    expect(output).not.toContain(
      `Knowledge root: ${path.join(tmpDir, ".heap")}`,
    );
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

  it("pack register snapshots an explicit relative local path without applying it", async () => {
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "register", "./rust-engineering"], {
      from: "user",
    });

    expect(mocks.registerPack).toHaveBeenCalledWith(
      path.join(tmpDir, "rust-engineering"),
      false,
    );
    expect(mocks.probePackLocation).not.toHaveBeenCalled();
    expect(mocks.savePack).not.toHaveBeenCalled();
    expect(mocks.installCapability).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
    const output = logSpy.mock.calls.map((c) => String(c[0] ?? "")).join("\n");
    expect(output).toContain(
      "Registered personal pack user:frontend-design@1.0.0.",
    );
    expect(output).toContain("Next: heap pack add user:frontend-design");
    expect(output).not.toContain(path.join(tmpDir, "rust-engineering"));
    expect(mocks.personalPackDir).not.toHaveBeenCalled();
  });

  it("pack register --replace forwards explicit replacement consent", async () => {
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(
      ["pack", "register", path.join(tmpDir, "pack-src"), "--replace"],
      { from: "user" },
    );
    expect(mocks.registerPack).toHaveBeenCalledWith(
      path.join(tmpDir, "pack-src"),
      true,
    );
  });

  it("pack register rejects bare ids and non-explicit sources before storage", async () => {
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "register", "frontend-design"], {
      from: "user",
    });
    expect(mocks.registerPack).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    const errOut = errorSpy.mock.calls
      .map((c) => String(c[1] ?? c[0] ?? ""))
      .join("\n");
    expect(errOut).toMatch(/explicit local directory path/i);
  });

  it("pack list distinguishes official and personal sources offline and reports warnings", async () => {
    mocks.personalPacks.mockReturnValue({
      packs: [
        {
          ...sampleManifest,
          id: "rust-engineering",
          version: "0.2.0",
          description: "Rust engineering guidance",
          capabilities: [],
        },
      ],
      warnings: [
        "Ignoring broken personal pack at /home/.heap/extensions/packs/bad",
      ],
    });
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "list"], { from: "user" });

    expect(mocks.probePackLocation).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
    const output = logSpy.mock.calls.map((c) => String(c[0] ?? "")).join("\n");
    expect(output).toContain("Official:");
    expect(output).toContain("frontend-design@1.0.0");
    expect(output).toContain("Personal:");
    expect(output).toContain("user:rust-engineering@0.2.0");
    expect(output).toContain("Rust engineering guidance");
    expect(output).toContain("Ignoring broken personal pack");
  });

  it("pack list keeps official packs visible when personal listing fails", async () => {
    mocks.personalPacks.mockImplementation(() => {
      throw new Error("personal catalog unreadable");
    });
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "list"], { from: "user" });

    expect(process.exitCode).toBeUndefined();
    const output = logSpy.mock.calls.map((c) => String(c[0] ?? "")).join("\n");
    expect(output).toContain("Official:");
    expect(output).toContain("frontend-design@1.0.0");
    expect(output).toContain("Personal: none");
    expect(output).toContain("personal catalog unreadable");
  });

  it("resolvePackSource user: reads via readPersonalPack and keeps identity display path separate", () => {
    const resolved = resolvePackSource("user:frontend-design", tmpDir);
    expect(mocks.readPersonalPack).toHaveBeenCalledWith("frontend-design");
    expect(mocks.readPack).not.toHaveBeenCalled();
    expect(resolved.origin).toBe("user");
    expect(resolved.personalId).toBe("frontend-design");
    expect(resolved.displaySource).toBe("user:frontend-design");
    expect(resolved.sourceDir).toBe(
      path.join(
        tmpDir,
        "home",
        ".heap",
        "extensions",
        "packs",
        "frontend-design",
      ),
    );
    expect(resolved.pack).toEqual(samplePack);
  });

  it("pack add user:<id> applies from the verified personal snapshot", async () => {
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "add", "user:frontend-design"], {
      from: "user",
    });

    expect(mocks.readPersonalPack).toHaveBeenCalledWith("frontend-design");
    expect(mocks.readPack).not.toHaveBeenCalled();
    expect(mocks.savePack).toHaveBeenCalledWith(
      path.join(tmpDir, ".heap"),
      samplePack,
    );
    expect(mocks.installCapability).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });

  it("user pack apply aborts when the personal snapshot changes after preview", async () => {
    mocks.prompt.mockResolvedValueOnce({ action: "configure-only" });
    const cb = await prepareInitPack({ pack: "user:frontend-design" }, true);
    expect(cb).toBeTypeOf("function");
    mocks.readPersonalPack.mockReturnValue({
      manifest: { ...sampleManifest, version: "9.9.9" },
      documents: samplePack.documents,
    });

    await expect(cb?.()).rejects.toThrow(/changed after preview/);
    expect(mocks.savePack).not.toHaveBeenCalled();
  });

  it("user pack apply aborts when the personal snapshot cannot be re-verified", async () => {
    mocks.prompt.mockResolvedValueOnce({ action: "configure-only" });
    const cb = await prepareInitPack({ pack: "user:frontend-design" }, true);
    expect(cb).toBeTypeOf("function");
    mocks.readPersonalPack.mockImplementationOnce(() => {
      throw new Error("snapshot checksum mismatch");
    });

    await expect(cb?.()).rejects.toThrow(
      /changed after preview.*could not be re-verified|snapshot checksum mismatch/,
    );
    expect(mocks.savePack).not.toHaveBeenCalled();
  });

  it("pack add user:<id> aborts when the personal snapshot changes during approval", async () => {
    mocks.prompt.mockResolvedValueOnce({ action: "configure-only" });
    mocks.readPersonalPack.mockReturnValueOnce(samplePack).mockReturnValueOnce({
      manifest: { ...sampleManifest, version: "2.0.0" },
      documents: samplePack.documents,
    });
    const stdinTty = (process.stdin as unknown as { isTTY?: boolean }).isTTY;
    const stdoutTty = (process.stdout as unknown as { isTTY?: boolean }).isTTY;
    (process.stdin as unknown as { isTTY?: boolean }).isTTY = true;
    (process.stdout as unknown as { isTTY?: boolean }).isTTY = true;
    try {
      const program = new Command();
      program.exitOverride();
      registerPackCommands(program);
      await program.parseAsync(["pack", "add", "user:frontend-design"], {
        from: "user",
      });
    } finally {
      (process.stdin as unknown as { isTTY?: boolean }).isTTY = stdinTty;
      (process.stdout as unknown as { isTTY?: boolean }).isTTY = stdoutTty;
    }

    expect(mocks.readPersonalPack).toHaveBeenCalledTimes(2);
    expect(mocks.savePack).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    const errOut = errorSpy.mock.calls
      .map((c) => String(c[1] ?? c[0] ?? ""))
      .join("\n");
    expect(errOut).toMatch(/changed after preview/);
  });

  it("user pack with unknown capabilities is rejected before project writes", async () => {
    mocks.readPersonalPack.mockReturnValue({
      manifest: { ...sampleManifest, capabilities: ["unknown-cap"] },
      documents: samplePack.documents,
    });
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "add", "user:frontend-design"], {
      from: "user",
    });

    expect(mocks.savePack).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it("interactive pack menu includes personal packs and keeps skip as default", async () => {
    mocks.officialPacks.mockReturnValue([sampleManifest]);
    mocks.personalPacks.mockReturnValue({
      packs: [
        {
          ...sampleManifest,
          id: "rust-engineering",
          description: "Rust engineering guidance",
        },
      ],
      warnings: [],
    });
    mocks.prompt.mockResolvedValueOnce({ source: "__skip__" });

    const cb = await prepareInitPack({}, true);
    expect(cb).toBeUndefined();
    const promptArg = mocks.prompt.mock.calls[0]?.[0] as {
      default: string;
      choices: { name: string; value: string }[];
    }[];
    expect(promptArg[0].default).toBe("__skip__");
    const labels = promptArg[0].choices.map((c) => c.name);
    const values = promptArg[0].choices.map((c) => c.value);
    expect(labels).toContain(
      "Personal: user:rust-engineering@1.0.0 — Rust engineering guidance",
    );
    expect(values).toContain("__personal__:rust-engineering");
    expect(values[0]).toBe("__skip__");
  });

  it("interactive pack menu selection maps personal choice to user:<id>", async () => {
    mocks.personalPacks.mockReturnValue({
      packs: [{ ...sampleManifest, id: "rust-engineering" }],
      warnings: [],
    });
    mocks.prompt
      .mockResolvedValueOnce({ source: "__personal__:rust-engineering" })
      .mockResolvedValueOnce({ action: "configure-only" });
    mocks.readPersonalPack.mockReturnValue({
      manifest: { ...sampleManifest, id: "rust-engineering" },
      documents: samplePack.documents,
    });

    const cb = await prepareInitPack({}, true);
    expect(cb).toBeTypeOf("function");
    expect(mocks.readPersonalPack).toHaveBeenCalledWith("rust-engineering");
    await cb?.();
    expect(mocks.savePack).toHaveBeenCalledWith(path.join(tmpDir, ".heap"), {
      manifest: { ...sampleManifest, id: "rust-engineering" },
      documents: samplePack.documents,
    });
  });

  it("pack unregister strips user: before calling storage", async () => {
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "unregister", "user:rust-engineering"], {
      from: "user",
    });

    expect(mocks.unregisterPack).toHaveBeenCalledWith("rust-engineering");
    expect(mocks.probePackLocation).not.toHaveBeenCalled();
    expect(mocks.savePack).not.toHaveBeenCalled();
    const output = logSpy.mock.calls.map((c) => String(c[0] ?? "")).join("\n");
    expect(output).toContain("Unregistered personal pack rust-engineering");
    expect(output).toMatch(/unchanged/i);
  });

  it("pack unregister rejects references without user: prefix", async () => {
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "unregister", "rust-engineering"], {
      from: "user",
    });
    expect(mocks.unregisterPack).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    const errOut = errorSpy.mock.calls
      .map((c) => String(c[1] ?? c[0] ?? ""))
      .join("\n");
    expect(errOut).toMatch(/user:<id>/);
  });

  it("pack unregister sanitizes control characters from invalid references", async () => {
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "unregister", "bad\u001b[31mref"], {
      from: "user",
    });
    expect(mocks.unregisterPack).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    const errOut = errorSpy.mock.calls
      .map((c) => String(c[1] ?? c[0] ?? ""))
      .join("\n");
    expect(errOut).not.toContain("\u001b");
    expect(errOut).toContain("bad?[31mref");
  });

  it("pack command errors sanitize control characters from storage failures", async () => {
    mocks.unregisterPack.mockImplementationOnce(() => {
      throw new Error("snapshot \u001b[2J vanished");
    });
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "unregister", "user:rust-engineering"], {
      from: "user",
    });
    expect(process.exitCode).toBe(1);
    const errOut = errorSpy.mock.calls
      .map((c) => String(c[1] ?? c[0] ?? ""))
      .join("\n");
    expect(errOut).not.toContain("\u001b");
    expect(errOut).toContain("snapshot ?[2J vanished");
  });
});
