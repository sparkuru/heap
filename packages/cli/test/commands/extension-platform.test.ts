import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  probe: vi.fn(),
  prepare: vi.fn(),
}));
vi.mock("../../src/cli/runtime.js", () => ({ probePackLocation: mocks.probe }));
vi.mock("../../src/platforms/project.js", () => ({ prepareProjectPlatform: mocks.prepare }));

import { registerExtensionCommands } from "../../src/commands/extension.js";

describe("extension apply platform", () => {
  let project: string;
  let verify: ReturnType<typeof vi.fn>;
  let apply: ReturnType<typeof vi.fn>;
  let output: ReturnType<typeof vi.spyOn>;
  let errors: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), "heap-extension-platform-"));
    vi.spyOn(process, "cwd").mockReturnValue(project);
    output = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.probe.mockReset().mockReturnValue({
      status: "shared", businessRoot: project, knowledgeRoot: path.join(project, ".heap"),
    });
    verify = vi.fn();
    apply = vi.fn();
    mocks.prepare.mockReset().mockReturnValue({ path: ".demo/RULES.md", verify, apply });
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
    registerExtensionCommands(program);
    await program.parseAsync(["node", "heap", "extension", "apply", "platform", "ext:tools/demo", ...args]);
  }

  it("previews and verifies a Shared project before applying", async () => {
    await run();

    expect(mocks.prepare).toHaveBeenCalledWith(project, "ext:tools/demo");
    expect(output.mock.calls.map((call) => call.join(" ")).join("\n")).toContain(".demo/RULES.md");
    expect(mocks.probe).toHaveBeenCalledTimes(3);
    expect(verify).toHaveBeenCalledOnce();
    expect(apply).toHaveBeenCalledOnce();
    expect(verify.mock.invocationCallOrder[0]).toBeLessThan(apply.mock.invocationCallOrder[0]);
    expect(process.exitCode).toBeUndefined();
  });

  it("rejects Private before preparing any project writes", async () => {
    mocks.probe.mockReturnValue({ status: "private", businessRoot: project, knowledgeRoot: path.join(project, "private") });

    await run();

    expect(process.exitCode).toBe(1);
    expect(errors.mock.calls.flat().join(" ")).toContain("unavailable in Private");
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(fs.readdirSync(project)).toEqual([]);
  });

  it("stops if project identity changes after the preview", async () => {
    mocks.probe.mockReturnValueOnce({ status: "shared", businessRoot: project, knowledgeRoot: path.join(project, ".heap") });
    mocks.probe.mockReturnValueOnce({ status: "private", businessRoot: project, knowledgeRoot: path.join(project, "private") });

    await run();

    expect(process.exitCode).toBe(1);
    expect(errors.mock.calls.flat().join(" ")).toContain("identity or knowledge root changed");
    expect(verify).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it("does not apply a changed or invalid snapshot", async () => {
    verify.mockImplementation(() => { throw new Error("Snapshot changed after preview"); });

    await run();

    expect(process.exitCode).toBe(1);
    expect(errors.mock.calls.flat().join(" ")).toContain("Snapshot changed");
    expect(apply).not.toHaveBeenCalled();
  });

  it("rejects a spec-only package option", async () => {
    await run("--package", "api");

    expect(process.exitCode).toBe(1);
    expect(errors.mock.calls.flat().join(" ")).toContain("--package is only supported for spec");
    expect(mocks.prepare).not.toHaveBeenCalled();
  });
});
