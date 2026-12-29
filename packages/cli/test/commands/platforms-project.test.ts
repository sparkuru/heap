import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  available: vi.fn(),
  configured: vi.fn(),
  resolveTarget: vi.fn(),
}));
vi.mock("../../src/platforms/project.js", () => ({
  listAvailableProjectPlatforms: mocks.available,
  listConfiguredProjectPlatforms: mocks.configured,
}));
vi.mock("../../src/cli/runtime.js", () => ({
  resolvePackTarget: mocks.resolveTarget,
}));

import { registerPlatformsCommand } from "../../src/commands/platforms.js";

describe("project platform reports", () => {
  let project: string;
  let output: ReturnType<typeof vi.spyOn>;
  let errors: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), "heap-platform-report-"));
    vi.spyOn(process, "cwd").mockReturnValue(project);
    output = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.available.mockReset().mockReturnValue({ platforms: [], warnings: [] });
    mocks.configured.mockReset().mockReturnValue([]);
    mocks.resolveTarget.mockReset().mockReturnValue({ status: "unmanaged", businessRoot: project, knowledgeRoot: path.join(project, ".heap") });
    process.exitCode = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    fs.rmSync(project, { recursive: true, force: true });
  });

  async function run(...args: string[]): Promise<void> {
    const program = new Command();
    program.exitOverride();
    registerPlatformsCommand(program);
    await program.parseAsync(["node", "heap", "platforms", ...args]);
  }

  it("keeps the configured JSON shape and includes project-owned extensions", async () => {
    fs.mkdirSync(path.join(project, ".heap"));
    fs.writeFileSync(path.join(project, ".heap", ".template-hashes.json"), JSON.stringify({
      __version: 2,
      hashes: { ".claude/commands/heap/continue.md": "hash" },
    }));
    fs.writeFileSync(path.join(project, ".heap", "project-platforms.json"), "{}");
    mocks.configured.mockReturnValue([{
      id: "ext:tools/demo", displayName: "Demo", configDir: ".demo", instructions: "RULES.md",
    }]);

    await run("--json");

    expect(JSON.parse(String(output.mock.calls[0][0]))).toEqual({ platforms: [
      { id: "claude-code", displayName: "Claude Code", configDir: ".claude" },
      { id: "ext:tools/demo", displayName: "Demo", configDir: ".demo" },
    ] });
    expect(mocks.configured).toHaveBeenCalledWith(project);
    expect(mocks.available).not.toHaveBeenCalled();
  });

  it("does not treat an available registration or directory as configured", async () => {
    fs.mkdirSync(path.join(project, ".demo"));
    mocks.available.mockReturnValue({
      platforms: [{ id: "ext:tools/demo", version: "1.0.0", description: "Demo", fingerprint: "snapshot" }],
      warnings: [],
    });

    await run("--json");

    expect(JSON.parse(String(output.mock.calls[0][0]))).toEqual({ platforms: [] });
    expect(mocks.available).not.toHaveBeenCalled();
  });

  it("lists built-ins and extension metadata separately from configured state", async () => {
    mocks.available.mockReturnValue({
      platforms: [{ id: "ext:tools/demo", version: "1.0.0", description: "Project instructions", fingerprint: "snapshot" }],
      warnings: ["A broken bundle was skipped"],
    });

    await run("--available", "--json");

    const report = JSON.parse(String(output.mock.calls[0][0])) as {
      platforms: { id: string; displayName?: string; version?: string; description?: string }[];
      warnings: string[];
    };
    expect(report.platforms).toContainEqual({
      id: "ext:tools/demo", version: "1.0.0", description: "Project instructions",
    });
    expect(report.platforms).toContainEqual({
      id: "claude-code", displayName: "Claude Code", configDir: ".claude",
    });
    expect(report.warnings).toEqual(["A broken bundle was skipped"]);
    expect(mocks.configured).not.toHaveBeenCalled();
  });

  it("omits project-only platforms for Private or unverifiable reports", async () => {
    mocks.resolveTarget.mockReturnValue({ status: "private", businessRoot: project, knowledgeRoot: "/private" });
    mocks.available.mockReturnValue({
      platforms: [{ id: "ext:tools/demo", version: "1.0.0", description: "Demo", fingerprint: "snapshot" }],
      warnings: [],
    });

    await run("--available", "--json");
    const report = JSON.parse(String(output.mock.calls[0][0])) as { platforms: { id: string }[] };
    expect(report.platforms.map(({ id }) => id)).toEqual(["claude-code", "opencode", "codex"]);

    output.mockClear();
    await run("--available");
    const printed = output.mock.calls.flat().join("\n");
    expect(printed).not.toContain("ext:tools/demo");
    expect(printed).not.toContain("DeepSeek Harness");
    expect(printed).toContain("Claude Code");

    mocks.resolveTarget.mockImplementation(() => { throw new Error("Python unavailable"); });
    output.mockClear();
    await run("--available", "--json");
    const unknown = JSON.parse(String(output.mock.calls[0][0])) as { platforms: { id: string }[]; warnings: string[] };
    expect(unknown.platforms.map(({ id }) => id)).toEqual(["claude-code", "opencode", "codex"]);
    expect(unknown.warnings.join(" ")).toContain("could not be verified");
  });

  it("reports discovery warnings without emitting terminal controls", async () => {
    mocks.available.mockReturnValue({ platforms: [], warnings: ["bad\u001b[31mbundle"] });

    await run("--available");

    expect(String(errors.mock.calls[0][0])).toContain("bad?[31mbundle");
    expect(String(errors.mock.calls[0][0])).not.toContain("\u001b");
  });

  it("keeps the configured report available in Private projects", async () => {
    fs.mkdirSync(path.join(project, ".heap"));
    fs.writeFileSync(path.join(project, ".heap", "project-platforms.json"), "{}");
    mocks.configured.mockImplementation(() => { throw new Error("Private project"); });
    mocks.resolveTarget.mockReturnValue({ status: "private", businessRoot: project, knowledgeRoot: "/private" });

    await run("--json");

    expect(JSON.parse(String(output.mock.calls[0][0]))).toEqual({ platforms: [] });
    expect(process.exitCode).toBeUndefined();
  });

  it("reports invalid Shared platform receipts rather than hiding them", async () => {
    fs.mkdirSync(path.join(project, ".heap"));
    fs.writeFileSync(path.join(project, ".heap", "project-platforms.json"), "{}");
    mocks.configured.mockImplementation(() => { throw new Error("Invalid receipt"); });
    mocks.resolveTarget.mockReturnValue({ status: "shared", businessRoot: project, knowledgeRoot: path.join(project, ".heap") });

    await run("--json");

    expect(process.exitCode).toBe(1);
    expect(errors.mock.calls.flat().join(" ")).toContain("Invalid receipt");
  });
});
