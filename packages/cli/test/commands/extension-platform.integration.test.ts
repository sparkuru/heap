import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stringify as stringifyYaml } from "yaml";

const runtime = vi.hoisted(() => ({
  probePackLocation: vi.fn(),
  resolvePackTarget: vi.fn(),
}));
vi.mock("../../src/cli/runtime.js", () => ({
  probePackLocation: runtime.probePackLocation,
  resolvePackTarget: runtime.resolvePackTarget,
}));

import { registerExtensionCommands } from "../../src/commands/extension.js";
import { registerPlatformsCommand } from "../../src/commands/platforms.js";
import { registerExtension, unregisterExtension } from "../../src/extensions/registry.js";

describe("project platform command integration", () => {
  let root: string;
  let project: string;
  let output: ReturnType<typeof vi.spyOn>;
  let errors: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-platform-commands-"));
    const home = path.join(root, "home");
    project = path.join(root, "project");
    fs.mkdirSync(home);
    fs.mkdirSync(path.join(project, ".heap"), { recursive: true });
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.spyOn(process, "cwd").mockReturnValue(project);
    output = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    runtime.probePackLocation.mockReturnValue({
      status: "shared", businessRoot: project, knowledgeRoot: path.join(project, ".heap"),
    });
    runtime.resolvePackTarget.mockReturnValue({
      status: "shared", businessRoot: project, knowledgeRoot: path.join(project, ".heap"),
    });
    process.exitCode = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    process.exitCode = undefined;
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function run(...args: string[]): Promise<void> {
    const program = new Command();
    program.exitOverride();
    registerExtensionCommands(program);
    registerPlatformsCommand(program);
    await program.parseAsync(["node", "heap", ...args]);
    if (process.exitCode) {
      throw new Error(errors.mock.calls.map((call) => call.join(" ")).join("\n"));
    }
  }

  function report(): { platforms: { id: string; displayName?: string; configDir?: string }[] } {
    const call = output.mock.calls[output.mock.calls.length - 1];
    return JSON.parse(String(call[0])) as { platforms: { id: string; displayName?: string; configDir?: string }[] };
  }

  it("discovers, applies and reports a snapshot while preserving user instructions", async () => {
    const source = path.join(root, "bundle");
    fs.mkdirSync(source);
    fs.writeFileSync(path.join(source, "manifest.yaml"), stringifyYaml({
      schema: 1, id: "tools", version: "1.0.0", description: "Demo host",
      entries: [{ kind: "platform", id: "demo", path: "platform.json" }],
    }));
    fs.writeFileSync(path.join(source, "platform.json"), JSON.stringify({
      schema: 1, displayName: "Demo", configDir: ".demo", instructions: "RULES.md",
    }));
    const instructions = path.join(project, ".demo", "RULES.md");
    fs.mkdirSync(path.dirname(instructions));
    fs.writeFileSync(instructions, "# User instructions\n");
    registerExtension(source, false);

    await run("platforms", "--available", "--json");
    expect(report().platforms).toContainEqual({ id: "ext:tools/demo", version: "1.0.0", description: "Demo host" });
    await run("platforms", "--json");
    expect(report().platforms).toEqual([]);

    await run("extension", "apply", "platform", "ext:tools/demo");
    expect(process.exitCode).toBeUndefined();
    const installed = fs.readFileSync(instructions, "utf8");
    expect(installed.startsWith("# User instructions\n")).toBe(true);
    expect(installed).toContain("HEAP:PLATFORM:START ext:tools/demo");
    const receipt = fs.readFileSync(path.join(project, ".heap", "project-platforms.json"), "utf8");

    await run("extension", "apply", "platform", "ext:tools/demo");
    expect(process.exitCode).toBeUndefined();
    expect(fs.readFileSync(instructions, "utf8")).toBe(installed);
    expect(fs.readFileSync(path.join(project, ".heap", "project-platforms.json"), "utf8")).toBe(receipt);
    unregisterExtension("tools");

    await run("platforms", "--json");
    expect(report().platforms).toEqual([{ id: "ext:tools/demo", displayName: "Demo", configDir: ".demo" }]);
  });
});
