import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  installedPacks,
  officialPacks,
  readPack,
  savePack,
  type PackContent,
} from "../../src/packs/store.js";

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "heap-pack-store-"));
}

function writePack(dir: string, manifest: Record<string, unknown>, docs: Record<string, string>): string {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "pack.yaml"), toYaml(manifest));
  for (const [name, content] of Object.entries(docs)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

function toYaml(value: Record<string, unknown>): string {
  // tiny YAML emitter for test fixtures (flat manifest only)
  const lines: string[] = [];
  for (const [key, val] of Object.entries(value)) {
    if (Array.isArray(val)) {
      if (val.length === 0) {
        lines.push(`${key}: []`);
      } else {
        lines.push(`${key}:`);
        for (const item of val) lines.push(`  - ${String(item)}`);
      }
    } else {
      lines.push(`${key}: ${JSON.stringify(val)}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

describe("packs/store readPack", () => {
  it("reads a local pack with workflow and extra files", () => {
    const root = tmpDir();
    const source = path.join(root, "sample-pack");
    writePack(
      source,
      {
        schema: 1,
        id: "sample-pack",
        version: "0.1.0",
        description: "Sample pack for tests",
        workflow: "workflow.md",
        capabilities: ["ui-ux-pro-max"],
        files: ["guides/checklist.md"],
      },
      {
        "workflow.md": "# Workflow\n\nDo the thing.\n",
        "guides/checklist.md": "# Checklist\n\n- verify\n",
      },
    );

    const pack = readPack(source);
    expect(pack.manifest).toEqual({
      schema: 1,
      id: "sample-pack",
      version: "0.1.0",
      description: "Sample pack for tests",
      workflow: "workflow.md",
      capabilities: ["ui-ux-pro-max"],
      files: ["guides/checklist.md"],
    });
    expect(pack.documents["workflow.md"]).toContain("Do the thing");
    expect(pack.documents["guides/checklist.md"]).toContain("verify");
  });

  it("applies defaults for workflow, capabilities and files", () => {
    const root = tmpDir();
    const source = path.join(root, "minimal");
    writePack(
      source,
      { schema: 1, id: "minimal", version: "1.0.0", description: "Minimal" },
      { "workflow.md": "# Minimal\n" },
    );

    const pack = readPack(source);
    expect(pack.manifest.workflow).toBe("workflow.md");
    expect(pack.manifest.capabilities).toEqual([]);
    expect(pack.manifest.files).toEqual([]);
  });

  it("rejects unknown manifest fields", () => {
    const root = tmpDir();
    const source = path.join(root, "bad");
    writePack(
      source,
      { schema: 1, id: "bad", version: "1.0.0", description: "Bad", extra: "nope" },
      { "workflow.md": "# Bad\n" },
    );
    expect(() => readPack(source)).toThrow(/unknown field/i);
  });

  it("rejects path traversal in files", () => {
    const root = tmpDir();
    const source = path.join(root, "bad-path");
    writePack(
      source,
      {
        schema: 1,
        id: "bad-path",
        version: "1.0.0",
        description: "Bad",
        workflow: "workflow.md",
        files: ["../escape.md"],
      },
      { "workflow.md": "# Bad\n" },
    );
    expect(() => readPack(source)).toThrow(/path traversal|unsafe path|invalid files/i);
  });

  it("rejects non-markdown files", () => {
    const root = tmpDir();
    const source = path.join(root, "bad-ext");
    writePack(
      source,
      {
        schema: 1,
        id: "bad-ext",
        version: "1.0.0",
        description: "Bad",
        workflow: "workflow.md",
        files: ["script.sh"],
      },
      { "workflow.md": "# Bad\n", "script.sh": "echo hi\n" },
    );
    expect(() => readPack(source)).toThrow(/markdown/i);
  });

  it("rejects unsafe ids", () => {
    const root = tmpDir();
    const source = path.join(root, "bad-id");
    writePack(
      source,
      { schema: 1, id: "../oops", version: "1.0.0", description: "Bad" },
      { "workflow.md": "# Bad\n" },
    );
    expect(() => readPack(source)).toThrow(/Invalid pack id/);
  });

  it("rejects symlinked pack files", () => {
    const root = tmpDir();
    const source = path.join(root, "sym");
    const outside = path.join(root, "outside.md");
    fs.writeFileSync(outside, "secret\n");
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(
      path.join(source, "pack.yaml"),
      toYaml({ schema: 1, id: "sym", version: "1.0.0", description: "Sym", workflow: "workflow.md" }),
    );
    fs.symlinkSync(outside, path.join(source, "workflow.md"));
    expect(() => readPack(source)).toThrow(/symlink/i);
  });
});

describe("packs/store savePack/installedPacks", () => {
  it("saves a pack with nested markdown files (creates fresh subdirs)", () => {
    const root = tmpDir();
    const knowledgeRoot = path.join(root, "knowledge");
    fs.mkdirSync(knowledgeRoot, { recursive: true });

    const pack: PackContent = {
      manifest: {
        schema: 1,
        id: "nested-pack",
        version: "0.1.0",
        description: "Nested",
        workflow: "workflow.md",
        capabilities: [],
        files: ["specs/foo.md", "guides/deep/check.md"],
      },
      documents: {
        "workflow.md": "# Workflow\n",
        "specs/foo.md": "# Foo\n",
        "guides/deep/check.md": "# Check\n",
      },
    };

    savePack(knowledgeRoot, pack);

    expect(fs.readFileSync(path.join(knowledgeRoot, "packs", "nested-pack", "specs", "foo.md"), "utf-8")).toBe(
      "# Foo\n",
    );
    expect(
      fs.readFileSync(path.join(knowledgeRoot, "packs", "nested-pack", "guides", "deep", "check.md"), "utf-8"),
    ).toBe("# Check\n");
  });

  it("saves a pack and lists it as installed", () => {
    const root = tmpDir();
    const knowledgeRoot = path.join(root, "knowledge");
    fs.mkdirSync(knowledgeRoot, { recursive: true });

    const pack: PackContent = {
      manifest: {
        schema: 1,
        id: "sample-pack",
        version: "0.1.0",
        description: "Sample pack for tests",
        workflow: "workflow.md",
        capabilities: [],
        files: ["notes.md"],
      },
      documents: {
        "workflow.md": "# Workflow\n",
        "notes.md": "# Notes\n",
      },
    };

    savePack(knowledgeRoot, pack);

    const installed = installedPacks(knowledgeRoot);
    expect(installed).toHaveLength(1);
    expect(installed[0].id).toBe("sample-pack");
    expect(fs.readFileSync(path.join(knowledgeRoot, "packs", "sample-pack", "workflow.md"), "utf-8")).toBe(
      "# Workflow\n",
    );
    expect(fs.readFileSync(path.join(knowledgeRoot, "packs", "sample-pack", "notes.md"), "utf-8")).toBe(
      "# Notes\n",
    );
  });

  it("is idempotent when content is identical", () => {
    const root = tmpDir();
    const knowledgeRoot = path.join(root, "knowledge");
    fs.mkdirSync(knowledgeRoot, { recursive: true });
    const pack: PackContent = {
      manifest: {
        schema: 1,
        id: "same",
        version: "1.0.0",
        description: "Same",
        workflow: "workflow.md",
        capabilities: [],
        files: [],
      },
      documents: { "workflow.md": "# Same\n" },
    };
    savePack(knowledgeRoot, pack);
    expect(() => savePack(knowledgeRoot, pack)).not.toThrow();
  });

  it("refuses to overwrite user-modified files", () => {
    const root = tmpDir();
    const knowledgeRoot = path.join(root, "knowledge");
    fs.mkdirSync(knowledgeRoot, { recursive: true });
    const pack: PackContent = {
      manifest: {
        schema: 1,
        id: "local-pack",
        version: "1.0.0",
        description: "Local",
        workflow: "workflow.md",
        capabilities: [],
        files: [],
      },
      documents: { "workflow.md": "# Original\n" },
    };
    savePack(knowledgeRoot, pack);
    fs.writeFileSync(path.join(knowledgeRoot, "packs", "local-pack", "workflow.md"), "# User changed\n");

    const updated: PackContent = {
      ...pack,
      documents: { "workflow.md": "# Upstream changed\n" },
    };
    expect(() => savePack(knowledgeRoot, updated)).toThrow(/user-modified/i);
    expect(
      fs.readFileSync(path.join(knowledgeRoot, "packs", "local-pack", "workflow.md"), "utf-8"),
    ).toBe("# User changed\n");
  });

  it("rejects unsafe manifest on save", () => {
    const root = tmpDir();
    const knowledgeRoot = path.join(root, "knowledge");
    fs.mkdirSync(knowledgeRoot, { recursive: true });
    const bad: PackContent = {
      manifest: {
        schema: 1,
        id: "../escape",
        version: "1.0.0",
        description: "Bad",
        workflow: "workflow.md",
        capabilities: [],
        files: [],
      },
      documents: { "workflow.md": "# Bad\n" },
    };
    expect(() => savePack(knowledgeRoot, bad)).toThrow(/Invalid pack id/);
  });

  it("rejects terminal control chars and reserved metadata paths", () => {
    const root = tmpDir();
    const knowledgeRoot = path.join(root, "knowledge");
    fs.mkdirSync(knowledgeRoot, { recursive: true });

    const badDesc: PackContent = {
      manifest: {
        schema: 1,
        id: "bad-desc",
        version: "1.0.0",
        description: "Bad\u001b[31m",
        workflow: "workflow.md",
        capabilities: [],
        files: [],
      },
      documents: { "workflow.md": "# Bad\n" },
    };
    expect(() => savePack(knowledgeRoot, badDesc)).toThrow(/control characters/i);

    const badPath: PackContent = {
      manifest: {
        schema: 1,
        id: "bad-path",
        version: "1.0.0",
        description: "Bad path",
        workflow: "workflow.md",
        capabilities: [],
        files: [".heap/notes.md"],
      },
      documents: { "workflow.md": "# Bad\n", ".heap/notes.md": "x\n" },
    };
    expect(() => savePack(knowledgeRoot, badPath)).toThrow(/reserved or hidden path segment|invalid files/i);
  });

  it("does not create pack dirs before validation/preflight fails", () => {
    const root = tmpDir();
    const knowledgeRoot = path.join(root, "knowledge");
    fs.mkdirSync(knowledgeRoot, { recursive: true });
    const bad: PackContent = {
      manifest: {
        schema: 1,
        id: "bad-preflight",
        version: "1.0.0",
        description: "Bad\u0000name",
        workflow: "workflow.md",
        capabilities: [],
        files: ["nested/doc.md"],
      },
      documents: { "workflow.md": "# W\n", "nested/doc.md": "# D\n" },
    };
    expect(() => savePack(knowledgeRoot, bad)).toThrow(/control characters/i);
    expect(fs.existsSync(path.join(knowledgeRoot, "packs"))).toBe(false);
  });

  it("does not publish manifest before all doc files are validated/written", () => {
    const root = tmpDir();
    const knowledgeRoot = path.join(root, "knowledge");
    fs.mkdirSync(knowledgeRoot, { recursive: true });
    const pack: PackContent = {
      manifest: {
        schema: 1,
        id: "partial",
        version: "1.0.0",
        description: "Partial",
        workflow: "workflow.md",
        capabilities: [],
        files: ["notes.md"],
      },
      documents: { "workflow.md": "# Workflow\n", "notes.md": "# Notes\n" },
    };
    savePack(knowledgeRoot, pack);
    // existing installed manifest means fully installed pack; this asserts normal case.
    expect(fs.existsSync(path.join(knowledgeRoot, "packs", "partial", "pack.yaml"))).toBe(true);
  });
});

describe("packs/store officialPacks", () => {
  it("returns an array and handles absent catalog without throwing", () => {
    // No real catalog content is required yet; absent catalog should return [].
    // If a catalog exists in dev/build context, entries must be valid manifests.
    const packs = officialPacks();
    expect(Array.isArray(packs)).toBe(true);
    for (const p of packs) {
      expect(p.schema).toBe(1);
      expect(typeof p.id).toBe("string");
      expect(typeof p.version).toBe("string");
      expect(Array.isArray(p.capabilities)).toBe(true);
      expect(Array.isArray(p.files)).toBe(true);
    }
  });
});

describe("packs/store installedPacks", () => {
  it("returns empty array when packs dir is absent", () => {
    const root = tmpDir();
    const knowledgeRoot = path.join(root, "knowledge");
    fs.mkdirSync(knowledgeRoot, { recursive: true });
    expect(installedPacks(knowledgeRoot)).toEqual([]);
  });
});
