import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const scripts = path.resolve("src/templates/trellis/scripts");
let home: string;
let cwd: string;
let knowledge: string;
let env: NodeJS.ProcessEnv;

beforeEach(() => {
  home = fs.mkdtempSync("/tmp/heap-history-");
  cwd = path.join(home, "business");
  fs.mkdirSync(cwd);
  env = { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1" };
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function git(dir: string, ...args: string[]) {
  return execFileSync(
    "git",
    ["-c", "user.name=test", "-c", "user.email=test@example.org", ...args],
    { cwd: dir, env, encoding: "utf8" },
  ).trim();
}

function init() {
  knowledge = execFileSync(
    "python3",
    [
      "-ISB",
      "-c",
      `
import sys
sys.path.insert(0, sys.argv[1])
from common.project_identity import manage, checked_write
from common.private_history import initialize, roots
with checked_write(manage("register")) as project:
    root, state = roots(project)
    (root / "spec").mkdir()
    (root / "spec/a.md").write_text("original")
    (root / "workflow.md").write_text("workflow")
    (root / "config.toml").write_text("secret")
    initialize(project)
    print(root)
`,
      scripts,
    ],
    { cwd, env, encoding: "utf8" },
  ).trim();
}

function run(status: number, ...args: string[]) {
  const result = spawnSync(
    "python3",
    ["-IS", path.join(scripts, "heap_history.py"), ...args],
    {
      cwd,
      encoding: "utf8",
      env: {
        ...env,
        GIT_DIR: path.join(cwd, ".git"),
        GIT_INDEX_FILE: path.join(cwd, ".git/index"),
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "core.worktree",
        GIT_CONFIG_VALUE_0: cwd,
      },
    },
  );
  expect(result.status, result.stderr).toBe(status);
  return result.stdout + result.stderr;
}

it("preserves both indexes, associates HEAD and commits only selected changes", () => {
  git(cwd, "init");
  const file = path.join(cwd, "AGENTS.md");
  fs.writeFileSync(file, "initial");
  git(cwd, "add", "AGENTS.md");
  git(cwd, "commit", "-m", "baseline");
  git(cwd, "remote", "add", "origin", "never-contact");
  fs.writeFileSync(file, "staged");
  git(cwd, "add", "AGENTS.md");
  fs.writeFileSync(file, "dirty");
  const snapshot = () => [
    git(cwd, "status", "--porcelain=v2"),
    git(cwd, "rev-parse", "HEAD"),
    git(cwd, "remote", "-v"),
    fs.readFileSync(file),
    fs.readFileSync(path.join(cwd, ".git/index")),
  ];
  const before = snapshot();
  init();
  expect(run(0, "log")).toContain(git(cwd, "rev-parse", "HEAD"));
  expect(git(knowledge, "ls-files")).toBe("spec/a.md\nworkflow.md");
  fs.writeFileSync(path.join(knowledge, "workflow.md"), "private staged");
  git(knowledge, "add", "workflow.md");
  fs.writeFileSync(path.join(knowledge, "spec/a.md"), "edited");
  expect(run(0, "diff")).toContain("+edited");
  run(0, "commit", "-m", "manual", "spec/a.md");
  expect(git(knowledge, "show", ":workflow.md")).toBe("private staged");
  expect(git(knowledge, "show", "HEAD:workflow.md")).toBe("workflow");
  expect(snapshot()).toEqual(before);
});

it("retries a failed subtree deletion once and protects restore conflicts", () => {
  init();
  const lock = path.join(knowledge, ".git/index.lock");
  const file = path.join(knowledge, "spec/a.md");
  fs.unlinkSync(file);
  fs.writeFileSync(lock, "");
  run(1, "commit", "-m", "delete", "spec");
  expect(run(0, "status")).toContain("retry");
  fs.unlinkSync(lock);
  run(0, "retry");
  run(0, "retry");
  expect(git(knowledge, "rev-list", "--count", "HEAD")).toBe("2");
  expect(run(0, "restore", "HEAD~1")).toContain("spec/a.md");
  expect(fs.existsSync(file)).toBe(false);
  fs.writeFileSync(file, "manual");
  run(1, "restore", "HEAD~1", "--apply");
  expect(fs.readFileSync(file, "utf8")).toBe("manual");
  fs.unlinkSync(file);
  run(0, "restore", "HEAD~1", "--apply");
  expect(fs.readFileSync(file, "utf8")).toBe("original");
});

it("rejects unknown projects, links, pathspecs and redirected metadata", () => {
  run(1, "status");
  expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
  git(cwd, "init");
  init();
  expect(run(0, "log")).toContain("unborn");
  for (const name of ["config.toml", "spec/../config.toml", ":/", ".git"]) {
    run(1, "commit", "-m", "bad", name);
  }
  fs.symlinkSync(cwd, path.join(knowledge, "spec/link"));
  run(1, "commit", "-m", "link", "spec/link/file");
  fs.writeFileSync(
    path.join(knowledge, ".git/commondir"),
    path.join(cwd, ".git"),
  );
  run(1, "log");
});

it("serializes independent commits without running filters or hooks", async () => {
  init();
  const sentinel = path.join(home, "ran");
  const hook = path.join(knowledge, ".git/hooks/reference-transaction");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\ntouch "${sentinel}"\nexit 1\n`, {
    mode: 0o700,
  });
  fs.writeFileSync(
    path.join(home, ".gitconfig"),
    `[filter "bad"]\n clean = touch ${sentinel}\n`,
  );
  fs.writeFileSync(path.join(knowledge, ".gitattributes"), "*.md filter=bad\n");
  const names = ["spec/one.md", "spec/two.md"];
  for (const name of names) fs.writeFileSync(path.join(knowledge, name), name);
  const statuses = await Promise.all(
    names.map(
      (name) =>
        new Promise<number | null>((resolve, reject) => {
          const job = spawn(
            "python3",
            [
              "-IS",
              path.join(scripts, "heap_history.py"),
              "commit",
              "-m",
              name,
              name,
            ],
            { cwd, env },
          );
          job.once("error", reject);
          job.once("close", resolve);
        }),
    ),
  );
  expect(statuses).toEqual([0, 0]);
  expect(fs.existsSync(sentinel)).toBe(false);
  expect(git(knowledge, "rev-list", "--count", "HEAD")).toBe("3");
  for (const name of names)
    expect(git(knowledge, "show", `HEAD:${name}`)).toBe(name);
});

it("reviews and restores private instructions independently of project context", () => {
  git(cwd, "init", "-q");
  fs.writeFileSync(path.join(cwd, "AGENTS.md"), "upstream");
  git(cwd, "add", "AGENTS.md");
  const business = () =>
    ["AGENTS.md", ".git/index", ".git/info/exclude"].map((name) =>
      fs.readFileSync(path.join(cwd, name)),
    );
  const before = business();
  init();
  fs.mkdirSync(path.join(knowledge, "context"));
  const legacy = path.join(knowledge, "AGENTS.md");
  const project = path.join(knowledge, "context/PROJECT.md");
  fs.writeFileSync(legacy, "private instructions");
  fs.writeFileSync(project, "purpose");
  fs.writeFileSync(path.join(knowledge, "context/WORKSPACE.md"), "local");
  fs.writeFileSync(path.join(knowledge, "context/random.md"), "unrelated");
  expect(run(0, "status").trim()).toBe("?? AGENTS.md\n?? context/PROJECT.md");
  expect(run(0, "diff")).toContain("+private instructions");
  run(0, "commit", "-m", "legacy", "AGENTS.md");
  expect(run(0, "status").trim()).toBe("?? context/PROJECT.md");
  fs.writeFileSync(legacy, "edited");
  expect(run(0, "diff")).toContain("+edited");
  run(0, "commit", "-m", "both", "AGENTS.md", "context/PROJECT.md");
  fs.writeFileSync(legacy, "dirty");
  run(1, "restore", "HEAD~1", "AGENTS.md", "--apply");
  expect(fs.readFileSync(legacy, "utf8")).toBe("dirty");
  fs.writeFileSync(legacy, "edited");
  run(0, "restore", "HEAD~1", "AGENTS.md", "--apply");
  expect(git(knowledge, "show", "HEAD:AGENTS.md")).toBe("private instructions");
  expect(git(knowledge, "show", "HEAD:context/PROJECT.md")).toBe("purpose");
  expect(business()).toEqual(before);
});

it("rejects context aliases, links and special files before queuing history", () => {
  init();
  for (const name of [
    "context",
    "context/WORKSPACE.md",
    "context/project.md",
    "context/OTHER.md",
    "context//PROJECT.md",
    "context/../AGENTS.md",
    "context/old/PROJECT.md",
    "AGENTS.md/child",
  ]) {
    run(1, "commit", "-m", "invalid", name);
  }
  const dir = path.join(knowledge, "context");
  fs.symlinkSync(cwd, dir);
  run(1, "status");
  fs.unlinkSync(dir);
  fs.mkdirSync(dir);
  const target = path.join(dir, "PROJECT.md");
  fs.symlinkSync(path.join(cwd, "missing"), target);
  run(1, "commit", "-m", "linked", "context/PROJECT.md");
  fs.unlinkSync(target);
  execFileSync("mkfifo", [target]);
  run(1, "status");
  fs.unlinkSync(target);
  expect(run(0, "status")).toBe("");
});

it("rechecks pending context bytes on retry", () => {
  init();
  const lock = path.join(knowledge, ".git/index.lock");
  const name = "context/MEMORY.md";
  const file = path.join(knowledge, name);
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, "approved");
  fs.writeFileSync(lock, "");
  run(1, "commit", "-m", "remember", name);
  fs.unlinkSync(lock);
  fs.writeFileSync(file, "intervening");
  expect(run(1, "retry")).toContain("Pending paths changed");
  fs.writeFileSync(file, "approved");
  run(0, "retry");
  expect(git(knowledge, "show", "HEAD:" + name)).toBe("approved");
});

it("tracks private pack manifests and markdown docs but not arbitrary pack files", () => {
  init();
  const pack = path.join(knowledge, "packs/demo-pack");
  fs.mkdirSync(path.join(pack, "docs"), { recursive: true });
  fs.mkdirSync(path.join(pack, "bin"), { recursive: true });
  fs.writeFileSync(
    path.join(pack, "pack.yaml"),
    "schema: 1\nid: demo-pack\nversion: 1.0.0\ndescription: demo\nworkflow: workflow.md\n",
  );
  fs.writeFileSync(path.join(pack, "workflow.md"), "# Demo\n");
  fs.writeFileSync(path.join(pack, "docs/guide.md"), "guide\n");
  fs.writeFileSync(path.join(pack, "notes.txt"), "ignore me");
  fs.writeFileSync(path.join(pack, "config.yaml"), "host: secret");
  fs.writeFileSync(path.join(pack, "bin/tool"), "binary");
  fs.writeFileSync(path.join(knowledge, "packs/random.bin"), "nope");

  const status = run(0, "status");
  expect(status).toContain("?? packs/demo-pack/docs/guide.md");
  expect(status).toContain("?? packs/demo-pack/pack.yaml");
  expect(status).toContain("?? packs/demo-pack/workflow.md");
  expect(status).not.toContain("notes.txt");
  expect(status).not.toContain("config.yaml");
  expect(status).not.toContain("bin/tool");
  expect(status).not.toContain("random.bin");

  const diff = run(0, "diff");
  expect(diff).toContain("b/packs/demo-pack/workflow.md");
  expect(diff).not.toContain("notes.txt");
  expect(diff).not.toContain("random.bin");

  run(1, "commit", "-m", "bad", "packs/random.bin");

  run(0, "commit", "-m", "add pack", "packs/demo-pack");
  expect(run(0, "status")).toBe("");
  expect(git(knowledge, "show", "HEAD:packs/demo-pack/pack.yaml")).toContain("id: demo-pack");
  expect(git(knowledge, "show", "HEAD:packs/demo-pack/workflow.md")).toBe("# Demo");
  expect(git(knowledge, "show", "HEAD:packs/demo-pack/docs/guide.md")).toBe("guide");
  expect(git(knowledge, "ls-files")).not.toContain("notes.txt");
  expect(git(knowledge, "ls-files")).not.toContain("bin/tool");
  expect(git(knowledge, "ls-files")).not.toContain("random.bin");

  fs.writeFileSync(path.join(pack, "workflow.md"), "# Demo v2\n");
  expect(run(0, "status")).toContain(" M packs/demo-pack/workflow.md");
});
