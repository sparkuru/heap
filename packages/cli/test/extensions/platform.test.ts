import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import {
  AI_TOOLS,
  getManagedPaths,
  type AITool,
} from "../../src/types/ai-tools.js";
import {
  listExtensionSnapshots,
  readExtensionPlatform,
  registerExtension,
  validatePlatformDescriptor,
} from "../../src/extensions/registry.js";

const descriptor = {
  schema: 1,
  displayName: "Demo",
  configDir: ".demo",
  instructions: "RULES.md",
};

describe("extension platform descriptors", () => {
  const originalHome = process.env.HOME;
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-platform-test-"));
    process.env.HOME = path.join(root, "home");
    fs.mkdirSync(process.env.HOME);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    fs.rmSync(root, { recursive: true, force: true });
  });

  function writeSource(
    content: string,
    options: { version?: string; entryPath?: string; kind?: string } = {},
  ): string {
    const dir = fs.mkdtempSync(path.join(root, "source-"));
    const entryPath = options.entryPath ?? "platforms/demo.json";
    fs.writeFileSync(
      path.join(dir, "manifest.yaml"),
      stringifyYaml({
        schema: 1,
        id: "tools",
        version: options.version ?? "1.0.0",
        description: "Project platforms",
        entries: [
          { kind: options.kind ?? "platform", id: "demo", path: entryPath },
        ],
      }),
    );
    fs.mkdirSync(path.dirname(path.join(dir, entryPath)), { recursive: true });
    fs.writeFileSync(path.join(dir, entryPath), content);
    return dir;
  }

  it("registers, lists and reads a verified snapshot after the source is gone", () => {
    const source = writeSource(JSON.stringify(descriptor));
    registerExtension(source, false);
    fs.rmSync(source, { recursive: true });

    const listed = listExtensionSnapshots();
    expect(listed.warnings).toEqual([]);
    expect(listed.extensions[0].entries).toEqual([
      { kind: "platform", id: "demo", path: "platforms/demo.json" },
    ]);
    expect(readExtensionPlatform("ext:tools/demo")).toEqual({
      displayName: "Demo",
      configDir: ".demo",
      instructions: "RULES.md",
      fingerprint: listed.extensions[0].fingerprint,
    });
    expect(() => readExtensionPlatform("ext:tools/missing")).toThrow(
      /no platform entry/i,
    );
  });

  it.each([
    [
      "missing schema",
      '{"displayName":"Demo","configDir":".demo","instructions":"RULES.md"}',
    ],
    ["different schema", JSON.stringify({ ...descriptor, schema: 2 })],
    [
      "noncanonical schema",
      '{"schema":1.0,"displayName":"Demo","configDir":".demo","instructions":"RULES.md"}',
    ],
    [
      "duplicate escaped key",
      '{"schema":1,"displayName":"Demo","\\u0064isplayName":"Other","configDir":".demo","instructions":"RULES.md"}',
    ],
    ["extra capability", JSON.stringify({ ...descriptor, command: "run" })],
    ["missing field", '{"schema":1,"displayName":"Demo","configDir":".demo"}'],
    ["YAML instead of JSON", "schema: 1\ndisplayName: Demo\n"],
  ])("rejects %s before registration", (_label, content) => {
    const source = writeSource(content);
    expect(() => registerExtension(source, false)).toThrow(
      /platform descriptor/i,
    );
    expect(listExtensionSnapshots().extensions).toEqual([]);
  });

  it("identifies the invalid platform entry and bundle", () => {
    const source = writeSource(
      JSON.stringify({ ...descriptor, configDir: ".heap" }),
    );
    expect(() => registerExtension(source, false)).toThrow(
      /platform entry 'demo' in extension 'tools'.*reserved/i,
    );
  });

  it("rejects every built-in managed root and the reserved and retired roots, case-insensitively", () => {
    const builtInRoots = Object.keys(AI_TOOLS).flatMap((id) =>
      getManagedPaths(id as AITool).map((managed) => managed.split("/")[0]),
    );
    for (const configDir of [
      ...builtInRoots,
      ".git",
      ".gitignore",
      ".heap",
      ".trellis",
      ".svn",
      ".hg",
      ".bzr",
      ".vscode",
      ".cursor",
      ".gemini",
      ".windsurf",
      ".con",
    ]) {
      expect(() =>
        validatePlatformDescriptor({
          ...descriptor,
          configDir: configDir.toUpperCase(),
        }),
      ).toThrow(/reserved|built-in/i);
    }
  });

  it.each([
    { configDir: "demo" },
    { configDir: "../demo" },
    { configDir: ".demo/sub" },
    { configDir: ".demo\\sub" },
    { configDir: ".demo..other" },
    { configDir: ".demo." },
    { configDir: `.${"a".repeat(64)}` },
    { instructions: "../RULES.md" },
    { instructions: "dir/RULES.md" },
    { instructions: "RULES.md:stream" },
    { instructions: "RULES.md.exe" },
    { instructions: "CON.md" },
    { instructions: ".RULES.md" },
    { instructions: `${"a".repeat(126)}.md` },
    { displayName: "  " },
    { displayName: "Demo\nother" },
    { displayName: "Demo\u202eother" },
    { displayName: "a".repeat(101) },
  ])("rejects unsafe project destination or display values: %j", (change) => {
    expect(() =>
      validatePlatformDescriptor({ ...descriptor, ...change }),
    ).toThrow(/invalid platform descriptor/i);
  });

  it("validates stored ownership fields as well as schema-bearing descriptors", () => {
    const stored = {
      displayName: "示例",
      configDir: ".example-host",
      instructions: "RULES.md",
    };
    expect(validatePlatformDescriptor(stored)).toEqual(stored);
    expect(validatePlatformDescriptor({ schema: 1, ...stored })).toEqual(
      stored,
    );
    expect(
      validatePlatformDescriptor({
        ...stored,
        instructions: `${"a".repeat(125)}.md`,
      }).instructions,
    ).toHaveLength(128);
    expect(() =>
      validatePlatformDescriptor({ ...stored, configDir: ".HEAP" }),
    ).toThrow(/reserved/i);
    expect(() =>
      validatePlatformDescriptor({ ...stored, hooks: true }),
    ).toThrow(/unknown field/i);
  });

  it("refuses an oversized descriptor before opening it, preserving the registered version", () => {
    const original = writeSource(JSON.stringify(descriptor));
    registerExtension(original, false);
    const prior = readExtensionPlatform("ext:tools/demo");

    const replacement = writeSource("", { version: "2.0.0" });
    const file = path.join(replacement, "platforms", "demo.json");
    fs.truncateSync(file, 16 * 1024 + 1);
    const opened: string[] = [];
    const open = fs.openSync.bind(fs);
    vi.spyOn(fs, "openSync").mockImplementation((...args) => {
      opened.push(String(args[0]));
      return open(...args);
    });
    expect(() => registerExtension(replacement, true)).toThrow(
      /oversized|limit/i,
    );
    expect(opened).not.toContain(file);
    vi.restoreAllMocks();
    expect(readExtensionPlatform("ext:tools/demo")).toEqual(prior);
  });

  it("caps platform counts before attempting to load their files", () => {
    const source = writeSource(JSON.stringify(descriptor));
    fs.writeFileSync(
      path.join(source, "manifest.yaml"),
      stringifyYaml({
        schema: 1,
        id: "tools",
        version: "1.0.0",
        description: "Too many",
        entries: Array.from({ length: 65 }, (_, i) => ({
          kind: "platform",
          id: `p${i}`,
          path: `platforms/p${i}.json`,
        })),
      }),
    );
    expect(() => registerExtension(source, false)).toThrow(
      /64-platform limit/i,
    );
  });

  it("rejects invalid paths and unknown kinds rather than falling back to another parser", () => {
    expect(() =>
      registerExtension(
        writeSource(JSON.stringify(descriptor), {
          entryPath: "platforms/demo.md",
        }),
        false,
      ),
    ).toThrow(/JSON descriptor/i);
    expect(() =>
      registerExtension(
        writeSource(JSON.stringify(descriptor), { kind: "future-kind" }),
        false,
      ),
    ).toThrow(/unsupported extension entry kind/i);
  });

  it("rejects a valid-looking descriptor changed inside the selected snapshot", () => {
    const source = writeSource(JSON.stringify(descriptor));
    registerExtension(source, false);
    const fingerprint = listExtensionSnapshots().extensions[0].fingerprint;
    const snapshotFile = path.join(
      os.homedir(),
      ".heap",
      "extensions",
      "bundles",
      "tools",
      "versions",
      fingerprint,
      "platforms",
      "demo.json",
    );
    fs.writeFileSync(
      snapshotFile,
      JSON.stringify({ ...descriptor, displayName: "Other" }),
    );
    expect(() => readExtensionPlatform("ext:tools/demo")).toThrow(
      /fingerprint mismatch/i,
    );
  });
});
