import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import {
  listExtensions,
  listExtensionSnapshots,
  readExtensionContext,
  readExtensionEntry,
  registerExtension,
} from "../../src/extensions/registry.js";

interface EntryOption {
  kind: string;
  id: string;
  path: string;
}

interface SourceOptions {
  entries?: EntryOption[];
  files?: Record<string, string>;
}

function personalRoot(): string {
  return path.join(os.homedir(), ".heap", "extensions", "bundles");
}

function writeSource(
  name: string,
  options: SourceOptions = {},
): { dir: string; entries: EntryOption[]; files: Record<string, string> } {
  const dir = fs.mkdtempSync(path.join(os.homedir(), "..", `heap-ctx-${name}-`));
  const entries = options.entries ?? [];
  const files = options.files ?? {};
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "manifest.yaml"),
    stringifyYaml({
      schema: 1,
      id: name,
      version: "1.0.0",
      description: `Extension ${name}`,
      entries,
    }),
  );
  for (const [file, content] of Object.entries(files)) {
    const fullPath = path.join(dir, ...file.split("/"));
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content);
  }
  return { dir, entries, files };
}

function contextSource(
  id: string,
  name: string,
  paths: string[],
  descriptorPath = `contexts/${name}.json`,
): {
  dir: string;
  entries: EntryOption[];
  files: Record<string, string>;
  descriptor: string;
} {
  const descriptor = JSON.stringify({ schema: 1, name, paths });
  return {
    ...writeSource(id, {
      entries: [{ kind: "context", id: name, path: descriptorPath }],
      files: { [descriptorPath]: descriptor },
    }),
    descriptor,
  };
}

