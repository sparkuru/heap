import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

const scripts = path.resolve("src/templates/trellis/scripts");
const isWin = process.platform === "win32";
const ADR = '{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}';
const ADR_UPDATED = JSON.stringify({
  schema: 1,
  name: "adr",
  paths: ["docs/adr/*.md", "docs/rfc/*.md"],
});
let home: string;
let cwd: string;
let knowledge: string;
let env: NodeJS.ProcessEnv;

function git(dir: string, ...args: string[]) {
  return execFileSync(
    "git",
    ["-c", "user.name=test", "-c", "user.email=test@example.org", ...args],
    { cwd: dir, env, encoding: "utf8" },
  ).trim();
}

function init() {
  git(cwd, "init");
  knowledge = execFileSync(
    "python3",
    [
      "-ISB",
      "-c",
      `
import sys
sys.path.insert(0, sys.argv[1])
from common.private_history import initialize, roots
from common.project_identity import checked_write, manage
with checked_write(manage("register")) as project:
    root, state = roots(project)
    (root / "workflow.md").write_text("workflow")
    (root / "context-types").mkdir(mode=0o700)
    (root / "context-types/adr.json").write_text(sys.argv[2])
    initialize(project)
    print(root)
`,
      scripts,
      ADR,
    ],
    { cwd, env, encoding: "utf8" },
  ).trim();
}

function run(status: number, ...args: string[]) {
  const result = spawnSync(
    "python3",
    ["-IS", path.join(scripts, "heap_history.py"), ...args],
    { cwd, env, encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(status);
  return result.stdout + result.stderr;
}

beforeEach(() => {
  home = fs.mkdtempSync(
    path.join(path.sep, "tmp", "heap-history-context-types-"),
  );
  cwd = path.join(home, "business");
  fs.mkdirSync(cwd);
  env = {
    HOME: home,
    USERPROFILE: home,
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: "1",
  };
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

it("tracks exact context-types descriptors without implicit initial commits", () => {
  init();
  expect(git(knowledge, "ls-tree", "-r", "--name-only", "HEAD")).not.toContain(
    "context-types",
  );
  expect(run(0, "status").trim()).toBe("?? context-types/adr.json");

  run(0, "commit", "-m", "Add ADR context", "context-types/adr.json");
  expect(git(knowledge, "show", "HEAD:context-types/adr.json")).toBe(ADR);
  expect(run(0, "status").trim()).toBe("");

  const descriptor = path.join(knowledge, "context-types/adr.json");
  fs.writeFileSync(descriptor, ADR_UPDATED);
  expect(run(0, "status")).toContain(" M context-types/adr.json");
  run(0, "commit", "-m", "Update ADR context", "context-types/adr.json");
  expect(git(knowledge, "show", "HEAD:context-types/adr.json")).toBe(
    ADR_UPDATED,
  );

  run(0, "restore", "HEAD~1", "context-types/adr.json", "--apply");
  expect(git(knowledge, "show", "HEAD:context-types/adr.json")).toBe(ADR);
  expect(fs.readFileSync(descriptor, "utf8")).toBe(ADR);
  expect(run(0, "status").trim()).toBe("");
});

it("rejects invalid descriptor names, paths, links and unmanaged files", () => {
  init();
  run(0, "commit", "-m", "Add ADR context", "context-types/adr.json");

  for (const name of [
    "context-types/project.json",
    "context-types/workspace.json",
    "context-types/agents.json",
    "context-types/memory.json",
    "context-types/PROJECT.json",
    "context-types/repository.json",
    "context-types/1adr.json",
    "context-types/-adr.json",
    "context-types/adr_type.json",
    "context-types/adr.md",
    "context-types/adr.JSON",
    "context-types/adr.json.txt",
    `context-types/${"a".repeat(49)}.json`,
    "context-types/nested/adr.json",
    "context-types/adr.json/child",
    "context-types//adr.json",
    "context-types/../adr.json",
  ]) {
    run(1, "commit", "-m", "invalid", name);
  }

  const dir = path.join(knowledge, "context-types");
  fs.mkdirSync(path.join(dir, "nested"), { mode: 0o700 });
  fs.writeFileSync(path.join(dir, "notes.txt"), "ignored");
  fs.writeFileSync(path.join(dir, "nested/other.json"), "{}");
  expect(run(0, "status").trim()).toBe("");
  run(1, "commit", "-m", "bad", "context-types/notes.txt");
  run(1, "commit", "-m", "bad", "context-types/nested/other.json");

  fs.mkdirSync(path.join(dir, ".git"), { mode: 0o700 });
  run(1, "status");
  fs.rmdirSync(path.join(dir, ".git"));

  if (!isWin) {
    const outside = path.join(home, "outside.json");
    fs.writeFileSync(outside, "{}", { mode: 0o600 });
    const link = path.join(dir, "linked.json");
    fs.symlinkSync(outside, link);
    run(1, "status");
    run(1, "commit", "-m", "linked", "context-types/linked.json");
    fs.unlinkSync(link);
  }

  expect(run(0, "status").trim()).toBe("");
});
