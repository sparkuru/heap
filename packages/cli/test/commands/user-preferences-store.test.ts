import {
  spawn,
  spawnSync,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  readPreferences,
  updatePreference,
  type PreferenceKey,
} from "../../src/commands/user-preferences-store.js";
import {
  canPreserveReplacementMetadata,
  canUseTrustedMetadataHelper,
} from "../../src/utils/atomic-write.js";

const workerName = process.env.HEAP_PREFERENCES_TEST_WORKER;
const workerRoot = process.env.HEAP_PREFERENCES_TEST_ROOT;
const canWriteInTemp =
  canPreserveReplacementMetadata(os.tmpdir()) && canUseTrustedMetadataHelper();
const sleepWord = new Int32Array(new SharedArrayBuffer(4));
let root: string;
let home: string;

function heapDir(): string {
  return path.join(home, ".heap");
}

function preferenceFile(): string {
  return path.join(heapDir(), "preferences.json");
}

function makeStore(content: string | Uint8Array): void {
  fs.mkdirSync(heapDir(), { mode: 0o700 });
  fs.writeFileSync(preferenceFile(), content, { mode: 0o600 });
}

function waitForExit(child: ChildProcessWithoutNullStreams): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = "";
    child.stdout.on("data", (data: Buffer) => {
      output += data.toString();
    });
    child.stderr.on("data", (data: Buffer) => {
      output += data.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(output);
      else reject(new Error(`Worker failed (${String(code)}): ${output}`));
    });
  });
}

