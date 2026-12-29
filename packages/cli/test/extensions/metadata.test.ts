import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import {
  listExtensions,
  listExtensionSnapshots,
  readExtensionEntry,
  registerExtension,
} from "../../src/extensions/registry.js";

const FINGERPRINT = /^[a-f0-9]{64}$/;

function personalRoot(): string {
  return path.join(os.homedir(), ".heap", "extensions", "bundles");
}

function personalExtensionDir(id: string): string {
  return path.join(personalRoot(), id);
}

function writeExtensionSource(
  id: string,
  options: {
    version?: string;
    description?: string;
    document?: string;
  } = {},
): { dir: string; manifest: Record<string, unknown> } {
  const dir = fs.mkdtempSync(path.join(os.homedir(), "..", `heap-meta-src-${id}-`));
  const document = options.document ?? `# ${id} review\n`;
  const manifest = {
    schema: 1,
    id,
    version: options.version ?? "1.0.0",
    description: options.description ?? `Extension ${id}`,
    entries: [{ kind: "workflow", id: "review", path: "workflows/review.md" }],
  };
  fs.mkdirSync(path.join(dir, "workflows"), { recursive: true });
  fs.writeFileSync(path.join(dir, "manifest.yaml"), stringifyYaml(manifest));
  fs.writeFileSync(path.join(dir, "workflows", "review.md"), document);
  return { dir, manifest };
}

function versionDir(id: string): string {
  const versions = path.join(personalExtensionDir(id), "versions");
  const [name] = fs.readdirSync(versions);
  return path.join(versions, name);
}

describe("extension snapshot metadata", () => {
  const originalHome = process.env.HOME;
  let testRoot: string;

  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "heap-meta-test-"));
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

  it("lists manifest metadata with the verified read fingerprint and no manifest pollution", () => {
    const { dir, manifest } = writeExtensionSource("heap-rust", {
      description: "Rust project guidance",
    });
    registerExtension(dir, false);

    const listed = listExtensionSnapshots();
    expect(listed.warnings).toEqual([]);
    expect(listed.extensions).toHaveLength(1);
    const snapshot = listed.extensions[0];
    expect(snapshot).toEqual({
      ...manifest,
      fingerprint: expect.stringMatching(FINGERPRINT),
    });
    const read = readExtensionEntry("workflow", "ext:heap-rust/review");
    expect(snapshot.fingerprint).toBe(read.fingerprint);

    const legacy = listExtensions();
    expect(legacy).toEqual({ extensions: [manifest], warnings: [] });
    expect(legacy.extensions[0]).not.toHaveProperty("fingerprint");
    expect(JSON.stringify(legacy.extensions)).not.toContain("fingerprint");
    expect(read.manifest).not.toHaveProperty("fingerprint");
  });

  it("keeps listing metadata-only and reads the pointer fingerprint without document bodies", () => {
    const { dir } = writeExtensionSource("metadata-ext");
    registerExtension(dir, false);
    const expected = readExtensionEntry(
      "workflow",
      "ext:metadata-ext/review",
    ).fingerprint;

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
      opened.some((file) => file.endsWith(path.join("workflows", "review.md"))),
    ).toBe(false);
    expect(opened.some((file) => file.endsWith("manifest.yaml"))).toBe(true);
    expect(opened.some((file) => file.endsWith("current.json"))).toBe(true);
  });

  it("reports corrupted entries as warnings without hiding healthy snapshots", () => {
    const { dir } = writeExtensionSource("healthy-ext");
    registerExtension(dir, false);
    const brokenDir = path.join(personalRoot(), "broken-ext");
    fs.mkdirSync(brokenDir, { recursive: true });
    fs.writeFileSync(path.join(brokenDir, "current.json"), "{not-json\n");

    const listed = listExtensionSnapshots();
    expect(listed.extensions.map((extension) => extension.id)).toEqual([
      "healthy-ext",
    ]);
    expect(listed.extensions[0].fingerprint).toMatch(FINGERPRINT);
    expect(listed.warnings).toHaveLength(1);
    expect(listed.warnings[0]).toContain("broken-ext");
  });

  it("updates the listed fingerprint after an explicit replacement", () => {
    const first = writeExtensionSource("replace-ext", {
      version: "1.0.0",
      document: "# V1\n",
    });
    registerExtension(first.dir, false);
    const firstFingerprint = listExtensionSnapshots().extensions[0].fingerprint;
    expect(firstFingerprint).toMatch(FINGERPRINT);

    const second = writeExtensionSource("replace-ext", {
      version: "2.0.0",
      document: "# V2\n",
    });
    registerExtension(second.dir, true);
    const replaced = listExtensionSnapshots();
    expect(replaced.warnings).toEqual([]);
    expect(replaced.extensions[0].version).toBe("2.0.0");
    expect(replaced.extensions[0].fingerprint).not.toBe(firstFingerprint);
    expect(replaced.extensions[0].fingerprint).toMatch(FINGERPRINT);
    expect(replaced.extensions[0].fingerprint).toBe(
      readExtensionEntry("workflow", "ext:replace-ext/review").fingerprint,
    );
  });

  it("returns an empty catalog when no personal extension root exists", () => {
    expect(listExtensionSnapshots()).toEqual({
      extensions: [],
      warnings: [],
    });
  });

  it("does not verify document bodies during metadata listing of a tampered snapshot", () => {
    const { dir } = writeExtensionSource("tampered-meta");
    registerExtension(dir, false);
    const originalFingerprint =
      listExtensionSnapshots().extensions[0].fingerprint;
    fs.writeFileSync(
      path.join(versionDir("tampered-meta"), "workflows", "review.md"),
      "# Tampered\n",
    );

    const listed = listExtensionSnapshots();
    expect(listed.extensions[0].fingerprint).toBe(originalFingerprint);
    expect(() =>
      readExtensionEntry("workflow", "ext:tampered-meta/review"),
    ).toThrow(/fingerprint mismatch/i);
  });
});
