import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrate } from "../../src/commands/migrate.js";
import { replacePythonCommandLiterals } from "../../src/configurators/shared.js";
import { projectKey } from "../../src/utils/ablation-store.js";
import {
  createTransactionDirectories,
  digest,
  planMissingDirectories,
} from "../../src/utils/migrate-transaction.js";
import { localTemplates, receipt } from "../../src/utils/migrate-plan.js";
import { computeHash } from "../../src/utils/template-hash.js";

interface TreeEntry {
  type: "file" | "directory" | "link";
  mode?: number;
  bytes?: string;
  target?: string;
}

function tree(root: string): Record<string, TreeEntry> {
  const out: Record<string, TreeEntry> = {};
  function visit(relative: string): void {
    const directory = relative ? path.join(root, relative) : root;
    for (const entry of fs.readdirSync(directory).sort()) {
      const name = relative ? relative + "/" + entry : entry;
      const full = path.join(root, name);
      const s = fs.lstatSync(full);
      if (s.isSymbolicLink()) {
        out[name] = { type: "link", target: fs.readlinkSync(full) };
      } else if (s.isDirectory()) {
        out[name] = { type: "directory", mode: s.mode & 0o7777 };
        visit(name);
      } else {
        out[name] = {
          type: "file",
          mode: s.mode & 0o7777,
          bytes: fs.readFileSync(full).toString("base64"),
        };
      }
    }
  }
  visit("");
  return out;
}

