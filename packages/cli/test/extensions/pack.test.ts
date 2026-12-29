import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import {
  listExtensionSnapshots,
  readExtensionEntry,
  readExtensionPack,
  registerExtension,
  unregisterExtension,
} from "../../src/extensions/registry.js";

const FINGERPRINT = /^[a-f0-9]{64}$/;

interface EntryOption {
  kind: string;
  id: string;
  path: string;
}

interface PackOptions {
  id?: string;
  version?: string;
  capabilities?: string[];
  files?: string[];
  workflow?: string;
  manifestExtra?: Record<string, unknown>;
  omitWorkflow?: boolean;
}

interface SourceOptions {
  version?: string;
  entries?: EntryOption[];
  pack?: PackOptions;
  documents?: Record<string, string>;
}

function personalRoot(): string {
  return path.join(os.homedir(), ".heap", "extensions", "bundles");
}

function personalExtensionDir(id: string): string {
  return path.join(personalRoot(), id);
}

function writePackSource(id: string, options: SourceOptions = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `heap-pack-src-${id}-`));
  const pack = options.pack ?? {};
  const packId = pack.id ?? "rust-guide";
  const entries = options.entries ?? [
    { kind: "pack", id: packId, path: `packs/${packId}/pack.yaml` },
  ];
  const manifest = {
    schema: 1,
    id,
    version: options.version ?? "1.0.0",
    description: `Extension ${id}`,
    entries,
  };
  const packManifest: Record<string, unknown> = {
    schema: 1,
    id: packId,
    version: pack.version ?? "1.0.0",
    description: "Rust project guidance",
    capabilities: pack.capabilities ?? ["impeccable"],
    files: pack.files ?? ["references/ownership.md"],
    ...(pack.omitWorkflow ? {} : { workflow: pack.workflow ?? "workflow.md" }),
    ...pack.manifestExtra,
  };
  const documents: Record<string, string> = options.documents ?? {
    [`packs/${packId}/pack.yaml`]: stringifyYaml(packManifest),
    [`packs/${packId}/workflow.md`]: "# Rust workflow\n",
    [`packs/${packId}/references/ownership.md`]: "# Ownership\n",
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "manifest.yaml"), stringifyYaml(manifest));
  for (const [name, content] of Object.entries(documents)) {
    const fullPath = path.join(dir, ...name.split("/"));
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content);
  }
  return dir;
}

function packDocuments(packId: string): Record<string, string> {
  const packManifest = {
    schema: 1,
    id: packId,
    version: "1.0.0",
    description: "Rust project guidance",
    workflow: "workflow.md",
    capabilities: ["impeccable"],
    files: ["references/ownership.md"],
  };
  return {
    [`packs/${packId}/pack.yaml`]: stringifyYaml(packManifest),
    [`packs/${packId}/workflow.md`]: "# Rust workflow\n",
    [`packs/${packId}/references/ownership.md`]: "# Ownership\n",
  };
}

