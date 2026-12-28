import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrate } from "../../src/commands/migrate.js";
import {
  localTemplates,
  receipt,
  runtimeAddition,
} from "../../src/utils/migrate-plan.js";
import { computeHash } from "../../src/utils/template-hash.js";
import { projectKey } from "../../src/utils/ablation-store.js";

describe.skipIf(process.platform !== "linux")("migration distribution", () => {
  let temp: string, root: string, state: string;
  let warnings: string[];
  const file = (name: string): string => path.join(root, name);
  const put = (name: string, data: string): void => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(file(name), data);
  };
  const git = (...args: string[]): void => {
    execFileSync("git", args, { cwd: root });
  };
  const run = (): string => {
    warnings = [];
    process.exitCode = undefined;
    migrate();
    return warnings.join("\n");
  };
  const previous = process.exitCode;
  beforeEach(() => {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), "distribution-"));
    root = path.join(temp, "project");
    fs.mkdirSync(root);
    state = path.join(temp, ".heap", "migrations", projectKey(root));
    vi.spyOn(process, "cwd").mockReturnValue(root);
    vi.spyOn(os, "homedir").mockReturnValue(temp);
    vi.spyOn(console, "warn").mockImplementation((...args) => {
      warnings.push(args.join(" "));
    });
    vi.stubEnv("TRELLIS_ABLATION_STATE_ROOT", path.join(temp, "ablation"));
    vi.stubEnv("GIT_CEILING_DIRECTORIES", temp);
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
    vi.stubEnv("GIT_CONFIG_GLOBAL", path.join(temp, "config"));
    vi.stubEnv("HOME", temp);
    for (const key of [
      "GIT_DIR",
      "GIT_INDEX_FILE",
      "GIT_WORK_TREE",
      "GIT_COMMON_DIR",
      "GIT_OBJECT_DIRECTORY",
      "GIT_CONFIG_COUNT",
      "GIT_ALTERNATE_OBJECT_DIRECTORIES",
      "GIT_CONFIG_PARAMETERS",
      "GIT_LITERAL_PATHSPECS",
      "GIT_GLOB_PATHSPECS",
      "GIT_NOGLOB_PATHSPECS",
      "GIT_ICASE_PATHSPECS",
    ])
      vi.stubEnv(key, undefined);
    const hashes: Record<string, string> = {};
    for (const [name, text] of localTemplates()) {
      if (!name.startsWith(".trellis/scripts/") || runtimeAddition(name))
        continue;
      put(name, text);
      hashes[name] = computeHash(text);
    }
    put(receipt, JSON.stringify({ __version: 2, hashes }));
    put(".trellis/.version", "0.6.17");
    put(".trellis/spec/a [1].md", "custom");
    put(".trellis/.developer", "synthetic");
    put(".trellis/blueprints/secret.md", "synthetic");
  });
  afterEach(() => {
    process.exitCode = previous;
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(temp, { recursive: true, force: true });
  });
  it("retains the staged-only baseline, rechecks exclusions and rolls back without staging", () => {
    git("init", "-q");
    git("add", "--", ".trellis/spec", ".trellis/.developer");
    put(".trellis/spec/.gitignore", "*.md\n");
    put(
      ".git/info/exclude",
      "/.heap/bin/heap\n/.heap/.developer\n/.heap/blueprints/\n",
    );
    fs.writeFileSync(
      path.join(temp, "config"),
      "[core]\n excludesFile = " + path.join(temp, "ignore") + "\n",
    );
    fs.writeFileSync(path.join(temp, "ignore"), "runtime.json\n");
    put(".trellis/scripts/notes.md", "optional");
    put(".gitignore", "/.heap/.version\n/.heap/scripts/notes.md\n");
    const snapshot = (): Buffer[] =>
      [".git/index", ".git/HEAD", ".git/info/exclude", ".gitignore"].map((n) =>
        fs.readFileSync(file(n)),
      );
    const before = snapshot();
    const result = run();
    expect(process.exitCode).toBe(2);
    expect(result).toContain('previously tracked file ".heap/spec/a [1].md"');
    expect(result).toContain("git check-ignore -v --");
    expect(result).toContain("'.heap/bin/heap'");
    expect(result).not.toContain("add -f");
    expect(result).toContain(".heap/scripts/runtime.json");
    expect(result).toContain("Ignored optional files: 2.");
    expect(result).not.toMatch(/developer|secret/);
    expect(result).toContain('".heap/scripts/notes.md"');
    expect(snapshot()).toEqual(before);
    put(".heap/.private", "{}");
    expect(run()).not.toContain("Ignored");
    expect(process.exitCode).toBeUndefined();
    fs.unlinkSync(file(".heap/.private"));
    const [applied] = fs.readdirSync(state);
    expect(applied).toMatch(/^applied\./);
    git("add", "-f", "--", ".heap/bin/heap", ".heap/scripts/runtime.json");
    git("update-index", "--force-remove", "--", ".trellis/spec/a [1].md");
    const again = run();
    expect(again).toContain("previously tracked");
    expect(again).not.toMatch(/bin\/heap|runtime.json/);
    expect(process.exitCode).toBe(2);
    put(".heap/spec/.gitignore", "*.md\n!a *.md\n");
    expect(run()).toContain("optional");
    expect(process.exitCode).toBeUndefined();
    expect(fs.readdirSync(state)).toEqual([applied]);
    migrate({ rollback: true });
    expect(fs.readFileSync(file(".trellis/spec/a [1].md"), "utf8")).toBe(
      "custom",
    );
  });
  it("checks the indexed launcher independently of core.filemode and local permissions", () => {
    git("init", "-q");
    git("config", "core.filemode", "false");
    expect(run()).toContain("no Git index entry");
    expect(process.exitCode).toBeUndefined();
    expect(fs.existsSync(file(".git/index"))).toBe(false);
    const launcher = ".heap/bin/heap";
    git("add", "--", launcher, launcher + ".cmd");
    const index = (): Buffer => fs.readFileSync(file(".git/index"));
    const before = index();
    expect(run()).toContain("actual 100644 stage 0, expected 100755");
    expect(warnings.join(" ")).toContain("executable locally");
    expect(warnings.join(" ")).toContain(
      "git update-index --chmod=+x -- " + launcher,
    );
    expect(process.exitCode).toBe(2);
    expect(index()).toEqual(before);
    git("update-index", "--chmod=+x", "--", launcher);
    fs.chmodSync(file(launcher), 0o644);
    expect(run()).toContain("Working tree");
    expect(process.exitCode).toBeUndefined();
    fs.chmodSync(file(launcher), 0o755);
    expect(run()).not.toContain("update-index");
    expect(process.exitCode).toBeUndefined();
  });

  it.each([
    ["100644", ".heap/bin/heap/child"],
    ["120000", ".heap/bin/heap"],
    ["160000", ".heap/bin/heap.cmd"],
    ["120000", ".heap/scripts/runtime.json"],
    ["120000", ".heap/.gitattributes"],
    ["160000", ".heap/scripts/task.py"],
    ["120000", ".heap/scripts/common"],
    ["160000", ".heap/bin"],
    ["120000", ".heap"],
  ])("rejects indexed %s at %s", (mode, name) => {
    git("init", "-q");
    run();
    const oid = execFileSync("git", ["hash-object", "-w", ".heap/bin/heap"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
    git("update-index", "--add", "--cacheinfo", mode, oid, name);
    const result = run();
    expect(result).toContain(
      mode === "100644"
        ? ".heap/bin/heap: actual directory"
        : name + ": actual " + mode,
    );
    expect(result).not.toContain("--chmod");
    expect(process.exitCode).toBe(2);
  });

  it("rejects nonzero stages even for executable entries and preserves special paths", () => {
    git("init", "-q");
    run();
    const name = ".heap/bin/heap";
    const oid = execFileSync("git", ["hash-object", "-w", name], {
      cwd: root,
      encoding: "utf8",
    }).trim();
    execFileSync("git", ["update-index", "-z", "--index-info"], {
      cwd: root,
      input:
        `100755 ${oid} 2\t${name}\0` + `100644 ${oid} 0\t.heap/spec/a\tb\nc\0`,
    });
    const result = run();
    expect(result).toContain("conflict .heap/bin/heap: actual 100755 stage 2");
    expect(result).not.toMatch(/--chmod|distribution unknown/);
    expect(process.exitCode).toBe(2);
  });

  it("reports unknown Git and protects edits, permissions and damaged state", () => {
    expect(run()).toContain("baseline unknown");
    expect(process.exitCode).toBeUndefined();
    const launcher = file(".heap/bin/heap");
    fs.chmodSync(launcher, 0o600);
    expect(() => migrate({ rollback: true })).toThrow(/conflict/);
    fs.chmodSync(launcher, 0o755);
    put(".heap/bin/heap", "edited");
    run();
    expect(() => migrate({ rollback: true })).toThrow(/conflict/);
    expect(fs.readFileSync(launcher, "utf8")).toBe("edited");
    const backup = path.join(state, fs.readdirSync(state)[0]);
    fs.chmodSync(backup, 0o644);
    expect(run).toThrow(/Invalid migration state/);
    fs.chmodSync(backup, 0o600);
    fs.appendFileSync(backup, " ");
    expect(run).toThrow(/Damaged migration backup/);
    expect(() => migrate({ rollback: true })).toThrow(
      /Damaged migration backup/,
    );
  });
  it("declines redirected Git at capture and recheck without blocking rollback", () => {
    git("init", "-q");
    put(".gitignore", ".heap/\n");
    vi.stubEnv("GIT_INDEX_FILE", file("other-index"));
    const first = run();
    expect(first).toContain("baseline unknown");
    expect(first).toContain("Git distribution unknown");
    expect(first).toContain("GIT_INDEX_FILE");
    expect(first).not.toContain("other-index");
    expect(process.exitCode).toBeUndefined();
    vi.stubEnv("GIT_INDEX_FILE", undefined);
    expect(run()).toContain("baseline unknown");
    expect(process.exitCode).toBe(2);
    vi.stubEnv("GIT_DIR", file(".git"));
    expect(run()).toContain("GIT_DIR");
    expect(process.exitCode).toBeUndefined();
    migrate({ rollback: true });
    expect(fs.existsSync(file(receipt))).toBe(true);
  });

  it("bounds examples per class and keeps workspace identities out of diagnostics", () => {
    git("init", "-q");
    for (let i = 0; i < 714; i++)
      put(".trellis/spec/group/" + i + ".md", "synthetic");
    put(".trellis/workspace/secret-user/log.md", "synthetic");
    git("add", "--", ".trellis/spec/group");
    put(".gitignore", ".heap/\n");
    const result = run();
    expect(result).toContain("Ignored previously tracked files: 714.");
    expect(result.match(/"\.heap\/spec\/group\//g)).toHaveLength(5);
    expect(result).toContain("Ignored workspace files: 1. Manual review");
    expect(result).not.toMatch(/secret|developer|add -f|force-add/);
    expect(result).toContain("Narrow the rule");
    expect(result.split("\n").length).toBeLessThan(15);
    expect(process.exitCode).toBe(2);
  });
  it("skips sharing advice for private projects", () => {
    git("init", "-q");
    put(".gitignore", ".heap/\n");
    put(".trellis/.private", "{}");
    expect(run()).not.toMatch(/Ignored|git add|developer|secret/);
    expect(process.exitCode).toBeUndefined();
  });
});
