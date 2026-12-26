import fs from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ABLATION_SCHEMA_VERSION,
  ABLATION_STATE_ROOT_ENV,
  AblationConflictError,
  deleteAblationTransaction,
  expectedFileFingerprint,
  fingerprintPath,
  fingerprintsEqual,
  getTransactionPaths,
  guardMixedAblation,
  loadAblationTransaction,
  parseAblationState,
  projectKey,
  rollbackAblationTransaction,
  restoreAblationTransaction,
  stageAblationTransaction,
  transitionAblationState,
  verifyAblatedState,
  verifyRestoredState,
  type AblationEntry,
  type LoadedAblationTransaction,
} from "../../src/utils/ablation-store.js";
import {
  captureFileAccessSnapshot,
  writeFileAtomic,
} from "../../src/utils/atomic-write.js";

describe("ablation-store", () => {
  let tmpDir: string;
  let projectDir: string;
  let stateRoot: string;
  let originalStateRoot: string | undefined;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-ablation-store-"));
    projectDir = path.join(tmpDir, "project");
    stateRoot = path.join(tmpDir, "state");
    fs.mkdirSync(path.join(projectDir, ".heap"), { recursive: true });
    fs.writeFileSync(path.join(projectDir, "managed.txt"), "managed\n");
    fs.writeFileSync(
      path.join(projectDir, ".heap", "config.yaml"),
      "version: 1\n",
    );
    vi.stubEnv("TRELLIS_ABLATION_STATE_ROOT", undefined);
    originalStateRoot = process.env[ABLATION_STATE_ROOT_ENV];
    process.env[ABLATION_STATE_ROOT_ENV] = stateRoot;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    if (originalStateRoot === undefined) {
      Reflect.deleteProperty(process.env, ABLATION_STATE_ROOT_ENV);
    } else {
      process.env[ABLATION_STATE_ROOT_ENV] = originalStateRoot;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("prefers Heap state and still finds legacy overrides", () => {
    const legacy = path.join(tmpDir, "legacy");
    vi.stubEnv("TRELLIS_ABLATION_STATE_ROOT", legacy);
    expect(getTransactionPaths(projectDir).stateRoot).toBe(stateRoot);
    delete process.env.HEAP_ABLATION_STATE_ROOT;
    expect(getTransactionPaths(projectDir).stateRoot).toBe(legacy);
  });

  it("locates existing backups after removing the state root override", () => {
    vi.spyOn(os, "homedir").mockReturnValue(tmpDir);
    const root = path.join(tmpDir, ".trellis", "ablations", "v1");
    process.env[ABLATION_STATE_ROOT_ENV] = root;
    const paths = getTransactionPaths(projectDir);
    expect(paths.stateRoot).toBe(root);
    Reflect.deleteProperty(process.env, ABLATION_STATE_ROOT_ENV);
    expect(getTransactionPaths(projectDir)).toEqual(paths);
  });

  function entries(): AblationEntry[] {
    return [
      {
        relativePath: "managed.txt",
        pre: fingerprintPath(path.join(projectDir, "managed.txt")),
        expectedAblated: { kind: "absent" },
        backupPath: "backup/managed.txt",
      },
      {
        relativePath: ".heap",
        pre: fingerprintPath(path.join(projectDir, ".heap")),
        expectedAblated: { kind: "absent" },
        backupPath: "backup/.heap",
      },
    ];
  }

  function stage(): LoadedAblationTransaction {
    return stageAblationTransaction({
      projectRoot: projectDir,
      configuredPlatforms: ["codex"],
      manifest: { "managed.txt": "abc" },
      entries: entries(),
    });
  }

  function removeManagedState(): void {
    fs.rmSync(path.join(projectDir, "managed.txt"), { force: true });
    fs.rmSync(path.join(projectDir, ".heap"), {
      recursive: true,
      force: true,
    });
  }

  function stageMixed(withGuard = false): {
    target: string;
    transaction: LoadedAblationTransaction;
    fingerprint: string;
  } {
    const target = path.join(projectDir, "mixed.txt");
    fs.writeFileSync(target, "original\n", { mode: 0o600 });
    const pre = fingerprintPath(target);
    if (pre.kind !== "file") throw new Error("Expected a regular mixed file");
    const transaction = stageAblationTransaction({
      projectRoot: projectDir,
      configuredPlatforms: ["codex"],
      manifest: { "mixed.txt": "abc" },
      entries: [
        {
          relativePath: "mixed.txt",
          pre,
          expectedAblated: expectedFileFingerprint("scrubbed\n", pre.mode),
          backupPath: "backup/mixed.txt",
        },
      ],
    });
    if (withGuard) guardMixedAblation(transaction);
    const access = captureFileAccessSnapshot(target);
    writeFileAtomic(target, "scrubbed\n", {
      requireExisting: true,
      expectedIdentity: access.identity,
      expectedAccessFingerprint: access.fingerprint,
    });
    return { target, transaction, fingerprint: access.fingerprint };
  }

  it.each(["manifest", "entries"])("rejects legacy %s on load and locked restore", (field) => {
    const transaction = stage();
    removeManagedState();
    transitionAblationState(transaction, "applied");
    const { stateFile, backupDir } = transaction.paths;
    const state = structuredClone(transaction.state);
    if (field === "manifest") {
      state.manifest[".trellis/config.yaml"] = "abc";
    } else {
      state.entries[1].relativePath = ".trellis";
      state.entries[1].backupPath = "backup/.trellis";
      fs.renameSync(path.join(backupDir, ".heap"), path.join(backupDir, ".trellis"));
    }
    const saved = JSON.stringify(state);
    fs.writeFileSync(stateFile, saved);
    const backup = fingerprintPath(backupDir);
    const guidance = /original tool.*explicit.*migrat/i;
    expect(() => loadAblationTransaction(projectDir)).toThrow(guidance);
    expect(() => restoreAblationTransaction(transaction)).toThrow(guidance);
    expect(fs.readFileSync(stateFile, "utf8")).toBe(saved);
    expect(fingerprintPath(backupDir)).toEqual(backup);
    expect(fs.readdirSync(projectDir)).toEqual([]);
  });

  it("accepts similarly named and nested paths", () => {
    const { state } = stage();
    state.manifest[".trellis-notes"] = "abc";
    state.manifest["docs/.trellis/example"] = "def";
    expect(parseAblationState(state)).toEqual(state);
  });

  it("derives a stable full-width project identity", () => {
    const key = projectKey(projectDir);
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(projectKey(projectDir)).toBe(key);

    const other = path.join(tmpDir, "other");
    fs.mkdirSync(other);
    expect(projectKey(other)).not.toBe(key);
  });

  it("fingerprints files, directories, and symlinks without dereferencing", () => {
    const file = fingerprintPath(path.join(projectDir, "managed.txt"));
    const dir = fingerprintPath(path.join(projectDir, ".heap"));
    expect(file.kind).toBe("file");
    expect(dir.kind).toBe("directory");

    if (process.platform !== "win32") {
      const link = path.join(projectDir, "managed-link");
      fs.symlinkSync("managed.txt", link);
      expect(fingerprintPath(link)).toMatchObject({
        kind: "symlink",
        target: "managed.txt",
      });
    }
  });

  it("computes the exact expected fingerprint for an atomic mixed-file write", () => {
    const expected = expectedFileFingerprint("after\n", 0o640);
    const target = path.join(projectDir, "after.txt");
    fs.writeFileSync(target, "after\n");
    if (process.platform !== "win32") fs.chmodSync(target, 0o640);
    const actual = fingerprintPath(target);
    if (process.platform === "win32" && actual.kind === "file") {
      expect(actual.sha256).toBe(expected.sha256);
      expect(actual.size).toBe(expected.size);
    } else {
      expect(fingerprintsEqual(actual, expected)).toBe(true);
    }
  });

  it("compares fingerprints structurally regardless of property order", () => {
    const left = expectedFileFingerprint("same\n", 0o640);
    const right = JSON.parse(
      `{"mode":${left.mode},"size":${left.size},"sha256":"${left.sha256}","kind":"file"}`,
    ) as AblationEntry["pre"];
    expect(fingerprintsEqual(left, right)).toBe(true);
  });

  it("rejects unknown, malformed, and non-strict state schemas", () => {
    expect(() => parseAblationState({ schemaVersion: 99 })).toThrow();
    expect(() =>
      parseAblationState({
        schemaVersion: ABLATION_SCHEMA_VERSION,
        status: "applied",
        unexpected: true,
      }),
    ).toThrow();
  });

  it("requires each backup path to match backup/<relativePath>", () => {
    const transaction = stage();
    const invalid = {
      ...transaction.state,
      entries: transaction.state.entries.map((entry, index) =>
        index === 0 ? { ...entry, backupPath: "backup/.heap" } : entry,
      ),
    };

    expect(() => parseAblationState(invalid)).toThrow(
      /backup path does not match/,
    );
  });

  it("strictly validates staged state before creating recovery storage", () => {
    const invalidEntries = entries();
    invalidEntries[0] = {
      ...invalidEntries[0],
      expectedAblated: {
        kind: "file",
        sha256: "not-a-sha256",
        size: 0,
        mode: 0,
      },
    };

    expect(() =>
      stageAblationTransaction({
        projectRoot: projectDir,
        configuredPlatforms: ["codex"],
        manifest: { "managed.txt": "abc" },
        entries: invalidEntries,
      }),
    ).toThrow();
    expect(fs.existsSync(stateRoot)).toBe(false);
  });

  it("publishes a verified preparing transaction before mutation", () => {
    const transaction = stage();
    expect(transaction.state.status).toBe("preparing");
    expect(fs.existsSync(transaction.paths.stateFile)).toBe(true);
    expect(loadAblationTransaction(projectDir)?.state.projectRoot).toBe(
      fs.realpathSync(projectDir),
    );

    if (process.platform !== "win32") {
      expect(fs.statSync(transaction.paths.transactionDir).mode & 0o777).toBe(
        0o700,
      );
      expect(fs.statSync(transaction.paths.stateFile).mode & 0o777).toBe(0o600);
    }
  });

  it("refuses to publish a state transition if an existing state file is not private", () => {
    const transaction = stage();
    const before = fs.readFileSync(transaction.paths.stateFile, "utf-8");
    fs.chmodSync(transaction.paths.stateFile, 0o644);

    expect(() => transitionAblationState(transaction, "applied")).toThrow(/private/i);
    expect(transaction.state.status).toBe("preparing");
    expect(fs.readFileSync(transaction.paths.stateFile, "utf-8")).toBe(before);
    expect(fs.statSync(transaction.paths.stateFile).mode & 0o777).toBe(0o644);
  });

  it("does not chmod an existing state after publishing its transition", () => {
    const transaction = stage();
    const chmod = fs.chmodSync.bind(fs);
    vi.spyOn(fs, "chmodSync").mockImplementation((file, mode) => {
      if (file.toString() === transaction.paths.stateFile) {
        throw new Error("post-publish chmod is unsafe");
      }
      chmod(file, mode);
    });

    transitionAblationState(transaction, "applied");
    expect(transaction.state.status).toBe("applied");
    expect(fs.statSync(transaction.paths.stateFile).mode & 0o777).toBe(0o600);
  });

  it("refuses a recovery root inside the project", () => {
    process.env[ABLATION_STATE_ROOT_ENV] = path.join(projectDir, "recovery");
    expect(() => stage()).toThrow(/must point outside the project/);
    expect(fs.existsSync(path.join(projectDir, "recovery"))).toBe(false);
    expect(() => loadAblationTransaction(projectDir)).toThrow(
      /must point outside the project/,
    );

    if (process.platform !== "win32") {
      const stateLink = path.join(tmpDir, "state-link");
      fs.symlinkSync(projectDir, stateLink, "dir");
      process.env[ABLATION_STATE_ROOT_ENV] = path.join(stateLink, "recovery");
      expect(() => loadAblationTransaction(projectDir)).toThrow(
        /must point outside the project/,
      );
    }
  });

  it("restores exact state and allows deleting the transaction only afterwards", () => {
    const beforeManaged = fingerprintPath(path.join(projectDir, "managed.txt"));
    const beforeTrellis = fingerprintPath(path.join(projectDir, ".heap"));
    const transaction = stage();
    removeManagedState();
    transitionAblationState(transaction, "applied");
    verifyAblatedState(transaction);

    restoreAblationTransaction(transaction);
    verifyRestoredState(transaction);
    expect(
      fingerprintsEqual(
        fingerprintPath(path.join(projectDir, "managed.txt")),
        beforeManaged,
      ),
    ).toBe(true);
    expect(
      fingerprintsEqual(
        fingerprintPath(path.join(projectDir, ".heap")),
        beforeTrellis,
      ),
    ).toBe(true);

    deleteAblationTransaction(transaction);
    expect(fs.existsSync(transaction.paths.transactionDir)).toBe(false);
  });

  it("recovers a preparing transaction after a partially applied mutation", () => {
    const transaction = stage();
    fs.rmSync(path.join(projectDir, "managed.txt"));

    restoreAblationTransaction(transaction);
    verifyRestoredState(transaction);
    expect(fs.readFileSync(path.join(projectDir, "managed.txt"), "utf-8")).toBe(
      "managed\n",
    );
  });

  it("refuses a preparing mixed-file restore when access metadata is no longer available", () => {
    const { target, transaction } = stageMixed();
    const stateBefore = fs.readFileSync(transaction.paths.stateFile, "utf-8");

    expect(() => restoreAblationTransaction(transaction)).toThrow(/partially scrubbed.*mixed\.txt/);
    expect(fs.readFileSync(target, "utf-8")).toBe("scrubbed\n");
    expect(fs.readFileSync(transaction.paths.stateFile, "utf-8")).toBe(stateBefore);
    expect(fs.existsSync(transaction.paths.backupDir)).toBe(true);
  });

  it("blocks automatic restore of an interrupted mixed-file ablation even without in-memory snapshots", () => {
    const { target, transaction } = stageMixed(true);
    const before = fs.readFileSync(target, "utf-8");
    const marker = path.join(transaction.paths.transactionDir, "mixed-file-recovery.guard");
    expect(fs.statSync(marker).size).toBe(0);
    expect(fs.statSync(marker).mode & 0o777).toBe(0o600);

    expect(() => restoreAblationTransaction(transaction)).toThrow(/mixed-file recovery guard/i);
    expect(fs.readFileSync(target, "utf-8")).toBe(before);
    expect(fs.existsSync(transaction.paths.stateFile)).toBe(true);
    expect(fs.existsSync(marker)).toBe(true);
  });

  it("leaves an untouched pre-state mixed file alone during immediate rollback", () => {
    const { target, transaction } = stageMixed();
    fs.writeFileSync(target, "original\n");
    const inode = fs.statSync(target).ino;

    rollbackAblationTransaction(transaction);

    expect(fs.readFileSync(target, "utf-8")).toBe("original\n");
    expect(fs.statSync(target).ino).toBe(inode);
    expect(fs.existsSync(transaction.paths.transactionDir)).toBe(false);
  });

  it.each(["missing", "changed"])(
    "retains a failed immediate rollback if a scrubbed mixed file is %s",
    (condition) => {
      const { target, transaction, fingerprint } = stageMixed();
      if (condition === "missing") fs.unlinkSync(target);
      else fs.writeFileSync(target, "unrelated edit\n");

      expect(() => rollbackAblationTransaction(transaction, {
        accessFingerprints: new Map([["mixed.txt", fingerprint]]),
      })).toThrow(AblationConflictError);
      expect(fs.existsSync(target)).toBe(condition !== "missing");
      if (condition === "changed") {
        expect(fs.readFileSync(target, "utf-8")).toBe("unrelated edit\n");
      }
      expect(fs.existsSync(transaction.paths.stateFile)).toBe(true);
      expect(fs.readFileSync(path.join(transaction.paths.backupDir, "mixed.txt"), "utf-8")).toBe("original\n");
    },
  );

  it("does not recreate a mixed file removed after preflight but before atomic write", () => {
    const { target, transaction, fingerprint } = stageMixed();
    const statfs = fs.statfsSync.bind(fs);
    let removed = false;
    vi.spyOn(fs, "statfsSync").mockImplementation(((file: fs.PathLike) => {
      if (!removed && file.toString() === projectDir) {
        removed = true;
        fs.unlinkSync(target);
      }
      return statfs(file);
    }) as typeof fs.statfsSync);

    expect(() => rollbackAblationTransaction(transaction, {
      accessFingerprints: new Map([["mixed.txt", fingerprint]]),
    })).toThrow(AblationConflictError);
    expect(removed).toBe(true);
    expect(fs.existsSync(target)).toBe(false);
    expect(fs.existsSync(transaction.paths.stateFile)).toBe(true);
  });

  it("does not overwrite a mixed file edited after rollback's final content check", () => {
    const { target, transaction, fingerprint } = stageMixed();
    const statfs = fs.statfsSync.bind(fs);
    let metadataChecks = 0;
    vi.spyOn(fs, "statfsSync").mockImplementation(((file: fs.PathLike) => {
      if (file.toString() === projectDir && ++metadataChecks === 2) {
        fs.writeFileSync(target, "concurrent edit\n");
      }
      return statfs(file);
    }) as typeof fs.statfsSync);

    expect(() => rollbackAblationTransaction(transaction, {
      accessFingerprints: new Map([["mixed.txt", fingerprint]]),
    })).toThrow(AblationConflictError);
    expect(metadataChecks).toBe(2);
    expect(fs.readFileSync(target, "utf-8")).toBe("concurrent edit\n");
    expect(fs.existsSync(transaction.paths.stateFile)).toBe(true);
  });

  it("recovers after a preparing conflict is reverted to pre-state", () => {
    const transaction = stage();
    fs.writeFileSync(path.join(projectDir, "managed.txt"), "user edit\n");

    expect(() => restoreAblationTransaction(transaction)).toThrow(
      AblationConflictError,
    );
    expect(transaction.state.status).toBe("preparing");

    fs.writeFileSync(path.join(projectDir, "managed.txt"), "managed\n");
    restoreAblationTransaction(transaction);
    verifyRestoredState(transaction);
  });

  it("refuses a concurrent restore while the project lock is held", () => {
    const transaction = stage();
    removeManagedState();
    transitionAblationState(transaction, "applied");
    fs.writeFileSync(transaction.paths.lockFile, String(process.pid), {
      mode: 0o600,
    });

    expect(() => restoreAblationTransaction(transaction)).toThrow(
      /ablation operation is already in progress/,
    );
    expect(fs.existsSync(path.join(projectDir, "managed.txt"))).toBe(false);

    fs.rmSync(transaction.paths.lockFile);
    restoreAblationTransaction(transaction);
    verifyRestoredState(transaction);
  });

  it("reserves the project before a separate process can stage a concurrent ablation", async () => {
    const lockFile = getTransactionPaths(projectDir).lockFile;
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    const holder = spawn(
      process.execPath,
      [
        "-e",
        `const fs=require("node:fs");fs.writeFileSync(${JSON.stringify(lockFile)},String(process.pid),{flag:"wx",mode:0o600});process.stdout.write("ready\\n");setInterval(()=>{},1000);`,
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );

    try {
      await new Promise<void>((resolve, reject) => {
        holder.once("error", reject);
        holder.stdout.once("data", () => resolve());
      });
      expect(() => stage()).toThrow(
        /ablation operation is already in progress/,
      );
      expect(
        fs.existsSync(getTransactionPaths(projectDir).transactionDir),
      ).toBe(false);
    } finally {
      holder.kill();
      await once(holder, "exit");
      fs.rmSync(lockFile, { force: true });
    }

    const transaction = stage();
    expect(transaction.state.status).toBe("preparing");
  });

  it("preserves a concurrent file edit detected immediately before atomic replacement", () => {
    const transaction = stage();
    removeManagedState();
    transitionAblationState(transaction, "applied");
    const managedPath = path.join(projectDir, "managed.txt");
    const originalWriteFileSync = fs.writeFileSync.bind(fs);
    let injected = false;
    vi.spyOn(fs, "writeFileSync").mockImplementation(((
      filePath: fs.PathOrFileDescriptor,
      data: string | NodeJS.ArrayBufferView,
      options?: fs.WriteFileOptions,
    ) => {
      const result = originalWriteFileSync(filePath, data, options);
      if (
        !injected &&
        String(filePath).includes(".managed.txt.") &&
        String(filePath).endsWith(".restore.tmp")
      ) {
        injected = true;
        originalWriteFileSync(managedPath, "concurrent edit\n");
      }
      return result;
    }) as typeof fs.writeFileSync);

    expect(() => restoreAblationTransaction(transaction)).toThrow(
      AblationConflictError,
    );
    expect(transaction.state.status).toBe("restoring");
    expect(fs.readFileSync(managedPath, "utf-8")).toBe("concurrent edit\n");
    expect(
      fs
        .readdirSync(projectDir)
        .filter((name) => name.endsWith(".restore.tmp")),
    ).toEqual([]);

    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(managedPath);
    restoreAblationTransaction(transaction);
    verifyRestoredState(transaction);
  });

  it("cleans an atomic restore temp file after an injected publish failure", () => {
    const transaction = stage();
    removeManagedState();
    transitionAblationState(transaction, "applied");
    const managedPath = path.join(projectDir, "managed.txt");
    const canonicalManagedPath = path.join(
      fs.realpathSync(projectDir),
      "managed.txt",
    );
    const originalLinkSync = fs.linkSync.bind(fs);
    vi.spyOn(fs, "linkSync").mockImplementation((source, destination) => {
      if (destination === canonicalManagedPath) {
        throw Object.assign(new Error("injected restore publish failure"), {
          code: "EIO",
        });
      }
      return originalLinkSync(source, destination);
    });

    expect(() => restoreAblationTransaction(transaction)).toThrow(
      /injected restore publish failure/,
    );
    expect(transaction.state.status).toBe("restoring");
    expect(fs.existsSync(managedPath)).toBe(false);
    expect(
      fs
        .readdirSync(projectDir)
        .filter((name) => name.endsWith(".restore.tmp")),
    ).toEqual([]);

    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    restoreAblationTransaction(transaction);
    verifyRestoredState(transaction);
  });

  it("cleans a prepared directory after an injected atomic publish failure", () => {
    const transaction = stage();
    removeManagedState();
    transitionAblationState(transaction, "applied");
    const trellisPath = path.join(fs.realpathSync(projectDir), ".heap");
    const originalRenameSync = fs.renameSync.bind(fs);
    vi.spyOn(fs, "renameSync").mockImplementation((source, destination) => {
      if (
        destination === trellisPath &&
        String(source).endsWith(".restore.tmp")
      ) {
        throw Object.assign(new Error("injected directory publish failure"), {
          code: "EIO",
        });
      }
      return originalRenameSync(source, destination);
    });

    expect(() => restoreAblationTransaction(transaction)).toThrow(
      /injected directory publish failure/,
    );
    expect(transaction.state.status).toBe("restoring");
    expect(fs.existsSync(trellisPath)).toBe(false);
    expect(
      fs
        .readdirSync(projectDir)
        .filter((name) => name.endsWith(".restore.tmp")),
    ).toEqual([]);

    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    restoreAblationTransaction(transaction);
    verifyRestoredState(transaction);
  });

  it("reports all conflicts and performs zero project writes", () => {
    const transaction = stage();
    removeManagedState();
    transitionAblationState(transaction, "applied");
    fs.writeFileSync(path.join(projectDir, "managed.txt"), "user edit\n");

    expect(() => restoreAblationTransaction(transaction)).toThrow(
      AblationConflictError,
    );
    expect(transaction.state.status).toBe("conflict");
    expect(fs.readFileSync(path.join(projectDir, "managed.txt"), "utf-8")).toBe(
      "user edit\n",
    );
    expect(fs.existsSync(path.join(projectDir, ".heap"))).toBe(false);
  });
});
