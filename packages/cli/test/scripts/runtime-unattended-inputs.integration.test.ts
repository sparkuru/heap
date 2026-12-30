import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const scripts = fileURLToPath(
  new URL("../../src/templates/trellis/scripts", import.meta.url),
);
const python = process.platform === "win32" ? "python" : "python3";
const program = [
  "import sys",
  "from pathlib import Path",
  "sys.path.insert(0, sys.argv[1])",
  "from common.unattended_inputs import revision, snapshot",
  "root = Path(sys.argv[2])",
  "try:",
  "    if len(sys.argv) > 5 and sys.argv[5] == 'without-baseline':",
  "        print(snapshot(root, Path(sys.argv[3]), Path(sys.argv[4])))",
  "    else:",
  "        print(snapshot(root, Path(sys.argv[3]), Path(sys.argv[4]), baseline=revision(root)))",
  "except ValueError as error:",
  "    print('ValueError: ' + str(error), file=sys.stderr)",
  "    sys.exit(2)",
].join("\n");
let root: string;
const heap = () => path.join(root, ".heap");
const folder = () => path.join(heap(), "tasks", "a");
function environment(): NodeJS.ProcessEnv {
  return {
    HOME: root,
    USERPROFILE: root,
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    GIT_CONFIG_NOSYSTEM: "1",
    PYTHONUTF8: "1",
  };
}
function git(...args: string[]) {
  return execFileSync(
    "git",
    [
      "-c",
      `core.hooksPath=${os.devNull}`,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      ...args,
    ],
    { cwd: root, env: environment(), encoding: "utf8" },
  );
}
function task(...args: string[]) {
  const result = spawnSync(
    python,
    ["-B", path.join(scripts, "task.py"), ...args],
    {
      cwd: root,
      env: environment(),
      encoding: "utf8",
    },
  );
  expect(result.status, result.stderr + result.stdout).toBe(0);
  return result.stdout.trim();
}
function result(target = folder(), withoutBaseline = false) {
  return spawnSync(
    python,
    ["-ISB", "-c", program, scripts, root, heap(), target, ...(withoutBaseline ? ["without-baseline"] : [])],
    {
      cwd: root,
      env: environment(),
      encoding: "utf8",
    },
  );
}
function snapshot(target = folder()) {
  const value = result(target);
  expect(value.status, value.stderr + value.stdout).toBe(0);
  expect(value.stderr).toBe("");
  return value.stdout.trim();
}
function gitProject() {
  git("init", "-q");
  task("start", "a");
  git("add", ".");
  git("commit", "-qm", "baseline");
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-verification-inputs-"));
  fs.mkdirSync(folder(), { recursive: true });
  fs.mkdirSync(path.join(heap(), "spec", "cli"), { recursive: true });
  fs.writeFileSync(
    path.join(folder(), "task.json"),
    JSON.stringify({ id: "a", status: "planning" }),
  );
  fs.writeFileSync(
    path.join(folder(), "prd.md"),
    "# Requirements\n\nShip the feature.\n",
  );
  fs.writeFileSync(
    path.join(folder(), "design.md"),
    "# Design\n\nInitial design.\n",
  );
  fs.writeFileSync(path.join(heap(), "workflow.md"), "# Workflow\n");
  fs.writeFileSync(
    path.join(heap(), "spec", "cli", "index.md"),
    "# Project rules\n",
  );
  fs.writeFileSync(path.join(root, "AGENTS.md"), "# Agent rules\n");
  fs.writeFileSync(path.join(root, ".gitignore"), "ignored.txt\n");
  fs.writeFileSync(path.join(root, "ignored.txt"), "ignored\n");
  fs.writeFileSync(path.join(root, "business.txt"), "base\n");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it("keeps the same input signature across staging, commit and a real archive", () => {
  gitProject();
  fs.writeFileSync(path.join(root, "business.txt"), "edit\n");
  const verified = snapshot();
  expect(verified).toMatch(/^git:[0-9a-f]{64}$/);
  git("add", "business.txt");
  expect(snapshot()).toBe(verified);
  git("commit", "-qm", "verified change");
  expect(snapshot()).toBe(verified);

  const archived = path.resolve(root, task("archive", "a", "--no-commit"));
  expect(
    JSON.parse(fs.readFileSync(path.join(archived, "task.json"), "utf8")),
  ).toMatchObject({ id: "a", status: "completed" });
  expect(snapshot(archived)).toBe(verified);
  git("add", "-A", "--", ".heap/tasks");
  expect(snapshot(archived)).toBe(verified);
});

it("detects same-size worktree edits, different index content and visible path changes", () => {
  gitProject();
  const baseline = snapshot();
  const business = path.join(root, "business.txt");
  fs.writeFileSync(business, "edit\n");
  const edited = snapshot();
  expect(edited).not.toBe(baseline);
  git("add", "business.txt");
  expect(snapshot()).toBe(edited);

  fs.writeFileSync(business, "test\n");
  const split = snapshot();
  expect(split).not.toBe(edited);
  git("add", "business.txt");
  const matchingIndex = snapshot();
  expect(matchingIndex).not.toBe(split);
  expect(fs.readFileSync(business, "utf8")).toBe("test\n");
  git("commit", "-qm", "matching index baseline");
  expect(snapshot()).toBe(matchingIndex);

  const newFile = path.join(root, "new.txt");
  fs.writeFileSync(newFile, "new\n");
  expect(snapshot()).not.toBe(matchingIndex);
  fs.unlinkSync(newFile);
  expect(snapshot()).toBe(matchingIndex);
  fs.renameSync(business, path.join(root, "renamed.txt"));
  const renamed = snapshot();
  expect(renamed).not.toBe(matchingIndex);
  git("add", "-A", "--", "business.txt", "renamed.txt");
  expect(snapshot()).toBe(renamed);
});

it.skipIf(process.platform === "win32")(
  "detects executable-bit changes",
  () => {
    gitProject();
    const before = snapshot();
    const business = path.join(root, "business.txt");
    fs.chmodSync(business, fs.statSync(business).mode | 0o111);
    expect(snapshot()).not.toBe(before);
  },
);

it("includes rules and requirements while excluding expected verification metadata", () => {
  const record = path.join(folder(), "task.json");
  const initial = JSON.parse(fs.readFileSync(record, "utf8")) as Record<
    string,
    unknown
  >;
  initial.title = "Original title";
  initial.description = "Original description";
  fs.writeFileSync(record, JSON.stringify(initial));
  gitProject();
  const baseline = snapshot();
  fs.writeFileSync(path.join(folder(), "MODE.md"), "draft outcome\n");
  fs.writeFileSync(
    path.join(folder(), "testing.json"),
    JSON.stringify({ history: [] }),
  );
  const data = JSON.parse(fs.readFileSync(record, "utf8")) as Record<
    string,
    unknown
  >;
  data.status = "completed";
  data.completedAt = "2026-12-30";
  fs.writeFileSync(record, JSON.stringify(data));
  fs.writeFileSync(path.join(root, "ignored.txt"), "changed ignored content\n");
  expect(snapshot()).toBe(baseline);

  for (const [field, value] of [
    ["title", "Changed title"],
    ["description", "Changed description"],
  ]) {
    const original = data[field];
    data[field] = value;
    fs.writeFileSync(record, JSON.stringify(data));
    expect(snapshot()).not.toBe(baseline);
    data[field] = original;
    fs.writeFileSync(record, JSON.stringify(data));
    expect(snapshot()).toBe(baseline);
  }

  for (const target of [
    path.join(root, "AGENTS.md"),
    path.join(heap(), "workflow.md"),
    path.join(heap(), "spec", "cli", "index.md"),
    path.join(folder(), "prd.md"),
    path.join(folder(), "design.md"),
  ]) {
    const original = fs.readFileSync(target, "utf8");
    fs.writeFileSync(target, original + "Changed requirement.\n");
    expect(snapshot()).not.toBe(baseline);
    fs.writeFileSync(target, original);
    expect(snapshot()).toBe(baseline);
  }
});

it("labels non-Git evidence manual and still covers task requirements", () => {
  const before = snapshot();
  expect(before).toMatch(/^manual:[0-9a-f]{64}$/);
  fs.appendFileSync(path.join(folder(), "prd.md"), "Changed requirement.\n");
  expect(snapshot()).not.toBe(before);
});

it.skipIf(process.platform === "win32")(
  "does not execute a project filter or fsmonitor",
  () => {
    gitProject();
    const business = path.join(root, "business.txt");
    fs.writeFileSync(business, "edit\n");
    git("add", "business.txt");
    fs.writeFileSync(business, "test\n");
    fs.writeFileSync(
      path.join(root, ".gitattributes"),
      "business.txt filter=fixture\n",
    );
    const marker = path.join(root, "executed-marker");
    const programPath = path.join(root, "project-hook.sh");
    fs.writeFileSync(
      programPath,
      `#!/bin/sh\n: > '${marker}'\nprintf 'unexpected\\n'\n`,
      { mode: 0o755 },
    );
    git("config", "filter.fixture.clean", `"${programPath}"`);
    git("config", "core.fsmonitor", programPath);

    const checked = result();
    if (checked.status === 0)
      expect(checked.stdout.trim()).toMatch(/^git:[0-9a-f]{64}$/);
    else {
      expect(checked.status, checked.stderr).toBe(2);
      expect(checked.stderr).toMatch(/filter|conversion/i);
    }
    expect(fs.existsSync(marker)).toBe(false);
  },
);

it("fails closed for a missing baseline, missing task and damaged Git boundary", () => {
  gitProject();
  const noBaseline = result(folder(), true);
  expect(noBaseline.status, noBaseline.stdout + noBaseline.stderr).toBe(2);
  expect(noBaseline.stdout).toBe("");
  expect(noBaseline.stderr).toMatch(/^ValueError:.*baseline/i);
  const missing = result(path.join(heap(), "tasks", "missing"));
  expect(missing.status, missing.stdout + missing.stderr).toBe(2);
  expect(missing.stderr).toMatch(/^ValueError:/);
  fs.writeFileSync(path.join(root, ".git", "HEAD"), "invalid git head\n");
  const damaged = result();
  expect(damaged.status, damaged.stdout + damaged.stderr).toBe(2);
  expect(damaged.stderr).toMatch(/^ValueError:/);
  expect(damaged.stdout).not.toMatch(/^manual:/);
});
