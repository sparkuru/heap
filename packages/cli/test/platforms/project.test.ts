import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stringify as stringifyYaml } from "yaml";
import {
  registerExtension,
  unregisterExtension,
} from "../../src/extensions/registry.js";
import {
  listAvailableProjectPlatforms,
  listConfiguredProjectPlatforms,
  prepareProjectPlatform,
  prepareProjectPlatformRemoval,
} from "../../src/platforms/project.js";

describe("project platform extensions", () => {
  const originalHome = process.env.HOME;
  let root: string;
  let project: string;

  function register(
    id = "tools",
    options: { version?: string; configDir?: string; instructions?: string; replace?: boolean } = {},
  ): void {
    const source = path.join(root, `source-${id}-${options.version ?? "1"}`);
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, "manifest.yaml"), stringifyYaml({
      schema: 1,
      id,
      version: options.version ?? "1.0.0",
      description: `Project integration for ${id}`,
      entries: [{ kind: "platform", id: "demo", path: "platform.json" }],
    }));
    fs.writeFileSync(path.join(source, "platform.json"), JSON.stringify({
      schema: 1,
      displayName: "Demo",
      configDir: options.configDir ?? ".demo",
      instructions: options.instructions ?? "RULES.md",
    }));
    registerExtension(source, options.replace ?? false);
  }

  function document(): string {
    return path.join(project, ".demo", "RULES.md");
  }

  function receipt(): string {
    return path.join(project, ".heap", "project-platforms.json");
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-project-platform-"));
    process.env.HOME = path.join(root, "home");
    fs.mkdirSync(process.env.HOME);
    project = path.join(root, "project");
    fs.mkdirSync(project);
    fs.mkdirSync(path.join(project, ".heap"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("discovers metadata, records an applied platform, and detects it in a copy without the registration", () => {
    register();
    const available = listAvailableProjectPlatforms();
    expect(available).toEqual({
      platforms: [{ id: "ext:tools/demo", version: "1.0.0", description: "Project integration for tools", fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) }],
      warnings: [],
    });
    fs.mkdirSync(path.join(project, ".demo"));
    expect(listConfiguredProjectPlatforms(project)).toEqual([]);
    const plan = prepareProjectPlatform(project, "ext:tools/demo", available.platforms[0].fingerprint);
    expect(plan.path).toBe(".demo/RULES.md");
    plan.verify();
    plan.apply();
    const configured = [{ id: "ext:tools/demo", displayName: "Demo", configDir: ".demo", instructions: "RULES.md" }];
    expect(listConfiguredProjectPlatforms(project)).toEqual(configured);
    const copy = path.join(root, "copy");
    fs.cpSync(project, copy, { recursive: true });
    unregisterExtension("tools");
    expect(listConfiguredProjectPlatforms(copy)).toEqual(configured);
    expect(listAvailableProjectPlatforms()).toEqual({ platforms: [], warnings: [] });
    expect(fs.readFileSync(path.join(copy, ".heap", "project-platforms.json"), "utf8")).not.toContain(root);
  });

  it("preserves arbitrary original bytes, avoids duplicate writes, and supports reversible removal", () => {
    register();
    fs.mkdirSync(path.dirname(document()));
    const original = Buffer.from([0xef, 0xbb, 0xbf, 0x75, 0x73, 0x65, 0x72, 0x0d, 0x0a, 0xff]);
    fs.writeFileSync(document(), original, { mode: 0o640 });
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    const beforeRepeat = fs.readFileSync(document());
    const receiptBeforeRepeat = fs.readFileSync(receipt());
    expect(beforeRepeat.subarray(0, original.length + 2)).toEqual(Buffer.concat([original, Buffer.from("\n\n")]));
    expect(beforeRepeat.subarray(original.length + 2).toString()).toMatch(/^<!-- HEAP:PLATFORM:START/);
    expect(receiptBeforeRepeat.toString()).not.toContain('"separator"');
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    expect(fs.readFileSync(document())).toEqual(beforeRepeat);
    expect(fs.readFileSync(receipt())).toEqual(receiptBeforeRepeat);
    fs.appendFileSync(document(), Buffer.from("user addition\r\n"));
    const beforeRemoval = fs.readFileSync(document());
    const removal = prepareProjectPlatformRemoval(project);
    expect(removal.paths).toEqual([".demo/RULES.md", ".heap/project-platforms.json"]);
    removal.apply();
    expect(fs.readFileSync(document())).toEqual(Buffer.concat([original, Buffer.from("user addition\r\n")]));
    expect(fs.statSync(document()).mode & 0o777).toBe(0o640);
    expect(listConfiguredProjectPlatforms(project)).toEqual([]);
    removal.rollback();
    expect(fs.readFileSync(document())).toEqual(beforeRemoval);
    expect(fs.readFileSync(receipt())).toEqual(receiptBeforeRepeat);
    expect(listConfiguredProjectPlatforms(project)).toHaveLength(1);
  });

  it("preserves modified managed guidance and its record during removal", () => {
    register();
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    const changed = fs.readFileSync(document(), "utf8").replace("project workflow", "user workflow");
    fs.writeFileSync(document(), changed);
    const originalReceipt = fs.readFileSync(receipt());
    expect(listConfiguredProjectPlatforms(project)).toEqual([]);
    expect(() => prepareProjectPlatform(project, "ext:tools/demo")).toThrow(/modified/i);
    const removal = prepareProjectPlatformRemoval(project);
    expect(removal.paths).toEqual([]);
    removal.apply();
    expect(fs.readFileSync(document(), "utf8")).toBe(changed);
    expect(fs.readFileSync(receipt())).toEqual(originalReceipt);
  });

  it("refuses a changed registration or project file after preview", () => {
    register();
    const plan = prepareProjectPlatform(project, "ext:tools/demo");
    register("tools", { version: "2.0.0", replace: true });
    expect(() => plan.apply()).toThrow(/changed/i);
    expect(fs.existsSync(document())).toBe(false);
    const next = prepareProjectPlatform(project, "ext:tools/demo");
    fs.mkdirSync(path.dirname(document()));
    fs.writeFileSync(document(), "new user file");
    expect(() => next.apply()).toThrow(/changed/i);
    expect(fs.readFileSync(document(), "utf8")).toBe("new user file");
    expect(fs.existsSync(receipt())).toBe(false);
  });

  it("refuses changed versions and conflicting owners of a dedicated host directory", () => {
    register();
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    register("other", { instructions: "OTHER.md" });
    expect(() => prepareProjectPlatform(project, "ext:other/demo")).toThrow(/owned/i);
    register("tools", { version: "2.0.0", replace: true });
    expect(() => prepareProjectPlatform(project, "ext:tools/demo")).toThrow(/changed/i);
    expect(fs.existsSync(path.join(project, ".demo", "OTHER.md"))).toBe(false);
  });

  it("applies separately previewed platforms without losing either project record", () => {
    register();
    register("second", { configDir: ".second" });
    const first = prepareProjectPlatform(project, "ext:tools/demo");
    const second = prepareProjectPlatform(project, "ext:second/demo");
    first.verify();
    second.verify();
    first.apply();
    second.verify();
    second.apply();
    expect(listConfiguredProjectPlatforms(project).map((item) => item.id)).toEqual([
      "ext:tools/demo", "ext:second/demo",
    ]);
  });

  it("rejects a 257th record after another previewed platform is applied", () => {
    register();
    register("second", { configDir: ".second" });
    const seed = prepareProjectPlatform(project, "ext:tools/demo");
    seed.apply();
    const original = JSON.parse(fs.readFileSync(receipt(), "utf8")) as { platforms: { id: string; configDir: string; blockHash: string }[] };
    const template = fs.readFileSync(document(), "utf8");
    seed.rollback();
    const platforms = Array.from({ length: 255 }, (_, index) => {
      const id = `ext:seed${index}/demo`;
      return { ...original.platforms[0], id, configDir: `.seed${index}`,
        blockHash: createHash("sha256").update(template.replaceAll("ext:tools/demo", id)).digest("hex") };
    });
    fs.writeFileSync(receipt(), JSON.stringify({ schema: 1, platforms }));
    const first = prepareProjectPlatform(project, "ext:tools/demo");
    const second = prepareProjectPlatform(project, "ext:second/demo");
    first.apply();
    const before = fs.readFileSync(receipt());
    expect(() => second.verify()).toThrow(/256 entry limit/i);
    expect(() => second.apply()).toThrow(/256 entry limit/i);
    expect(fs.readFileSync(receipt())).toEqual(before);
    expect(fs.existsSync(path.join(project, ".second", "RULES.md"))).toBe(false);
    first.rollback();
  });

  it("refuses an oversized receipt before opening it for reading", () => {
    fs.writeFileSync(receipt(), Buffer.alloc(1024 * 1024 + 1));
    const open = vi.spyOn(fs, "openSync");
    expect(() => listConfiguredProjectPlatforms(project)).toThrow(/too large/i);
    expect(open.mock.calls.some(([file]) => String(file) === receipt())).toBe(false);
  });

  it("rejects a receipt that would exceed one MiB after adding a platform", () => {
    register();
    const seed = prepareProjectPlatform(project, "ext:tools/demo");
    seed.apply();
    const original = JSON.parse(fs.readFileSync(receipt(), "utf8")) as { platforms: { id: string; configDir: string; blockHash: string }[] };
    const template = fs.readFileSync(document(), "utf8");
    seed.rollback();
    const sample = { ...original.platforms[0], id: "ext:/x", configDir: ".spare", blockHash: "0".repeat(64) };
    const base = JSON.stringify({ schema: 1, platforms: [sample] });
    const id = `ext:${"a".repeat(1024 * 1024 - 64 - Buffer.byteLength(base))}/x`;
    sample.id = id;
    sample.blockHash = createHash("sha256").update(template.replaceAll("ext:tools/demo", id)).digest("hex");
    const input = JSON.stringify({ schema: 1, platforms: [sample] });
    expect(Buffer.byteLength(input)).toBeLessThan(1024 * 1024);
    fs.writeFileSync(receipt(), input);
    expect(() => prepareProjectPlatform(project, "ext:tools/demo")).toThrow(/too large/i);
    expect(fs.readFileSync(receipt(), "utf8")).toBe(input);
    expect(fs.existsSync(document())).toBe(false);
  });

  it("returns independent byte previews and removes a newly created managed document", () => {
    register();
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    const originalDocument = fs.readFileSync(document());
    const originalReceipt = fs.readFileSync(receipt());
    const removal = prepareProjectPlatformRemoval(project);
    const changes = removal.changes;
    expect(changes.map((change) => change.path)).toEqual(removal.paths);
    expect(Buffer.from(changes[0].original)).toEqual(originalDocument);
    expect(changes[0].content).toBeNull();
    expect(Buffer.from(changes[1].original)).toEqual(originalReceipt);
    const receiptResult = Buffer.from(changes[1].content as Uint8Array);
    changes[0].original.fill(0);
    changes[1].original.fill(0);
    changes[1].content?.fill(0);
    expect(Buffer.from(removal.changes[0].original)).toEqual(originalDocument);
    expect(Buffer.from(removal.changes[1].content as Uint8Array)).toEqual(receiptResult);
    removal.apply();
    expect(fs.existsSync(document())).toBe(false);
    expect(fs.readFileSync(receipt())).toEqual(receiptResult);
    removal.rollback();
    expect(fs.readFileSync(document())).toEqual(originalDocument);
    expect(fs.readFileSync(receipt())).toEqual(originalReceipt);
  });

  it("preserves an originally empty document, including with a legacy receipt", () => {
    register();
    fs.mkdirSync(path.dirname(document()));
    fs.writeFileSync(document(), "");
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    const receiptValue = JSON.parse(fs.readFileSync(receipt(), "utf8")) as { platforms: { createdDocument?: boolean }[] };
    delete receiptValue.platforms[0].createdDocument;
    fs.writeFileSync(receipt(), JSON.stringify(receiptValue));
    const removal = prepareProjectPlatformRemoval(project);
    expect(removal.changes[0].content).toEqual(new Uint8Array());
    removal.apply();
    expect(fs.existsSync(document())).toBe(true);
    expect(fs.readFileSync(document())).toEqual(Buffer.alloc(0));
    removal.rollback();
    expect(listConfiguredProjectPlatforms(project)).toHaveLength(1);
  });

  it.skipIf(process.platform !== "linux")("restores a removed document's mode and extended attributes", () => {
    register();
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    fs.chmodSync(document(), 0o640);
    execFileSync("python3", ["-c", "import os,sys; os.setxattr(sys.argv[1], b'user.heap-test', b'value')", document()]);
    const original = fs.readFileSync(document());
    const removal = prepareProjectPlatformRemoval(project);
    removal.apply();
    expect(fs.existsSync(document())).toBe(false);
    removal.rollback();
    expect(fs.readFileSync(document())).toEqual(original);
    expect(fs.statSync(document()).mode & 0o777).toBe(0o640);
    expect(execFileSync("python3", ["-c", "import os,sys; sys.stdout.buffer.write(os.getxattr(sys.argv[1], b'user.heap-test'))", document()]).toString()).toBe("value");
  });

  it("rolls back several platform applications in reverse across receipt replacements", () => {
    register();
    register("second", { configDir: ".second" });
    register("third", { configDir: ".third" });
    fs.mkdirSync(path.dirname(document()));
    fs.writeFileSync(document(), "original content\n");
    const first = prepareProjectPlatform(project, "ext:tools/demo");
    const second = prepareProjectPlatform(project, "ext:second/demo");
    const third = prepareProjectPlatform(project, "ext:third/demo");
    first.apply();
    second.apply();
    third.apply();
    third.rollback();
    second.rollback();
    first.rollback();
    expect(fs.readFileSync(document(), "utf8")).toBe("original content\n");
    expect(fs.existsSync(path.join(project, ".second", "RULES.md"))).toBe(false);
    expect(fs.existsSync(path.join(project, ".third", "RULES.md"))).toBe(false);
    expect(fs.existsSync(receipt())).toBe(false);
  });

  it("refuses rollback after a concurrent receipt replacement, even with the same bytes", () => {
    register();
    register("second", { configDir: ".second" });
    const first = prepareProjectPlatform(project, "ext:tools/demo");
    const second = prepareProjectPlatform(project, "ext:second/demo");
    first.apply();
    second.apply();
    second.rollback();
    const saved = fs.readFileSync(receipt());
    fs.renameSync(receipt(), `${receipt()}.other`);
    fs.writeFileSync(receipt(), saved);
    const managed = fs.readFileSync(document());
    expect(() => first.rollback()).toThrow(/changed/i);
    expect(fs.readFileSync(receipt())).toEqual(saved);
    expect(fs.readFileSync(document())).toEqual(managed);
  });

  it("refuses to roll back a removal over a newly occupied destination", () => {
    register();
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    const original = fs.readFileSync(document());
    const removal = prepareProjectPlatformRemoval(project);
    removal.apply();
    fs.writeFileSync(document(), "user replacement");
    const currentReceipt = fs.readFileSync(receipt());
    expect(() => removal.rollback()).toThrow(/changed/i);
    expect(fs.readFileSync(document(), "utf8")).toBe("user replacement");
    expect(fs.readFileSync(receipt())).toEqual(currentReceipt);
    fs.unlinkSync(document());
    removal.rollback();
    expect(fs.readFileSync(document())).toEqual(original);
  });

  it("restores a deleted managed document when the receipt update fails", () => {
    register();
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    fs.chmodSync(document(), 0o640);
    const original = fs.readFileSync(document());
    const originalReceipt = fs.readFileSync(receipt());
    const removal = prepareProjectPlatformRemoval(project);
    const originalRename = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementation((source, destination) => {
      if (String(destination) === receipt()) throw new Error("injected receipt update failure");
      return originalRename(source, destination);
    });
    expect(() => removal.apply()).toThrow(/injected receipt update failure/);
    expect(fs.readFileSync(document())).toEqual(original);
    expect(fs.statSync(document()).mode & 0o777).toBe(0o640);
    expect(fs.readFileSync(receipt())).toEqual(originalReceipt);
  });

  it("rejects linked directories and documents, hard links, and case aliases", () => {
    register();
    const outside = path.join(root, "outside");
    fs.mkdirSync(outside);
    const victim = path.join(outside, "RULES.md");
    fs.writeFileSync(victim, "untouched");
    fs.symlinkSync(outside, path.join(project, ".demo"));
    expect(() => prepareProjectPlatform(project, "ext:tools/demo")).toThrow(/link/i);
    fs.unlinkSync(path.join(project, ".demo"));
    fs.mkdirSync(path.join(project, ".demo"));
    fs.symlinkSync(victim, document());
    expect(() => prepareProjectPlatform(project, "ext:tools/demo")).toThrow(/link/i);
    fs.unlinkSync(document());
    fs.linkSync(victim, document());
    expect(() => prepareProjectPlatform(project, "ext:tools/demo")).toThrow(/hard.link/i);
    fs.unlinkSync(document());
    fs.writeFileSync(path.join(project, ".demo", "rules.md"), "other user file");
    expect(() => prepareProjectPlatform(project, "ext:tools/demo")).toThrow(/case.collid/i);
    expect(fs.readFileSync(victim, "utf8")).toBe("untouched");
  });

  it("revalidates a tampered receipt before trusting its destination", () => {
    register();
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    const savedDocument = fs.readFileSync(document());
    const data = JSON.parse(fs.readFileSync(receipt(), "utf8")) as { platforms: { configDir: string }[] };
    data.platforms[0].configDir = ".git";
    fs.writeFileSync(receipt(), JSON.stringify(data));
    expect(() => listConfiguredProjectPlatforms(project)).toThrow(/reserved|host|destination/i);
    expect(() => prepareProjectPlatformRemoval(project)).toThrow(/reserved|host|destination/i);
    expect(fs.readFileSync(document())).toEqual(savedDocument);
  });

  it("does not let a tampered receipt claim adjacent user bytes", () => {
    register();
    fs.mkdirSync(path.dirname(document()));
    fs.writeFileSync(document(), "user-owned newline\n");
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    const savedDocument = fs.readFileSync(document());
    const data = JSON.parse(fs.readFileSync(receipt(), "utf8")) as { platforms: { separator: string }[] };
    data.platforms[0].separator = "\n";
    fs.writeFileSync(receipt(), JSON.stringify(data));
    expect(() => prepareProjectPlatformRemoval(project)).toThrow(/receipt/i);
    expect(fs.readFileSync(document())).toEqual(savedDocument);
  });

  it("restores an existing instruction file when receipt publication fails", () => {
    register();
    fs.mkdirSync(path.dirname(document()));
    fs.writeFileSync(document(), "original notes", { mode: 0o600 });
    const originalLink = fs.linkSync;
    vi.spyOn(fs, "linkSync").mockImplementation((source, destination) => {
      if (String(destination) === receipt()) throw new Error("injected receipt failure");
      return originalLink(source, destination);
    });
    expect(() => prepareProjectPlatform(project, "ext:tools/demo").apply()).toThrow(/injected receipt failure/);
    expect(fs.readFileSync(document(), "utf8")).toBe("original notes");
    expect(fs.statSync(document()).mode & 0o777).toBe(0o600);
    expect(fs.existsSync(receipt())).toBe(false);
  });

  it("rejects Private and stale removal plans without altering project files", () => {
    register();
    fs.writeFileSync(path.join(project, ".heap", ".private"), "private");
    expect(() => prepareProjectPlatform(project, "ext:tools/demo")).toThrow(/Private mode/);
    expect(fs.existsSync(document())).toBe(false);
    fs.unlinkSync(path.join(project, ".heap", ".private"));
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    const removal = prepareProjectPlatformRemoval(project);
    fs.appendFileSync(document(), "later user edit");
    const changed = fs.readFileSync(document());
    expect(() => removal.apply()).toThrow(/changed/i);
    expect(fs.readFileSync(document())).toEqual(changed);
    expect(listConfiguredProjectPlatforms(project)).toHaveLength(1);
  });
});
