import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const scripts = path.resolve("src/templates/trellis/scripts");
let home: string;
let root: string;
let local: string;
let env: NodeJS.ProcessEnv;

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, { cwd, env, encoding: "utf8" });
}

function run(action = "", fault = "") {
  const code = `import sys
sys.path.insert(0, sys.argv[1])
import heap_private_convert as entry
${fault}
sys.exit(entry.main(sys.argv[2:]))`;
  return spawnSync(
    "python3",
    ["-ISB", "-c", code, scripts, ...(action ? [action] : [])],
    { cwd: root, env, encoding: "utf8" },
  );
}

function success(action = "") {
  const result = run(action);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as Record<string, string>;
}

function unattended(...args: string[]) {
  const result = spawnSync(
    "python3",
    ["-IS", path.join(scripts, "heap.py"), "--distribution", "unattended", ...args],
    { cwd: root, env, encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(0);
}

beforeEach(() => {
  home = fs.mkdtempSync("/tmp/heap-convert-");
  env = { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1" };
  root = path.join(home, "repo");
  local = path.join(root, ".heap");
  fs.mkdirSync(path.join(local, "tasks", "one"), { recursive: true });
  git(root, "init", "-q");
  fs.writeFileSync(path.join(root, ".git/info/exclude"), "/.heap/\n/custom\n");
  fs.writeFileSync(path.join(root, "AGENTS.md"), "user");
  git(root, "add", "AGENTS.md");
  fs.appendFileSync(path.join(root, "AGENTS.md"), " edit");
  fs.writeFileSync(path.join(local, ".private"), '["AGENTS.md"]');
  fs.writeFileSync(path.join(local, "workflow.md"), "workflow");
  fs.writeFileSync(path.join(local, ".current-task"), "one");
  fs.writeFileSync(path.join(local, ".developer"), "name=dev\n");
  fs.writeFileSync(path.join(local, "tasks/one/prd.md"), "版本");
  fs.writeFileSync(path.join(root, "json.py"), "raise SystemExit(78)");
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

it("preserves legacy claims until their effects are reconciled and the batch closed", () => {
  fs.writeFileSync(path.join(local, "tasks/one/task.json"), '{"id":"one","status":"planning"}');
  const start = [
    "init", "--task", "one", "--source", "approval", "--scope", "test",
    "--allow", "plan",
  ];
  unattended(...start);
  unattended("begin", "one", "plan");
  unattended("revoke", "--reason", "stop");
  const folder = path.join(local, ".runtime/unattended");
  const before = fs.readdirSync(folder).map((name) => fs.readFileSync(path.join(folder, name), "utf8"));
  const blocked = run();
  expect(blocked.status).toBe(1);
  expect(blocked.stderr).toContain("unreconciled claims");
  expect(blocked.stderr).toContain("--evidence");
  expect(fs.existsSync(path.join(root, ".git/heap-convert"))).toBe(false);
  expect(fs.readdirSync(folder).map((name) => fs.readFileSync(path.join(folder, name), "utf8"))).toEqual(before);
  unattended(...start, "--evidence", "effects checked");
  unattended("revoke", "--reason", "closed");
  const closed = fs.readdirSync(folder).map((name) => fs.readFileSync(path.join(folder, name), "utf8"));
  const { backup } = success();
  expect(fs.readdirSync(path.join(backup, ".runtime/unattended"))
    .map((name) => fs.readFileSync(path.join(backup, ".runtime/unattended", name), "utf8"))).toEqual(closed);
  expect(success("rollback").status).toBe("legacy-private");
});

it("refuses damaged legacy checkpoints without moving the source", () => {
  fs.writeFileSync(path.join(local, "tasks/one/task.json"), '{"id":"one","status":"planning"}');
  unattended("init", "--task", "one", "--source", "approval", "--scope", "test", "--allow", "plan");
  unattended("revoke", "--reason", "closed");
  const checkpoint = path.join(local, ".runtime/unattended/000000000001.json");
  const original = fs.readFileSync(checkpoint, "utf8");
  fs.writeFileSync(checkpoint, "damaged");
  const blocked = run();
  expect(blocked.status).toBe(1);
  expect(blocked.stderr).toContain("Cannot verify");
  expect(fs.readFileSync(checkpoint, "utf8")).toBe("damaged");
  fs.writeFileSync(checkpoint, original);
  expect(success().status).toBe("private");
});

it("blocks legacy resume over an unfinished batch while allowing rollback", () => {
  fs.writeFileSync(path.join(local, "tasks/one/task.json"), '{"id":"one","status":"planning"}');
  unattended("init", "--task", "one", "--source", "approval", "--scope", "test", "--allow", "plan");
  unattended("begin", "one", "plan");
  const checkpoint = path.join(local, ".runtime/unattended/000000000002.json");
  const before = fs.readFileSync(checkpoint, "utf8");
  // Simulate an older converter interrupted before registration.
  const fault = `import os, common.private_convert as c
c.guard_local_unattended = lambda source: None
c.manage = lambda *args, **kwargs: os._exit(72)`;
  expect(run("", fault).status).toBe(72);
  const blocked = run("resume");
  expect(blocked.status).toBe(1);
  expect(blocked.stderr).toContain("unreconciled claims");
  expect(success("rollback").status).toBe("legacy-private");
  expect(fs.readFileSync(checkpoint, "utf8")).toBe(before);
});

it("isolates knowledge, retains the original and refuses rollback over edits", () => {
  fs.mkdirSync(path.join(local, "context"));
  fs.writeFileSync(path.join(local, "context/PROJECT.md"), "old project");
  fs.writeFileSync(path.join(local, "AGENTS.md"), "old instructions");
  const before = git(root, "ls-files", "-s");
  const { backup, project_id } = success();
  const knowledge = path.join(home, ".heap/projects", project_id, "knowledge");
  expect(fs.existsSync(local)).toBe(false);
  expect(git(knowledge, "ls-tree", "-r", "--name-only", "HEAD")).toBe(
    "tasks/one/prd.md\nworkflow.md\n",
  );
  expect(git(knowledge, "show", "HEAD:tasks/one/prd.md")).toBe("版本");
  expect(fs.readFileSync(path.join(backup, ".current-task"), "utf8")).toBe(
    "one",
  );
  expect(fs.existsSync(path.join(backup, "../.current-task"))).toBe(false);
  expect(fs.readFileSync(path.join(backup, "../.developer"), "utf8")).toBe(
    "name=dev\n",
  );
  expect(success("resume").project_id).toBe(project_id);
  expect(git(knowledge, "rev-list", "--count", "HEAD")).toBe("1\n");
  const file = path.join(knowledge, "workflow.md");
  fs.writeFileSync(file, "changed");
  expect(run("rollback").status).toBe(1);
  expect(fs.readFileSync(file, "utf8")).toBe("changed");
  fs.writeFileSync(file, "workflow");
  expect(success("--rollback").status).toBe("legacy-private");
  expect(fs.readFileSync(path.join(local, "tasks/one/prd.md"), "utf8")).toBe(
    "版本",
  );
  expect(fs.readFileSync(path.join(local, "AGENTS.md"), "utf8")).toBe(
    "old instructions",
  );
  expect(fs.readFileSync(path.join(local, "context/PROJECT.md"), "utf8")).toBe(
    "old project",
  );
  expect(fs.existsSync(backup)).toBe(true);
  expect(git(root, "ls-files", "-s")).toBe(before);
  expect(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe(
    "user edit",
  );
  expect(fs.readFileSync(path.join(root, ".git/info/exclude"), "utf8")).toBe(
    "/.heap/\n/custom\n",
  );
});

it("retries a pending initial commit after process death", () => {
  const fault =
    "import os, common.private_history as h\nh.publish = lambda *args: os._exit(71)";
  expect(run("", fault).status).toBe(71);
  expect(success("--resume").revision).toMatch(/^[a-f0-9]{40}$/);
});

it("restores a checkout interrupted before registration", () => {
  const fault =
    "import os, common.private_convert as c\nc.manage = lambda *a, **kw: os._exit(72)";
  expect(run("", fault).status).toBe(72);
  expect(success("rollback").status).toBe("legacy-private");
  expect(fs.existsSync(path.join(local, ".private"))).toBe(true);
});

it("refuses links, tracked content and malformed private markers before moving", () => {
  const link = path.join(local, "tasks/link");
  fs.symlinkSync(root, link);
  expect(run().status).toBe(1);
  fs.unlinkSync(link);
  fs.writeFileSync(path.join(local, ".private"), "{}");
  expect(run().status).toBe(1);
  fs.writeFileSync(path.join(local, ".private"), "[]");
  git(root, "add", "-f", ".heap/workflow.md");
  expect(run().status).toBe(1);
  expect(fs.existsSync(path.join(local, "workflow.md"))).toBe(true);
  expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
});
