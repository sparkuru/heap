import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const download = vi.hoisted(() => vi.fn());
vi.mock("giget", () => ({
  downloadTemplate: (source: string, options: { dir: string }) =>
    download(source, options),
}));

import {
  downloadRegistryDirect,
  parseRegistrySource,
} from "../../src/utils/template-fetcher.js";

describe.skipIf(process.platform === "win32")("remote spec symlinks", () => {
  let root: string;
  let cwd: string;
  let spec: string;
  let outside: string;
  const registry = parseRegistrySource("gh:example/registry/spec");

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-spec-links-"));
    cwd = path.join(root, "project");
    spec = path.join(cwd, ".trellis", "spec");
    outside = path.join(root, "outside");
    fs.mkdirSync(spec, { recursive: true });
    fs.mkdirSync(outside);
    download.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  function remoteFile(relative: string, content = "remote"): void {
    download.mockImplementation(async (_source: string, { dir }: { dir: string }) => {
      const file = path.join(dir, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    });
  }

  it("refuses an append through a nested destination directory link", async () => {
    fs.symlinkSync(outside, path.join(spec, "nested"), "dir");
    remoteFile("nested/escaped.md");

    const result = await downloadRegistryDirect(cwd, registry, "append");

    expect(result.success).toBe(false);
    expect(result.message).toMatch(/symlink/i);
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it("treats a dangling file link as occupied during append", async () => {
    const link = path.join(spec, "remote.md");
    fs.symlinkSync(path.join(outside, "escaped.md"), link);
    remoteFile("remote.md");

    const result = await downloadRegistryDirect(cwd, registry, "append");

    expect(result.success).toBe(true);
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.readdirSync(outside)).toEqual([]);
    expect(result.writtenFiles).toEqual([]);
  });

  it("refuses a destination link even when it points inside the project", async () => {
    const inside = path.join(spec, "actual");
    fs.mkdirSync(inside);
    fs.symlinkSync(inside, path.join(spec, "alias"), "dir");
    remoteFile("alias/remote.md");

    const result = await downloadRegistryDirect(cwd, registry, "append");

    expect(result.success).toBe(false);
    expect(fs.readdirSync(inside)).toEqual([]);
  });

  it("skips a dangling destination directory link without downloading", async () => {
    fs.rmSync(spec, { recursive: true });
    fs.symlinkSync(path.join(outside, "missing"), spec, "dir");

    const result = await downloadRegistryDirect(cwd, registry, "skip");

    expect(result.skipped).toBe(true);
    expect(download).not.toHaveBeenCalled();
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it("does not merge when a skip destination appears during installation", async () => {
    fs.rmSync(spec, { recursive: true });
    remoteFile("remote.md");
    const realMkdir = fs.promises.mkdir.bind(fs.promises);
    vi.spyOn(fs.promises, "mkdir").mockImplementation(async (dir, options) => {
      if (String(dir) === spec) {
        fs.mkdirSync(spec);
        fs.writeFileSync(path.join(spec, "user.md"), "user");
      }
      return realMkdir(dir, options as never);
    });

    const result = await downloadRegistryDirect(cwd, registry, "skip");

    expect(result.skipped).toBe(true);
    expect(fs.readdirSync(spec)).toEqual(["user.md"]);
    expect(result.writtenFiles).toBeUndefined();
  });

  it("refuses to overwrite a symlinked destination directory", async () => {
    fs.rmSync(spec, { recursive: true });
    fs.symlinkSync(outside, spec, "dir");
    remoteFile("remote.md");

    const result = await downloadRegistryDirect(cwd, registry, "overwrite");

    expect(result.success).toBe(false);
    expect(fs.lstatSync(spec).isSymbolicLink()).toBe(true);
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it("refuses a symlinked spec ancestor of a package destination", async () => {
    fs.rmSync(spec, { recursive: true });
    fs.symlinkSync(outside, spec, "dir");
    remoteFile("remote.md");

    const result = await downloadRegistryDirect(cwd, registry, "append", path.join(spec, "web"));

    expect(result.success).toBe(false);
    expect(result.unsafe).toBe(true);
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it("refuses source links before appending", async () => {
    const secret = path.join(outside, "secret.md");
    fs.writeFileSync(secret, "private");
    download.mockImplementation(async (_source: string, { dir }: { dir: string }) => {
      fs.mkdirSync(dir, { recursive: true });
      fs.symlinkSync(secret, path.join(dir, "remote.md"));
    });

    const result = await downloadRegistryDirect(cwd, registry, "append");

    expect(result.success).toBe(false);
    expect(fs.existsSync(path.join(spec, "remote.md"))).toBe(false);
    expect(fs.readFileSync(secret, "utf-8")).toBe("private");
  });

  it("refuses source files with multiple hard links", async () => {
    const secret = path.join(outside, "secret.md");
    fs.writeFileSync(secret, "private");
    download.mockImplementation(async (_source: string, { dir }: { dir: string }) => {
      fs.linkSync(secret, path.join(dir, "remote.md"));
    });

    const result = await downloadRegistryDirect(cwd, registry, "append");

    expect(result.success).toBe(false);
    expect(result.unsafe).toBe(true);
    expect(fs.existsSync(path.join(spec, "remote.md"))).toBe(false);
  });

  it("preserves the old tree if the downloaded overwrite source is unsafe", async () => {
    fs.writeFileSync(path.join(spec, "user.md"), "user");
    download.mockImplementation(async (_source: string, { dir }: { dir: string }) => {
      fs.mkdirSync(dir, { recursive: true });
      fs.symlinkSync(outside, path.join(dir, "unsafe"), "dir");
    });

    const result = await downloadRegistryDirect(cwd, registry, "overwrite");

    expect(result.success).toBe(false);
    expect(fs.readFileSync(path.join(spec, "user.md"), "utf-8")).toBe("user");
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it("preserves an explicitly symlinked workflow root", async () => {
    const sharedWorkflow = path.join(root, "shared-workflow");
    fs.renameSync(path.join(cwd, ".trellis"), sharedWorkflow);
    fs.symlinkSync(sharedWorkflow, path.join(cwd, ".trellis"), "dir");
    remoteFile("remote.md");

    const result = await downloadRegistryDirect(cwd, registry, "append");

    expect(result.success).toBe(true);
    expect(fs.readFileSync(path.join(sharedWorkflow, "spec", "remote.md"), "utf-8")).toBe("remote");
  });

  it("refuses a directory swapped for a link after preflight", async () => {
    const nested = path.join(spec, "nested");
    fs.mkdirSync(nested);
    remoteFile("nested/remote.md");
    const realLstat = fs.promises.lstat.bind(fs.promises);
    let nestedChecks = 0;
    vi.spyOn(fs.promises, "lstat").mockImplementation(async (file, options) => {
      if (String(file) === nested && ++nestedChecks === 2) {
        fs.renameSync(nested, path.join(root, "old-nested"));
        fs.symlinkSync(outside, nested, "dir");
      }
      return realLstat(file, options as never);
    });

    const result = await downloadRegistryDirect(cwd, registry, "append");

    expect(result.success).toBe(false);
    expect(result.unsafe).toBe(true);
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it("refuses a workflow root replaced by a link during installation", async () => {
    const workflow = path.join(cwd, ".trellis");
    remoteFile("remote.md");
    const realLstat = fs.promises.lstat.bind(fs.promises);
    let rootChecks = 0;
    vi.spyOn(fs.promises, "lstat").mockImplementation(async (file, options) => {
      if (String(file) === workflow && ++rootChecks === 3) {
        fs.renameSync(workflow, path.join(root, "old-workflow"));
        fs.symlinkSync(outside, workflow, "dir");
      }
      return realLstat(file, options as never);
    });

    const result = await downloadRegistryDirect(cwd, registry, "append");

    expect(result.success).toBe(false);
    expect(result.unsafe).toBe(true);
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it("restores the old tree when publishing an overwrite fails", async () => {
    fs.writeFileSync(path.join(spec, "user.md"), "user");
    remoteFile("remote.md");
    const realRename = fs.promises.rename.bind(fs.promises);
    vi.spyOn(fs.promises, "rename").mockImplementation(async (from, to) => {
      if (path.basename(String(from)) === "new" && String(from).includes(".trellis-install-")) {
        throw new Error("injected publish failure");
      }
      return realRename(from, to);
    });

    const result = await downloadRegistryDirect(cwd, registry, "overwrite");

    expect(result.success).toBe(false);
    expect(fs.readFileSync(path.join(spec, "user.md"), "utf-8")).toBe("user");
    expect(fs.readdirSync(path.dirname(spec))).toEqual(["spec"]);
  });

  it("retains the backup when an overwrite rollback is blocked", async () => {
    fs.writeFileSync(path.join(spec, "user.md"), "user");
    remoteFile("remote.md");
    const realRename = fs.promises.rename.bind(fs.promises);
    vi.spyOn(fs.promises, "rename").mockImplementation(async (from, to) => {
      if (path.basename(String(from)) === "new" && String(from).includes(".trellis-install-")) {
        fs.mkdirSync(spec);
        fs.writeFileSync(path.join(spec, "concurrent.md"), "concurrent");
        throw new Error("injected publish failure");
      }
      return realRename(from, to);
    });

    const result = await downloadRegistryDirect(cwd, registry, "overwrite");

    expect(result.success).toBe(false);
    const staging = fs.readdirSync(path.dirname(spec)).find((name) => name.startsWith(".trellis-install-"));
    expect(staging).toBeDefined();
    expect(fs.readFileSync(path.join(path.dirname(spec), staging ?? "", "previous/user.md"), "utf-8")).toBe("user");
    expect(fs.readFileSync(path.join(spec, "concurrent.md"), "utf-8")).toBe("concurrent");
    expect(result.message).toContain("original tree retained");
  });

  it("reports a partial append as failed without claiming the copied file", async () => {
    download.mockImplementation(async (_source: string, { dir }: { dir: string }) => {
      fs.writeFileSync(path.join(dir, "a.md"), "first");
      fs.writeFileSync(path.join(dir, "b.md"), "second");
    });
    const realOpen = fs.promises.open.bind(fs.promises);
    vi.spyOn(fs.promises, "open").mockImplementation(async (file, flags, mode) => {
      if (String(file) === path.join(spec, "b.md") && flags === "wx") {
        throw new Error("injected copy failure");
      }
      return realOpen(file, flags, mode);
    });

    const result = await downloadRegistryDirect(cwd, registry, "append");

    expect(result.success).toBe(false);
    expect(result.writtenFiles).toBeUndefined();
    expect(fs.readFileSync(path.join(spec, "a.md"), "utf-8")).toBe("first");
    expect(fs.existsSync(path.join(spec, "b.md"))).toBe(false);
  });
});
