/**
 * Integration tests for `task.py list` tree rendering (#402).
 *
 * The python script lives under
 * `src/templates/trellis/scripts/task.py` (+ `common/task_store.py` for
 * `set-meta`); this test stamps the real templates into a fresh git repo
 * and exercises the actual `python3 task.py list` / `list --json` /
 * `create --meta` / `set-meta` paths.
 */

import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TEMPLATE_SCRIPTS = path.resolve(
  __dirname,
  "../../src/templates/trellis/scripts",
);

function hasPython(): boolean {
  try {
    execFileSync("python3", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function setupRepo(tmp: string): void {
  fs.mkdirSync(tmp, { recursive: true });
  const scriptsDest = path.join(tmp, ".trellis", "scripts");
  fs.mkdirSync(scriptsDest, { recursive: true });
  fs.cpSync(TEMPLATE_SCRIPTS, scriptsDest, { recursive: true });
}

function makeTask(
  repo: string,
  name: string,
  overrides: Record<string, unknown> = {},
): void {
  const dir = path.join(repo, ".trellis", "tasks", name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "prd.md"), `${name} prd\n`);
  const taskJson: Record<string, unknown> = {
    id: name,
    name,
    title: name,
    status: "planning",
    priority: "P2",
    createdAt: "2026-07-22",
    assignee: "tester",
    creator: "tester",
    subtasks: [],
    children: [],
    parent: null,
    relatedFiles: [],
    meta: {},
    ...overrides,
  };
  fs.writeFileSync(
    path.join(dir, "task.json"),
    JSON.stringify(taskJson) + "\n",
  );
}

function runTask(repo: string, ...args: string[]) {
  return spawnSync("python3", [".trellis/scripts/task.py", ...args], {
    cwd: repo,
    encoding: "utf-8",
    env: { ...process.env, TRELLIS_DEVELOPER: "tester" },
  });
}

function textTaskNames(output: string): string[] {
  return [...output.matchAll(/^\s+- ([^/]+)\//gm)].map((match) => match[1]);
}

function jsonTaskNames(output: string): string[] {
  const data = JSON.parse(output) as { tasks: { dir: string }[] };
  return data.tasks.map((task) => path.posix.basename(task.dir));
}

describe.skipIf(!hasPython())("task.py list tree view (#402)", () => {
  let tmp: string;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-task-list-test-"));
    setupRepo(tmp);
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("indents children under their parent", () => {
    makeTask(tmp, "07-01-parent-task", {
      status: "in_progress",
      children: ["07-02-child-a", "07-03-child-b"],
    });
    makeTask(tmp, "07-02-child-a", {
      status: "planning",
      parent: "07-01-parent-task",
    });
    makeTask(tmp, "07-03-child-b", {
      status: "completed",
      parent: "07-01-parent-task",
    });

    const r = runTask(tmp, "list");
    expect(r.status).toBe(0);
    const lines = r.stdout.split("\n").map((l) => l.trimEnd());
    const parentIdx = lines.findIndex((l) => l.includes("07-01-parent-task/"));
    const childAIdx = lines.findIndex((l) => l.includes("07-02-child-a/"));
    const childBIdx = lines.findIndex((l) => l.includes("07-03-child-b/"));
    expect(parentIdx).toBeGreaterThanOrEqual(0);
    expect(childAIdx).toBeGreaterThan(parentIdx);
    expect(childBIdx).toBeGreaterThan(parentIdx);
    // Children are indented further than the parent.
    const parentIndent = lines[parentIdx].match(/^\s*/)?.[0].length ?? 0;
    const childIndent = lines[childAIdx].match(/^\s*/)?.[0].length ?? 0;
    expect(childIndent).toBeGreaterThan(parentIndent);
  });

  it("renders a flat task with no parent/children unchanged", () => {
    makeTask(tmp, "07-05-flat-task", { status: "planning" });

    const r = runTask(tmp, "list");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("07-05-flat-task/");
  });

  it("renders a dangling parent ref flat without erroring (orphan safety)", () => {
    makeTask(tmp, "07-06-orphan", {
      status: "planning",
      parent: "does-not-exist",
    });

    const r = runTask(tmp, "list");
    expect(r.status).toBe(0);
    expect(r.stderr).toBe("");
    expect(r.stdout).toContain("07-06-orphan/");
  });

  it("--json includes parent and children fields", () => {
    makeTask(tmp, "07-01-parent-task", {
      status: "in_progress",
      children: ["07-02-child-a"],
    });
    makeTask(tmp, "07-02-child-a", {
      status: "planning",
      parent: "07-01-parent-task",
    });

    const r = runTask(tmp, "list", "--json");
    expect(r.status).toBe(0);
    const data = JSON.parse(r.stdout) as {
      tasks: { dir: string; parent: string | null; children: string[] }[];
    };
    const parent = data.tasks.find((t) => t.dir.endsWith("07-01-parent-task"));
    const child = data.tasks.find((t) => t.dir.endsWith("07-02-child-a"));
    expect(parent?.children).toEqual(["07-02-child-a"]);
    expect(child?.parent).toBe("07-01-parent-task");
  });

  it("matches filtered descendants even when ancestors do not match", () => {
    makeTask(tmp, "parent-other", {
      assignee: "other",
      status: "planning",
      children: ["child-mine"],
    });
    makeTask(tmp, "child-mine", {
      parent: "parent-other",
      assignee: "tester",
      status: "in_progress",
      children: ["grandchild-other"],
    });
    makeTask(tmp, "grandchild-other", {
      parent: "child-mine",
      assignee: "other",
      status: "in_progress",
    });
    makeTask(tmp, "root-mine", {
      assignee: "tester",
      status: "planning",
      children: ["middle-other"],
    });
    makeTask(tmp, "middle-other", {
      parent: "root-mine",
      assignee: "other",
      status: "planning",
      children: ["grandchild-mine"],
    });
    makeTask(tmp, "grandchild-mine", {
      parent: "middle-other",
      assignee: "tester",
      status: "review",
    });
    makeTask(tmp, "orphan-mine", {
      parent: "missing-parent",
      assignee: "tester",
      status: "in_progress",
    });

    const cases = [
      { args: ["--mine"], expected: ["child-mine", "grandchild-mine", "orphan-mine", "root-mine"] },
      { args: ["--status", "in_progress"], expected: ["child-mine", "grandchild-other", "orphan-mine"] },
      { args: ["--mine", "--status", "in_progress"], expected: ["child-mine", "orphan-mine"] },
    ];
    for (const { args, expected } of cases) {
      const text = runTask(tmp, "list", ...args);
      const json = runTask(tmp, "list", ...args, "--json");
      expect(text.status, text.stderr).toBe(0);
      expect(json.status, json.stderr).toBe(0);
      const textNames = textTaskNames(text.stdout);
      expect([...textNames].sort()).toEqual([...expected].sort());
      expect([...textNames].sort()).toEqual(jsonTaskNames(json.stdout).sort());
      expect(new Set(textNames).size).toBe(textNames.length);
    }

    const lines = runTask(tmp, "list", "--mine").stdout.split("\n");
    const rootLine = lines.find((line) => line.includes("root-mine/")) ?? "";
    const descendantLine = lines.find((line) => line.includes("grandchild-mine/")) ?? "";
    expect(rootLine.match(/^\s*/)?.[0].length).toBe(2);
    expect(descendantLine.match(/^\s*/)?.[0].length).toBe(4);
  });

  it("lists every task once for duplicate, one-sided, and cyclic links", () => {
    makeTask(tmp, "duplicate-parent", { children: ["duplicate-child", "duplicate-child"] });
    makeTask(tmp, "duplicate-child", { parent: "duplicate-parent" });
    makeTask(tmp, "one-sided-parent");
    makeTask(tmp, "one-sided-child", { parent: "one-sided-parent" });
    makeTask(tmp, "cycle-a", { parent: "cycle-b", children: ["cycle-b"] });
    makeTask(tmp, "cycle-b", { parent: "cycle-a", children: ["cycle-a"] });
    makeTask(tmp, "orphan", { parent: "missing-parent" });

    for (const args of [[], ["--mine"], ["--status", "planning"]]) {
      const text = runTask(tmp, "list", ...args);
      const json = runTask(tmp, "list", ...args, "--json");
      expect(text.status, text.stderr).toBe(0);
      expect(json.status, json.stderr).toBe(0);
      const names = textTaskNames(text.stdout);
      expect([...names].sort()).toEqual(jsonTaskNames(json.stdout).sort());
      expect(names).toHaveLength(7);
      expect(new Set(names).size).toBe(7);
    }
  });

  it("traverses a filtered tree deeper than Python's recursion limit", () => {
    const depth = 1050;
    const nameAt = (index: number) => `deep-${String(index).padStart(4, "0")}`;
    for (let index = 0; index < depth; index += 1) {
      makeTask(tmp, nameAt(index), {
        assignee: index === depth - 1 ? "tester" : "other",
        parent: index === 0 ? null : nameAt(index - 1),
        children: index === depth - 1 ? [] : [nameAt(index + 1)],
      });
    }
    const text = runTask(tmp, "list", "--mine");
    const json = runTask(tmp, "list", "--mine", "--json");
    expect(text.status, text.stderr).toBe(0);
    expect(json.status, json.stderr).toBe(0);
    expect(textTaskNames(text.stdout)).toEqual([nameAt(depth - 1)]);
    expect(textTaskNames(text.stdout)).toEqual(jsonTaskNames(json.stdout));
  });
});
