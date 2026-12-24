import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const templates = path.resolve(__dirname, "../../src/templates/trellis");
let root: string;
let config: string;
let task: string;
let state: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-testing-"));
  config = path.join(root, ".heap/config.yaml");
  task = path.join(root, ".heap/tasks/demo");
  state = path.join(task, "testing.json");
  fs.mkdirSync(task, { recursive: true });
  fs.writeFileSync(path.join(task, "task.json"), '{"id":"demo"}');
  fs.writeFileSync(path.join(task, "prd.md"), "Verify test policy.");
  fs.cpSync(path.join(templates, "scripts"), path.join(root, ".heap/scripts"), {
    recursive: true,
    filter: (src) => path.basename(src) !== "__pycache__",
  });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function run(args: string[] = [], session = "other", ok = true) {
  const result = spawnSync(
    "python3",
    [".heap/scripts/task.py", "testing", ...args],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        TRELLIS_CONTEXT_ID: session,
        PRIVATE_VALUE: "never-save-this",
        PYTHONUTF8: "1",
      },
    },
  );
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(ok ? 0 : 1);
  return result.stdout;
}

it("reads project defaults without binding or borrowing a session", () => {
  expect(run()).toContain("normal (source: default)");
  fs.copyFileSync(path.join(templates, "config.yaml"), config);
  expect(run()).toContain("normal (source: project)");
  fs.writeFileSync(config, "testing_policy: focused\n");
  const sessions = path.join(root, ".heap/.runtime/sessions");
  fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(
    path.join(sessions, "mine.json"),
    JSON.stringify({ current_task: ".heap/tasks/demo" }),
  );
  expect(run(["--set", "skip"], "mine")).toContain("unverified");
  expect(run(["--task", "demo"])).toContain("skip (source: task)");
  expect(run()).toContain("focused (source: project)");
  run(["--set", "inherit"], "other", false);
  expect(fs.readdirSync(sessions)).toEqual(["mine.json"]);
});

it("keeps honest evidence across policy changes and task moves", () => {
  fs.writeFileSync(config, "testing_policy: focused");
  const target = ["--task", "demo"];
  const record = (result: string, reason: string) =>
    run([...target, "--record", result, "--reason", reason]);
  record("passed", "pytest api - changed endpoint");
  record("failed", "pytest api - timeout");
  run([...target, "--set", "skip"]);
  record("skipped", "文档修改，按要求跳过");
  const shown = run(target);
  expect(shown).toContain('"result": "skipped"');
  expect(shown).toContain("pytest api - timeout");
  expect(shown).not.toContain("changed endpoint");
  const reset = run([...target, "--set", "inherit"]);
  expect(reset).toContain("focused (source: project)");
  expect(reset).toContain("skipped");
  expect(reset).not.toContain("passed");
  const archive = path.join(root, ".heap/tasks/archive/2026-12");
  fs.mkdirSync(archive, { recursive: true });
  fs.renameSync(task, path.join(archive, "demo"));
  const raw = fs.readFileSync(path.join(archive, "demo/testing.json"), "utf8");
  expect(raw).not.toContain("never-save-this");
  expect(raw).not.toContain(root);
  expect(JSON.parse(raw)).toMatchObject({
    history: [
      { result: "passed", task: "demo", revision: "unknown" },
      { result: "failed", reason: "pytest api - timeout" },
      { result: "skipped", policy: "skip", reason: "文档修改，按要求跳过" },
    ],
  });
});

it("rejects unsafe paths, broken state, concurrent writers and invalid policies", () => {
  const set = ["--task", "demo", "--set", "skip"];
  for (const name of ["../demo", "..\\demo", task, "missing"]) {
    run(["--task", name, "--set", "skip"], "other", false);
  }
  fs.writeFileSync(config, "testing_policy: false");
  run(set, "other", false);
  fs.writeFileSync(config, "testing_policy: normal");
  run(
    ["--task", "demo", "--record", "skipped", "--reason", " "],
    "other",
    false,
  );
  expect(fs.existsSync(state)).toBe(false);
  const lock = path.join(task, ".testing.lock");
  fs.mkdirSync(lock);
  run(set, "other", false);
  fs.rmdirSync(lock);
  fs.symlinkSync(config, state);
  run(set, "other", false);
  run(["--task", "demo"], "other", false);
  expect(fs.lstatSync(state).isSymbolicLink()).toBe(true);
  fs.unlinkSync(state);
  for (const data of [
    "{",
    '{"override":"off","history":[]}',
    '{"history":[{}]}',
  ]) {
    fs.writeFileSync(state, data);
    run(set, "other", false);
    run(["--task", "demo"], "other", false);
    expect(fs.readFileSync(state, "utf8")).toBe(data);
  }
});

it("shows only the latest failure alongside a later pass without inferring resolution", () => {
  const target = ["--task", "demo"];
  const record = (result: string, reason: string) =>
    run([...target, "--record", result, "--reason", reason]);
  record("failed", "older failure");
  record("failed", "pytest api - timeout");
  expect(run(target)).not.toContain("Most recent failure");
  const { history } = JSON.parse(fs.readFileSync(state, "utf8")) as {
    history: { time: string }[];
  };
  record("passed", "pytest ui - smoke");
  const shown = run(target);
  expect(shown).toContain('"result": "passed"');
  expect(shown).toContain("pytest ui - smoke");
  expect(shown).toContain(
    `Most recent failure (${history[1].time}): pytest api - timeout`,
  );
  expect(shown).toContain("Check whether later evidence covers");
  expect(shown).not.toContain("older failure");
});

it("refuses corrupt earlier evidence and linked task paths on read", () => {
  const target = ["--task", "demo"];
  run([...target, "--record", "failed", "--reason", "api"]);
  run([...target, "--record", "skipped", "--reason", "docs"]);
  const raw = fs.readFileSync(state, "utf8");
  for (const bad of [
    raw.replace('"failed"', '"unknown"'),
    raw.replace('"default"', "false"),
    raw.replace('"api"', '"api\nforged"'),
    raw.replace(/"time": "[^"]+"/, '"time": "invalid"'),
  ]) {
    fs.writeFileSync(state, bad);
    run(target, "other", false);
    expect(fs.readFileSync(state, "utf8")).toBe(bad);
  }
  fs.writeFileSync(state, raw);
  fs.symlinkSync(task, path.join(task, "../alias"), "dir");
  run(["--task", "alias"], "other", false);
  fs.linkSync(state, path.join(root, "linked"));
  run(target, "other", false);
});
