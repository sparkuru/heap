import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import {
  listExtensions,
  readExtensionEntry,
  registerExtension,
  unregisterExtension,
} from "../../src/extensions/store.js";

interface EntryOption {
  kind: string;
  id: string;
  path: string;
}

interface SourceOptions {
  dir?: string;
  version?: string;
  description?: string;
  entries?: EntryOption[];
  documents?: Record<string, string>;
  manifestExtra?: Record<string, unknown>;
}

function personalRoot(): string {
  return path.join(os.homedir(), ".heap", "extensions", "bundles");
}

function personalExtensionDir(id: string): string {
  return path.join(personalRoot(), id);
}

function writeExtensionSource(
  id: string,
  options: SourceOptions = {},
): string {
  const dir =
    options.dir ??
    fs.mkdtempSync(path.join(os.homedir(), "..", `heap-ext-src-${id}-`));
  const entries = options.entries ?? [
    { kind: "workflow", id: "review", path: "workflows/review.md" },
  ];
  const manifest = {
    schema: 1,
    id,
    version: options.version ?? "1.0.0",
    description: options.description ?? `Extension ${id}`,
    entries,
    ...options.manifestExtra,
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "manifest.yaml"), stringifyYaml(manifest));
  const documents = options.documents ?? {
    "workflows/review.md": `# ${id} review\n`,
  };
  for (const [name, content] of Object.entries(documents)) {
    const fullPath = path.join(dir, ...name.split("/"));
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content);
  }
  return dir;
}

function findFileUnder(root: string, name: string): string | undefined {
  if (!fs.existsSync(root)) return undefined;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      const found = findFileUnder(fullPath, name);
      if (found) return found;
    } else if (entry.name === name) {
      return fullPath;
    }
  }
  return undefined;
}

function versionDirs(id: string): string[] {
  const versions = path.join(personalExtensionDir(id), "versions");
  return fs
    .readdirSync(versions, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(versions, entry.name));
}

// eslint-disable-next-line no-control-regex -- intentional control-char assertion
const CONTROL_CHAR = /[\u0000-\u001f\u007f\u0080-\u009f]/;

function expectNoControlChars(message: string): void {
  expect(CONTROL_CHAR.test(message)).toBe(false);
}

