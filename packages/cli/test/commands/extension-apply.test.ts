import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";

const mocks = vi.hoisted(() => ({
  readExtensionSpec: vi.fn(),
  readExtensionAgent: vi.fn(),
  readExtensionContext: vi.fn(),
  probePackLocation: vi.fn(),
  registerExtension: vi.fn(),
  unregisterExtension: vi.fn(),
  listExtensions: vi.fn(),
}));

vi.mock("../../src/extensions/registry.js", () => ({
  registerExtension: mocks.registerExtension,
  unregisterExtension: mocks.unregisterExtension,
  listExtensions: mocks.listExtensions,
  readExtensionSpec: mocks.readExtensionSpec,
  readExtensionAgent: mocks.readExtensionAgent,
  readExtensionContext: mocks.readExtensionContext,
}));

vi.mock("../../src/cli/runtime.js", () => ({
  probePackLocation: mocks.probePackLocation,
}));

import { registerExtensionCommands } from "../../src/commands/extension.js";

function walkFiles(root: string): Map<string, string> {
  const files = new Map<string, string>();
  if (!fs.existsSync(root)) return files;
  const visit = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) {
        files.set(path.relative(root, full).split(path.sep).join("/"), fs.readFileSync(full, "utf8"));
      }
    }
  };
  visit(root);
  return files;
}

async function runCli(args: string[]): Promise<void> {
  const program = new Command();
  program.exitOverride();
  registerExtensionCommands(program);
  await program.parseAsync(["node", "heap", ...args]);
}