describe.skipIf(process.platform !== "linux")(
  "migration transaction integration",
  () => {
    let tmp: string;
    let root: string;
    let stateDir: string;

    const file = (name: string): string => path.join(root, name);
    const put = (name: string, content: string): void => {
      fs.mkdirSync(path.dirname(file(name)), { recursive: true });
      fs.writeFileSync(file(name), content);
    };
    const read = (name: string): string => fs.readFileSync(file(name), "utf8");

    function setupProject(
      extra: (
        putFile: typeof put,
        hashes: Record<string, string>,
      ) => void = () => undefined,
    ): Record<string, string> {
      put(".trellis/.version", "0.6.17");
      const hashes: Record<string, string> = {};
      for (const [name, content] of localTemplates()) {
        if (!name.startsWith(".trellis/scripts/")) continue;
        put(name, content);
        hashes[name] = computeHash(content);
      }
      extra(put, hashes);
      put(receipt, JSON.stringify({ __version: 2, hashes }));
      return hashes;
    }

    function installedHost(
      putFile: typeof put,
      hashes: Record<string, string>,
    ): void {
      putFile(".codex/config.toml", "old codex config\n");
      hashes[".codex/config.toml"] = computeHash("old codex config\n");
      putFile(
        ".agents/skills/trellis-before-dev/SKILL.md",
        "old shared skill\n",
      );
      hashes[".agents/skills/trellis-before-dev/SKILL.md"] =
        computeHash("old shared skill\n");
    }

    function stateFiles(): string[] {
      return fs
        .readdirSync(stateDir)
        .filter((name) => !name.startsWith(".trellis-write-"));
    }

    function singleState(prefix: string): string {
      const names = stateFiles().filter((name) =>
        name.startsWith(prefix + "."),
      );
      expect(names).toHaveLength(1);
      return path.join(stateDir, names[0]);
    }

    beforeEach(() => {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), "heap-tx-int-"));
      root = path.join(tmp, "project");
      fs.mkdirSync(root);
      stateDir = path.join(tmp, ".heap", "migrations", projectKey(root));
      vi.spyOn(process, "cwd").mockReturnValue(root);
      vi.spyOn(os, "homedir").mockReturnValue(tmp);
      vi.stubEnv("TRELLIS_ABLATION_STATE_ROOT", path.join(tmp, "ablations"));
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      vi.spyOn(console, "log").mockImplementation(() => undefined);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      fs.rmSync(tmp, { recursive: true, force: true });
    });

    it("moves host files, creates parents, rechecks repeats and restores bytes and modes", () => {
      setupProject(installedHost);
      const oldShared = ".agents/skills/trellis-before-dev/SKILL.md";
      const newShared = ".agents/skills/heap-before-dev/SKILL.md";
      fs.chmodSync(file(oldShared), 0o751);
      const original = tree(root);

      migrate();
      expect(fs.existsSync(file(oldShared))).toBe(false);
      expect(fs.existsSync(file(newShared))).toBe(true);
      expect(read(newShared)).toBe(
        replacePythonCommandLiterals(localTemplates().get(newShared) ?? ""),
      );
      expect(fs.statSync(file(newShared)).mode & 0o777).toBe(0o751);
      expect(
        fs.lstatSync(file(".agents/skills/heap-before-dev")).isDirectory(),
      ).toBe(true);
      const appliedReceipt = JSON.parse(
        read(".heap/.template-hashes.json"),
      ) as {
        hashes: Record<string, string>;
      };
      expect(appliedReceipt.hashes[oldShared]).toBeUndefined();
      expect(appliedReceipt.hashes[newShared]).toBe(
        computeHash(read(newShared)),
      );
      const applied = tree(root);
      const transaction = fs.readFileSync(singleState("applied"), "utf8");

      migrate();
      expect(tree(root)).toEqual(applied);
      expect(fs.readFileSync(singleState("applied"), "utf8")).toBe(transaction);

      migrate({ rollback: true });
      expect(tree(root)).toEqual(original);
      expect(fs.existsSync(file(".agents/skills/heap-before-dev"))).toBe(false);
      expect(read(oldShared)).toBe("old shared skill\n");
      expect(fs.statSync(file(oldShared)).mode & 0o777).toBe(0o751);
    }, 30000);

    it("keeps a conflicting host destination and the original host file", () => {
      const oldShared = ".agents/skills/trellis-before-dev/SKILL.md";
      const newShared = ".agents/skills/heap-before-dev/SKILL.md";
      setupProject((putFile, hashes) => {
        installedHost(putFile, hashes);
        putFile(newShared, "user target\n");
      });
      const original = tree(root);

      migrate();
      expect(read(oldShared)).toBe("old shared skill\n");
      expect(read(newShared)).toBe("user target\n");
      expect(read(".codex/config.toml")).toBe("old codex config\n");
      const appliedReceipt = JSON.parse(
        read(".heap/.template-hashes.json"),
      ) as {
        hashes: Record<string, string>;
      };
      expect(appliedReceipt.hashes[oldShared]).toBe(
        computeHash("old shared skill\n"),
      );
      expect(appliedReceipt.hashes[newShared]).toBeUndefined();

      migrate({ rollback: true });
      expect(tree(root)).toEqual(original);
    }, 30000);

    it("rechecks and rolls back a legacy version 1 transaction", () => {
      setupProject();
      const original = tree(root);
      migrate();
      const applied = tree(root);
      const appliedFile = singleState("applied");
      const raw = JSON.parse(fs.readFileSync(appliedFile, "utf8")) as Record<
        string,
        unknown
      >;
      expect(raw.moves).toEqual([]);
      expect(raw.createdDirs).toEqual([]);
      delete raw.moves;
      delete raw.createdDirs;
      raw.version = 1;
      const text = JSON.stringify(raw);
      const legacy = path.join(stateDir, "applied." + digest(text) + ".json");
      fs.rmSync(appliedFile);
      fs.writeFileSync(legacy, text, { mode: 0o600 });

      migrate();
      expect(tree(root)).toEqual(applied);
      migrate({ rollback: true });
      expect(tree(root)).toEqual(original);
    }, 30000);

    it("recovers a rewritten but unmoved host file from an interrupted preparation", () => {
      setupProject(installedHost);
      const oldShared = ".agents/skills/trellis-before-dev/SKILL.md";
      const newShared = ".agents/skills/heap-before-dev/SKILL.md";
      const original = tree(root);
      migrate();
      fs.renameSync(file(newShared), file(oldShared));
      const appliedFile = singleState("applied");
      const base = path.basename(appliedFile);
      fs.renameSync(
        appliedFile,
        path.join(stateDir, "preparing" + base.slice("applied".length)),
      );

      migrate({ rollback: true });
      expect(tree(root)).toEqual(original);
      expect(read(oldShared)).toBe("old shared skill\n");
    }, 30000);

    it("recovers a directory-only preparation record before any transaction exists", () => {
      setupProject();
      const original = tree(root);
      const target = ".agents/skills/heap-before-dev/SKILL.md";
      const dirs = planMissingDirectories(root, [target]).map((name) => ({
        name,
      }));
      fs.mkdirSync(path.dirname(stateDir), { recursive: true, mode: 0o700 });
      fs.mkdirSync(stateDir, { mode: 0o700 });
      const marker = path.join(stateDir, "directories.json");
      createTransactionDirectories(root, dirs, {
        file: marker,
        newFiles: [],
        moves: [target],
      });
      expect(fs.existsSync(file(".agents/skills/heap-before-dev"))).toBe(true);

      migrate({ rollback: true });
      expect(tree(root)).toEqual(original);
      expect(fs.existsSync(marker)).toBe(false);
    }, 30000);

    it("resumes an interrupted restore after a host move was reversed", () => {
      setupProject(installedHost);
      const oldShared = ".agents/skills/trellis-before-dev/SKILL.md";
      const newShared = ".agents/skills/heap-before-dev/SKILL.md";
      const original = tree(root);
      migrate();
      const appliedFile = singleState("applied");
      const base = path.basename(appliedFile);
      fs.renameSync(
        appliedFile,
        path.join(stateDir, "restoring" + base.slice("applied".length)),
      );
      fs.renameSync(file(newShared), file(oldShared));

      migrate({ rollback: true });
      expect(tree(root)).toEqual(original);
    }, 30000);
  },
);
