import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { stringify as stringifyYaml } from "yaml";

const runtime = vi.hoisted(() => ({
  probePackLocation: vi.fn(),
}));

vi.mock("../../src/cli/runtime.js", () => ({
  probePackLocation: runtime.probePackLocation,
}));

import { registerExtensionCommands } from "../../src/commands/extension.js";
import { registerExtension } from "../../src/extensions/registry.js";

function writeSource(root: string): string {
  const dir = path.join(root, "rust");
  fs.mkdirSync(path.join(dir, "specs", "backend"), { recursive: true });
  fs.mkdirSync(path.join(dir, "agents"), { recursive: true });
  fs.mkdirSync(path.join(dir, "contexts"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "manifest.yaml"),
    stringifyYaml({
      schema: 1,
      id: "heap-rust",
      version: "1.0.0",
      description: "Rust project guidance",
      entries: [
        { kind: "spec", id: "backend", path: "specs/spec.yaml" },
        { kind: "agent", id: "reviewer", path: "agents/reviewer.md" },
        { kind: "context", id: "adr", path: "contexts/adr.json" },
      ],
    }),
  );
  fs.writeFileSync(
    path.join(dir, "contexts", "adr.json"),
    JSON.stringify({ schema: 1, name: "adr", paths: ["docs/adr/*.md"] }),
  );
  fs.writeFileSync(
    path.join(dir, "specs", "spec.yaml"),
    stringifyYaml({
      schema: 1,
      files: ["backend/index.md", "backend/api.md"],
    }),
  );
  fs.writeFileSync(
    path.join(dir, "specs", "backend", "index.md"),
    "# Backend\n",
  );
  fs.writeFileSync(
    path.join(dir, "specs", "backend", "api.md"),
    "# API\n",
  );
  fs.writeFileSync(
    path.join(dir, "agents", "reviewer.md"),
    "---\nname: reviewer\nprovider: claude\nmodel: claude-opus-4-7\n---\n\nReview carefully.\n",
  );
  return dir;
}

async function runCli(args: string[]): Promise<void> {
  const program = new Command();
  program.exitOverride();
  registerExtensionCommands(program);
  await program.parseAsync(["node", "heap", ...args]);
}

describe("extension apply with registered snapshots", () => {
  let root: string;
  let home: string;
  let project: string;
  let knowledge: string;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-ext-real-"));
    home = path.join(root, "home");
    project = path.join(root, "project");
    knowledge = path.join(project, ".heap");
    fs.mkdirSync(home);
    fs.mkdirSync(knowledge, { recursive: true });
    fs.writeFileSync(path.join(knowledge, "config.yaml"), "# config\n");
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.spyOn(process, "cwd").mockReturnValue(project);
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.exitCode = undefined;
    runtime.probePackLocation.mockReturnValue({
      status: "shared",
      businessRoot: project,
      knowledgeRoot: knowledge,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    process.exitCode = undefined;
    fs.rmSync(root, { recursive: true, force: true });
  });

  function output(): string {
    return [...logSpy.mock.calls, ...errorSpy.mock.calls]
      .map((call) => call.map(String).join(" "))
      .join("\n");
  }

  it("applies real spec and agent snapshots from a registered extension offline", async () => {
    const source = writeSource(root);
    registerExtension(source, false);
    fs.rmSync(source, { recursive: true, force: true });

    await runCli(["extension", "apply", "spec", "ext:heap-rust/backend"]);
    expect(process.exitCode).toBeUndefined();
    expect(
      fs.readFileSync(
        path.join(knowledge, "spec", "backend", "index.md"),
        "utf8",
      ),
    ).toBe("# Backend\n");
    expect(
      fs.readFileSync(
        path.join(knowledge, "spec", "backend", "api.md"),
        "utf8",
      ),
    ).toBe("# API\n");

    await runCli(["extension", "apply", "agent", "ext:heap-rust/reviewer"]);
    expect(process.exitCode).toBeUndefined();
    const agentPath = path.join(knowledge, "agents", "reviewer.md");
    expect(fs.readFileSync(agentPath, "utf8")).toContain("name: reviewer");
    expect(fs.readFileSync(agentPath, "utf8")).toContain(
      "model: claude-opus-4-7",
    );
    expect(output()).toContain("Provider: claude");
    expect(output()).toContain("No agent was started");
  });

  it("applies a real context descriptor from a registered extension offline", async () => {
    const source = writeSource(root);
    registerExtension(source, false);
    fs.rmSync(source, { recursive: true, force: true });

    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);

    expect(process.exitCode).toBeUndefined();
    expect(
      fs.readFileSync(
        path.join(knowledge, "context-types", "adr.json"),
        "utf8",
      ),
    ).toBe(
      JSON.stringify({ schema: 1, name: "adr", paths: ["docs/adr/*.md"] }),
    );
    expect(output()).toContain("heap context list adr");
    expect(output()).toContain("Compatibility");
  });
});