describe("extension apply", () => {
  let tmpDir: string;
  let businessRoot: string;
  let knowledgeRoot: string;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "heap-extension-apply-"));
    businessRoot = path.join(tmpDir, "project");
    knowledgeRoot = path.join(businessRoot, ".heap");
    fs.mkdirSync(knowledgeRoot, { recursive: true });
    fs.writeFileSync(path.join(knowledgeRoot, "config.yaml"), "# config\n");
    vi.spyOn(process, "cwd").mockReturnValue(businessRoot);
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.exitCode = undefined;
    mocks.readExtensionSpec.mockReset();
    mocks.readExtensionAgent.mockReset();
    mocks.readExtensionContext.mockReset();
    mocks.probePackLocation.mockReset();
    mocks.probePackLocation.mockReturnValue({
      status: "shared",
      businessRoot,
      knowledgeRoot,
    });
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

  function makeSpec(
    files: Record<string, string>,
    fingerprint = "spec-fp-1",
  ): { files: Record<string, string>; fingerprint: string } {
    return { files, fingerprint };
  }

  function agentContent(
    name: string,
    provider = "codex",
    model = "gpt-5",
  ): string {
    return `---\nname: ${name}\ndescription: Reviewer\nprovider: ${provider}\nmodel: ${model}\n---\n\nReview carefully.\n`;
  }

  it("applies missing spec files in a single repo and is idempotent", async () => {
    fs.mkdirSync(path.join(knowledgeRoot, "spec", "backend"), { recursive: true });
    fs.writeFileSync(
      path.join(knowledgeRoot, "spec", "backend", "index.md"),
      "# backend\n",
    );
    fs.writeFileSync(
      path.join(knowledgeRoot, "spec", "user-notes.md"),
      "keep me\n",
    );
    mocks.readExtensionSpec.mockReturnValue(
      makeSpec({
        "backend/index.md": "# backend\n",
        "backend/api.md": "# api\n",
      }),
    );

    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);

    expect(process.exitCode).toBeUndefined();
    expect(output()).toContain("Entry: ext:heap-rust/backend");
    expect(output()).toContain("Target:");
    expect(output()).toContain("backend/api.md");
    expect(
      fs.readFileSync(path.join(knowledgeRoot, "spec", "backend", "api.md"), "utf8"),
    ).toBe("# api\n");
    expect(
      fs.readFileSync(path.join(knowledgeRoot, "spec", "user-notes.md"), "utf8"),
    ).toBe("keep me\n");
    const before = walkFiles(businessRoot);

    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);

    expect(process.exitCode).toBeUndefined();
    expect(output()).toContain("0 created, 2 unchanged");
    expect(walkFiles(businessRoot)).toEqual(before);
  });

  it("applies a monorepo spec only to the requested package", async () => {
    fs.writeFileSync(
      path.join(knowledgeRoot, "config.yaml"),
      [
        "packages:",
        "  api:",
        "    path: packages/api",
        "  web:",
        "    path: packages/web",
        "default_package: web",
        "",
      ].join("\n"),
    );
    fs.mkdirSync(path.join(knowledgeRoot, "spec", "web", "backend"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(knowledgeRoot, "spec", "web", "backend", "index.md"),
      "# web spec\n",
    );
    const before = walkFiles(businessRoot);
    mocks.readExtensionSpec.mockReturnValue(
      makeSpec({
        "backend/index.md": "# api spec\n",
        "backend/api.md": "# api\n",
      }),
    );

    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
      "--package",
      "api",
    ]);

    expect(process.exitCode).toBeUndefined();
    expect(output()).toContain("Package: api");
    expect(
      fs.readFileSync(
        path.join(knowledgeRoot, "spec", "api", "backend", "index.md"),
        "utf8",
      ),
    ).toBe("# api spec\n");
    expect(
      fs.readFileSync(
        path.join(knowledgeRoot, "spec", "api", "backend", "api.md"),
        "utf8",
      ),
    ).toBe("# api\n");
    expect(
      fs.readFileSync(
        path.join(knowledgeRoot, "spec", "web", "backend", "index.md"),
        "utf8",
      ),
    ).toBe("# web spec\n");
    expect(
      fs.existsSync(path.join(knowledgeRoot, "spec", "web", "backend", "api.md")),
    ).toBe(false);
    const after = walkFiles(businessRoot);
    before.delete(".heap/spec/web/backend/index.md");
    expect([...after.keys()].sort()).toEqual(
      [
        ...before.keys(),
        ".heap/spec/api/backend/api.md",
        ".heap/spec/api/backend/index.md",
        ".heap/spec/web/backend/index.md",
      ].sort(),
    );
  });

  it("uses default_package and rejects invalid or ambiguous package selection", async () => {
    fs.writeFileSync(
      path.join(knowledgeRoot, "config.yaml"),
      [
        "packages:",
        "  api:",
        "    path: packages/api",
        "  web:",
        "    path: packages/web",
        "default_package: web",
        "",
      ].join("\n"),
    );
    mocks.readExtensionSpec.mockReturnValue(
      makeSpec({ "backend/index.md": "# default pkg\n" }),
    );

    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);
    expect(process.exitCode).toBeUndefined();
    expect(
      fs.existsSync(
        path.join(knowledgeRoot, "spec", "web", "backend", "index.md"),
      ),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(knowledgeRoot, "spec", "api", "backend", "index.md"),
      ),
    ).toBe(false);

    errorSpy.mockClear();
    logSpy.mockClear();
    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
      "--package",
      "missing",
    ]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("Unknown package 'missing'");
    expect(output()).toContain("api, web");

    fs.writeFileSync(path.join(knowledgeRoot, "config.yaml"), "# config\n");
    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
      "--package",
      "api",
    ]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("single-repo");
    expect(
      fs.existsSync(path.join(knowledgeRoot, "spec", "api")),
    ).toBe(false);
  });

  it("rejects a monorepo apply without a default package unless --package is given", async () => {
    fs.writeFileSync(
      path.join(knowledgeRoot, "config.yaml"),
      ["packages:", "  api:", "    path: packages/api", ""].join("\n"),
    );
    mocks.readExtensionSpec.mockReturnValue(
      makeSpec({ "backend/index.md": "# api\n" }),
    );

    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);

    expect(process.exitCode).toBe(1);
    expect(output()).toContain("Specify --package");
    expect(output()).toContain("api");
    expect(fs.existsSync(path.join(knowledgeRoot, "spec"))).toBe(false);
  });

  it("preflights all conflicts before writing any spec file", async () => {
    fs.mkdirSync(path.join(knowledgeRoot, "spec", "backend"), { recursive: true });
    fs.writeFileSync(
      path.join(knowledgeRoot, "spec", "backend", "index.md"),
      "original\n",
    );
    mocks.readExtensionSpec.mockReturnValue(
      makeSpec({
        "backend/api.md": "# api\n",
        "backend/index.md": "replacement\n",
      }),
    );

    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);

    expect(process.exitCode).toBe(1);
    expect(output()).toContain("backend/index.md");
    expect(output()).toContain("differs from extension content");
    expect(output()).toContain("no files were written:\n  - ");
    expect(output()).not.toContain("no files were written:?");
    expect(
      fs.readFileSync(
        path.join(knowledgeRoot, "spec", "backend", "index.md"),
        "utf8",
      ),
    ).toBe("original\n");
    expect(
      fs.existsSync(path.join(knowledgeRoot, "spec", "backend", "api.md")),
    ).toBe(false);
  });

  it("rejects symlinked ancestors, symlinked targets, and hard-linked targets", async () => {
    mocks.readExtensionSpec.mockReturnValue(
      makeSpec({ "backend/index.md": "# ext\n" }),
    );
    const outside = path.join(tmpDir, "outside");
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(knowledgeRoot, "spec"));

    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("symlinked target parent");
    expect(fs.existsSync(path.join(outside, "backend", "index.md"))).toBe(false);

    fs.unlinkSync(path.join(knowledgeRoot, "spec"));
    fs.mkdirSync(path.join(knowledgeRoot, "spec", "backend"), { recursive: true });
    const outsideFile = path.join(outside, "target.md");
    fs.writeFileSync(outsideFile, "# ext\n");
    fs.symlinkSync(
      outsideFile,
      path.join(knowledgeRoot, "spec", "backend", "index.md"),
    );
    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("symlink target");

    fs.unlinkSync(path.join(knowledgeRoot, "spec", "backend", "index.md"));
    fs.linkSync(
      outsideFile,
      path.join(knowledgeRoot, "spec", "backend", "index.md"),
    );
    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("hard-linked target");
    expect(fs.readFileSync(outsideFile, "utf8")).toBe("# ext\n");
  });

  it("rolls back newly created files and directories on write failure", async () => {
    fs.mkdirSync(path.join(knowledgeRoot, "spec"), { recursive: true });
    fs.writeFileSync(
      path.join(knowledgeRoot, "spec", "unrelated.md"),
      "unrelated\n",
    );
    mocks.readExtensionSpec.mockReturnValue(
      makeSpec({
        "backend/index.md": "# one\n",
        "backend/api.md": "# two\n",
      }),
    );
    const originalWriteSync = fs.writeSync;
    let writes = 0;
    vi.spyOn(fs, "writeSync").mockImplementation(((
      ...args: Parameters<typeof fs.writeSync>
    ) => {
      writes += 1;
      if (writes === 2) throw new Error("simulated write failure");
      return (originalWriteSync as (...inner: unknown[]) => number)(...args);
    }) as typeof fs.writeSync);

    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);

    expect(process.exitCode).toBe(1);
    expect(output()).toContain("simulated write failure");
    expect(
      fs.readFileSync(path.join(knowledgeRoot, "spec", "unrelated.md"), "utf8"),
    ).toBe("unrelated\n");
    expect(fs.existsSync(path.join(knowledgeRoot, "spec", "backend"))).toBe(false);
  });

  it("aborts when the extension snapshot changes after preview", async () => {
    mocks.readExtensionSpec
      .mockReturnValueOnce(makeSpec({ "backend/index.md": "# one\n" }, "fp-1"))
      .mockReturnValueOnce(makeSpec({ "backend/index.md": "# two\n" }, "fp-2"));

    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);

    expect(process.exitCode).toBe(1);
    expect(output()).toContain("changed after preview");
    expect(fs.existsSync(path.join(knowledgeRoot, "spec"))).toBe(false);
  });

  it("rejects unsafe spec paths and non-extension references before writing", async () => {
    await runCli(["extension", "apply", "spec", "heap-rust/backend"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("expected ext:<id>/<entry>");
    expect(mocks.readExtensionSpec).not.toHaveBeenCalled();
    expect(mocks.probePackLocation).not.toHaveBeenCalled();

    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    mocks.readExtensionSpec.mockReturnValue(
      makeSpec({ "../escape.md": "# bad\n" }),
    );
    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("Unsafe spec file");
    expect(fs.existsSync(path.join(knowledgeRoot, "escape.md"))).toBe(false);
    expect(fs.existsSync(path.join(businessRoot, "escape.md"))).toBe(false);
  });

  it("rejects symlinked, hard-linked, and non-regular project config files", async () => {
    const configPath = path.join(knowledgeRoot, "config.yaml");
    const outside = path.join(tmpDir, "outside-config.yaml");
    fs.writeFileSync(outside, "# outside\n");
    fs.unlinkSync(configPath);
    fs.symlinkSync(outside, configPath);
    mocks.readExtensionSpec.mockReturnValue(
      makeSpec({ "backend/index.md": "# ext\n" }),
    );
    await runCli(["extension", "apply", "spec", "ext:heap-rust/backend"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("symlink project config.yaml");
    expect(fs.existsSync(path.join(knowledgeRoot, "spec"))).toBe(false);

    fs.unlinkSync(configPath);
    fs.linkSync(outside, configPath);
    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    await runCli(["extension", "apply", "spec", "ext:heap-rust/backend"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("hard-linked project config.yaml");
    expect(fs.existsSync(path.join(knowledgeRoot, "spec"))).toBe(false);

    fs.unlinkSync(configPath);
    fs.mkdirSync(configPath);
    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    await runCli(["extension", "apply", "spec", "ext:heap-rust/backend"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("non-regular project config.yaml");
    expect(fs.existsSync(path.join(knowledgeRoot, "spec"))).toBe(false);
  });

  it("supports private empty-spec projects without config.yaml and checks identity", async () => {
    const privateKnowledge = path.join(tmpDir, "knowledge");
    fs.mkdirSync(privateKnowledge, { recursive: true });
    mocks.probePackLocation.mockReturnValue({
      status: "private",
      businessRoot,
      knowledgeRoot: privateKnowledge,
    });
    mocks.readExtensionSpec.mockReturnValue(
      makeSpec({ "backend/index.md": "# private spec\n" }),
    );
    const before = walkFiles(businessRoot);

    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);

    expect(process.exitCode).toBeUndefined();
    expect(
      fs.readFileSync(
        path.join(privateKnowledge, "spec", "backend", "index.md"),
        "utf8",
      ),
    ).toBe("# private spec\n");
    expect(walkFiles(businessRoot)).toEqual(before);
    expect(output()).toContain("external knowledge root (spec)");
    expect(output()).toContain("+ create spec/backend/index.md");
    expect(output()).not.toContain(privateKnowledge);

    const otherKnowledge = path.join(tmpDir, "other-knowledge");
    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    mocks.probePackLocation
      .mockReturnValueOnce({
        status: "private",
        businessRoot,
        knowledgeRoot: privateKnowledge,
      })
      .mockReturnValueOnce({
        status: "private",
        businessRoot,
        knowledgeRoot: otherKnowledge,
      });
    mocks.readExtensionSpec.mockClear();
    mocks.readExtensionSpec.mockReturnValue(
      makeSpec({ "frontend/index.md": "# must not write\n" }),
    );
    await runCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/frontend",
    ]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("changed");
    expect(
      fs.existsSync(path.join(privateKnowledge, "spec", "frontend")),
    ).toBe(false);
    expect(fs.existsSync(path.join(otherKnowledge, "spec"))).toBe(false);
  });

  it("applies agent definitions with entry/provider preview and no host side effects", async () => {
    fs.mkdirSync(path.join(knowledgeRoot, "agents"), { recursive: true });
    fs.writeFileSync(
      path.join(knowledgeRoot, "agents", "implement.md"),
      "---\nname: implement\nprovider: claude\n---\n\nExisting.\n",
    );
    const content = agentContent("reviewer", "codex", "gpt-5");
    mocks.readExtensionAgent.mockReturnValue({
      name: "reviewer",
      content,
      provider: "codex",
      fingerprint: "agent-fp-1",
    });
    const before = walkFiles(businessRoot);

    await runCli([
      "extension",
      "apply",
      "agent",
      "ext:heap-rust/reviewer",
    ]);

    expect(process.exitCode).toBeUndefined();
    expect(output()).toContain("Entry: ext:heap-rust/reviewer");
    expect(output()).toContain("Agent: reviewer");
    expect(output()).toContain("Provider: codex");
    expect(output()).toContain("agents/reviewer.md");
    expect(output()).toContain("No agent was started");
    expect(
      fs.readFileSync(
        path.join(knowledgeRoot, "agents", "reviewer.md"),
        "utf8",
      ),
    ).toBe(content);
    expect(
      fs.readFileSync(
        path.join(knowledgeRoot, "agents", "implement.md"),
        "utf8",
      ),
    ).toContain("Existing.");
    const after = walkFiles(businessRoot);
    expect([...after.keys()].sort()).toEqual(
      [...before.keys(), ".heap/agents/reviewer.md"].sort(),
    );
    expect(fs.existsSync(path.join(businessRoot, ".claude"))).toBe(false);
    expect(fs.existsSync(path.join(businessRoot, ".codex"))).toBe(false);

    const secondBefore = walkFiles(businessRoot);
    logSpy.mockClear();
    await runCli([
      "extension",
      "apply",
      "agent",
      "ext:heap-rust/reviewer",
    ]);
    expect(process.exitCode).toBeUndefined();
    expect(output()).toContain("already up to date");
    expect(walkFiles(businessRoot)).toEqual(secondBefore);
  });

  it("protects existing agent conflicts and rejects unsafe metadata", async () => {
    fs.mkdirSync(path.join(knowledgeRoot, "agents"), { recursive: true });
    fs.writeFileSync(
      path.join(knowledgeRoot, "agents", "reviewer.md"),
      "---\nname: reviewer\nprovider: claude\n---\n\nOriginal.\n",
    );
    mocks.readExtensionAgent.mockReturnValue({
      name: "reviewer",
      content: agentContent("reviewer", "claude", "claude-opus-4-7"),
      provider: "claude",
      fingerprint: "agent-fp-1",
    });
    await runCli([
      "extension",
      "apply",
      "agent",
      "ext:heap-rust/reviewer",
    ]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("agents/reviewer.md");
    expect(output()).toContain("differs from extension content");
    expect(
      fs.readFileSync(
        path.join(knowledgeRoot, "agents", "reviewer.md"),
        "utf8",
      ),
    ).toContain("Original.");

    fs.unlinkSync(path.join(knowledgeRoot, "agents", "reviewer.md"));
    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    mocks.readExtensionAgent.mockReturnValue({
      name: "reviewer",
      content: agentContent("reviewer", "claude"),
      provider: "gemini",
      fingerprint: "fp",
    });
    await runCli([
      "extension",
      "apply",
      "agent",
      "ext:heap-rust/reviewer",
    ]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("Unsupported agent provider");
    expect(
      fs.existsSync(path.join(knowledgeRoot, "agents", "reviewer.md")),
    ).toBe(false);

    const readerErrors = [
      "Invalid YAML: unsupported mapping key '__proto__'",
      "agent name 'other' must match entry id 'reviewer'",
      "unsafe or invalid model 'bad model;rm'",
    ];
    for (const expected of readerErrors) {
      process.exitCode = undefined;
      logSpy.mockClear();
      errorSpy.mockClear();
      mocks.readExtensionAgent.mockImplementationOnce(() => {
        throw new Error(expected);
      });
      await runCli([
        "extension",
        "apply",
        "agent",
        "ext:heap-rust/reviewer",
      ]);
      expect(process.exitCode, expected).toBe(1);
      expect(output(), expected).toContain(expected);
      expect(
        fs.existsSync(path.join(knowledgeRoot, "agents", "reviewer.md")),
      ).toBe(false);
    }
  });

  it("writes private agent definitions to the knowledge root and aborts changed snapshots", async () => {
    const privateKnowledge = path.join(tmpDir, "knowledge");
    fs.mkdirSync(privateKnowledge, { recursive: true });
    mocks.probePackLocation.mockReturnValue({
      status: "private",
      businessRoot,
      knowledgeRoot: privateKnowledge,
    });
    const content = agentContent("reviewer", "claude");
    mocks.readExtensionAgent.mockReturnValue({
      name: "reviewer",
      content,
      provider: "claude",
      fingerprint: "agent-fp-1",
    });
    const before = walkFiles(businessRoot);

    await runCli([
      "extension",
      "apply",
      "agent",
      "ext:heap-rust/reviewer",
    ]);
    expect(process.exitCode).toBeUndefined();
    expect(
      fs.readFileSync(
        path.join(privateKnowledge, "agents", "reviewer.md"),
        "utf8",
      ),
    ).toBe(content);
    expect(walkFiles(businessRoot)).toEqual(before);
    expect(output()).toContain("external knowledge root (agents)");
    expect(output()).toContain("agents/reviewer.md");
    expect(output()).not.toContain(privateKnowledge);

    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    mocks.readExtensionAgent
      .mockReturnValueOnce({
        name: "reviewer",
        content: agentContent("reviewer", "claude"),
        provider: "claude",
        fingerprint: "fp-1",
      })
      .mockReturnValueOnce({
        name: "reviewer",
        content: agentContent("reviewer", "codex"),
        provider: "codex",
        fingerprint: "fp-2",
      });
    await runCli([
      "extension",
      "apply",
      "agent",
      "ext:heap-rust/reviewer",
    ]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("changed after preview");
    expect(
      fs.readFileSync(
        path.join(privateKnowledge, "agents", "reviewer.md"),
        "utf8",
      ),
    ).toBe(content);
  });

  it("rejects unsupported apply kinds", async () => {
    await runCli([
      "extension",
      "apply",
      "workflow",
      "ext:heap-rust/review",
    ]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("Unsupported extension entry kind 'workflow'");
    expect(output()).toContain("spec, agent, context");
    expect(mocks.probePackLocation).not.toHaveBeenCalled();
  });
});
