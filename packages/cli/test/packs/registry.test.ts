import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stringify as stringifyYaml } from "yaml";
import {
  personalPackDir as registryPersonalPackDir,
  personalPacks as registryPersonalPacks,
  readPersonalPack as registryReadPersonalPack,
  registerPack as registryRegisterPack,
  unregisterPack as registryUnregisterPack,
} from "../../src/packs/registry.js";

interface SourceOptions {
  dir?: string;
  version?: string;
  description?: string;
  workflow?: string;
  capabilities?: string[];
  files?: string[];
  documents?: Record<string, string>;
  manifestExtra?: Record<string, unknown>;
}

function personalRoot(): string {
  return path.join(os.homedir(), ".heap", "extensions", "packs");
}

function writePackSource(id: string, options: SourceOptions = {}): string {
  const dir =
    options.dir ??
    fs.mkdtempSync(path.join(os.homedir(), "..", `heap-pack-src-${id}-`));
  const workflow = options.workflow ?? "workflow.md";
  const manifest = {
    schema: 1,
    id,
    version: options.version ?? "1.0.0",
    description: options.description ?? `Pack ${id}`,
    workflow,
    capabilities: options.capabilities ?? [],
    files: options.files ?? [],
    ...options.manifestExtra,
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "pack.yaml"), stringifyYaml(manifest));
  const documents = options.documents ?? { [workflow]: `# ${id}\n` };
  for (const [name, content] of Object.entries(documents)) {
    const fullPath = path.join(dir, ...name.split("/"));
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content);
  }
  return dir;
}

