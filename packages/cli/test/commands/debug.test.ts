import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordOnExit, runDebug } from "../../src/cli/debug.js";

const cwd = process.cwd();
let home: string;
let dir: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-debug-"));
  dir = path.join(home, ".heap/debug");
  vi.stubEnv("HOME", home);
  vi.stubEnv("HEAP_DEBUG", "1");
  vi.stubEnv("HEAP_CONTEXT_ID", undefined);
  vi.stubEnv("TRELLIS_CONTEXT_ID", undefined);
  vi.stubEnv("DSH_SESSION_ID", undefined);
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", undefined);
  vi.stubEnv("CODEX_THREAD_ID", "sensitive");
});
afterEach(() => {
  process.chdir(cwd);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.rmSync(home, { recursive: true, force: true });
});

function exit(...args: string[]): void {
  const before = new Set(process.listeners("exit"));
  recordOnExit(args);
  for (const listener of process.listeners("exit")) {
    if (before.has(listener)) continue;
    process.removeListener("exit", listener);
    listener(7);
  }
}

function report(clear = false) {
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  runDebug({ clear });
  const output = String(log.mock.calls[0][0]);
  log.mockRestore();
  expect(output).not.toContain(home);
  expect(output).not.toContain("sensitive");
  return JSON.parse(output);
}

it("keeps recording opt-in and excludes debug itself", () => {
  exit("debug", "--clear");
  vi.stubEnv("HEAP_DEBUG", undefined);
  exit("task", "list");
  expect(report().events).toEqual([]);
  expect(fs.existsSync(dir)).toBe(false);
});

it("does not write debug events for personal commands, comparisons or their help", () => {
  const git = spawnSync(
    "git",
    ["-c", `core.hooksPath=${os.devNull}`, "init", "-q"],
    {
      cwd: home,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: os.devNull,
        GIT_CONFIG_NOSYSTEM: "1",
      },
      encoding: "utf8",
    },
  );
  expect(git.status, git.stderr).toBe(0);
  for (const args of [
    ["config", "--user", "get", "testing_policy", "--json"],
    ["config", "--user", "--help"],
    ["config", "explain", "testing_policy", "--compare-user", "--help"],
    ["help", "config", "--user"],
    ["help", "config", "explain", "task_mode", "--compare-user"],
    ["--help", "--user"],
    ["--user", "--help"],
    ["help", "--user"],
  ])
    exit(...args);
  expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);

  exit("init", "--user", "alice");
  exit("config", "get", "testing_policy");
  exit("config", "set", "session_commit_message", "--", "--user");
  exit("config", "--task", "--user", "list");
  expect(fs.readdirSync(dir)).toHaveLength(4);
  expect(report().events).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ command: "init" }),
      expect.objectContaining({ command: "config" }),
    ]),
  );
});

it("restricts command pairs, bounds storage and clears only its own records", () => {
  for (let i = 0; i < 40; i++) exit("task", "create", "sensitive");
  expect(fs.readdirSync(dir)).toHaveLength(32);
  for (const name of fs.readdirSync(dir)) {
    const raw = fs.readFileSync(path.join(dir, name), "utf8");
    expect(raw).not.toContain("sensitive");
    expect(JSON.parse(raw)).toMatchObject({
      command: "task",
      subcommand: "create",
      exitCode: 7,
    });
  }
  fs.writeFileSync(path.join(dir, "keep"), "sensitive");
  expect(report(true).cleared).toBe(true);
  expect(fs.readdirSync(dir)).toEqual(["keep"]);
  exit("sensitive", "list");
  exit("task", "sensitive");
  expect(report().events).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ command: "unknown", subcommand: null }),
      expect.objectContaining({ command: "task", subcommand: null }),
    ]),
  );
});

it("projects only verified fields and rejects forged actions, oversized files and links", () => {
  exit("task", "list");
  const file = path.join(dir, fs.readdirSync(dir)[0]);
  const event = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, JSON.stringify({ ...event, extra: "sensitive" }));
  expect(report().events).toEqual([event]);
  fs.writeFileSync(file, JSON.stringify({ ...event, subcommand: "doctor" }));
  expect(report().events).toEqual([]);
  fs.writeFileSync(file, JSON.stringify(event) + " ".repeat(600));
  expect(report().events).toEqual([]);
  fs.writeFileSync(file, JSON.stringify(event));
  const target = path.join(home, "target");
  fs.renameSync(file, target);
  fs.symlinkSync(target, file);
  expect(report().events).toEqual([]);
  expect(fs.readFileSync(target, "utf8")).toEqual(JSON.stringify(event));
});

it("refuses linked and overly permissive storage without changing command behavior", () => {
  fs.mkdirSync(path.dirname(dir), { mode: 0o700 });
  const other = fs.mkdtempSync(path.join(home, "other"));
  fs.symlinkSync(other, dir);
  exit("init");
  expect(fs.readdirSync(other)).toEqual([]);
  expect(report().storage).toBe("unavailable");
  fs.unlinkSync(dir);
  fs.chmodSync(path.dirname(dir), 0o755);
  exit("init");
  expect(fs.existsSync(dir)).toBe(false);
});

it.skipIf(!fs.existsSync("/usr/bin/python3"))(
  "reports shared session state without executing checkout code",
  () => {
    const repo = path.join(home, "sensitive");
    const heap = path.join(repo, ".heap");
    fs.mkdirSync(path.join(heap, ".runtime/sessions"), { recursive: true });
    fs.mkdirSync(path.join(heap, "tasks/sensitive"), { recursive: true });
    fs.writeFileSync(
      path.join(heap, ".runtime/sessions/codex_sensitive.json"),
      JSON.stringify({ current_task: ".heap/tasks/sensitive" }),
    );
    fs.writeFileSync(
      path.join(heap, "tasks/sensitive/task.json"),
      JSON.stringify({ status: "planning" }),
    );
    fs.writeFileSync(
      path.join(repo, "sitecustomize.py"),
      'open("executed","w")',
    );
    process.chdir(repo);
    expect(report()).toMatchObject({
      schema: 1,
      mode: "shared",
      location: "root",
      host: "codex",
      binding: "bound",
      integrations: { codex: "absent" },
    });
    vi.stubEnv("TRELLIS_CONTEXT_ID", "missing");
    expect(report().binding).toBe("unbound");
    vi.stubEnv("HEAP_CONTEXT_ID", "codex_sensitive");
    expect(report().binding).toBe("bound");
    vi.stubEnv("HEAP_CONTEXT_ID", "  ");
    expect(report().binding).toBe("unbound");
    expect(fs.existsSync("executed")).toBe(false);
    process.chdir(heap);
    expect(report().location).toBe("subdirectory");
  },
);
