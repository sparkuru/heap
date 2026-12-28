import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planGitRules } from "../../src/utils/migrate-git-rules.js";

describe("migration root Git rules", () => {
  let temp: string, root: string;
  const file = (name: string): string => path.join(root, name);
  const put = (name: string, content: string): void => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(file(name), content);
  };
  const read = (name: string): string | undefined => {
    const target = file(name);
    const stat = fs.lstatSync(target, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.nlink !== 1) return undefined;
    return fs.readFileSync(target, "utf8");
  };
  const env = (): NodeJS.ProcessEnv => {
    const next: NodeJS.ProcessEnv = {};
    for (const [key, value] of Object.entries(process.env))
      if (!key.startsWith("GIT_") || key === "GIT_EXEC_PATH") next[key] = value;
    next.HOME = temp;
    next.GIT_CONFIG_NOSYSTEM = "1";
    next.GIT_CONFIG_GLOBAL = os.devNull;
    return next;
  };
  const git = (...args: string[]): void => {
    const result = spawnSync("git", args, {
      cwd: root,
      env: env(),
      encoding: "utf8",
    });
    if (result.error || result.status !== 0)
      throw result.error ?? new Error(result.stderr);
  };
  const ignored = (names: string[]): Set<string> => {
    const result = spawnSync(
      "git",
      ["check-ignore", "--no-index", "-z", "--stdin"],
      {
        cwd: root,
        env: env(),
        input: names.join("\0") + "\0",
        encoding: "utf8",
      },
    );
    if (result.error) throw result.error;
    if (result.status !== 0 && result.status !== 1)
      throw new Error(result.stderr);
    return new Set(result.stdout.split("\0").filter(Boolean));
  };
  const apply = (changes: Map<string, string>): void => {
    for (const [name, content] of changes) put(name, content);
  };
  const toHeap = (): void => {
    fs.renameSync(file(".trellis"), file(".heap"));
  };

  beforeEach(() => {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), "git-rules-"));
    root = path.join(temp, "project");
    fs.mkdirSync(root);
    git("init", "-q");
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(temp, { recursive: true, force: true });
  });

  it("maps old archive exceptions and narrows bin without exposing hidden logs", () => {
    const ignore = [
      "archive/",
      "bin/",
      "!.trellis/tasks/archive",
      "!.trellis/tasks/archive/**",
      "*.log",
      "",
    ].join("\n");
    put(".gitignore", ignore);
    put(
      ".gitattributes",
      ".trellis/workspace/*/journal-*.md merge=union\n*.png binary\n",
    );
    put(".trellis/tasks/archive/2026-12/demo/task.json", "{}");
    put(".trellis/tasks/archive/2026-12/demo/run.log", "hidden");
    put(".trellis/tasks/archive/notes.log", "hidden");
    put(".trellis/workspace/dev/journal-1.md", "journal");
    put(".trellis/workspace/dev/journal.log", "hidden");
    put(".trellis/bin/custom", "hidden");
    const baseline = [".trellis/tasks/archive/2026-12/demo/task.json"];
    expect([
      ...ignored([
        ".trellis/tasks/archive/2026-12/demo/task.json",
        ".trellis/tasks/archive/2026-12/demo/run.log",
        ".trellis/bin/custom",
      ]),
    ]).toEqual([
      ".trellis/tasks/archive/2026-12/demo/run.log",
      ".trellis/bin/custom",
    ]);
    const changes = new Map<string, string>();
    planGitRules(root, baseline, read, changes);
    expect(changes.has(".gitignore")).toBe(true);
    expect(changes.get(".gitattributes")).toBe(
      ".heap/workspace/*/journal-*.md merge=union\n*.png binary\n",
    );
    apply(changes);
    toHeap();
    const hidden = ignored([
      ".heap/tasks/archive/2026-12/demo/task.json",
      ".heap/tasks/archive/2026-12/demo/run.log",
      ".heap/tasks/archive/notes.log",
      ".heap/workspace/dev/journal-1.md",
      ".heap/workspace/dev/journal.log",
      ".heap/bin/heap",
      ".heap/bin/heap.cmd",
      ".heap/bin/custom",
      ".heap/scripts/task.py",
    ]);
    expect([...hidden].sort()).toEqual([
      ".heap/bin/custom",
      ".heap/tasks/archive/2026-12/demo/run.log",
      ".heap/tasks/archive/notes.log",
      ".heap/workspace/dev/journal.log",
    ]);
    expect(read(".gitignore")).toContain("archive/\nbin/\n");
    expect(read(".gitignore")).not.toContain(".trellis/");
    expect(read(".gitignore")).not.toContain("custom");
    expect(read(".gitignore")).not.toContain("journal.log");
  });

  it("keeps explicit .heap exclusions and reports them", () => {
    put(".gitignore", "bin/\n/.heap/bin/heap\n");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const changes = new Map<string, string>();
    planGitRules(root, [], read, changes);
    apply(changes);
    const hidden = ignored([
      ".heap/bin/heap",
      ".heap/bin/heap.cmd",
      ".heap/scripts/task.py",
    ]);
    expect([...hidden]).toEqual([".heap/bin/heap"]);
    if (changes.has(".gitignore")) {
      expect(changes.get(".gitignore")).not.toContain("!.heap/bin/heap");
    } else {
      expect(read(".gitignore")).toBe("bin/\n/.heap/bin/heap\n");
    }
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("explicit .heap exclusion"),
    );
  });

  it.each(["unknown", "override"])(
    "maps explicit old rules but skips new exceptions for %s baseline",
    (mode) => {
      put(
        ".gitignore",
        "bin/\n!.trellis/tasks/archive\n!.trellis/tasks/archive/**\n",
      );
      put(".trellis/tasks/archive/task.json", "{}");
      if (mode === "override")
        vi.stubEnv("GIT_INDEX_FILE", file(".git/other-index"));
      const changes = new Map<string, string>();
      planGitRules(
        root,
        mode === "override" ? [".trellis/tasks/archive/task.json"] : "unknown",
        read,
        changes,
      );
      apply(changes);
      toHeap();
      const hidden = ignored([
        ".heap/tasks/archive/task.json",
        ".heap/bin/heap",
      ]);
      expect([...hidden]).toEqual([".heap/bin/heap"]);
      expect(read(".gitignore")).toContain("!.heap/tasks/archive");
      expect(read(".gitignore")).not.toContain("!.heap/bin");
      expect(read(".gitignore")).not.toContain("private.log");
    },
  );

  it("does not override external local excludes with new exceptions", () => {
    put(".git/info/exclude", "archive/\n");
    put(".gitignore", "archive/\n");
    put(".trellis/tasks/archive/task.json", "{}");
    put(".trellis/tasks/archive/private.log", "hidden");
    const beforeExclude = fs.readFileSync(file(".git/info/exclude"));
    const changes = new Map<string, string>();
    planGitRules(root, [".trellis/tasks/archive/task.json"], read, changes);
    expect(changes.has(".gitignore")).toBe(false);
    expect(fs.readFileSync(file(".git/info/exclude"))).toEqual(beforeExclude);
    expect(read(".gitignore")).toBe("archive/\n");
  });

  it("ignores external Git templates while creating its isolated repository", () => {
    put(".gitignore", "bin/\n");
    vi.stubEnv("GIT_TEMPLATE_DIR", path.join(temp, "missing-template"));
    const changes = new Map<string, string>();
    planGitRules(root, [], read, changes);
    expect(changes.has(".gitignore")).toBe(true);
  });

  it("restricts descendants of a broad archive rule to the tracked file", () => {
    put(".gitignore", "archive/\n");
    put(".trellis/tasks/archive/2026-12/demo/task.json", "{}");
    put(".trellis/tasks/archive/2026-12/demo/other.log", "hidden");
    put(".trellis/tasks/archive/root.log", "hidden");
    const changes = new Map<string, string>();
    planGitRules(
      root,
      [".trellis/tasks/archive/2026-12/demo/task.json"],
      read,
      changes,
    );
    expect(changes.has(".gitignore")).toBe(true);
    apply(changes);
    toHeap();
    const hidden = ignored([
      ".heap/tasks/archive/2026-12/demo/task.json",
      ".heap/tasks/archive/2026-12/demo/other.log",
      ".heap/tasks/archive/root.log",
    ]);
    expect([...hidden].sort()).toEqual([
      ".heap/tasks/archive/2026-12/demo/other.log",
      ".heap/tasks/archive/root.log",
    ]);
  });

  it("does not rewrite rules that exist only in local Git excludes", () => {
    put(".git/info/exclude", "/.heap/bin/heap\narchive/\n");
    put(".gitignore", "*.tmp\n");
    put(".trellis/tasks/archive/task.json", "{}");
    const before = fs.readFileSync(file(".git/info/exclude"));
    const changes = new Map<string, string>();
    planGitRules(root, [".trellis/tasks/archive/task.json"], read, changes);
    expect(changes.size).toBe(0);
    expect(fs.readFileSync(file(".git/info/exclude"))).toEqual(before);
    expect(read(".gitignore")).toBe("*.tmp\n");
  });

  it("reports a root-wide .heap ignore instead of editing it", () => {
    put(".gitignore", ".heap/\n");
    put(".trellis/tasks/archive/task.json", "{}");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const changes = new Map<string, string>();
    planGitRules(root, [".trellis/tasks/archive/task.json"], read, changes);
    expect(changes.has(".gitignore")).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("Preserved broad root .gitignore"),
    );
  });

  it("still maps existing exceptions when the baseline is unknown", () => {
    put(
      ".gitignore",
      "archive/\r\n!.trellis/tasks/archive\r\n!.trellis/tasks/archive/**\r\n*.log\r\n",
    );
    put(".trellis/tasks/archive/month/task.json", "{}");
    put(".trellis/tasks/archive/month/private.log", "hidden");
    const changes = new Map<string, string>();
    planGitRules(root, "unknown", read, changes);
    const next = changes.get(".gitignore") ?? "";
    expect(next).toContain("!.heap/tasks/archive\r\n");
    expect(next).toContain("!.heap/tasks/archive/**\r\n");
    expect(next).not.toContain("!.trellis/");
    expect(next.replaceAll("\r\n", "")).not.toContain("\n");
    apply(changes);
    toHeap();
    expect([
      ...ignored([
        ".heap/tasks/archive/month/task.json",
        ".heap/tasks/archive/month/private.log",
      ]),
    ]).toEqual([".heap/tasks/archive/month/private.log"]);
  });

  it("removes an obsolete journal rule when the new path already exists", () => {
    put(
      ".gitattributes",
      ".trellis/workspace/*/journal-*.md merge=union\r\n.heap/workspace/*/journal-*.md merge=union\r\n.trellis/custom.txt -text\r\n",
    );
    const changes = new Map<string, string>();
    planGitRules(root, "unknown", read, changes);
    expect(changes.get(".gitattributes")).toBe(
      ".heap/workspace/*/journal-*.md merge=union\r\n.trellis/custom.txt -text\r\n",
    );
  });
});