function findFileUnder(root: string, name: string): string | undefined {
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

function snapshotDocPath(id: string, name: string): string {
  const found = findFileUnder(registryPersonalPackDir(id), name);
  if (!found) throw new Error(`Snapshot document not found: ${name}`);
  return found;
}

function versionDirs(id: string): string[] {
  const versions = path.join(registryPersonalPackDir(id), "versions");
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

describe("packs/registry personal storage", () => {
  const originalHome = process.env.HOME;
  let testRoot: string;

  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "heap-pack-registry-"));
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

  it("registers, lists, reads after source removal, and unregisters", () => {
    const source = writePackSource("rust-engineering", {
      version: "0.1.0",
      description: "Rust domain pack",
      files: ["guides/checklist.md"],
      documents: {
        "workflow.md": "# Rust workflow\n",
        "guides/checklist.md": "# Checklist\n",
      },
    });

    const registered = registryRegisterPack(source, false);
    expect(registered.id).toBe("rust-engineering");
    expect(registered.version).toBe("0.1.0");
    expect(registered.files).toEqual(["guides/checklist.md"]);
    expect(registryPersonalPackDir("rust-engineering")).toBe(
      path.join(personalRoot(), "rust-engineering"),
    );

    const listed = registryPersonalPacks();
    expect(listed.warnings).toEqual([]);
    expect(listed.packs).toEqual([registered]);

    fs.rmSync(source, { recursive: true, force: true });
    const read = registryReadPersonalPack("rust-engineering");
    expect(read.manifest).toEqual(registered);
    expect(read.documents).toEqual({
      "workflow.md": "# Rust workflow\n",
      "guides/checklist.md": "# Checklist\n",
    });

    registryUnregisterPack("rust-engineering");
    expect(registryPersonalPacks()).toEqual({ packs: [], warnings: [] });
    expect(() => registryReadPersonalPack("rust-engineering")).toThrow(
      /not registered/i,
    );
    expect(() => registryUnregisterPack("rust-engineering")).toThrow(
      /not registered/i,
    );
  });

  it("unregister preserves the original source directory", () => {
    const source = writePackSource("preserve-source");
    registryRegisterPack(source, false);
    registryUnregisterPack("preserve-source");
    expect(
      fs.readFileSync(path.join(source, "workflow.md"), "utf-8"),
    ).toBe("# preserve-source\n");
    expect(fs.existsSync(path.join(source, "pack.yaml"))).toBe(true);
  });

  it("is idempotent for identical content", () => {
    const source = writePackSource("same-content");
    const first = registryRegisterPack(source, false);
    const second = registryRegisterPack(source, false);
    expect(second).toEqual(first);
    expect(registryPersonalPacks().packs).toHaveLength(1);
    expect(versionDirs("same-content")).toHaveLength(1);
  });

  it("rejects same-version different-content even with replace", () => {
    const sourceA = writePackSource("same-version", {
      documents: { "workflow.md": "# A\n" },
    });
    registryRegisterPack(sourceA, false);
    const sourceB = writePackSource("same-version", {
      documents: { "workflow.md": "# B\n" },
    });
    expect(() => registryRegisterPack(sourceB, true)).toThrow(
      /same-version|different content/i,
    );
    expect(registryReadPersonalPack("same-version").documents["workflow.md"]).toBe(
      "# A\n",
    );
  });

  it("requires replace for a new version and preserves the old version on failure", () => {
    const sourceV1 = writePackSource("versions-pack", {
      version: "1.0.0",
      documents: { "workflow.md": "# V1\n" },
    });
    registryRegisterPack(sourceV1, false);
    const sourceV2 = writePackSource("versions-pack", {
      version: "2.0.0",
      documents: { "workflow.md": "# V2\n" },
    });
    expect(() => registryRegisterPack(sourceV2, false)).toThrow(
      /use --replace/i,
    );
    expect(registryReadPersonalPack("versions-pack").manifest.version).toBe(
      "1.0.0",
    );

    const badV3 = writePackSource("versions-pack", {
      version: "3.0.0",
      documents: { "workflow.md": "# V3\n" },
    });
    const outside = path.join(testRoot, "bad-v3-outside.md");
    fs.writeFileSync(outside, "# outside\n");
    fs.rmSync(path.join(badV3, "workflow.md"));
    fs.symlinkSync(outside, path.join(badV3, "workflow.md"));
    expect(() => registryRegisterPack(badV3, true)).toThrow(/symlink/i);
    expect(registryReadPersonalPack("versions-pack").manifest.version).toBe(
      "1.0.0",
    );

    registryRegisterPack(sourceV2, true);
    const readV2 = registryReadPersonalPack("versions-pack");
    expect(readV2.manifest.version).toBe("2.0.0");
    expect(readV2.documents["workflow.md"]).toBe("# V2\n");
    expect(versionDirs("versions-pack")).toHaveLength(1);
  });

  it("rejects unknown capabilities before writing any personal state", () => {
    const source = writePackSource("unknown-cap", {
      capabilities: ["not-a-real-capability"],
    });
    expect(() => registryRegisterPack(source, false)).toThrow(
      /unknown capability/i,
    );
    expect(fs.existsSync(path.join(os.homedir(), ".heap"))).toBe(false);
    expect(registryPersonalPacks()).toEqual({ packs: [], warnings: [] });
  });

  it("ignores unlisted source files and unrelated links without copying them", () => {
    const source = writePackSource("source-with-extras", {
      files: ["guides/checklist.md"],
      documents: {
        "workflow.md": "# Workflow\n",
        "guides/checklist.md": "# Checklist\n",
      },
    });
    fs.writeFileSync(path.join(source, "README.md"), "# extra\n");
    fs.mkdirSync(path.join(source, ".git"), { recursive: true });
    fs.writeFileSync(path.join(source, ".git", "config"), "[core]\n");
    fs.mkdirSync(path.join(source, "unrelated"));
    fs.writeFileSync(path.join(source, "unrelated", "notes.md"), "# notes\n");
    const outsideDir = path.join(testRoot, "outside-dir");
    fs.mkdirSync(outsideDir);
    fs.writeFileSync(path.join(outsideDir, "secret.md"), "# secret\n");
    fs.symlinkSync(
      path.join(outsideDir, "secret.md"),
      path.join(source, "unrelated-link.md"),
    );
    fs.symlinkSync(
      outsideDir,
      path.join(source, "unrelated-dir-link"),
    );

    registryRegisterPack(source, false);
    const read = registryReadPersonalPack("source-with-extras");
    expect(Object.keys(read.documents).sort()).toEqual([
      "guides/checklist.md",
      "workflow.md",
    ]);
    const snapshotDir = registryPersonalPackDir("source-with-extras");
    expect(findFileUnder(snapshotDir, "README.md")).toBeUndefined();
    expect(findFileUnder(snapshotDir, "config")).toBeUndefined();
    expect(findFileUnder(snapshotDir, "notes.md")).toBeUndefined();
    expect(findFileUnder(snapshotDir, "secret.md")).toBeUndefined();
    expect(findFileUnder(snapshotDir, "unrelated-link.md")).toBeUndefined();
  });

  it("protects declared source paths and the source root from links", () => {
    const symlinked = writePackSource("symlinked-source");
    const outside = path.join(testRoot, "outside.md");
    fs.writeFileSync(outside, "# outside\n");
    const docPath = path.join(symlinked, "workflow.md");
    fs.rmSync(docPath);
    fs.symlinkSync(outside, docPath);
    expect(() => registryRegisterPack(symlinked, false)).toThrow(/symlink/i);

    const nestedSource = writePackSource("symlinked-parent", {
      files: ["guides/checklist.md"],
      documents: {
        "workflow.md": "# Workflow\n",
        "guides/checklist.md": "# Checklist\n",
      },
    });
    const outsideGuides = path.join(testRoot, "outside-guides");
    fs.mkdirSync(outsideGuides);
    fs.writeFileSync(path.join(outsideGuides, "checklist.md"), "# Outside\n");
    fs.rmSync(path.join(nestedSource, "guides"), { recursive: true });
    fs.symlinkSync(outsideGuides, path.join(nestedSource, "guides"));
    expect(() => registryRegisterPack(nestedSource, false)).toThrow(/symlink/i);

    const hardLinked = writePackSource("hardlinked-source");
    const external = path.join(testRoot, "external.md");
    fs.writeFileSync(external, "# hard\n");
    fs.rmSync(path.join(hardLinked, "workflow.md"));
    fs.linkSync(external, path.join(hardLinked, "workflow.md"));
    expect(() => registryRegisterPack(hardLinked, false)).toThrow(/hard-linked/i);

    const rootTarget = writePackSource("root-target");
    const rootLink = path.join(testRoot, "root-link");
    fs.symlinkSync(rootTarget, rootLink);
    expect(() => registryRegisterPack(rootLink, false)).toThrow(/symlink/i);

    expect(registryPersonalPacks()).toEqual({ packs: [], warnings: [] });
  });

  it("registers a real frontend-design pack copy without copying source extras", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const official = path.resolve(
      here,
      "../../../../marketplace/packs/frontend-design",
    );
    const copy = path.join(testRoot, "frontend-design-copy");
    fs.cpSync(official, copy, { recursive: true });
    expect(fs.existsSync(path.join(copy, "README.md"))).toBe(true);

    const manifest = registryRegisterPack(copy, false);
    expect(manifest.id).toBe("frontend-design");
    expect(manifest.version).toBe("0.1.0");
    expect(manifest.files).toEqual(["docs/sources.md"]);
    const read = registryReadPersonalPack("frontend-design");
    expect(Object.keys(read.documents).sort()).toEqual([
      "docs/sources.md",
      "workflow.md",
    ]);
    const snapshotDir = registryPersonalPackDir("frontend-design");
    expect(findFileUnder(snapshotDir, "README.md")).toBeUndefined();
    expect(findFileUnder(snapshotDir, "pack.yaml")).toBeDefined();
  });

  it("rejects source directories overlapping the personal pack root", () => {
    const insidePacks = path.join(personalRoot(), "inside-pack");
    writePackSource("inside-pack", { dir: insidePacks });
    expect(() => registryRegisterPack(insidePacks, false)).toThrow(/overlap/i);

    const heapHome = path.join(os.homedir(), ".heap");
    fs.mkdirSync(heapHome, { recursive: true });
    writePackSource("parent-pack", { dir: heapHome });
    expect(() => registryRegisterPack(heapHome, false)).toThrow(/overlap/i);

    expect(() => registryRegisterPack(os.homedir(), false)).toThrow(/overlap/i);
  });

  it("rejects tampered snapshots and unregister leaves them untouched", () => {
    const source = writePackSource("tampered-pack", {
      documents: { "workflow.md": "# Original\n" },
    });
    registryRegisterPack(source, false);
    const docPath = snapshotDocPath("tampered-pack", "workflow.md");
    fs.writeFileSync(docPath, "# Tampered\n");

    expect(registryPersonalPacks().packs.map((pack) => pack.id)).toEqual([
      "tampered-pack",
    ]);
    expect(() => registryReadPersonalPack("tampered-pack")).toThrow(
      /fingerprint mismatch/i,
    );
    const sourceV2 = writePackSource("tampered-pack", {
      version: "2.0.0",
      documents: { "workflow.md": "# V2\n" },
    });
    expect(() => registryRegisterPack(sourceV2, true)).toThrow(
      /fingerprint mismatch/i,
    );
    expect(() => registryUnregisterPack("tampered-pack")).toThrow(
      /fingerprint mismatch/i,
    );
    expect(fs.readFileSync(docPath, "utf-8")).toBe("# Tampered\n");
    expect(fs.existsSync(registryPersonalPackDir("tampered-pack"))).toBe(true);
  });

  it("rejects unknown files and symlinks in the managed pack directory", () => {
    const source = writePackSource("unknown-snapshot");
    registryRegisterPack(source, false);
    const snapshotDir = path.dirname(
      snapshotDocPath("unknown-snapshot", "workflow.md"),
    );
    fs.writeFileSync(path.join(snapshotDir, "extra.md"), "# extra\n");
    expect(registryPersonalPacks().packs.map((pack) => pack.id)).toEqual([
      "unknown-snapshot",
    ]);
    expect(() => registryReadPersonalPack("unknown-snapshot")).toThrow(
      /unexpected file/i,
    );
    expect(() => registryUnregisterPack("unknown-snapshot")).toThrow(
      /unexpected file/i,
    );
    expect(fs.existsSync(path.join(snapshotDir, "extra.md"))).toBe(true);

    const symlinkTarget = path.join(testRoot, "link-target.md");
    fs.writeFileSync(symlinkTarget, "# target\n");
    fs.symlinkSync(
      symlinkTarget,
      path.join(registryPersonalPackDir("unknown-snapshot"), "stray-link"),
    );
    expect(() => registryReadPersonalPack("unknown-snapshot")).toThrow(
      /symlink|unexpected/i,
    );
    expect(
      fs.existsSync(
        path.join(registryPersonalPackDir("unknown-snapshot"), "stray-link"),
      ),
    ).toBe(true);
  });

  it("warns on corrupt packs in listing while keeping other packs usable", () => {
    const goodSource = writePackSource("good-pack");
    registryRegisterPack(goodSource, false);
    const brokenDir = path.join(personalRoot(), "broken-pack");
    fs.mkdirSync(brokenDir, { recursive: true });
    fs.writeFileSync(path.join(brokenDir, "current.json"), "{not-json\n");

    const listed = registryPersonalPacks();
    expect(listed.packs.map((pack) => pack.id)).toEqual(["good-pack"]);
    expect(listed.warnings).toHaveLength(1);
    expect(listed.warnings[0]).toContain("broken-pack");
    expect(registryReadPersonalPack("good-pack").manifest.id).toBe("good-pack");
  });

  it("metadata listing does not read pack document bodies", () => {
    const source = writePackSource("metadata-only", {
      files: ["notes.md"],
      documents: {
        "workflow.md": "# Workflow body\n",
        "notes.md": "# Notes body\n",
      },
    });
    registryRegisterPack(source, false);
    const opened: string[] = [];
    const originalOpen = fs.openSync.bind(fs);
    vi.spyOn(fs, "openSync").mockImplementation((...args) => {
      opened.push(String(args[0]));
      return originalOpen(...args);
    });

    const listed = registryPersonalPacks();
    expect(listed.packs).toEqual([
      {
        schema: 1,
        id: "metadata-only",
        version: "1.0.0",
        description: "Pack metadata-only",
        workflow: "workflow.md",
        capabilities: [],
        files: ["notes.md"],
      },
    ]);
    expect(opened.some((file) => file.endsWith("workflow.md"))).toBe(false);
    expect(opened.some((file) => file.endsWith("notes.md"))).toBe(false);
  });

  it("bounds personal metadata reads while preserving other listed packs", () => {
    const goodSource = writePackSource("bounded-good");
    registryRegisterPack(goodSource, false);

    const pointerSource = writePackSource("bounded-pointer");
    registryRegisterPack(pointerSource, false);
    fs.writeFileSync(
      path.join(registryPersonalPackDir("bounded-pointer"), "current.json"),
      "x".repeat(64 * 1024),
    );

    const manifestSource = writePackSource("bounded-manifest");
    registryRegisterPack(manifestSource, false);
    fs.writeFileSync(
      snapshotDocPath("bounded-manifest", "pack.yaml"),
      `schema: 1\n${"#".repeat(512 * 1024)}`,
    );

    const listed = registryPersonalPacks();
    expect(listed.packs.map((pack) => pack.id)).toEqual(["bounded-good"]);
    expect(listed.warnings).toHaveLength(2);
    expect(
      listed.warnings.some(
        (warning) =>
          warning.includes("bounded-pointer") && /oversized|exceeds/i.test(warning),
      ),
    ).toBe(true);
    expect(
      listed.warnings.some(
        (warning) =>
          warning.includes("bounded-manifest") && /oversized|exceeds/i.test(warning),
      ),
    ).toBe(true);
    expect(() => registryReadPersonalPack("bounded-pointer")).toThrow(
      /oversized|exceeds/i,
    );
    expect(() => registryReadPersonalPack("bounded-manifest")).toThrow(
      /oversized|exceeds/i,
    );
  });

  it("enforces safe personal root and id directories", () => {
    const outside = path.join(testRoot, "outside-packs");
    fs.mkdirSync(outside);
    const extensionsDir = path.join(os.homedir(), ".heap", "extensions");
    fs.mkdirSync(extensionsDir, { recursive: true });
    fs.symlinkSync(outside, path.join(extensionsDir, "packs"));

    const source = writePackSource("root-symlink-pack");
    expect(() => registryRegisterPack(source, false)).toThrow(/symlink/i);
    const listed = registryPersonalPacks();
    expect(listed.packs).toEqual([]);
    expect(listed.warnings).toHaveLength(1);
    expect(listed.warnings[0]).toMatch(/unsafe personal pack root/i);
    expect(fs.readdirSync(outside)).toEqual([]);

    fs.rmSync(path.join(extensionsDir, "packs"));
    fs.mkdirSync(personalRoot(), { recursive: true });
    const outsidePack = path.join(testRoot, "outside-pack");
    fs.mkdirSync(outsidePack);
    fs.symlinkSync(outsidePack, path.join(personalRoot(), "linked-pack"));
    const linkedSource = writePackSource("linked-pack");
    expect(() => registryRegisterPack(linkedSource, false)).toThrow(/unsafe/i);
    expect(() => registryUnregisterPack("linked-pack")).toThrow(/unsafe/i);
    expect(fs.readdirSync(outsidePack)).toEqual([]);
    expect(registryPersonalPacks().warnings[0]).toContain("linked-pack");
  });

  it("sanitizes untrusted control characters in errors and warnings", () => {
    let error: unknown;
    try {
      registryPersonalPackDir("bad\u001b[31m");
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    expectNoControlChars((error as Error).message);

    const source = writePackSource("control-desc", {
      description: "Bad\u001b[31m",
    });
    let manifestError: unknown;
    try {
      registryRegisterPack(source, false);
    } catch (caught) {
      manifestError = caught;
    }
    expect(manifestError).toBeInstanceOf(Error);
    expectNoControlChars((manifestError as Error).message);

    fs.mkdirSync(personalRoot(), { recursive: true });
    fs.mkdirSync(path.join(personalRoot(), "bad\u001bname"));
    const listed = registryPersonalPacks();
    expect(listed.warnings).toHaveLength(1);
    expectNoControlChars(listed.warnings[0]);
  });

  it("recovers stale locks and waits for a concurrent lock holder", async () => {
    const dead = spawnSync(process.execPath, ["-e", "process.exit(0)"]);
    const deadPid = dead.pid;
    if (deadPid === undefined) throw new Error("dead child pid unavailable");
    const locksDir = path.join(personalRoot(), ".locks");
    fs.mkdirSync(locksDir, { recursive: true });
    fs.writeFileSync(
      path.join(locksDir, "stale-lock.lock"),
      JSON.stringify({ pid: deadPid, token: "dead", createdAt: Date.now() }),
    );
    const staleSource = writePackSource("stale-lock");
    registryRegisterPack(staleSource, false);
    expect(fs.existsSync(path.join(locksDir, "stale-lock.lock"))).toBe(false);

    const childScript = path.join(testRoot, "hold-lock.cjs");
    fs.writeFileSync(
      childScript,
      [
        'const fs = require("node:fs");',
        "const [lockPath, readyPath] = process.argv.slice(2);",
        'fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, token: "holder", createdAt: Date.now() }));',
        'fs.writeFileSync(readyPath, "ready");',
        "setTimeout(() => { try { fs.unlinkSync(lockPath); } catch {} }, 250);",
      ].join("\n"),
    );
    const lockPath = path.join(locksDir, "waited-lock.lock");
    const readyPath = path.join(testRoot, "ready");
    const child = spawn(process.execPath, [childScript, lockPath, readyPath], {
      stdio: "ignore",
    });
    try {
      const startWait = Date.now();
      while (!fs.existsSync(readyPath)) {
        if (Date.now() - startWait > 3000) {
          throw new Error("child did not acquire test lock");
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
      const waitedSource = writePackSource("waited-lock");
      const start = Date.now();
      registryRegisterPack(waitedSource, false);
      expect(Date.now() - start).toBeGreaterThanOrEqual(100);
      expect(fs.existsSync(lockPath)).toBe(false);
    } finally {
      if (child.exitCode === null) child.kill();
      await new Promise<void>((resolve) => {
        if (child.exitCode !== null) {
          resolve();
          return;
        }
        child.once("exit", () => resolve());
      });
    }
  });

  it("recovers after an interrupted pointer publication and failed replace", () => {
    const sourceV1 = writePackSource("interrupted-pack", {
      version: "1.0.0",
      documents: { "workflow.md": "# V1\n" },
    });
    registryRegisterPack(sourceV1, false);

    const pointerPath = path.join(
      registryPersonalPackDir("interrupted-pack"),
      "current.json",
    );
    fs.rmSync(pointerPath);
    expect(() => registryReadPersonalPack("interrupted-pack")).toThrow(
      /no current pointer/i,
    );
    const sourceV2 = writePackSource("interrupted-pack", {
      version: "2.0.0",
      documents: { "workflow.md": "# V2\n" },
    });
    registryRegisterPack(sourceV2, true);
    expect(registryReadPersonalPack("interrupted-pack").manifest.version).toBe(
      "2.0.0",
    );

    const realRename = fs.renameSync.bind(fs);
    const renameSpy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (String(to).endsWith("current.json")) {
        throw new Error("injected pointer rename failure");
      }
      return realRename(from, to);
    });
    const sourceV3 = writePackSource("interrupted-pack", {
      version: "3.0.0",
      documents: { "workflow.md": "# V3\n" },
    });
    expect(() => registryRegisterPack(sourceV3, true)).toThrow(
      /injected pointer rename failure/,
    );
    renameSpy.mockRestore();
    expect(registryReadPersonalPack("interrupted-pack").manifest.version).toBe(
      "2.0.0",
    );

    registryRegisterPack(sourceV3, true);
    expect(registryReadPersonalPack("interrupted-pack").manifest.version).toBe(
      "3.0.0",
    );
    expect(versionDirs("interrupted-pack")).toHaveLength(1);
  });

  it("ignores stale private staging directories on later operations", () => {
    const source = writePackSource("staging-leftover");
    registryRegisterPack(source, false);
    const stagingRoot = path.join(personalRoot(), ".staging");
    const leftover = path.join(stagingRoot, "op-crashed");
    fs.mkdirSync(leftover, { recursive: true });
    fs.writeFileSync(path.join(leftover, "partial"), "partial\n");

    const v2 = writePackSource("staging-leftover", {
      version: "2.0.0",
      documents: { "workflow.md": "# V2\n" },
    });
    registryRegisterPack(v2, true);
    expect(registryReadPersonalPack("staging-leftover").manifest.version).toBe(
      "2.0.0",
    );
    expect(fs.existsSync(path.join(leftover, "partial"))).toBe(true);
  });
});