describe("extension context descriptors", () => {
  const originalHome = process.env.HOME;
  let testRoot: string;

  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "heap-context-test-"));
    const fakeHome = path.join(testRoot, "home");
    fs.mkdirSync(fakeHome);
    process.env.HOME = fakeHome;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = originalHome;
    }
    fs.rmSync(testRoot, { recursive: true, force: true });
  });

  it("registers and reads a validated context descriptor after the source is removed", () => {
    const source = contextSource("adr-ext", "adr", ["docs/adr/*.md"]);
    registerExtension(source.dir, false);
    fs.rmSync(source.dir, { recursive: true, force: true });

    const snapshot = listExtensionSnapshots().extensions[0];
    expect(snapshot.entries).toEqual([
      { kind: "context", id: "adr", path: "contexts/adr.json" },
    ]);
    const context = readExtensionContext("ext:adr-ext/adr");
    expect(context).toEqual({
      name: "adr",
      content: source.descriptor,
      fingerprint: snapshot.fingerprint,
    });
    expect(JSON.parse(context.content)).toEqual({
      schema: 1,
      name: "adr",
      paths: ["docs/adr/*.md"],
    });
    expect(
      readExtensionEntry("context", "ext:adr-ext/adr").files[
        "contexts/adr.json"
      ],
    ).toBe(source.descriptor);

    const snapshotFiles: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else snapshotFiles.push(path.relative(personalRoot(), full));
      }
    };
    walk(personalRoot());
    expect(
      snapshotFiles.filter((file) =>
        file.includes(path.join("adr-ext", "versions")),
      ),
    ).toEqual([
      path.join("adr-ext", "versions", snapshot.fingerprint, "contexts", "adr.json"),
      path.join("adr-ext", "versions", snapshot.fingerprint, "manifest.yaml"),
    ]);
    expect(
      snapshotFiles.some(
        (file) =>
          file.includes(path.join("adr-ext", "versions")) &&
          file.endsWith(".md"),
      ),
    ).toBe(false);
  });

  it("accepts exact Markdown files and multiple distinct paths", () => {
    const source = contextSource("multi-context", "adr", [
      "docs/adr/*.md",
      "notes/decisions/README-001.md",
      "design/ADR-2.md",
    ]);
    registerExtension(source.dir, false);
    const context = readExtensionContext("ext:multi-context/adr");
    expect(JSON.parse(context.content).paths).toEqual([
      "docs/adr/*.md",
      "notes/decisions/README-001.md",
      "design/ADR-2.md",
    ]);
  });

  it("accepts a valid JSON escape in the schema key", () => {
    const source = contextSource("escaped-schema-context", "adr", [
      "docs/adr/*.md",
    ]);
    const descriptor =
      '{"\\u0073chema":1,"name":"adr","paths":["docs/adr/*.md"]}';
    fs.writeFileSync(
      path.join(source.dir, "contexts", "adr.json"),
      descriptor,
    );
    registerExtension(source.dir, false);
    expect(readExtensionContext("ext:escaped-schema-context/adr").content).toBe(
      descriptor,
    );
  });

  it("rejects strict JSON violations and extra or missing fields before writing", () => {
    const cases: { name: string; descriptor: string; pattern: RegExp }[] = [
      {
        name: "duplicate-key",
        descriptor:
          '{"schema":1,"schema":1,"name":"adr","paths":["docs/adr/*.md"]}',
        pattern: /duplicate key/i,
      },
      {
        name: "escaped-duplicate-key",
        descriptor:
          '{"schema":1,"\\u006eame":"adr","name":"adr","paths":["docs/adr/*.md"]}',
        pattern: /duplicate key/i,
      },
      {
        name: "trailing-comma",
        descriptor:
          '{"schema":1,"name":"adr","paths":["docs/adr/*.md",]}',
        pattern: /Invalid JSON/i,
      },
      {
        name: "comment",
        descriptor:
          '{"schema":1,"name":"adr","paths":["docs/adr/*.md"]} // note',
        pattern: /Invalid JSON|trailing/i,
      },
      {
        name: "extra-field",
        descriptor:
          '{"schema":1,"name":"adr","paths":["docs/adr/*.md"],"extra":true}',
        pattern: /unknown field 'extra'/i,
      },
      {
        name: "missing-paths",
        descriptor: '{"schema":1,"name":"adr"}',
        pattern: /missing required field 'paths'/i,
      },
      {
        name: "bad-schema",
        descriptor: '{"schema":2,"name":"adr","paths":["docs/adr/*.md"]}',
        pattern: /schema must be 1/i,
      },
      {
        name: "float-schema",
        descriptor: '{"schema":1.0,"name":"adr","paths":["docs/adr/*.md"]}',
        pattern: /schema must be 1/i,
      },
      {
        name: "exponent-schema",
        descriptor: '{"schema":1e0,"name":"adr","paths":["docs/adr/*.md"]}',
        pattern: /schema must be 1/i,
      },
      {
        name: "upper-exponent-schema",
        descriptor: '{"schema":1E+0,"name":"adr","paths":["docs/adr/*.md"]}',
        pattern: /schema must be 1/i,
      },
      {
        name: "trailing-content",
        descriptor:
          '{"schema":1,"name":"adr","paths":["docs/adr/*.md"]} {"schema":1}',
        pattern: /Invalid JSON/i,
      },
      {
        name: "non-object",
        descriptor: '["schema",1]',
        pattern: /JSON object/i,
      },
      {
        name: "oversized",
        descriptor: `${JSON.stringify({
          schema: 1,
          name: "adr",
          paths: ["docs/adr/*.md"],
        })}${" ".repeat(16 * 1024)}`,
        pattern: /16384-byte limit/i,
      },
    ];

    for (const testCase of cases) {
      const source = contextSource(
        testCase.name,
        "adr",
        ["docs/adr/*.md"],
      );
      fs.writeFileSync(
        path.join(source.dir, "contexts", "adr.json"),
        testCase.descriptor,
      );
      expect(
        () => registerExtension(source.dir, false),
        testCase.name,
      ).toThrow(testCase.pattern);
    }
    expect(fs.existsSync(path.join(os.homedir(), ".heap"))).toBe(false);
    expect(listExtensions()).toEqual({ extensions: [], warnings: [] });
  });

  it("rejects invalid or reserved context names", () => {
    const cases: {
      label: string;
      descriptorName: string;
      entryId: string;
      pattern: RegExp;
    }[] = [
      {
        label: "mismatch",
        descriptorName: "adr",
        entryId: "other",
        pattern: /must match entry id/i,
      },
      {
        label: "uppercase",
        descriptorName: "ADr",
        entryId: "adr",
        pattern: /must match|name/i,
      },
      {
        label: "builtin-project",
        descriptorName: "project",
        entryId: "project",
        pattern: /reserved/i,
      },
      {
        label: "builtin-workspace",
        descriptorName: "workspace",
        entryId: "workspace",
        pattern: /reserved/i,
      },
      {
        label: "reserved-claude",
        descriptorName: "claude",
        entryId: "claude",
        pattern: /reserved/i,
      },
      {
        label: "reserved-gemini",
        descriptorName: "gemini",
        entryId: "gemini",
        pattern: /reserved/i,
      },
      {
        label: "reserved-docs",
        descriptorName: "docs",
        entryId: "docs",
        pattern: /reserved/i,
      },
      {
        label: "reserved-common",
        descriptorName: "common",
        entryId: "common",
        pattern: /reserved/i,
      },
      {
        label: "reserved-default",
        descriptorName: "default",
        entryId: "default",
        pattern: /reserved/i,
      },
      {
        label: "reserved-list",
        descriptorName: "list",
        entryId: "list",
        pattern: /reserved/i,
      },
      {
        label: "reserved-windows-device",
        descriptorName: "con",
        entryId: "con",
        pattern: /reserved/i,
      },
      {
        label: "bad name",
        descriptorName: "adr",
        entryId: "bad name",
        pattern: /invalid extension entry id|reference/i,
      },
    ];

    for (const testCase of cases) {
      const source = contextSource(
        "reserved-case",
        testCase.descriptorName,
        ["docs/adr/*.md"],
        "contexts/adr.json",
      );
      fs.writeFileSync(
        path.join(source.dir, "manifest.yaml"),
        stringifyYaml({
          schema: 1,
          id: "reserved-case",
          version: "1.0.0",
          description: "Reserved names",
          entries: [
            {
              kind: "context",
              id: testCase.entryId,
              path: "contexts/adr.json",
            },
          ],
        }),
      );
      fs.writeFileSync(
        path.join(source.dir, "contexts", "adr.json"),
        JSON.stringify({
          schema: 1,
          name: testCase.descriptorName,
          paths: ["docs/adr/*.md"],
        }),
      );
      expect(
        () => registerExtension(source.dir, false),
        testCase.label,
      ).toThrow(testCase.pattern);
    }
    expect(fs.existsSync(path.join(os.homedir(), ".heap"))).toBe(false);
  });

  it("rejects unsafe, colliding, non-Markdown, and reserved path rules", () => {
    const cases: { label: string; paths: unknown; pattern: RegExp }[] = [
      { label: "empty", paths: [], pattern: /non-empty list/i },
      {
        label: "too-many",
        paths: Array.from({ length: 17 }, (_, index) => `docs/adr/${index}.md`),
        pattern: /too many paths/i,
      },
      {
        label: "duplicate",
        paths: ["docs/adr/*.md", "docs/adr/*.md"],
        pattern: /duplicate or case-colliding/i,
      },
      {
        label: "case-collision",
        paths: ["docs/adr/One.md", "docs/adr/one.md"],
        pattern: /duplicate or case-colliding/i,
      },
      { label: "too-long", paths: [`docs/${"a".repeat(252)}.md`], pattern: /256-character limit/i },
      { label: "non-ascii", paths: ["docs/咚.md"], pattern: /ASCII/i },
      { label: "backslash", paths: ["docs\\adr\\x.md"], pattern: /unsafe relative path/i },
      { label: "absolute", paths: ["/etc/adr.md"], pattern: /unsafe relative path/i },
      { label: "drive", paths: ["C:/adr.md"], pattern: /unsafe relative path/i },
      { label: "traversal", paths: ["docs/../adr.md"], pattern: /traversal/i },
      { label: "hidden", paths: ["docs/.adr/x.md"], pattern: /hidden/i },
      { label: "git-dir", paths: [".git/adr.md"], pattern: /hidden|reserved/i },
      { label: "node-modules", paths: ["node_modules/pkg/readme-note.md"], pattern: /reserved directory/i },
      { label: "trailing-dot", paths: ["docs/adr./x.md"], pattern: /trailing dot/i },
      { label: "windows-device", paths: ["docs/CON.md"], pattern: /Windows device/i },
      { label: "non-markdown", paths: ["docs/adr/x.txt"], pattern: /\.md files/i },
      { label: "wildcard-middle", paths: ["docs/*/x.md"], pattern: /wildcard|invalid path segment/i },
      { label: "wildcard-root", paths: ["*.md"], pattern: /fixed parent directory/i },
      { label: "partial-wildcard", paths: ["docs/adr/foo*.md"], pattern: /wildcard|invalid path segment/i },
      { label: "agents-reserved", paths: ["docs/AGENTS.md"], pattern: /reserved/i },
      { label: "claude-reserved", paths: ["CLAUDE.md"], pattern: /reserved/i },
      { label: "gemini-reserved", paths: ["notes/gemini.MD"], pattern: /reserved/i },
      { label: "project-reserved", paths: ["docs/PROJECT.md"], pattern: /reserved/i },
      { label: "agents-local-reserved", paths: ["docs/agents.local.md"], pattern: /reserved/i },
      { label: "context-reserved", paths: ["docs/context.md"], pattern: /reserved/i },
      { label: "codebuddy-reserved", paths: ["docs/CODEBUDDY.md"], pattern: /reserved/i },
      { label: "uppercase-extension", paths: ["docs/adr/ADR-1.MD"], pattern: /\.md/i },
      { label: "non-string", paths: [42], pattern: /non-empty string/i },
    ];

    for (const testCase of cases) {
      const source = contextSource("path-case", "adr", ["docs/adr/*.md"]);
      fs.writeFileSync(
        path.join(source.dir, "contexts", "adr.json"),
        JSON.stringify({
          schema: 1,
          name: "adr",
          paths: testCase.paths,
        }),
      );
      expect(
        () => registerExtension(source.dir, false),
        testCase.label,
      ).toThrow(testCase.pattern);
    }
    expect(fs.existsSync(path.join(os.homedir(), ".heap"))).toBe(false);
  });

  it("rejects a context descriptor path that is not a JSON descriptor", () => {
    const source = writeSource("wrong-descriptor", {
      entries: [
        { kind: "context", id: "adr", path: "contexts/adr.md" },
      ],
      files: {
        "contexts/adr.md": JSON.stringify({
          schema: 1,
          name: "adr",
          paths: ["docs/adr/*.md"],
        }),
      },
    });
    expect(() => registerExtension(source.dir, false)).toThrow(
      /JSON descriptor/i,
    );
  });

  it("rejects linked descriptors and rejects tampering on read", () => {
    const linked = writeSource("linked-context", {
      entries: [{ kind: "context", id: "adr", path: "contexts/adr.json" }],
    });
    const outside = path.join(testRoot, "outside.json");
    fs.writeFileSync(
      outside,
      JSON.stringify({ schema: 1, name: "adr", paths: ["docs/adr/*.md"] }),
    );
    fs.mkdirSync(path.join(linked.dir, "contexts"), { recursive: true });
    fs.symlinkSync(outside, path.join(linked.dir, "contexts", "adr.json"));
    expect(() => registerExtension(linked.dir, false)).toThrow(/symlink/i);

    const tampered = contextSource("tampered-context", "adr", ["docs/adr/*.md"]);
    registerExtension(tampered.dir, false);
    const versions = path.join(personalRoot(), "tampered-context", "versions");
    const [version] = fs.readdirSync(versions);
    const descriptorPath = path.join(
      versions,
      version,
      "contexts",
      "adr.json",
    );
    fs.writeFileSync(
      descriptorPath,
      JSON.stringify({ schema: 1, name: "adr", paths: ["docs/other/*.md"] }),
    );
    expect(() => readExtensionContext("ext:tampered-context/adr")).toThrow(
      /fingerprint mismatch/i,
    );
  });

  it("keeps context metadata listing free of descriptor reads", () => {
    const source = contextSource("metadata-context", "adr", ["docs/adr/*.md"]);
    registerExtension(source.dir, false);
    const expected = readExtensionContext("ext:metadata-context/adr")
      .fingerprint;

    const opened: string[] = [];
    const originalOpen = fs.openSync.bind(fs);
    vi.spyOn(fs, "openSync").mockImplementation((...args) => {
      opened.push(String(args[0]));
      return originalOpen(...args);
    });
    const listed = listExtensionSnapshots();
    vi.restoreAllMocks();

    expect(listed.warnings).toEqual([]);
    expect(listed.extensions[0].fingerprint).toBe(expected);
    expect(
      opened.some((file) => file.endsWith(path.join("contexts", "adr.json"))),
    ).toBe(false);
  });

  it("reports unknown references, wrong kinds, and missing entries", () => {
    const source = contextSource("refs-context", "adr", ["docs/adr/*.md"]);
    registerExtension(source.dir, false);
    expect(() => readExtensionContext("ext:refs-context/missing")).toThrow(
      /has no context entry 'missing'/i,
    );
    expect(() => readExtensionContext("refs-context/adr")).toThrow(
      /invalid extension reference/i,
    );
    expect(() => readExtensionContext("ext:refs-context/adr")).not.toThrow();
    expect(() => readExtensionEntry("context", "ext:refs-context/adr")).not.toThrow();
  });
});
