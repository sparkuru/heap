import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

const scripts = path.resolve("src/templates/trellis/scripts");
const isWin = process.platform === "win32";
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
    { cwd, env, encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(status);
  return result.stdout + result.stderr;
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(path.sep, "tmp", "heap-history-agents-"));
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

it("tracks only exact agents/<id>.md role files in Private history", () => {
  init();
  const dir = path.join(knowledge, "agents");
  fs.mkdirSync(dir, { mode: 0o700 });
  const role = path.join(dir, "reviewer.md");
  fs.writeFileSync(role, "---\nname: reviewer\n---\nReview.\n", {
    mode: 0o600,
  });
  expect(run(0, "status")).toContain("?? agents/reviewer.md");
  run(0, "commit", "-m", "Apply channel role", "agents/reviewer.md");
  expect(git(knowledge, "show", "HEAD:agents/reviewer.md")).toContain(
    "name: reviewer",
  );
  expect(run(0, "status").trim()).toBe("");

  for (const bad of [
    "agents/nested/reviewer.md",
    "agents/reviewer.txt",
    "agents/../workflow.md",
  ]) {
    fs.mkdirSync(path.dirname(path.join(knowledge, bad)), { recursive: true });
    if (!fs.existsSync(path.join(knowledge, bad))) {
      fs.writeFileSync(path.join(knowledge, bad), "bad", { mode: 0o600 });
    }
    run(1, "commit", "-m", "bad", bad);
  }
  if (!isWin) {
    const outside = path.join(home, "outside.md");
    fs.writeFileSync(outside, "outside", { mode: 0o600 });
    fs.symlinkSync(outside, path.join(dir, "linked.md"));
    run(1, "commit", "-m", "linked", "agents/linked.md");
  }

  run(0, "restore", "HEAD~1", "agents/reviewer.md", "--apply");
  expect(fs.existsSync(role)).toBe(false);
  expect(git(knowledge, "rev-list", "--count", "HEAD")).toBe("3");
});
