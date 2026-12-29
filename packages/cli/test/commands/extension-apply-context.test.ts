import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";

const mocks = vi.hoisted(() => ({
  readExtensionContext: vi.fn(),
  probePackLocation: vi.fn(),
  registerExtension: vi.fn(),
  unregisterExtension: vi.fn(),
  listExtensions: vi.fn(),
  readExtensionSpec: vi.fn(),
  readExtensionAgent: vi.fn(),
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
        files.set(
          path.relative(root, full).split(path.sep).join("/"),
          fs.readFileSync(full, "utf8"),
        );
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

function descriptor(
  name: string,
  paths: string[] = ["docs/adr/*.md"],
): string {
  return JSON.stringify({ schema: 1, name, paths });
}

describe("extension apply context", () => {
  let tmpDir: string;
  let businessRoot: string;
  let knowledgeRoot: string;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "heap-ext-context-"));
    businessRoot = path.join(tmpDir, "project");
    knowledgeRoot = path.join(businessRoot, ".heap");
    fs.mkdirSync(knowledgeRoot, { recursive: true });
    fs.writeFileSync(path.join(knowledgeRoot, "config.yaml"), "# config\n");
    vi.spyOn(process, "cwd").mockReturnValue(businessRoot);
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.exitCode = undefined;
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

  it("applies a context descriptor idempotently without copying document bodies", async () => {
    fs.mkdirSync(path.join(businessRoot, "docs", "adr"), { recursive: true });
    fs.writeFileSync(
      path.join(businessRoot, "docs", "adr", "0001-first.md"),
      "# First ADR\n",
    );
    const content = descriptor("adr");
    mocks.readExtensionContext.mockReturnValue({
      name: "adr",
      content,
      fingerprint: "ctx-fp-1",
    });
    const before = walkFiles(businessRoot);

    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);

    expect(process.exitCode).toBeUndefined();
    const target = path.join(knowledgeRoot, "context-types", "adr.json");
    expect(fs.readFileSync(target, "utf8")).toBe(content);
    expect(
      fs.readdirSync(path.join(knowledgeRoot, "context-types")),
    ).toEqual(["adr.json"]);
    expect(output()).toContain(".heap/context-types");
    expect(output()).toContain("heap context list adr");
    expect(output()).toContain("heap context show adr --source");
    expect(output()).not.toContain("heap context doctor");
    expect(output()).not.toContain("No document bodies were copied");
    expect(output()).toContain("Compatibility");
    expect(output()).toContain("project-local scripts");
    expect(
      fs.readFileSync(
        path.join(businessRoot, "docs", "adr", "0001-first.md"),
        "utf8",
      ),
    ).toBe("# First ADR\n");
    const after = walkFiles(businessRoot);
    expect([...after.keys()].sort()).toEqual(
      [
        ...before.keys(),
        ".heap/context-types/adr.json",
      ].sort(),
    );

    const secondBefore = walkFiles(businessRoot);
    logSpy.mockClear();
    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);
    expect(process.exitCode).toBeUndefined();
    expect(output()).toContain("unchanged");
    expect(walkFiles(businessRoot)).toEqual(secondBefore);
  });

  it("writes a private project descriptor only to the external knowledge root", async () => {
    const privateKnowledge = path.join(tmpDir, "knowledge");
    fs.mkdirSync(privateKnowledge, { recursive: true });
    mocks.probePackLocation.mockReturnValue({
      status: "private",
      businessRoot,
      knowledgeRoot: privateKnowledge,
    });
    const content = descriptor("adr");
    mocks.readExtensionContext.mockReturnValue({
      name: "adr",
      content,
      fingerprint: "ctx-fp-private",
    });
    const before = walkFiles(businessRoot);

    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);

    expect(process.exitCode).toBeUndefined();
    expect(
      fs.readFileSync(
        path.join(privateKnowledge, "context-types", "adr.json"),
        "utf8",
      ),
    ).toBe(content);
    expect(walkFiles(businessRoot)).toEqual(before);
    expect(output()).toContain("external knowledge root (context-types)");
    expect(output()).toContain("context-types/adr.json");
    expect(output()).not.toContain(privateKnowledge);
    expect(output()).not.toContain("Compatibility");
    expect(output()).not.toContain("Legacy");
  });

  it("protects existing descriptors and aborts changed snapshots without writing", async () => {
    const targetDir = path.join(knowledgeRoot, "context-types");
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, "adr.json"), "{\"original\":true}\n");
    mocks.readExtensionContext.mockReturnValue({
      name: "adr",
      content: descriptor("adr"),
      fingerprint: "ctx-fp-1",
    });

    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("context-types/adr.json");
    expect(output()).toContain("differs from extension content");
    expect(output()).toContain("no files were written");
    expect(fs.readFileSync(path.join(targetDir, "adr.json"), "utf8")).toBe(
      "{\"original\":true}\n",
    );

    fs.unlinkSync(path.join(targetDir, "adr.json"));
    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    mocks.readExtensionContext
      .mockReturnValueOnce({
        name: "adr",
        content: descriptor("adr", ["docs/adr/*.md"]),
        fingerprint: "ctx-fp-1",
      })
      .mockReturnValueOnce({
        name: "adr",
        content: descriptor("adr", ["docs/adr/other/*.md"]),
        fingerprint: "ctx-fp-2",
      });

    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("changed after preview");
    expect(fs.existsSync(path.join(targetDir, "adr.json"))).toBe(false);
  });

  it("enforces the 32 enumerated rule limit while keeping an existing 32nd descriptor idempotent", async () => {
    const typesDir = path.join(knowledgeRoot, "context-types");
    fs.mkdirSync(typesDir, { recursive: true });
    for (let index = 1; index <= 32; index += 1) {
      const name = `case${index}`;
      fs.writeFileSync(
        path.join(typesDir, `${name}.json`),
        descriptor(name, [`docs/case${index}/*.md`]),
      );
    }
    const before = walkFiles(businessRoot);
    mocks.readExtensionContext.mockReturnValue({
      name: "adr",
      content: descriptor("adr"),
      fingerprint: "ctx-fp-adr",
    });

    await runCli(["extension", "apply", "context", "ext:decisions/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("Context rule limit exceeded (32 rules)");
    expect(fs.existsSync(path.join(typesDir, "adr.json"))).toBe(false);
    expect(walkFiles(businessRoot)).toEqual(before);

    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    mocks.readExtensionContext.mockReturnValue({
      name: "case32",
      content: descriptor("case32", ["docs/case32/*.md"]),
      fingerprint: "ctx-fp-case32",
    });
    await runCli(["extension", "apply", "context", "ext:decisions/case32"]);
    expect(process.exitCode).toBeUndefined();
    expect(output()).toContain("unchanged");
    expect(fs.readdirSync(typesDir)).toHaveLength(32);
    expect(walkFiles(businessRoot)).toEqual(before);
  });

  it("counts all declared paths across descriptors toward the rule limit", async () => {
    const typesDir = path.join(knowledgeRoot, "context-types");
    fs.mkdirSync(typesDir, { recursive: true });
    for (const name of ["first", "second"]) {
      const paths = Array.from(
        { length: 16 },
        (_, index) => `docs/${name}/${index}.md`,
      );
      fs.writeFileSync(
        path.join(typesDir, `${name}.json`),
        descriptor(name, paths),
      );
    }
    mocks.readExtensionContext.mockReturnValue({
      name: "adr",
      content: descriptor("adr"),
      fingerprint: "ctx-fp-adr",
    });

    await runCli(["extension", "apply", "context", "ext:decisions/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("Context rule limit exceeded (32 rules)");
    expect(fs.existsSync(path.join(typesDir, "adr.json"))).toBe(false);
  });

  it("does not follow linked or invalid descriptors while counting rules", async () => {
    const typesDir = path.join(knowledgeRoot, "context-types");
    fs.mkdirSync(typesDir, { recursive: true });
    for (let index = 1; index <= 31; index += 1) {
      const name = `case${index}`;
      fs.writeFileSync(
        path.join(typesDir, `${name}.json`),
        descriptor(name, [`docs/case${index}/*.md`]),
      );
    }
    const outside = path.join(tmpDir, "outside.json");
    const outsideContent = descriptor("case32", ["docs/case32/*.md"]);
    fs.writeFileSync(outside, outsideContent);
    fs.symlinkSync(outside, path.join(typesDir, "case32.json"));
    fs.writeFileSync(
      path.join(typesDir, "invalid.json"),
      '{"schema":1,"name":"invalid","paths":["docs/adr/*.md"],"extra":true}',
    );
    mocks.readExtensionContext.mockReturnValue({
      name: "adr",
      content: descriptor("adr"),
      fingerprint: "ctx-fp-adr",
    });

    await runCli(["extension", "apply", "context", "ext:decisions/adr"]);
    expect(process.exitCode).toBeUndefined();
    expect(fs.existsSync(path.join(typesDir, "adr.json"))).toBe(true);
    expect(fs.lstatSync(path.join(typesDir, "case32.json")).isSymbolicLink()).toBe(
      true,
    );
    expect(fs.readFileSync(outside, "utf8")).toBe(outsideContent);
  });

  it("rejects invalid descriptors before writing", async () => {
    const cases: {
      entry?: string;
      content: string;
      expected: string;
    }[] = [
      {
        content:
          '{"schema":1,"name":"adr","paths":["docs/adr/*.md"],"extra":true}',
        expected: "unknown field 'extra'",
      },
      {
        content: '{"schema":1,"name":"adr"}',
        expected: "missing required field 'paths'",
      },
      {
        content:
          '{"schema":1,"name":"adr","name":"adr","paths":["docs/adr/*.md"]}',
        expected: "duplicate key",
      },
      {
        content: descriptor("other"),
        expected: "must match entry id 'adr'",
      },
      {
        entry: "agents",
        content: descriptor("agents"),
        expected: "is reserved",
      },
      {
        content: descriptor(
          "adr",
          Array.from({ length: 17 }, (_, index) => `docs/adr/${index}.md`),
        ),
        expected: "too many paths",
      },
      {
        content: descriptor("adr", ["docs/adr/A.md", "docs/adr/a.md"]),
        expected: "duplicate or case-colliding path",
      },
      {
        content: descriptor("adr", []),
        expected: "non-empty list",
      },
      {
        content: descriptor("adr", ["../escape.md"]),
        expected: "path traversal",
      },
      {
        content: descriptor("adr", [".hidden/file.md"]),
        expected: "hidden path segment",
      },
      {
        content: descriptor("adr", ["node_modules/pkg/readme.md"]),
        expected: "reserved directory",
      },
      {
        content: descriptor("adr", ["docs/CON.md"]),
        expected: "Windows device name",
      },
      {
        content: descriptor("adr", ["docs/adr./file.md"]),
        expected: "trailing dot",
      },
      {
        content: descriptor("adr", ["docs/adr/readme.txt"]),
        expected: "only lowercase .md files are allowed",
      },
      {
        content: descriptor("adr", ["docs/*/adr.md"]),
        expected: "only a final '*.md' wildcard is allowed",
      },
      {
        content: descriptor("adr", ["*.md"]),
        expected: "wildcard requires a fixed parent directory",
      },
      {
        content: descriptor("adr", ["AGENTS.md"]),
        expected: "reserved context or native instruction file",
      },
      {
        content: descriptor("adr", ["docs/CLAUDE.md"]),
        expected: "reserved context or native instruction file",
      },
      {
        content: descriptor("adr", ["docs/GEMINI.md"]),
        expected: "reserved context or native instruction file",
      },
      {
        content: descriptor("adr", ["docs/PROJECT.md"]),
        expected: "reserved context or native instruction file",
      },
      {
        content: descriptor("adr", [`docs/${"a".repeat(251)}.md`]),
        expected: "exceeds the 256-character limit",
      },
      {
        content: descriptor("adr", ["docs/文档/adr.md"]),
        expected: "path must be ASCII",
      },
    ];

    for (const testCase of cases) {
      const entry = testCase.entry ?? "adr";
      process.exitCode = undefined;
      logSpy.mockClear();
      errorSpy.mockClear();
      mocks.readExtensionContext.mockReturnValue({
        name: entry,
        content: testCase.content,
        fingerprint: "ctx-fp-invalid",
      });
      await runCli([
        "extension",
        "apply",
        "context",
        `ext:heap-rust/${entry}`,
      ]);
      expect(process.exitCode, testCase.expected).toBe(1);
      expect(output(), testCase.expected).toContain(testCase.expected);
      expect(
        fs.existsSync(path.join(knowledgeRoot, "context-types")),
        testCase.expected,
      ).toBe(false);
    }
  });

  it("rejects case-colliding target directories and leaves", async () => {
    mocks.readExtensionContext.mockReturnValue({
      name: "adr",
      content: descriptor("adr"),
      fingerprint: "ctx-fp-1",
    });
    fs.mkdirSync(path.join(knowledgeRoot, "Context-Types"), { recursive: true });

    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("case-colliding target entry");
    expect(output()).toContain(".heap/Context-Types");
    expect(
      fs.existsSync(path.join(knowledgeRoot, "context-types")),
    ).toBe(false);

    fs.rmdirSync(path.join(knowledgeRoot, "Context-Types"));
    fs.mkdirSync(path.join(knowledgeRoot, "context-types"), { recursive: true });
    fs.writeFileSync(
      path.join(knowledgeRoot, "context-types", "ADR.json"),
      descriptor("adr"),
    );
    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();

    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("case-colliding target entry");
    expect(output()).toContain(".heap/context-types/ADR.json");
    expect(
      fs.existsSync(path.join(knowledgeRoot, "context-types", "adr.json")),
    ).toBe(false);
  });

  it("rejects symlinked and hard-linked context targets", async () => {
    mocks.readExtensionContext.mockReturnValue({
      name: "adr",
      content: descriptor("adr"),
      fingerprint: "ctx-fp-1",
    });
    const outside = path.join(tmpDir, "outside");
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(knowledgeRoot, "context-types"));

    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("symlinked target parent");
    expect(fs.existsSync(path.join(outside, "adr.json"))).toBe(false);

    fs.unlinkSync(path.join(knowledgeRoot, "context-types"));
    fs.mkdirSync(path.join(knowledgeRoot, "context-types"), { recursive: true });
    const outsideFile = path.join(outside, "target.json");
    fs.writeFileSync(outsideFile, descriptor("adr"));
    fs.symlinkSync(
      outsideFile,
      path.join(knowledgeRoot, "context-types", "adr.json"),
    );
    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();

    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("symlink target");

    fs.unlinkSync(path.join(knowledgeRoot, "context-types", "adr.json"));
    fs.linkSync(
      outsideFile,
      path.join(knowledgeRoot, "context-types", "adr.json"),
    );
    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();

    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("hard-linked target");
    expect(fs.readFileSync(outsideFile, "utf8")).toBe(descriptor("adr"));
  });

  it("rejects invalid snapshots and registry errors without writing", async () => {
    mocks.readExtensionContext.mockReturnValue({});
    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("returned an invalid snapshot");
    expect(
      fs.existsSync(path.join(knowledgeRoot, "context-types")),
    ).toBe(false);

    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    mocks.readExtensionContext.mockReturnValue({
      name: "other",
      content: descriptor("other"),
      fingerprint: "fp",
    });
    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("must match extension entry id 'adr'");

    process.exitCode = undefined;
    logSpy.mockClear();
    errorSpy.mockClear();
    mocks.readExtensionContext.mockImplementation(() => {
      throw new Error("bad\u001b[31m descriptor");
    });
    await runCli(["extension", "apply", "context", "ext:heap-rust/adr"]);
    expect(process.exitCode).toBe(1);
    expect(output()).toContain("bad?[31m descriptor");
    expect(output()).not.toContain("\u001b");
    expect(
      fs.existsSync(path.join(knowledgeRoot, "context-types")),
    ).toBe(false);
  });
});
