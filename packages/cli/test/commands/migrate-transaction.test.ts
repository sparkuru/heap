import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { receipt } from "../../src/utils/migrate-plan.js";
import { platformNamespace } from "../../src/utils/platform-namespace.js";
import {
  createTransactionDirectories,
  digest,
  parseDirectoryMarker,
  parseTransaction,
  planMissingDirectories,
  recoverDirectoryMarker,
  removeCreatedDirectories,
  renameNoReplace,
  validateTransaction,
  type CreatedDirectory,
} from "../../src/utils/migrate-transaction.js";

const fakeAccess = "a".repeat(64);

describe("migration transaction helpers", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-tx-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function baseTransaction() {
    const original = "old receipt\n";
    const next = "new receipt\n";
    return {
      version: 2 as const,
      root,
      backup: [
        {
          name: receipt,
          mode: 0o644,
          bytes: Buffer.from(original).toString("base64"),
        },
      ],
      changes: [
        {
          name: receipt,
          after: digest(next),
          access: fakeAccess,
        },
      ],
      moves: [] as { from: string; to: string }[],
      createdDirs: [] as CreatedDirectory[],
    };
  }

  it("accepts a legacy version 1 record and a version 2 record", () => {
    const v2 = baseTransaction();
    const parsed = parseTransaction(v2);
    expect(parsed.version).toBe(2);
    validateTransaction(parsed, root, { persisted: true });

    const legacy = parseTransaction({
      version: 1,
      root,
      backup: v2.backup,
      changes: v2.changes,
    });
    expect(legacy.version).toBe(1);
    expect(legacy.moves).toEqual([]);
    validateTransaction(legacy, root, { persisted: true });
  });

  it("validates moves only against bundled platform aliases", () => {
    const aliases = platformNamespace({}, new Set());
    const pair = [...aliases].find(
      ([from, to]) => from !== to && !from.startsWith(".trellis"),
    );
    if (!pair) throw new Error("expected a platform alias");
    const [from, to] = pair;
    const original = "old host file\n";
    const next = "new host file\n";
    const tx = baseTransaction();
    tx.backup.push({
      name: from,
      mode: 0o644,
      bytes: Buffer.from(original).toString("base64"),
    });
    tx.changes.push({ name: from, after: digest(next), access: fakeAccess });
    tx.moves.push({ from, to });
    validateTransaction(parseTransaction(tx), root, { persisted: true });

    const forged = structuredClone(tx);
    forged.moves = [{ from, to: to + ".other" }];
    expect(() =>
      validateTransaction(parseTransaction(forged), root, { persisted: true }),
    ).toThrow(/Invalid recovery entry move/);

    const noChange = baseTransaction();
    noChange.moves = [{ from, to }];
    expect(() =>
      validateTransaction(parseTransaction(noChange), root, {
        persisted: true,
      }),
    ).toThrow(/Invalid recovery entry move/);
  });

  it("limits external changes to existing Git rules and live documents", () => {
    const withExternal = (name: string, existing: boolean) => {
      const tx = baseTransaction();
      if (existing) {
        tx.backup.push({
          name,
          mode: 0o644,
          bytes: Buffer.from("before\n").toString("base64"),
        });
      }
      tx.changes.push({
        name,
        after: digest("after\n"),
        ...(existing ? { access: fakeAccess } : { createdAccess: fakeAccess }),
      });
      return parseTransaction(tx);
    };
    const live = (name: string): boolean => name === "docs/guide.md";

    validateTransaction(withExternal(".gitignore", true), root, {
      persisted: true,
    });
    validateTransaction(withExternal(".gitattributes", true), root, {
      persisted: true,
    });
    validateTransaction(withExternal("docs/guide.md", true), root, {
      persisted: true,
      liveDocument: live,
    });
    expect(() =>
      validateTransaction(withExternal("docs/guide.md", true), root, {
        persisted: true,
      }),
    ).toThrow(/Invalid recovery entry docs\/guide.md/);
    expect(() =>
      validateTransaction(withExternal(".gitignore", false), root, {
        persisted: true,
      }),
    ).toThrow(/Invalid recovery entry \.gitignore/);
    expect(() =>
      validateTransaction(withExternal("docs/guide.md", false), root, {
        persisted: true,
        liveDocument: live,
      }),
    ).toThrow(/Invalid recovery entry docs\/guide.md/);
    expect(() =>
      validateTransaction(withExternal("notes.txt", true), root, {
        persisted: true,
        liveDocument: live,
      }),
    ).toThrow(/Invalid recovery entry notes\.txt/);
    for (const name of [
      "pkg/.gitignore",
      "pkg/.gitattributes",
      ".gitignore.bak",
    ]) {
      expect(() =>
        validateTransaction(withExternal(name, true), root, {
          persisted: true,
        }),
      ).toThrow(
        new RegExp("Invalid recovery entry " + name.replace(".", "\\.")),
      );
    }
  });

  it("keeps version 1 on its original authorization boundary", () => {
    const external = baseTransaction();
    external.backup.push({
      name: ".gitignore",
      mode: 0o644,
      bytes: Buffer.from("before\n").toString("base64"),
    });
    external.changes.push({
      name: ".gitignore",
      after: digest("after\n"),
      access: fakeAccess,
    });
    validateTransaction(parseTransaction(external), root, { persisted: true });
    const v1External = parseTransaction({
      version: 1,
      root,
      backup: external.backup,
      changes: external.changes,
    });
    expect(() =>
      validateTransaction(v1External, root, { persisted: true }),
    ).toThrow(/Invalid recovery entry \.gitignore/);

    const live = baseTransaction();
    live.backup.push({
      name: "docs/guide.md",
      mode: 0o644,
      bytes: Buffer.from("before\n").toString("base64"),
    });
    live.changes.push({
      name: "docs/guide.md",
      after: digest("after\n"),
      access: fakeAccess,
    });
    expect(() =>
      validateTransaction(
        parseTransaction({
          version: 1,
          root,
          backup: live.backup,
          changes: live.changes,
        }),
        root,
        { persisted: true, liveDocument: (name) => name === "docs/guide.md" },
      ),
    ).toThrow(/Invalid recovery entry docs\/guide\.md/);

    const addition = baseTransaction();
    addition.changes.push({
      name: ".opencode/lib/opencode-entrypoint.js",
      after: digest("new\n"),
      createdAccess: fakeAccess,
    });
    validateTransaction(parseTransaction(addition), root, { persisted: true });
    expect(() =>
      validateTransaction(
        parseTransaction({
          version: 1,
          root,
          backup: addition.backup,
          changes: addition.changes,
        }),
        root,
        { persisted: true },
      ),
    ).toThrow(
      /Invalid recovery entry \.opencode\/lib\/opencode-entrypoint\.js/,
    );

    const other = baseTransaction();
    other.changes.push({
      name: "docs/new.md",
      after: digest("new\n"),
      createdAccess: fakeAccess,
    });
    expect(() =>
      validateTransaction(parseTransaction(other), root, {
        persisted: true,
        liveDocument: () => true,
      }),
    ).toThrow(/Invalid recovery entry docs\/new\.md/);
  });

  it("bounds created directory records to managed creation destinations", () => {
    const tx = baseTransaction();
    tx.changes.push({
      name: ".opencode/lib/opencode-entrypoint.js",
      after: digest("new\n"),
      createdAccess: fakeAccess,
    });
    tx.createdDirs = [{ name: ".opencode/lib" }];
    validateTransaction(parseTransaction(tx), root, { persisted: false });
    expect(() =>
      validateTransaction(parseTransaction(tx), root, { persisted: true }),
    ).toThrow(/Invalid recovery entry \.opencode\/lib/);
    tx.createdDirs = [{ name: ".opencode/lib", identity: "1:2" }];
    validateTransaction(parseTransaction(tx), root, { persisted: true });
    tx.createdDirs = [{ name: "elsewhere", identity: "1:2" }];
    expect(() =>
      validateTransaction(parseTransaction(tx), root, { persisted: true }),
    ).toThrow(/Invalid recovery entry elsewhere/);

    const existing = baseTransaction();
    existing.backup.push({
      name: "docs/new/guide.md",
      mode: 0o644,
      bytes: Buffer.from("old\n").toString("base64"),
    });
    existing.changes.push({
      name: "docs/new/guide.md",
      after: digest("new\n"),
      access: fakeAccess,
    });
    existing.createdDirs = [{ name: "docs/new", identity: "1:2" }];
    expect(() =>
      validateTransaction(parseTransaction(existing), root, {
        persisted: true,
        liveDocument: (name) => name === "docs/new/guide.md",
      }),
    ).toThrow(/Invalid recovery entry docs\/new/);

    const bin = baseTransaction();
    bin.changes.push({
      name: ".trellis/bin/heap",
      after: digest("new\n"),
      createdAccess: fakeAccess,
    });
    bin.createdDirs = [{ name: ".trellis/bin", identity: "1:2" }];
    expect(() =>
      validateTransaction(parseTransaction(bin), root, { persisted: true }),
    ).toThrow(/Invalid recovery entry \.trellis\/bin/);
  });

  it("records directory ownership before creating and recovers only owned dirs", () => {
    const state = path.join(root, ".state");
    fs.mkdirSync(state, { mode: 0o700 });
    const markerFile = path.join(state, "directories.json");
    const destination = ".trellis/scripts/common/context_files.py";
    const dirs = planMissingDirectories(root, [destination]).map((name) => ({
      name,
    }));
    let sawMarker = false;
    const mkdir = fs.mkdirSync;
    const spy = vi.spyOn(fs, "mkdirSync").mockImplementation(((
      ...args: unknown[]
    ) => {
      const target = args[0];
      if (
        !sawMarker &&
        typeof target === "string" &&
        target.includes(".heap-mkdir-")
      ) {
        const raw = fs.readFileSync(markerFile, "utf8");
        expect(JSON.parse(raw)).toMatchObject({ version: 1 });
        sawMarker = true;
      }
      return (mkdir as (...values: unknown[]) => unknown)(...args);
    }) as unknown as typeof fs.mkdirSync);
    try {
      createTransactionDirectories(root, dirs, {
        file: markerFile,
        newFiles: [destination],
        moves: [],
      });
    } finally {
      spy.mockRestore();
    }
    expect(sawMarker).toBe(true);
    expect(dirs.every((dir) => dir.identity !== undefined)).toBe(true);
    expect(fs.existsSync(path.join(root, ".trellis/scripts/common"))).toBe(
      true,
    );
    const marker = parseDirectoryMarker(
      JSON.parse(fs.readFileSync(markerFile, "utf8")),
      root,
    );

    const finalDir = path.join(root, ".trellis/scripts/common");
    fs.rmdirSync(finalDir);
    fs.mkdirSync(finalDir);
    recoverDirectoryMarker(root, marker);
    expect(fs.existsSync(finalDir)).toBe(true);
    expect(fs.existsSync(path.join(root, ".trellis/scripts"))).toBe(true);
    fs.rmdirSync(finalDir);
    fs.rmdirSync(path.join(root, ".trellis/scripts"));
    fs.rmdirSync(path.join(root, ".trellis"));

    const invalid = planMissingDirectories(root, ["other/file.md"]).map(
      (name) => ({ name }),
    );
    expect(() =>
      createTransactionDirectories(root, invalid, {
        file: markerFile,
        newFiles: [destination],
        moves: [],
      }),
    ).toThrow(/Invalid recovery entry other/);
  });

  it("plans, creates and removes only unchanged empty created directories", () => {
    fs.mkdirSync(path.join(root, "pkg"), { recursive: true });
    fs.chmodSync(path.join(root, "pkg"), 0o751);
    fs.symlinkSync(root, path.join(root, "linked"));
    expect(
      planMissingDirectories(root, ["pkg/file.md", "new/a/b.txt", "new/c"]),
    ).toEqual(["new", "new/a"]);
    expect(() => planMissingDirectories(root, ["linked/file.md"])).toThrow(
      /Unsafe path/,
    );

    const dirs = planMissingDirectories(root, [
      "new/a/b.txt",
      "new/c/d.txt",
    ]).map((name) => ({ name }));
    createTransactionDirectories(root, dirs);
    expect(dirs.every((dir) => dir.identity !== undefined)).toBe(true);
    expect(fs.statSync(path.join(root, "new/a")).mode & 0o777).toBe(
      0o777 & ~process.umask(),
    );
    expect(fs.statSync(path.join(root, "pkg")).mode & 0o777).toBe(0o751);

    fs.writeFileSync(path.join(root, "new/a/user.txt"), "keep");
    removeCreatedDirectories(root, dirs);
    expect(fs.existsSync(path.join(root, "new/a/user.txt"))).toBe(true);
    expect(fs.existsSync(path.join(root, "new/a"))).toBe(true);
    expect(fs.existsSync(path.join(root, "new"))).toBe(true);

    fs.unlinkSync(path.join(root, "new/a/user.txt"));
    fs.rmdirSync(path.join(root, "new/a"));
    const external = path.join(root, "pkg");
    fs.symlinkSync(external, path.join(root, "new/a"));
    removeCreatedDirectories(root, dirs);
    expect(fs.lstatSync(path.join(root, "new/a")).isSymbolicLink()).toBe(true);
    expect(fs.statSync(path.join(root, "pkg")).isDirectory()).toBe(true);

    fs.unlinkSync(path.join(root, "new/a"));
    removeCreatedDirectories(root, dirs);
    expect(fs.existsSync(path.join(root, "new"))).toBe(false);
    expect(fs.statSync(path.join(root, "pkg")).isDirectory()).toBe(true);
  });

  it("refuses to create a directory that appeared concurrently", () => {
    const dirs = planMissingDirectories(root, ["new/file.md"]).map((name) => ({
      name,
    }));
    fs.mkdirSync(path.join(root, "new"));
    expect(() => createTransactionDirectories(root, dirs)).toThrow(
      /Migration conflict/,
    );
    expect(dirs.every((dir) => dir.identity === undefined)).toBe(true);
  });

  it("moves without replacing and preserves mode, refusing links", () => {
    const from = path.join(root, "from");
    const to = path.join(root, "to");
    fs.writeFileSync(from, "content", { mode: 0o751 });
    fs.chmodSync(from, 0o751);
    renameNoReplace(from, to);
    expect(fs.existsSync(from)).toBe(false);
    expect(fs.readFileSync(to, "utf8")).toBe("content");
    expect(fs.statSync(to).mode & 0o777).toBe(0o751);

    fs.writeFileSync(from, "next");
    fs.writeFileSync(to, "existing");
    expect(() => renameNoReplace(from, to)).toThrow(/Migration conflict/);
    expect(fs.readFileSync(from, "utf8")).toBe("next");
    expect(fs.readFileSync(to, "utf8")).toBe("existing");

    fs.unlinkSync(to);
    fs.linkSync(from, to);
    expect(() => renameNoReplace(from, path.join(root, "alias"))).toThrow(
      /Unsafe path/,
    );
    expect(fs.readFileSync(to, "utf8")).toBe("next");

    fs.unlinkSync(from);
    fs.unlinkSync(to);
    fs.symlinkSync(path.join(root, "target"), from);
    expect(() => renameNoReplace(from, to)).toThrow(/Unsafe path/);
    expect(fs.existsSync(to)).toBe(false);
  });
});