describe("extensions store", () => {
  const originalHome = process.env.HOME;
  let testRoot: string;

  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "heap-extensions-store-"));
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

  it("registers, lists, reads an entry after source removal, and unregisters", () => {
    const source = writeExtensionSource("heap-rust", {
      version: "1.0.0",
      description: "Rust project guidance",
      entries: [
        { kind: "workflow", id: "review", path: "workflows/review.md" },
      ],
      documents: { "workflows/review.md": "# Review workflow\n" },
    });

    const registered = registerExtension(source, false);
    expect(registered).toEqual({
      schema: 1,
      id: "heap-rust",
      version: "1.0.0",
      description: "Rust project guidance",
      entries: [
        { kind: "workflow", id: "review", path: "workflows/review.md" },
      ],
    });
    expect(personalExtensionDir("heap-rust")).toBe(
      path.join(personalRoot(), "heap-rust"),
    );
    expect(
      fs.existsSync(path.join(os.homedir(), ".heap", "extensions", "packs")),
    ).toBe(false);

    expect(listExtensions()).toEqual({
      extensions: [registered],
      warnings: [],
    });

    fs.rmSync(source, { recursive: true, force: true });
    const read = readExtensionEntry("workflow", "ext:heap-rust/review");
    expect(read.manifest).toEqual(registered);
    expect(read.entry).toEqual({
      kind: "workflow",
      id: "review",
      path: "workflows/review.md",
    });
    expect(read.files).toEqual({ "workflows/review.md": "# Review workflow\n" });
    expect(read.fingerprint).toMatch(/^[a-f0-9]{64}$/);

    unregisterExtension("heap-rust");
    expect(listExtensions()).toEqual({ extensions: [], warnings: [] });
    expect(() =>
      readExtensionEntry("workflow", "ext:heap-rust/review"),
    ).toThrow(/not registered/i);
    expect(() => unregisterExtension("heap-rust")).toThrow(/not registered/i);
  });

  it("keeps the original source directory intact on unregister", () => {
    const source = writeExtensionSource("preserve-source");
    registerExtension(source, false);
    unregisterExtension("preserve-source");
    expect(
      fs.readFileSync(path.join(source, "workflows", "review.md"), "utf-8"),
    ).toBe("# preserve-source review\n");
    expect(fs.existsSync(path.join(source, "manifest.yaml"))).toBe(true);
  });

  it("is idempotent for identical content", () => {
    const source = writeExtensionSource("same-content");
    const first = registerExtension(source, false);
    const second = registerExtension(source, false);
    expect(second).toEqual(first);
    expect(listExtensions().extensions).toHaveLength(1);
    expect(versionDirs("same-content")).toHaveLength(1);
  });

  it("rejects same-version different content even with replace", () => {
    const sourceA = writeExtensionSource("same-version", {
      documents: { "workflows/review.md": "# A\n" },
    });
    registerExtension(sourceA, false);
    const sourceB = writeExtensionSource("same-version", {
      documents: { "workflows/review.md": "# B\n" },
    });
    expect(() => registerExtension(sourceB, true)).toThrow(
      /same-version|different content/i,
    );
    expect(
      readExtensionEntry("workflow", "ext:same-version/review").files[
        "workflows/review.md"
      ],
    ).toBe("# A\n");
  });

  it("requires replace for a new version and preserves the old version on failure", () => {
    const sourceV1 = writeExtensionSource("versions-ext", {
      version: "1.0.0",
      documents: { "workflows/review.md": "# V1\n" },
    });
    registerExtension(sourceV1, false);
    const sourceV2 = writeExtensionSource("versions-ext", {
      version: "2.0.0",
      documents: { "workflows/review.md": "# V2\n" },
    });
    expect(() => registerExtension(sourceV2, false)).toThrow(/use --replace/i);
    expect(
      readExtensionEntry("workflow", "ext:versions-ext/review").manifest
        .version,
    ).toBe("1.0.0");

    const badV3 = writeExtensionSource("versions-ext", {
      version: "3.0.0",
      documents: { "workflows/review.md": "# V3\n" },
    });
    const outside = path.join(testRoot, "outside.md");
    fs.writeFileSync(outside, "# outside\n");
    fs.rmSync(path.join(badV3, "workflows", "review.md"));
    fs.symlinkSync(outside, path.join(badV3, "workflows", "review.md"));
    expect(() => registerExtension(badV3, true)).toThrow(/symlink/i);
    expect(
      readExtensionEntry("workflow", "ext:versions-ext/review").manifest
        .version,
    ).toBe("1.0.0");

    registerExtension(sourceV2, true);
    const readV2 = readExtensionEntry("workflow", "ext:versions-ext/review");
    expect(readV2.manifest.version).toBe("2.0.0");
    expect(readV2.files["workflows/review.md"]).toBe("# V2\n");
    expect(versionDirs("versions-ext")).toHaveLength(1);
  });

  it("rejects unsupported kinds, invalid manifests and duplicate entries before writing state", () => {
    const unsupported = writeExtensionSource("bad-kind", {
      entries: [{ kind: "unknown", id: "rules", path: "contexts/rules.md" }],
      documents: { "contexts/rules.md": "# Rules\n" },
    });
    expect(() => registerExtension(unsupported, false)).toThrow(
      /unsupported extension entry kind 'unknown'/i,
    );

    const badSchema = writeExtensionSource("bad-schema", {
      manifestExtra: { schema: 2 },
    });
    expect(() => registerExtension(badSchema, false)).toThrow(
      /schema must be 1/i,
    );

    const duplicateKey = writeExtensionSource("duplicate-key", {
      entries: [
        { kind: "workflow", id: "review", path: "one.md" },
        { kind: "workflow", id: "review", path: "two.md" },
      ],
      documents: { "one.md": "# One\n", "two.md": "# Two\n" },
    });
    expect(() => registerExtension(duplicateKey, false)).toThrow(
      /duplicate entry/i,
    );

    const duplicatePath = writeExtensionSource("duplicate-path", {
      entries: [
        { kind: "workflow", id: "one", path: "shared.md" },
        { kind: "workflow", id: "two", path: "shared.md" },
      ],
      documents: { "shared.md": "# Shared\n" },
    });
    expect(() => registerExtension(duplicatePath, false)).toThrow(
      /duplicate entry path/i,
    );

    const escaping = writeExtensionSource("escaping", {
      entries: [{ kind: "workflow", id: "review", path: "../outside.md" }],
      documents: { "workflows/review.md": "# Review\n" },
    });
    expect(() => registerExtension(escaping, false)).toThrow(
      /path traversal/i,
    );

    const unknownField = writeExtensionSource("unknown-field", {
      manifestExtra: { extra: true },
    });
    expect(() => registerExtension(unknownField, false)).toThrow(
      /unknown field 'extra'/i,
    );

    expect(fs.existsSync(path.join(os.homedir(), ".heap"))).toBe(false);
    expect(listExtensions()).toEqual({ extensions: [], warnings: [] });
  });

  it("rejects blank, NUL-containing and invalid UTF-8 workflow documents at registration", () => {
    const empty = writeExtensionSource("empty-workflow", {
      documents: { "workflows/review.md": "" },
    });
    expect(() => registerExtension(empty, false)).toThrow(
      /empty|whitespace/i,
    );

    const blank = writeExtensionSource("blank-workflow", {
      documents: { "workflows/review.md": " \n\t\r\n" },
    });
    expect(() => registerExtension(blank, false)).toThrow(
      /empty|whitespace/i,
    );

    const withNul = writeExtensionSource("nul-workflow", {
      documents: { "workflows/review.md": "# Review\u0000tail\n" },
    });
    expect(() => registerExtension(withNul, false)).toThrow(/NUL/i);

    const invalidUtf8 = writeExtensionSource("bad-utf8-workflow");
    fs.writeFileSync(
      path.join(invalidUtf8, "workflows", "review.md"),
      Buffer.from([0x23, 0x20, 0xc3, 0x28, 0x0a]),
    );
    expect(() => registerExtension(invalidUtf8, false)).toThrow(/UTF-8/i);

    expect(fs.existsSync(path.join(os.homedir(), ".heap"))).toBe(false);
    expect(listExtensions()).toEqual({ extensions: [], warnings: [] });

    const unicode = writeExtensionSource("unicode-workflow", {
      documents: { "workflows/review.md": "# 评审工作流\n" },
    });
    registerExtension(unicode, false);
    expect(
      readExtensionEntry("workflow", "ext:unicode-workflow/review").files[
        "workflows/review.md"
      ],
    ).toBe("# 评审工作流\n");
  });

  it("ignores unlisted source files and unrelated links without copying them", () => {
    const source = writeExtensionSource("source-with-extras", {
      entries: [
        { kind: "workflow", id: "review", path: "workflows/review.md" },
        { kind: "workflow", id: "check", path: "guides/check.md" },
      ],
      documents: {
        "workflows/review.md": "# Review\n",
        "guides/check.md": "# Check\n",
      },
    });
    fs.writeFileSync(path.join(source, "README.md"), "# extra\n");
    fs.mkdirSync(path.join(source, ".git"), { recursive: true });
    fs.writeFileSync(path.join(source, ".git", "config"), "[core]\n");
    const outsideDir = path.join(testRoot, "outside-dir");
    fs.mkdirSync(outsideDir);
    fs.writeFileSync(path.join(outsideDir, "secret.md"), "# secret\n");
    fs.symlinkSync(
      path.join(outsideDir, "secret.md"),
      path.join(source, "unrelated-link.md"),
    );
    fs.symlinkSync(outsideDir, path.join(source, "unrelated-dir-link"));

    registerExtension(source, false);
    const read = readExtensionEntry(
      "workflow",
      "ext:source-with-extras/review",
    );
    expect(Object.keys(read.files).sort()).toEqual([
      "guides/check.md",
      "workflows/review.md",
    ]);
    const snapshotDir = personalExtensionDir("source-with-extras");
    expect(findFileUnder(snapshotDir, "README.md")).toBeUndefined();
    expect(findFileUnder(snapshotDir, "config")).toBeUndefined();
    expect(findFileUnder(snapshotDir, "secret.md")).toBeUndefined();
    expect(findFileUnder(snapshotDir, "unrelated-link.md")).toBeUndefined();
  });

  it("protects declared source paths, manifest size and the source root from links", () => {
    const symlinked = writeExtensionSource("symlinked-source");
    const outside = path.join(testRoot, "outside.md");
    fs.writeFileSync(outside, "# outside\n");
    const docPath = path.join(symlinked, "workflows", "review.md");
    fs.rmSync(docPath);
    fs.symlinkSync(outside, docPath);
    expect(() => registerExtension(symlinked, false)).toThrow(/symlink/i);

    const nestedSource = writeExtensionSource("symlinked-parent", {
      entries: [
        { kind: "workflow", id: "review", path: "workflows/review.md" },
      ],
    });
    const outsideGuides = path.join(testRoot, "outside-guides");
    fs.mkdirSync(outsideGuides);
    fs.writeFileSync(path.join(outsideGuides, "review.md"), "# Outside\n");
    fs.rmSync(path.join(nestedSource, "workflows"), { recursive: true });
    fs.symlinkSync(
      outsideGuides,
      path.join(nestedSource, "workflows"),
    );
    expect(() => registerExtension(nestedSource, false)).toThrow(/symlink/i);

    const hardLinked = writeExtensionSource("hardlinked-source");
    const external = path.join(testRoot, "external.md");
    fs.writeFileSync(external, "# hard\n");
    fs.rmSync(path.join(hardLinked, "workflows", "review.md"));
    fs.linkSync(external, path.join(hardLinked, "workflows", "review.md"));
    expect(() => registerExtension(hardLinked, false)).toThrow(/hard-linked/i);

    const rootTarget = writeExtensionSource("root-target");
    const rootLink = path.join(testRoot, "root-link");
    fs.symlinkSync(rootTarget, rootLink);
    expect(() => registerExtension(rootLink, false)).toThrow(/symlink/i);

    const oversized = writeExtensionSource("oversized-manifest");
    fs.appendFileSync(
      path.join(oversized, "manifest.yaml"),
      `\n#${"x".repeat(300 * 1024)}`,
    );
    expect(() => registerExtension(oversized, false)).toThrow(
      /oversized|exceeds/i,
    );

    expect(listExtensions()).toEqual({ extensions: [], warnings: [] });
  });

  it("rejects source directories overlapping the personal extension root", () => {
    const insideBundles = path.join(personalRoot(), "inside-ext");
    writeExtensionSource("inside-ext", { dir: insideBundles });
    expect(() => registerExtension(insideBundles, false)).toThrow(/overlap/i);

    const heapHome = path.join(os.homedir(), ".heap");
    fs.mkdirSync(heapHome, { recursive: true });
    writeExtensionSource("parent-ext", { dir: heapHome });
    expect(() => registerExtension(heapHome, false)).toThrow(/overlap/i);

    expect(() => registerExtension(os.homedir(), false)).toThrow(/overlap/i);
  });

  it("rejects tampered snapshots and unregister leaves them untouched", () => {
    const source = writeExtensionSource("tampered-ext", {
      documents: { "workflows/review.md": "# Original\n" },
    });
    registerExtension(source, false);
    const docPath = path.join(
      versionDirs("tampered-ext")[0],
      "workflows",
      "review.md",
    );
    fs.writeFileSync(docPath, "# Tampered\n");

    expect(listExtensions().extensions.map((ext) => ext.id)).toEqual([
      "tampered-ext",
    ]);
    expect(() =>
      readExtensionEntry("workflow", "ext:tampered-ext/review"),
    ).toThrow(/fingerprint mismatch/i);
    const sourceV2 = writeExtensionSource("tampered-ext", {
      version: "2.0.0",
      documents: { "workflows/review.md": "# V2\n" },
    });
    expect(() => registerExtension(sourceV2, true)).toThrow(
      /fingerprint mismatch/i,
    );
    expect(() => unregisterExtension("tampered-ext")).toThrow(
      /fingerprint mismatch/i,
    );
    expect(fs.readFileSync(docPath, "utf-8")).toBe("# Tampered\n");
    expect(fs.existsSync(personalExtensionDir("tampered-ext"))).toBe(true);
  });

  it("rejects unknown files and links in the managed extension directory", () => {
    const source = writeExtensionSource("unknown-snapshot");
    registerExtension(source, false);
    const snapshotRoot = versionDirs("unknown-snapshot")[0];
    fs.writeFileSync(path.join(snapshotRoot, "extra.md"), "# extra\n");
    expect(() =>
      readExtensionEntry("workflow", "ext:unknown-snapshot/review"),
    ).toThrow(/unexpected file/i);
    expect(() => unregisterExtension("unknown-snapshot")).toThrow(
      /unexpected file/i,
    );
    expect(fs.existsSync(path.join(snapshotRoot, "extra.md"))).toBe(true);

    const symlinkTarget = path.join(testRoot, "link-target.md");
    fs.writeFileSync(symlinkTarget, "# target\n");
    fs.symlinkSync(
      symlinkTarget,
      path.join(personalExtensionDir("unknown-snapshot"), "stray-link"),
    );
    expect(() =>
      readExtensionEntry("workflow", "ext:unknown-snapshot/review"),
    ).toThrow(/symlink|unexpected/i);
    expect(
      fs.existsSync(
        path.join(personalExtensionDir("unknown-snapshot"), "stray-link"),
      ),
    ).toBe(true);
  });

  it("warns on corrupt entries in listing while keeping healthy extensions usable", () => {
    const goodSource = writeExtensionSource("good-ext");
    registerExtension(goodSource, false);
    const brokenDir = path.join(personalRoot(), "broken-ext");
    fs.mkdirSync(brokenDir, { recursive: true });
    fs.writeFileSync(path.join(brokenDir, "current.json"), "{not-json\n");

    const listed = listExtensions();
    expect(listed.extensions.map((ext) => ext.id)).toEqual(["good-ext"]);
    expect(listed.warnings).toHaveLength(1);
    expect(listed.warnings[0]).toContain("broken-ext");
    expect(
      readExtensionEntry("workflow", "ext:good-ext/review").manifest.id,
    ).toBe("good-ext");
  });

  it("metadata listing does not read entry document bodies and bounds metadata", () => {
    const metadataSource = writeExtensionSource("metadata-only", {
      entries: [
        { kind: "workflow", id: "review", path: "workflows/review.md" },
        { kind: "workflow", id: "check", path: "workflows/check.md" },
      ],
      documents: {
        "workflows/review.md": "# Review body\n",
        "workflows/check.md": "# Check body\n",
      },
    });
    registerExtension(metadataSource, false);
    const opened: string[] = [];
    const originalOpen = fs.openSync.bind(fs);
    vi.spyOn(fs, "openSync").mockImplementation((...args) => {
      opened.push(String(args[0]));
      return originalOpen(...args);
    });
    const listed = listExtensions();
    expect(listed.extensions).toEqual([
      {
        schema: 1,
        id: "metadata-only",
        version: "1.0.0",
        description: "Extension metadata-only",
        entries: [
          { kind: "workflow", id: "review", path: "workflows/review.md" },
          { kind: "workflow", id: "check", path: "workflows/check.md" },
        ],
      },
    ]);
    expect(opened.some((file) => file.endsWith("review.md"))).toBe(false);
    expect(opened.some((file) => file.endsWith("check.md"))).toBe(false);
    vi.restoreAllMocks();

    const pointerSource = writeExtensionSource("bounded-pointer");
    registerExtension(pointerSource, false);
    fs.writeFileSync(
      path.join(personalExtensionDir("bounded-pointer"), "current.json"),
      "x".repeat(64 * 1024),
    );
    const manifestSource = writeExtensionSource("bounded-manifest");
    registerExtension(manifestSource, false);
    fs.writeFileSync(
      path.join(versionDirs("bounded-manifest")[0], "manifest.yaml"),
      `schema: 1\n${"#".repeat(512 * 1024)}`,
    );
    const bounded = listExtensions();
    expect(bounded.extensions.map((ext) => ext.id)).toEqual([
      "metadata-only",
    ]);
    expect(
      bounded.warnings.some(
        (warning) =>
          warning.includes("bounded-pointer") &&
          /oversized|exceeds/i.test(warning),
      ),
    ).toBe(true);
    expect(
      bounded.warnings.some(
        (warning) =>
          warning.includes("bounded-manifest") &&
          /oversized|exceeds/i.test(warning),
      ),
    ).toBe(true);
    expect(() =>
      readExtensionEntry("workflow", "ext:bounded-pointer/review"),
    ).toThrow(/oversized|exceeds/i);
  });

  it("enforces safe personal root directories and sanitizes diagnostics", () => {
    const outside = path.join(testRoot, "outside-extensions");
    fs.mkdirSync(outside);
    const extensionsDir = path.join(os.homedir(), ".heap", "extensions");
    fs.mkdirSync(extensionsDir, { recursive: true });
    fs.symlinkSync(outside, path.join(extensionsDir, "bundles"));

    const source = writeExtensionSource("root-symlink-ext");
    expect(() => registerExtension(source, false)).toThrow(/symlink/i);
    const listed = listExtensions();
    expect(listed.extensions).toEqual([]);
    expect(listed.warnings).toHaveLength(1);
    expect(listed.warnings[0]).toMatch(/unsafe personal extension root/i);
    expect(fs.readdirSync(outside)).toEqual([]);

    fs.rmSync(path.join(extensionsDir, "bundles"));
    fs.mkdirSync(personalRoot(), { recursive: true });
    const outsideExt = path.join(testRoot, "outside-ext");
    fs.mkdirSync(outsideExt);
    fs.symlinkSync(outsideExt, path.join(personalRoot(), "linked-ext"));
    const linkedSource = writeExtensionSource("linked-ext");
    expect(() => registerExtension(linkedSource, false)).toThrow(/unsafe/i);
    expect(() => unregisterExtension("linked-ext")).toThrow(/unsafe/i);
    expect(fs.readdirSync(outsideExt)).toEqual([]);
    expect(listExtensions().warnings[0]).toContain("linked-ext");

    let error: unknown;
    try {
      registerExtension(
        writeExtensionSource("bad-control", {
          description: "Bad\u001b[31m",
        }),
        false,
      );
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    expectNoControlChars((error as Error).message);
  });

  it("validates entry references and kinds", () => {
    const source = writeExtensionSource("refs-ext");
    registerExtension(source, false);

    expect(() =>
      readExtensionEntry("workflow", "refs-ext/review"),
    ).toThrow(/invalid extension reference/i);
    expect(() =>
      readExtensionEntry("workflow", "ext:refs-ext"),
    ).toThrow(/invalid extension reference/i);
    expect(() =>
      readExtensionEntry("workflow", "ext:refs-ext/review/extra"),
    ).toThrow(/invalid extension reference/i);
    expect(() =>
      readExtensionEntry("workflow", "ext:refs-ext/missing"),
    ).toThrow(/has no workflow entry 'missing'/i);
    expect(() =>
      readExtensionEntry("unknown", "ext:refs-ext/review"),
    ).toThrow(/unsupported extension entry kind 'unknown'/i);
  });

  it("recovers after an interrupted pointer publication and failed replace", () => {
    const sourceV1 = writeExtensionSource("interrupted-ext", {
      version: "1.0.0",
      documents: { "workflows/review.md": "# V1\n" },
    });
    registerExtension(sourceV1, false);
    const pointerPath = path.join(
      personalExtensionDir("interrupted-ext"),
      "current.json",
    );
    fs.rmSync(pointerPath);
    expect(() =>
      readExtensionEntry("workflow", "ext:interrupted-ext/review"),
    ).toThrow(/no current pointer/i);
    const sourceV2 = writeExtensionSource("interrupted-ext", {
      version: "2.0.0",
      documents: { "workflows/review.md": "# V2\n" },
    });
    registerExtension(sourceV2, true);
    expect(
      readExtensionEntry("workflow", "ext:interrupted-ext/review").manifest
        .version,
    ).toBe("2.0.0");

    const realRename = fs.renameSync.bind(fs);
    const renameSpy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (String(to).endsWith("current.json")) {
        throw new Error("injected pointer rename failure");
      }
      return realRename(from, to);
    });
    const sourceV3 = writeExtensionSource("interrupted-ext", {
      version: "3.0.0",
      documents: { "workflows/review.md": "# V3\n" },
    });
    expect(() => registerExtension(sourceV3, true)).toThrow(
      /injected pointer rename failure/,
    );
    renameSpy.mockRestore();
    expect(
      readExtensionEntry("workflow", "ext:interrupted-ext/review").manifest
        .version,
    ).toBe("2.0.0");

    registerExtension(sourceV3, true);
    expect(
      readExtensionEntry("workflow", "ext:interrupted-ext/review").manifest
        .version,
    ).toBe("3.0.0");
    expect(versionDirs("interrupted-ext")).toHaveLength(1);
  });

  it("ignores stale private staging directories on later operations", () => {
    const source = writeExtensionSource("staging-ext");
    registerExtension(source, false);
    const stagingRoot = path.join(personalRoot(), ".staging");
    const leftover = path.join(stagingRoot, "op-crashed");
    fs.mkdirSync(leftover, { recursive: true });
    fs.writeFileSync(path.join(leftover, "partial"), "partial\n");

    const v2 = writeExtensionSource("staging-ext", {
      version: "2.0.0",
      documents: { "workflows/review.md": "# V2\n" },
    });
    registerExtension(v2, true);
    expect(
      readExtensionEntry("workflow", "ext:staging-ext/review").manifest
        .version,
    ).toBe("2.0.0");
    expect(fs.existsSync(path.join(leftover, "partial"))).toBe(true);
  });
});