beforeEach(() => {
  if (workerName && workerRoot) {
    root = workerRoot;
    home = path.join(root, "home");
  } else {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-preferences-test-"));
    home = path.join(root, "home");
    fs.mkdirSync(home, { mode: 0o700 });
  }
  vi.stubEnv("HOME", home);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (!workerName) fs.rmSync(root, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")("user preferences store", () => {
  it("reads and resets an absent store without creating anything", () => {
    expect(readPreferences()).toEqual({});
    expect(updatePreference("testing_policy", null)).toEqual({
      before: null,
      after: null,
      changed: false,
    });
    expect(fs.readdirSync(home)).toEqual([]);
  });

  it.each(["missing", "existing"])(
    "rejects a first change on an unsupported filesystem before creating anything in a %s store",
    (kind) => {
      if (kind === "existing") fs.mkdirSync(heapDir(), { mode: 0o700 });
      const statfs = vi.spyOn(fs, "statfsSync").mockImplementation(() => {
        throw new Error("unsupported");
      });
      expect(readPreferences()).toEqual({});
      expect(updatePreference("task_mode", null)).toEqual({
        before: null,
        after: null,
        changed: false,
      });
      expect(statfs).not.toHaveBeenCalled();
      expect(() => updatePreference("task_mode", "learning")).toThrow();
      expect(statfs).toHaveBeenCalledWith(
        kind === "existing" ? heapDir() : home,
      );
      if (kind === "existing") expect(fs.readdirSync(heapDir())).toEqual([]);
      else expect(fs.readdirSync(home)).toEqual([]);
    },
  );

  it("allows reads and no-ops but refuses changes to an existing store on an unsupported filesystem", () => {
    const content =
      '{"schemaVersion":1,"preferences":{"task_mode":"learning"}}';
    makeStore(content);
    const statfs = vi.spyOn(fs, "statfsSync").mockImplementation(() => {
      throw new Error("unsupported");
    });
    expect(readPreferences()).toEqual({ task_mode: "learning" });
    expect(updatePreference("task_mode", "learning")).toEqual({
      before: "learning",
      after: "learning",
      changed: false,
    });
    expect(updatePreference("testing_policy", null)).toEqual({
      before: null,
      after: null,
      changed: false,
    });
    expect(statfs).not.toHaveBeenCalled();
    expect(() => updatePreference("task_mode", "creative")).toThrow();
    expect(() => updatePreference("task_mode", null)).toThrow();
    expect(fs.readFileSync(preferenceFile(), "utf8")).toBe(content);
    expect(fs.readdirSync(heapDir())).toEqual(["preferences.json"]);
  });

  describe.skipIf(process.platform !== "linux")(
    "without a trusted system Python",
    () => {
      it.each(["missing", "existing"])(
        "rejects actual changes before writing a %s store",
        (kind) => {
          const content =
            '{"schemaVersion":1,"preferences":{"task_mode":"learning"}}';
          if (kind === "existing") makeStore(content);
          const stats = fs.statfsSync(home);
          vi.spyOn(fs, "statfsSync").mockReturnValue({
            ...stats,
            type: 0x01021994,
          });
          const original = fs.lstatSync.bind(fs);
          vi.spyOn(fs, "lstatSync").mockImplementation(((
            file: fs.PathLike,
            options?: fs.StatOptions,
          ) => {
            if (file === "/usr/bin/python3" || file === "/bin/python3")
              throw new Error("missing");
            return original(file, options);
          }) as typeof fs.lstatSync);

          expect(readPreferences()).toEqual(
            kind === "existing" ? { task_mode: "learning" } : {},
          );
          expect(
            updatePreference(
              "task_mode",
              kind === "existing" ? "learning" : null,
            ).changed,
          ).toBe(false);
          expect(() => updatePreference("task_mode", "creative")).toThrow();
          if (kind === "existing") {
            expect(fs.readFileSync(preferenceFile(), "utf8")).toBe(content);
            expect(fs.readdirSync(heapDir())).toEqual(["preferences.json"]);
          } else {
            expect(fs.readdirSync(home)).toEqual([]);
          }
        },
      );
    },
  );

  it.skipIf(!canWriteInTemp)(
    "does not execute project PATH or Python environment code with preference descriptors",
    () => {
      const bin = path.join(root, "project-bin");
      const pythonPath = path.join(root, "project-python");
      const pathMarker = path.join(root, "path-executed");
      const descriptorMarker = path.join(root, "descriptor-leaked");
      const moduleMarker = path.join(root, "module-executed");
      fs.mkdirSync(bin);
      fs.mkdirSync(pythonPath);
      const fakePython =
        '#!/bin/sh\nprintf ran > "$HEAP_TEST_PATH_EXECUTED"\nIFS= read -r value <&3 || :\nprintf "%s" "$value" > "$HEAP_TEST_DESCRIPTOR"\nexit 1\n';
      fs.writeFileSync(path.join(bin, "python3"), fakePython, { mode: 0o700 });
      fs.writeFileSync(path.join(bin, "python"), fakePython, { mode: 0o700 });
      fs.writeFileSync(
        path.join(pythonPath, "hashlib.py"),
        `open(${JSON.stringify(moduleMarker)}, 'w').write('ran')\n`,
      );
      fs.writeFileSync(
        path.join(pythonPath, "sitecustomize.py"),
        `open(${JSON.stringify(moduleMarker)}, 'w').write('ran')\n`,
      );
      vi.stubEnv("PATH", bin);
      vi.stubEnv("PYTHONPATH", pythonPath);
      vi.stubEnv("PYTHONHOME", pythonPath);
      vi.stubEnv("HEAP_TEST_PATH_EXECUTED", pathMarker);
      vi.stubEnv("HEAP_TEST_DESCRIPTOR", descriptorMarker);

      expect(updatePreference("task_mode", "learning").changed).toBe(true);
      expect(updatePreference("task_mode", "creative").changed).toBe(true);
      expect(updatePreference("task_mode", null).changed).toBe(true);
      expect(readPreferences()).toEqual({});
      expect(fs.existsSync(pathMarker)).toBe(false);
      expect(fs.existsSync(descriptorMarker)).toBe(false);
      expect(fs.existsSync(moduleMarker)).toBe(false);
      expect(process.env.PATH).toBe(bin);
      expect(process.env.PYTHONPATH).toBe(pythonPath);
      expect(process.env.PYTHONHOME).toBe(pythonPath);
    },
  );

  it.skipIf(!canWriteInTemp)(
    "rechecks the opened store filesystem before creating a lock or preference file",
    () => {
      fs.mkdirSync(heapDir(), { mode: 0o700 });
      const supported = fs.statfsSync(heapDir());
      const statfs = vi
        .spyOn(fs, "statfsSync")
        .mockReturnValueOnce(supported)
        .mockImplementation(() => {
          throw new Error("filesystem changed");
        });
      expect(() => updatePreference("task_mode", "learning")).toThrow();
      expect(statfs).toHaveBeenCalledTimes(2);
      expect(fs.readdirSync(heapDir())).toEqual([]);
    },
  );

  it.skipIf(!canWriteInTemp)(
    "persists explicit values, preserves other keys, and makes no-op updates without rewriting",
    () => {
      const previousUmask = process.umask(0);
      try {
        expect(updatePreference("testing_policy", "normal")).toEqual({
          before: null,
          after: "normal",
          changed: true,
        });
      } finally {
        process.umask(previousUmask);
      }
      expect(fs.statSync(heapDir()).mode & 0o777).toBe(0o700);
      expect(fs.statSync(preferenceFile()).mode & 0o777).toBe(0o600);
      expect(JSON.parse(fs.readFileSync(preferenceFile(), "utf8"))).toEqual({
        schemaVersion: 1,
        preferences: { testing_policy: "normal" },
      });
      const original = fs.statSync(preferenceFile(), { bigint: true });
      expect(updatePreference("testing_policy", "normal")).toEqual({
        before: "normal",
        after: "normal",
        changed: false,
      });
      expect(updatePreference("task_mode", null)).toEqual({
        before: null,
        after: null,
        changed: false,
      });
      const unchanged = fs.statSync(preferenceFile(), { bigint: true });
      expect([unchanged.ino, unchanged.mtimeNs, unchanged.ctimeNs]).toEqual([
        original.ino,
        original.mtimeNs,
        original.ctimeNs,
      ]);

      expect(updatePreference("task_mode", "learning")).toEqual({
        before: null,
        after: "learning",
        changed: true,
      });
      expect(readPreferences()).toEqual({
        testing_policy: "normal",
        task_mode: "learning",
      });
      expect(updatePreference("testing_policy", null)).toEqual({
        before: "normal",
        after: null,
        changed: true,
      });
      expect(updatePreference("task_mode", null)).toEqual({
        before: "learning",
        after: null,
        changed: true,
      });
      expect(readPreferences()).toEqual({});
      expect(fs.readdirSync(heapDir())).toEqual(["preferences.json"]);
    },
  );

  it.each([
    ["testing_policy", "skip"],
    ["testing_policy", "NORMAL"],
    ["task_mode", "normal"],
    ["unknown", "focused"],
    ["__proto__", "focused"],
  ])(
    "validates the runtime key and value before touching storage: %s",
    (key, value) => {
      expect(() => updatePreference(key as PreferenceKey, value)).toThrow();
      expect(fs.readdirSync(home)).toEqual([]);
    },
  );

  it.each([
    '{"schemaVersion":2,"preferences":{}}',
    '{"schemaVersion":1,"preferences":{},"extra":true}',
    '{"schemaVersion":1,"preferences":{"testing_policy":"skip"}}',
    '{"schemaVersion":1,"preferences":{"task_mode":null}}',
    '{"schemaVersion":1,"preferences":{"other":"normal"}}',
    '{"schemaVersion":1,"preferences":{"testing_policy":"normal","testing_policy":"focused"}}',
    '{"schemaVersion":1,"preferences":{"testing_policy":"normal","\\u0074esting_policy":"focused"}}',
    '{"schemaVersion":1,"schemaVersion":1,"preferences":{}}',
    '{"schemaVersion":1,"preferences":[]}',
    '{"schemaVersion":1,',
  ])(
    "rejects malformed, ambiguous or unknown content without changing it",
    (content) => {
      makeStore(content);
      expect(() => readPreferences()).toThrow();
      expect(() => updatePreference("task_mode", "learning")).toThrow();
      expect(fs.readFileSync(preferenceFile(), "utf8")).toBe(content);
      expect(fs.readdirSync(heapDir())).toEqual(["preferences.json"]);
    },
  );

  it("rejects invalid UTF-8 without altering the file", () => {
    const bytes = Buffer.from([0x7b, 0xff, 0x7d]);
    makeStore(bytes);
    expect(() => readPreferences()).toThrow();
    expect(fs.readFileSync(preferenceFile())).toEqual(bytes);
  });

  it("rejects an oversized store before parsing it", () => {
    const content = " ".repeat(16 * 1024 + 1);
    makeStore(content);
    expect(() => readPreferences()).toThrow();
    expect(() => updatePreference("task_mode", "learning")).toThrow();
    expect(fs.readFileSync(preferenceFile(), "utf8")).toBe(content);
  });

  it("rejects an unsafe user directory or preference-file mode without changing permissions", () => {
    fs.mkdirSync(heapDir(), { mode: 0o755 });
    fs.chmodSync(heapDir(), 0o755);
    expect(() => readPreferences()).toThrow();
    expect(() => updatePreference("task_mode", "creative")).toThrow();
    expect(fs.statSync(heapDir()).mode & 0o777).toBe(0o755);
    expect(fs.readdirSync(heapDir())).toEqual([]);

    fs.chmodSync(heapDir(), 0o700);
    fs.writeFileSync(preferenceFile(), '{"schemaVersion":1,"preferences":{}}', {
      mode: 0o644,
    });
    fs.chmodSync(preferenceFile(), 0o644);
    expect(() => readPreferences()).toThrow();
    expect(() => updatePreference("task_mode", "creative")).toThrow();
    expect(fs.statSync(preferenceFile()).mode & 0o777).toBe(0o644);
  });

  it.skipIf(!canWriteInTemp)(
    "does not replace a read-only preference file",
    () => {
      const content =
        '{"schemaVersion":1,"preferences":{"task_mode":"learning"}}';
      makeStore(content);
      fs.chmodSync(preferenceFile(), 0o400);
      expect(readPreferences()).toEqual({ task_mode: "learning" });
      expect(() => updatePreference("task_mode", "creative")).toThrow();
      expect(fs.readFileSync(preferenceFile(), "utf8")).toBe(content);
      expect(fs.readdirSync(heapDir())).toEqual(["preferences.json"]);
    },
  );

  it("rejects linked HOME and Heap directories without touching their targets", () => {
    const target = path.join(root, "target");
    fs.mkdirSync(target, { mode: 0o700 });
    const homeLink = path.join(root, "home-link");
    fs.symlinkSync(home, homeLink);
    vi.stubEnv("HOME", homeLink);
    expect(() => readPreferences()).toThrow();
    expect(() => updatePreference("task_mode", "learning")).toThrow();
    expect(fs.readdirSync(home)).toEqual([]);

    vi.stubEnv("HOME", home);
    fs.symlinkSync(target, heapDir());
    expect(() => readPreferences()).toThrow();
    expect(() => updatePreference("task_mode", "learning")).toThrow();
    expect(fs.readdirSync(target)).toEqual([]);
  });

  it.skipIf(!canWriteInTemp)(
    "does not follow HOME if it is replaced while the store directory is created",
    () => {
      const target = path.join(root, "other-home");
      const moved = path.join(root, "moved-home");
      fs.mkdirSync(target, { mode: 0o700 });
      const mkdir = fs.mkdirSync.bind(fs);
      vi.spyOn(fs, "mkdirSync").mockImplementationOnce((directory, options) => {
        fs.renameSync(home, moved);
        fs.symlinkSync(target, home);
        return mkdir(directory, options);
      });
      expect(() => updatePreference("task_mode", "learning")).toThrow();
      expect(fs.readdirSync(target)).toEqual([]);
      expect(fs.existsSync(path.join(moved, ".heap", "preferences.json"))).toBe(
        false,
      );
    },
  );

  it("rejects symbolic and hard-linked preference files without following or replacing them", () => {
    fs.mkdirSync(heapDir(), { mode: 0o700 });
    const target = path.join(root, "other-file");
    const content = '{"schemaVersion":1,"preferences":{}}';
    fs.writeFileSync(target, content, { mode: 0o600 });
    fs.symlinkSync(target, preferenceFile());
    expect(() => readPreferences()).toThrow();
    expect(() => updatePreference("task_mode", "learning")).toThrow();
    expect(fs.readFileSync(target, "utf8")).toBe(content);
    fs.unlinkSync(preferenceFile());
    fs.linkSync(target, preferenceFile());
    expect(() => readPreferences()).toThrow();
    expect(() => updatePreference("task_mode", "learning")).toThrow();
    expect(fs.readFileSync(target, "utf8")).toBe(content);
    expect(fs.statSync(target).ino).toBe(fs.statSync(preferenceFile()).ino);
  });

  it.each(["git", "shared", "ancestor-git", "private-project"])(
    "rejects HOME overlapping a %s project before reading or creating preferences",
    (kind) => {
      if (kind === "git") fs.mkdirSync(path.join(home, ".git"));
      if (kind === "shared") {
        fs.mkdirSync(heapDir(), { mode: 0o700 });
        fs.writeFileSync(path.join(heapDir(), "workflow.md"), "shared project");
      }
      if (kind === "ancestor-git") fs.mkdirSync(path.join(root, ".git"));
      if (kind === "private-project") {
        const insideProject = path.join(
          home,
          ".heap",
          "projects",
          "project",
          "knowledge",
        );
        fs.mkdirSync(insideProject, { recursive: true, mode: 0o700 });
        home = insideProject;
        vi.stubEnv("HOME", home);
      }
      expect(() => readPreferences()).toThrow();
      expect(() => updatePreference("task_mode", "creative")).toThrow();
      expect(fs.existsSync(preferenceFile())).toBe(false);
    },
  );

  it("rejects a real Git repository rooted at the user store before creating preferences", () => {
    fs.mkdirSync(heapDir(), { mode: 0o700 });
    const templates = path.join(root, "git-templates");
    fs.mkdirSync(templates, { mode: 0o700 });
    const env = {
      PATH: process.env.PATH,
      HOME: home,
      XDG_CONFIG_HOME: path.join(home, ".config"),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_TEMPLATE_DIR: templates,
    };
    const init = spawnSync("git", ["init", "-q", "-b", "main", heapDir()], {
      cwd: root,
      env,
      encoding: "utf8",
    });
    expect(init.status, init.stderr).toBe(0);
    const open = vi.spyOn(fs, "openSync");
    expect(() => readPreferences()).toThrow();
    expect(() => updatePreference("task_mode", "creative")).toThrow();
    expect(open).not.toHaveBeenCalled();
    expect(fs.readdirSync(heapDir())).toEqual([".git"]);
    const status = spawnSync(
      "git",
      ["-c", "core.fsmonitor=false", "-C", heapDir(), "status", "--porcelain"],
      {
        cwd: root,
        env,
        encoding: "utf8",
      },
    );
    expect(status.status, status.stderr).toBe(0);
    expect(status.stdout).toBe("");
  });

  it.each([
    "git-file",
    "git-directory",
    "git-symlink",
    "nested-shared",
    "nested-legacy",
  ])(
    "rejects a %s marker in the store before opening an existing preference file",
    (kind) => {
      const content =
        '{"schemaVersion":1,"preferences":{"task_mode":"learning"}}';
      makeStore(content);
      if (kind === "git-file")
        fs.writeFileSync(path.join(heapDir(), ".git"), "gitdir: ../outside\n");
      if (kind === "git-directory") fs.mkdirSync(path.join(heapDir(), ".git"));
      if (kind === "git-symlink")
        fs.symlinkSync(
          path.join(root, "missing"),
          path.join(heapDir(), ".git"),
        );
      if (kind === "nested-shared" || kind === "nested-legacy") {
        const nested = path.join(
          heapDir(),
          kind === "nested-shared" ? ".heap" : ".trellis",
        );
        fs.mkdirSync(nested);
        fs.writeFileSync(path.join(nested, "workflow.md"), "project");
      }
      const open = vi.spyOn(fs, "openSync");
      expect(() => readPreferences()).toThrow();
      expect(() => updatePreference("task_mode", "creative")).toThrow();
      expect(() => updatePreference("task_mode", null)).toThrow();
      expect(open).not.toHaveBeenCalled();
      open.mockRestore();
      expect(fs.readFileSync(preferenceFile(), "utf8")).toBe(content);
      expect(fs.readdirSync(heapDir())).toHaveLength(2);
    },
  );

  it.skipIf(!canWriteInTemp)(
    "allows private projects under the ordinary user directory and ignores the caller's project",
    () => {
      const project = path.join(heapDir(), "projects", "another-project");
      fs.mkdirSync(path.join(project, ".heap"), {
        recursive: true,
        mode: 0o700,
      });
      fs.writeFileSync(path.join(project, ".heap", "workflow.md"), "project");
      fs.mkdirSync(path.join(project, ".git"));
      expect(updatePreference("task_mode", "discussion").changed).toBe(true);
      expect(readPreferences()).toEqual({ task_mode: "discussion" });
      expect(fs.readdirSync(project).sort()).toEqual([".git", ".heap"]);
    },
  );

  it.skipIf(!canWriteInTemp)(
    "rejects a linked lock and never follows it",
    () => {
      fs.mkdirSync(heapDir(), { mode: 0o700 });
      const target = path.join(root, "lock-target");
      fs.writeFileSync(target, "untouched", { mode: 0o600 });
      fs.symlinkSync(target, path.join(heapDir(), ".preferences.lock"));
      expect(() => updatePreference("task_mode", "learning")).toThrow();
      expect(fs.readFileSync(target, "utf8")).toBe("untouched");
      expect(fs.existsSync(preferenceFile())).toBe(false);
    },
  );

  it.skipIf(!canWriteInTemp)(
    "removes its own lock if restrictive umask makes that lock unusable",
    () => {
      fs.mkdirSync(heapDir(), { mode: 0o700 });
      const previousUmask = process.umask(0o777);
      try {
        expect(() => updatePreference("task_mode", "learning")).toThrow();
      } finally {
        process.umask(previousUmask);
      }
      expect(fs.readdirSync(heapDir())).toEqual([]);
    },
  );

  it.skipIf(!canWriteInTemp)(
    "preserves the original and cleans up after an atomic replacement failure",
    () => {
      updatePreference("task_mode", "learning");
      const original = fs.readFileSync(preferenceFile(), "utf8");
      vi.spyOn(fs, "renameSync").mockImplementation(() => {
        throw new Error("injected failure");
      });
      expect(() => updatePreference("task_mode", "creative")).toThrow();
      expect(fs.readFileSync(preferenceFile(), "utf8")).toBe(original);
      expect(fs.readdirSync(heapDir())).toEqual(["preferences.json"]);
    },
  );

  it.skipIf(!canWriteInTemp)(
    "does not overwrite a file created by another writer during publication",
    () => {
      const other =
        '{"schemaVersion":1,"preferences":{"task_mode":"discussion"}}';
      const link = fs.linkSync.bind(fs);
      vi.spyOn(fs, "linkSync").mockImplementation((source, destination) => {
        fs.writeFileSync(preferenceFile(), other, { mode: 0o600, flag: "wx" });
        return link(source, destination);
      });
      expect(() => updatePreference("task_mode", "learning")).toThrow();
      expect(fs.readFileSync(preferenceFile(), "utf8")).toBe(other);
      expect(fs.readdirSync(heapDir())).toEqual(["preferences.json"]);
    },
  );

  it.skipIf(!canWriteInTemp)(
    "worker process updates an assigned key",
    () => {
      if (!workerName) return;
      fs.writeFileSync(path.join(root, `ready-${workerName}`), "ready");
      const deadline = Date.now() + 15_000;
      while (!fs.existsSync(path.join(root, "go"))) {
        if (Date.now() >= deadline)
          throw new Error("Timed out waiting for concurrent start");
        Atomics.wait(sleepWord, 0, 0, 20);
      }
      if (workerName === "testing")
        updatePreference("testing_policy", "focused");
      else updatePreference("task_mode", "creative");
    },
    20_000,
  );

  it.skipIf(!canWriteInTemp)(
    "serializes simultaneous processes updating different keys without losing either update",
    async () => {
      const cliRoot = fileURLToPath(new URL("../..", import.meta.url));
      const vitest = path.join(cliRoot, "node_modules", "vitest", "vitest.mjs");
      const workers = ["testing", "mode"].map((name) =>
        spawn(
          process.execPath,
          [
            vitest,
            "run",
            "test/commands/user-preferences-store.test.ts",
            "-t",
            "worker process updates an assigned key",
          ],
          {
            cwd: cliRoot,
            env: {
              ...process.env,
              HOME: home,
              HEAP_PREFERENCES_TEST_WORKER: name,
              HEAP_PREFERENCES_TEST_ROOT: root,
            },
            stdio: ["pipe", "pipe", "pipe"],
          },
        ),
      );
      const exits = workers.map(waitForExit);
      try {
        const deadline = Date.now() + 15_000;
        while (
          !["testing", "mode"].every((name) =>
            fs.existsSync(path.join(root, `ready-${name}`)),
          )
        ) {
          if (
            workers.some((child) => child.exitCode !== null) ||
            Date.now() >= deadline
          ) {
            throw new Error("Concurrent test workers did not become ready");
          }
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        fs.writeFileSync(path.join(root, "go"), "go");
        await Promise.all(exits);
        expect(readPreferences()).toEqual({
          testing_policy: "focused",
          task_mode: "creative",
        });
        expect(fs.readdirSync(heapDir())).toEqual(["preferences.json"]);
      } finally {
        for (const child of workers) child.kill();
        await Promise.allSettled(exits);
      }
    },
    30_000,
  );
});