describe("extension pack entries", () => {
  const originalHome = process.env.HOME;
  let testRoot: string;

  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "heap-pack-test-"));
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

  it("registers a bundle with workflow and pack entries and reads the pack offline", () => {
    const source = writePackSource("heap-rust", {
      entries: [
        { kind: "workflow", id: "review", path: "workflows/review.md" },
        { kind: "pack", id: "rust-guide", path: "packs/rust-guide/pack.yaml" },
      ],
      pack: { omitWorkflow: true },
      documents: {
        "workflows/review.md": "# Review workflow\n",
        ...packDocuments("rust-guide"),
      },
    });

    registerExtension(source, false);
    expect(
      fs.existsSync(path.join(os.homedir(), ".heap", "extensions", "packs")),
    ).toBe(false);

    const opened: string[] = [];
    const originalOpen = fs.openSync.bind(fs);
    vi.spyOn(fs, "openSync").mockImplementation((...args) => {
      opened.push(String(args[0]));
      return originalOpen(...args);
    });
    const listed = listExtensionSnapshots();
    vi.restoreAllMocks();

    expect(listed.warnings).toEqual([]);
    expect(listed.extensions).toHaveLength(1);
    expect(listed.extensions[0].entries).toEqual([
      { kind: "workflow", id: "review", path: "workflows/review.md" },
      { kind: "pack", id: "rust-guide", path: "packs/rust-guide/pack.yaml" },
    ]);
    expect(listed.extensions[0].fingerprint).toMatch(FINGERPRINT);
    expect(
      opened.some((file) =>
        file.endsWith(path.join("packs", "rust-guide", "pack.yaml")),
      ),
    ).toBe(false);
    expect(
      opened.some((file) =>
        file.endsWith(path.join("packs", "rust-guide", "workflow.md")),
      ),
    ).toBe(false);

    fs.rmSync(source, { recursive: true, force: true });
    const read = readExtensionPack("ext:heap-rust/rust-guide");
    expect(read.manifest).toEqual({
      schema: 1,
      id: "rust-guide",
      version: "1.0.0",
      description: "Rust project guidance",
      workflow: "workflow.md",
      capabilities: ["impeccable"],
      files: ["references/ownership.md"],
    });
    expect(read.documents).toEqual({
      "workflow.md": "# Rust workflow\n",
      "references/ownership.md": "# Ownership\n",
    });
    expect(read.fingerprint).toBe(listed.extensions[0].fingerprint);
    expect(
      readExtensionEntry("workflow", "ext:heap-rust/review").files[
        "workflows/review.md"
      ],
    ).toBe("# Review workflow\n");

    const replacement = writePackSource("heap-rust", {
      version: "2.0.0",
      pack: { version: "0.2.0" },
    });
    registerExtension(replacement, true);
    const updated = readExtensionPack("ext:heap-rust/rust-guide");
    expect(updated.manifest.version).toBe("0.2.0");
    expect(updated.fingerprint).not.toBe(read.fingerprint);
    expect(listExtensionSnapshots().extensions[0].version).toBe("2.0.0");

    unregisterExtension("heap-rust");
    expect(listExtensionSnapshots()).toEqual({
      extensions: [],
      warnings: [],
    });
    expect(
      fs.existsSync(path.join(os.homedir(), ".heap", "extensions", "packs")),
    ).toBe(false);
  });

  it("rejects invalid pack manifests, capabilities, missing files, links and conflicts without changing state", () => {
    const cases: { name: string; source: string; pattern: RegExp }[] = [];

    const mismatch = writePackSource("mismatch", {
      entries: [
        { kind: "pack", id: "rust-guide", path: "packs/rust-guide/pack.yaml" },
      ],
      documents: {
        "packs/rust-guide/pack.yaml": stringifyYaml({
          schema: 1,
          id: "other-guide",
          version: "1.0.0",
          description: "Mismatch",
          workflow: "workflow.md",
          capabilities: [],
          files: [],
        }),
        "packs/rust-guide/workflow.md": "# Workflow\n",
      },
    });
    cases.push({
      name: "mismatch",
      source: mismatch,
      pattern: /must match entry id/i,
    });

    const unknownCapability = writePackSource("unknown-capability", {
      pack: { capabilities: ["not-audited"] },
    });
    cases.push({
      name: "unknown-capability",
      source: unknownCapability,
      pattern: /unknown capability/i,
    });

    const missingWorkflow = writePackSource("missing-workflow");
    fs.rmSync(path.join(missingWorkflow, "packs", "rust-guide", "workflow.md"));
    cases.push({
      name: "missing-workflow",
      source: missingWorkflow,
      pattern: /missing.*workflow\.md/i,
    });

    const missingFile = writePackSource("missing-file");
    fs.rmSync(
      path.join(
        missingFile,
        "packs",
        "rust-guide",
        "references",
        "ownership.md",
      ),
    );
    cases.push({
      name: "missing-file",
      source: missingFile,
      pattern: /missing.*ownership\.md/i,
    });

    const unknownField = writePackSource("unknown-field", {
      pack: { manifestExtra: { extra: true } },
    });
    cases.push({
      name: "unknown-field",
      source: unknownField,
      pattern: /unknown field 'extra'/i,
    });

    const traversal = writePackSource("traversal");
    fs.writeFileSync(
      path.join(traversal, "packs", "rust-guide", "pack.yaml"),
      stringifyYaml({
        schema: 1,
        id: "rust-guide",
        version: "1.0.0",
        description: "Traversal",
        workflow: "../outside.md",
        capabilities: [],
        files: [],
      }),
    );
    fs.writeFileSync(path.join(testRoot, "outside.md"), "# Outside\n");
    cases.push({
      name: "traversal",
      source: traversal,
      pattern: /path traversal/i,
    });

    const wrongPackName = writePackSource("wrong-pack-name", {
      entries: [
        { kind: "pack", id: "rust-guide", path: "packs/rust-guide/other.yaml" },
      ],
      documents: {
        "packs/rust-guide/other.yaml": stringifyYaml({
          schema: 1,
          id: "rust-guide",
          version: "1.0.0",
          description: "Wrong name",
          workflow: "workflow.md",
          capabilities: [],
          files: [],
        }),
        "packs/rust-guide/workflow.md": "# Workflow\n",
      },
    });
    cases.push({
      name: "wrong-pack-name",
      source: wrongPackName,
      pattern: /pack\.yaml/i,
    });

    const linked = writePackSource("linked");
    const outside = path.join(testRoot, "outside.md");
    fs.writeFileSync(outside, "# Outside\n");
    fs.rmSync(path.join(linked, "packs", "rust-guide", "workflow.md"));
    fs.symlinkSync(
      outside,
      path.join(linked, "packs", "rust-guide", "workflow.md"),
    );
    cases.push({
      name: "linked",
      source: linked,
      pattern: /symlink/i,
    });

    const conflict = writePackSource("conflict", {
      entries: [
        { kind: "workflow", id: "extra", path: "packs/rust-guide/extra.md" },
        { kind: "pack", id: "rust-guide", path: "packs/rust-guide/pack.yaml" },
      ],
      documents: {
        "packs/rust-guide/extra.md": "# Extra\n",
        ...packDocuments("rust-guide"),
      },
    });
    fs.writeFileSync(
      path.join(conflict, "packs", "rust-guide", "extra.md"),
      "# Extra\n",
    );
    fs.writeFileSync(
      path.join(conflict, "packs", "rust-guide", "pack.yaml"),
      stringifyYaml({
        schema: 1,
        id: "rust-guide",
        version: "1.0.0",
        description: "Conflict",
        workflow: "workflow.md",
        capabilities: [],
        files: ["extra.md"],
      }),
    );
    cases.push({
      name: "conflict",
      source: conflict,
      pattern: /duplicate|conflicting/i,
    });

    for (const item of cases) {
      expect(() => registerExtension(item.source, false), item.name).toThrow(
        item.pattern,
      );
    }
    expect(listExtensionSnapshots()).toEqual({
      extensions: [],
      warnings: [],
    });
    expect(fs.existsSync(path.join(os.homedir(), ".heap"))).toBe(false);

    const good = writePackSource("preserved");
    registerExtension(good, false);
    const badReplace = writePackSource("preserved", { version: "2.0.0" });
    fs.rmSync(
      path.join(
        badReplace,
        "packs",
        "rust-guide",
        "references",
        "ownership.md",
      ),
    );
    expect(() => registerExtension(badReplace, true)).toThrow(/missing/i);
    expect(readExtensionPack("ext:preserved/rust-guide").manifest.version).toBe(
      "1.0.0",
    );
  });

  it("lists tampered pack snapshots metadata-only and validates on selection", () => {
    const source = writePackSource("tampered-pack");
    registerExtension(source, false);
    const original = readExtensionPack("ext:tampered-pack/rust-guide");
    const versions = path.join(
      personalExtensionDir("tampered-pack"),
      "versions",
    );
    const [versionName] = fs.readdirSync(versions);
    fs.writeFileSync(
      path.join(versions, versionName, "packs", "rust-guide", "workflow.md"),
      "# Tampered\n",
    );

    const listed = listExtensionSnapshots();
    expect(listed.warnings).toEqual([]);
    expect(listed.extensions[0].fingerprint).toBe(original.fingerprint);
    expect(listed.extensions[0].entries).toContainEqual({
      kind: "pack",
      id: "rust-guide",
      path: "packs/rust-guide/pack.yaml",
    });
    expect(() => readExtensionPack("ext:tampered-pack/rust-guide")).toThrow(
      /fingerprint mismatch/i,
    );
  });

  it("validates references and entry kind on pack reads", () => {
    const source = writePackSource("refs-pack", {
      entries: [
        { kind: "workflow", id: "review", path: "workflows/review.md" },
      ],
      documents: { "workflows/review.md": "# Review\n" },
    });
    registerExtension(source, false);
    expect(() => readExtensionPack("refs-pack/review")).toThrow(
      /invalid extension reference/i,
    );
    expect(() => readExtensionPack("ext:refs-pack/review")).toThrow(
      /has no pack entry 'review'/i,
    );
  });
});
