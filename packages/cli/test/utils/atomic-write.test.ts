import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { captureFileAccessSnapshot, preflightFileAtomic, writeFileAtomic } from "../../src/utils/atomic-write.js";

function runAclTool(command: string, args: string[]): string | null {
  const result = spawnSync(command, args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return result.status === 0 && !result.error ? result.stdout : null;
}

/** The staging path may be bound through /proc/self/fd; resolve it for inspection. */
function realStagingDirectory(stagedFile: string): string {
  const parent = path.dirname(stagedFile);
  return parent.startsWith("/proc/self/fd/")
    ? fs.realpathSync(parent)
    : parent;
}

describe.skipIf(process.platform !== "linux")("writeFileAtomic", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-atomic-"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("writes new content and overwrites without leaving temporary files", () => {
    const target = path.join(dir, "a.json");
    writeFileAtomic(target, "old");
    writeFileAtomic(target, "new");
    expect(fs.readFileSync(target, "utf-8")).toBe("new");
    expect(fs.readdirSync(dir)).toEqual(["a.json"]);
  });

  it("preflights actual staging without publishing or changing the target", () => {
    const target = path.join(dir, "secret");
    fs.writeFileSync(target, "secret content", { mode: 0o600 });
    const before = fs.statSync(target);
    const rename = vi.spyOn(fs, "renameSync");
    const link = vi.spyOn(fs, "linkSync");

    preflightFileAtomic(target);

    expect(fs.readFileSync(target, "utf-8")).toBe("secret content");
    expect(fs.statSync(target).ino).toBe(before.ino);
    expect(fs.statSync(target).mode).toBe(before.mode);
    expect(fs.readdirSync(dir)).toEqual(["secret"]);
    expect(rename).not.toHaveBeenCalled();
    expect(link).not.toHaveBeenCalled();
  });

  it("preflights a missing target without Python or creating the destination", () => {
    const target = path.join(dir, "new-state");
    vi.stubEnv("PATH", path.join(dir, "empty-bin"));
    expect(() => preflightFileAtomic(target)).not.toThrow();
    expect(fs.existsSync(target)).toBe(false);
    expect(fs.readdirSync(dir)).toEqual([]);
    expect(() => preflightFileAtomic(target, { verifyFutureReplacement: true })).toThrow(/Python/i);
    expect(fs.existsSync(target)).toBe(false);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("uses python when python3 is absent, without shell parsing", () => {
    const executable = spawnSync("python3", ["-c", "import sys; print(sys.executable)"], {
      encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"],
    });
    expect(executable.status).toBe(0);
    const bin = path.join(dir, "bin");
    fs.mkdirSync(bin);
    fs.symlinkSync(executable.stdout.trim(), path.join(bin, "python"));
    const target = path.join(dir, "state");
    fs.writeFileSync(target, "old");
    vi.stubEnv("PATH", bin);

    preflightFileAtomic(target);
    writeFileAtomic(target, "new");
    expect(fs.readFileSync(target, "utf-8")).toBe("new");
  });

  it("does not fall back to python when python3 runs but fails", () => {
    const executable = spawnSync("python3", ["-c", "import sys; print(sys.executable)"], {
      encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"],
    });
    expect(executable.status).toBe(0);
    const bin = path.join(dir, "bin");
    fs.mkdirSync(bin);
    fs.symlinkSync(executable.stdout.trim(), path.join(bin, "python"));
    fs.writeFileSync(path.join(bin, "python3"), "#!/bin/sh\nprintf 'invalid interpreter\\n' >&2\nexit 1\n", { mode: 0o700 });
    const target = path.join(dir, "state");
    fs.writeFileSync(target, "old");
    vi.stubEnv("PATH", bin);

    expect(() => preflightFileAtomic(target)).toThrow(/invalid interpreter/);
    expect(fs.readFileSync(target, "utf-8")).toBe("old");
    expect(fs.readdirSync(dir).sort()).toEqual(["bin", "state"]);
  });

  it("requires an existing target when the caller requests it", () => {
    const target = path.join(dir, "missing");
    expect(() => writeFileAtomic(target, "new", { requireExisting: true })).toThrow(/missing file/i);
    expect(fs.existsSync(target)).toBe(false);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("refuses to replace a target when the caller requires a new file", () => {
    const target = path.join(dir, "state");
    fs.writeFileSync(target, "user data");
    expect(() => writeFileAtomic(target, "replacement", { requireMissing: true })).toThrow(/existing file/i);
    expect(fs.readFileSync(target, "utf-8")).toBe("user data");
    fs.unlinkSync(target);
    writeFileAtomic(target, "new", { requireMissing: true });
    expect(fs.readFileSync(target, "utf-8")).toBe("new");
  });

  it("rejects stale identity and access snapshots without changing the target", () => {
    const target = path.join(dir, "state");
    fs.writeFileSync(target, "old");
    const access = captureFileAccessSnapshot(target);
    expect(() => writeFileAtomic(target, "replacement", {
      requireExisting: true,
      expectedAccessFingerprint: "0".repeat(64),
    })).toThrow(/access metadata changed/i);
    expect(fs.readFileSync(target, "utf-8")).toBe("old");
    fs.writeFileSync(target, "new");
    expect(() => writeFileAtomic(target, "replacement", {
      requireExisting: true,
      expectedIdentity: access.identity,
      expectedAccessFingerprint: access.fingerprint,
    })).toThrow(/changed/i);
    expect(fs.readFileSync(target, "utf-8")).toBe("new");
    expect(fs.readdirSync(dir)).toEqual(["state"]);
  });

  it("preserves the existing file's mode, owner and group", () => {
    const target = path.join(dir, "private.json");
    fs.writeFileSync(target, "old", { mode: 0o600 });
    const before = fs.statSync(target);

    writeFileAtomic(target, "new");

    const after = fs.statSync(target);
    expect(after.mode & 0o7777).toBe(before.mode & 0o7777);
    expect(after.uid).toBe(before.uid);
    expect(after.gid).toBe(before.gid);
    expect(after.nlink).toBe(1);
  });

  it("refuses symlinks without changing the link or its target", () => {
    const real = path.join(dir, "real");
    const link = path.join(dir, "link");
    fs.writeFileSync(real, "old");
    fs.symlinkSync(real, link);

    expect(() => writeFileAtomic(link, "new")).toThrow(/symlink/i);
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(real, "utf-8")).toBe("old");
  });

  it("refuses hard-linked targets without splitting their identity", () => {
    const target = path.join(dir, "target");
    const other = path.join(dir, "other");
    fs.writeFileSync(target, "old");
    fs.linkSync(target, other);

    expect(() => writeFileAtomic(target, "new")).toThrow(/hard.?link/i);
    expect(fs.statSync(target).ino).toBe(fs.statSync(other).ino);
    expect(fs.readFileSync(other, "utf-8")).toBe("old");
    expect(fs.readdirSync(dir).sort()).toEqual(["other", "target"]);
  });

  it("refuses a read-only target without replacing it", () => {
    const target = path.join(dir, "readonly");
    fs.writeFileSync(target, "old", { mode: 0o444 });
    const before = fs.statSync(target);

    expect(() => writeFileAtomic(target, "new")).toThrow(/writ/i);
    const after = fs.statSync(target);
    expect(after.ino).toBe(before.ino);
    expect(after.mode & 0o7777).toBe(before.mode & 0o7777);
    expect(fs.readFileSync(target, "utf-8")).toBe("old");
  });

  it("does not follow a predictable temporary-file symlink", () => {
    const target = path.join(dir, "state");
    const victim = path.join(dir, "victim");
    const oldTemp = path.join(dir, `.state.${process.pid}.tmp`);
    fs.writeFileSync(target, "old");
    fs.writeFileSync(victim, "victim");
    fs.symlinkSync(victim, oldTemp);

    writeFileAtomic(target, "new");

    expect(fs.readFileSync(victim, "utf-8")).toBe("victim");
    expect(fs.lstatSync(target).isFile()).toBe(true);
    expect(fs.lstatSync(oldTemp).isSymbolicLink()).toBe(true);
  });

  it("keeps temporary contents in a private directory until rename", () => {
    const target = path.join(dir, "state");
    fs.writeFileSync(target, "old");
    const rename = fs.renameSync;
    const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      expect(fs.readFileSync(from, "utf-8")).toBe("new");
      const privateDir = realStagingDirectory(from.toString());
      expect(path.dirname(privateDir)).toBe(dir);
      expect(fs.statSync(privateDir).mode & 0o777).toBe(0o700);
      rename(from, to);
    });

    writeFileAtomic(target, "new");
    expect(spy).toHaveBeenCalledOnce();
    expect(fs.readdirSync(dir)).toEqual(["state"]);
  });

  it("does not expose staged contents when the private directory is replaced", () => {
    const attacker = path.join(dir, "attacker");
    fs.mkdirSync(attacker);
    const direct = path.join(dir, "direct");
    fs.writeFileSync(direct, "control");
    const target = path.join(dir, "state");
    const originalWrite = fs.writeFileSync;
    let swapped = false;
    vi.spyOn(fs, "writeFileSync").mockImplementation(((
      file: fs.PathOrFileDescriptor,
      data: string | NodeJS.ArrayBufferView,
      options?: fs.WriteFileOptions,
    ) => {
      if (!swapped && typeof file === "number" && data === "sensitive") {
        const name = fs
          .readdirSync(dir)
          .find((entry) => entry.startsWith(".trellis-write-"));
        if (name) {
          const privateDir = path.join(dir, name);
          fs.renameSync(privateDir, `${privateDir}.moved`);
          fs.symlinkSync(attacker, privateDir);
          swapped = true;
        }
      }
      return originalWrite(file, data, options);
    }) as typeof fs.writeFileSync);

    try {
      writeFileAtomic(target, "sensitive");
    } finally {
      vi.restoreAllMocks();
      for (const entry of fs.readdirSync(dir)) {
        if (entry.startsWith(".trellis-write-")) {
          fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
        }
      }
    }

    expect(swapped).toBe(true);
    expect(fs.readFileSync(target, "utf-8")).toBe("sensitive");
    expect(fs.statSync(target).mode & 0o777).toBe(
      fs.statSync(direct).mode & 0o777,
    );
    expect(fs.readdirSync(attacker)).toEqual([]);
  });

  it("fails closed when the private directory is replaced before staging", () => {
    const attacker = path.join(dir, "attacker");
    fs.mkdirSync(attacker);
    const target = path.join(dir, "state");
    const originalLstat = fs.lstatSync;
    let swapped = false;
    vi.spyOn(fs, "lstatSync").mockImplementation(((
      file: fs.PathLike,
      options?: fs.StatOptions,
    ) => {
      const result = originalLstat(file, options as fs.StatOptions);
      if (
        !swapped &&
        typeof file === "string" &&
        path.basename(file).startsWith(".trellis-write-") &&
        result.isDirectory()
      ) {
        fs.renameSync(file, `${file}.moved`);
        fs.symlinkSync(attacker, file);
        swapped = true;
      }
      return result;
    }) as typeof fs.lstatSync);

    try {
      expect(() => writeFileAtomic(target, "sensitive")).toThrow(
        /private temporary directory/i,
      );
    } finally {
      vi.restoreAllMocks();
      for (const entry of fs.readdirSync(dir)) {
        if (entry.startsWith(".trellis-write-")) {
          fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
        }
      }
    }

    expect(swapped).toBe(true);
    expect(fs.existsSync(target)).toBe(false);
    expect(fs.readdirSync(attacker)).toEqual([]);
  });

  it("creates a new file without the replacement-only filesystem gate", () => {
    const target = path.join(dir, "new-state");
    const actual = fs.statfsSync(dir);
    vi.spyOn(fs, "statfsSync").mockReturnValue({
      ...actual,
      type: 0xdeadbeef,
    });
    vi.stubEnv("PATH", path.join(dir, "empty-bin"));

    writeFileAtomic(target, "new");

    expect(fs.readFileSync(target, "utf-8")).toBe("new");
  });

  it("keeps the original and cleans temporary files when rename fails", () => {
    const target = path.join(dir, "state");
    fs.writeFileSync(target, "old", { mode: 0o600 });
    const before = fs.statSync(target);
    vi.spyOn(fs, "renameSync").mockImplementation(() => {
      throw new Error("simulated rename failure");
    });

    expect(() => writeFileAtomic(target, "new")).toThrow(
      "simulated rename failure",
    );
    expect(fs.readFileSync(target, "utf-8")).toBe("old");
    expect(fs.statSync(target).ino).toBe(before.ino);
    expect(fs.statSync(target).mode).toBe(before.mode);
    expect(fs.readdirSync(dir)).toEqual(["state"]);
  });

  it("keeps the original and cleans temporary files when content writing fails", () => {
    const target = path.join(dir, "state");
    fs.writeFileSync(target, "old", { mode: 0o600 });
    const before = fs.statSync(target);
    vi.spyOn(fs, "writeFileSync").mockImplementation(() => {
      throw new Error("simulated content write failure");
    });

    expect(() => writeFileAtomic(target, "new")).toThrow(
      "simulated content write failure",
    );
    expect(fs.readFileSync(target, "utf-8")).toBe("old");
    expect(fs.statSync(target).ino).toBe(before.ino);
    expect(fs.statSync(target).mode).toBe(before.mode);
    expect(fs.readdirSync(dir)).toEqual(["state"]);
  });

  it("does not overwrite a file created concurrently for a new target", () => {
    const target = path.join(dir, "state");
    const link = fs.linkSync;
    vi.spyOn(fs, "linkSync").mockImplementation((from, to) => {
      fs.writeFileSync(to, "concurrent");
      link(from, to);
    });

    expect(() => writeFileAtomic(target, "new")).toThrow();
    expect(fs.readFileSync(target, "utf-8")).toBe("concurrent");
    expect(fs.readdirSync(dir)).toEqual(["state"]);
  });

  it("does not report a published new file as failed if temporary cleanup fails", () => {
    const target = path.join(dir, "state");
    const unlink = fs.unlinkSync;
    const warning = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    vi.spyOn(fs, "unlinkSync").mockImplementation((file) => {
      if (file.toString() !== target) throw new Error("cleanup unavailable");
      unlink(file);
    });

    expect(() => writeFileAtomic(target, "new")).not.toThrow();
    expect(fs.readFileSync(target, "utf-8")).toBe("new");
    const privateDir = fs
      .readdirSync(dir)
      .find((name) => name.startsWith(".trellis-write-"));
    expect(privateDir).toBeDefined();
    const leftover = path.join(dir, privateDir ?? "", "file");
    expect(fs.statSync(target).nlink).toBe(2);
    expect(fs.statSync(leftover).ino).toBe(fs.statSync(target).ino);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining(leftover));
  });

  it("fails closed if Python is unavailable, but can create a new file", () => {
    const target = path.join(dir, "state");
    writeFileAtomic(target, "old");
    const uid = process.getuid?.();
    const aclSet =
      uid === undefined
        ? null
        : runAclTool("setfacl", ["-m", `u:${uid}:r--`, target]);
    const originalAcl =
      aclSet === null ? null : runAclTool("getfacl", ["-cpn", target]);
    const before = fs.statSync(target);
    vi.stubEnv("PATH", path.join(dir, "empty-path"));

    expect(() => writeFileAtomic(target, "new")).toThrow(/python/i);
    vi.unstubAllEnvs();
    expect(fs.readFileSync(target, "utf-8")).toBe("old");
    expect(fs.statSync(target).ino).toBe(before.ino);
    expect(fs.statSync(target).mode).toBe(before.mode);
    if (originalAcl !== null) {
      expect(runAclTool("getfacl", ["-cpn", target])).toBe(originalAcl);
    }
    expect(fs.readdirSync(dir)).toEqual(["state"]);
  });

  it("preserves the original bytes, inode and ACL when the metadata helper fails", () => {
    const target = path.join(dir, "state");
    fs.writeFileSync(target, "old", { mode: 0o600 });
    const uid = process.getuid?.();
    const aclSet =
      uid === undefined
        ? null
        : runAclTool("setfacl", ["-m", `u:${uid}:r--`, target]);
    const originalAcl =
      aclSet === null ? null : runAclTool("getfacl", ["-cpn", target]);
    const before = fs.statSync(target);
    const binaryDir = path.join(dir, "bin");
    fs.mkdirSync(binaryDir);
    fs.writeFileSync(
      path.join(binaryDir, "python3"),
      "#!/bin/sh\nprintf 'metadata helper failed\\n' >&2\nexit 1\n",
      { mode: 0o700 },
    );
    vi.stubEnv("PATH", binaryDir);

    expect(() => writeFileAtomic(target, "new")).toThrow(
      /metadata helper failed/,
    );
    vi.unstubAllEnvs();
    expect(fs.readFileSync(target, "utf-8")).toBe("old");
    expect(fs.statSync(target).ino).toBe(before.ino);
    expect(fs.statSync(target).mode).toBe(before.mode);
    if (originalAcl !== null) {
      expect(runAclTool("getfacl", ["-cpn", target])).toBe(originalAcl);
    }
    expect(fs.readdirSync(dir).sort()).toEqual(["bin", "state"]);
  });

  it("rejects an unverified filesystem before changing the target", () => {
    const target = path.join(dir, "state");
    fs.writeFileSync(target, "old");
    const before = fs.statSync(target);
    const actual = fs.statfsSync(dir);
    vi.spyOn(fs, "statfsSync").mockReturnValue({ ...actual, type: 0xdeadbeef });

    expect(() => writeFileAtomic(target, "new")).toThrow(/filesystem/i);
    expect(fs.readFileSync(target, "utf-8")).toBe("old");
    expect(fs.statSync(target).ino).toBe(before.ino);
    expect(fs.readdirSync(dir)).toEqual(["state"]);
  });

  it("preserves actual ACLs in the presence of a different parent default ACL", ({
    skip,
  }) => {
    const uid = process.getuid?.();
    if (
      uid === undefined ||
      runAclTool("setfacl", ["--version"]) === null ||
      runAclTool("getfacl", ["--version"]) === null
    ) {
      skip();
      return;
    }
    const result = runAclTool("setfacl", [
      "-m",
      `d:u::rwx,d:u:${uid}:r--,d:g::---,d:m::r--,d:o::---`,
      dir,
    ]);
    if (result === null) {
      skip();
      return;
    }
    const target = path.join(dir, "config");
    fs.writeFileSync(target, "old");
    expect(runAclTool("setfacl", ["-b", target])).not.toBeNull();
    fs.chmodSync(target, 0o640);
    const originalAcl = runAclTool("getfacl", ["-cpn", target]);
    expect(originalAcl).not.toBeNull();
    const rename = fs.renameSync;
    const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      const privateAcl = runAclTool("getfacl", [
        "-cpn",
        realStagingDirectory(from.toString()),
      ]);
      expect(privateAcl).toContain(`user:${uid}:r--\t#effective:---`);
      rename(from, to);
    });

    writeFileAtomic(target, "new");
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();

    expect(runAclTool("getfacl", ["-cpn", target])).toBe(originalAcl);
    expect(fs.readFileSync(target, "utf-8")).toBe("new");

    expect(
      runAclTool("setfacl", ["-m", `u:${uid}:r--`, target]),
    ).not.toBeNull();
    const namedAcl = runAclTool("getfacl", ["-cpn", target]);
    writeFileAtomic(target, "again");
    expect(runAclTool("getfacl", ["-cpn", target])).toBe(namedAcl);
  });

  it("creates a new file with the same inherited ACL as direct creation", ({
    skip,
  }) => {
    const uid = process.getuid?.();
    if (
      uid === undefined ||
      runAclTool("setfacl", ["--version"]) === null ||
      runAclTool("getfacl", ["--version"]) === null
    ) {
      skip();
      return;
    }
    fs.chmodSync(dir, 0o2700);
    if (
      runAclTool("setfacl", [
        "-m",
        `d:u::rwx,d:u:${uid}:r--,d:g::r-x,d:m::r-x,d:o::---`,
        dir,
      ]) === null
    ) {
      skip();
      return;
    }
    const direct = path.join(dir, "direct");
    const target = path.join(dir, "atomic");
    fs.writeFileSync(direct, "direct");
    writeFileAtomic(target, "atomic");
    expect(fs.statSync(target).mode & 0o7777).toBe(
      fs.statSync(direct).mode & 0o7777,
    );
    expect(fs.statSync(target).gid).toBe(fs.statSync(direct).gid);
    expect(runAclTool("getfacl", ["-cpn", target])).toBe(
      runAclTool("getfacl", ["-cpn", direct]),
    );
  });

  it("preserves user xattrs and removes extra temporary xattrs", ({ skip }) => {
    const source = path.join(dir, "source");
    const temporary = path.join(dir, "temporary");
    fs.writeFileSync(source, "old");
    fs.writeFileSync(temporary, "new");
    const setAttributes = spawnSync(
      "python3",
      [
        "-c",
        "import os,sys;os.setxattr(sys.argv[1], 'user.trellis-keep', b'kept');os.setxattr(sys.argv[2], 'user.trellis-extra', b'extra')",
        source,
        temporary,
      ],
      { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
    );
    if (setAttributes.status !== 0 || setAttributes.error) {
      skip();
      return;
    }
    const sourceFd = fs.openSync(source, "r");
    const temporaryFd = fs.openSync(temporary, "r+");
    try {
      const helper = fileURLToPath(
        new URL(
          "../../src/templates/cli-internal/copy-xattrs.py",
          import.meta.url,
        ),
      );
      const result = spawnSync("python3", [helper], {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe", sourceFd, temporaryFd],
      });
      expect(result.status).toBe(0);
    } finally {
      fs.closeSync(sourceFd);
      fs.closeSync(temporaryFd);
    }
    const inspect = (file: string): string | null => {
      const result = spawnSync(
        "python3",
        [
          "-c",
          "import json,os,sys;print(json.dumps({n:os.getxattr(sys.argv[1],n).decode() for n in os.listxattr(sys.argv[1]) if n.startswith('user.')}))",
          file,
        ],
        { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
      );
      return result.status === 0 && !result.error ? result.stdout.trim() : null;
    };
    expect(inspect(temporary)).toBe('{"user.trellis-keep": "kept"}');
    writeFileAtomic(source, "replaced");
    expect(inspect(source)).toBe('{"user.trellis-keep": "kept"}');
  });
});

it("refuses unsupported platforms before changing an existing file", () => {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), "trellis-atomic-platform-"),
  );
  const target = path.join(dir, "state");
  fs.writeFileSync(target, "old");
  const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");
  try {
    for (const platform of ["darwin", "win32"]) {
      Object.defineProperty(process, "platform", {
        value: platform,
        configurable: true,
      });
      expect(() => writeFileAtomic(target, "new")).toThrow(/require Linux/i);
      expect(fs.readFileSync(target, "utf-8")).toBe("old");
      expect(fs.readdirSync(dir)).toEqual(["state"]);
    }
  } finally {
    if (originalPlatform)
      Object.defineProperty(process, "platform", originalPlatform);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
