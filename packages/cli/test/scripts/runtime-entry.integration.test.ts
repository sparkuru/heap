import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const installed = path.resolve(
  __dirname,
  "../../src/templates/trellis/scripts",
);
let root: string;
let cwd: string;
let scripts: string;
let env: NodeJS.ProcessEnv;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap 空格 $&'()-"));
  cwd = path.join(root, "nested", "目录");
  fs.mkdirSync(cwd, { recursive: true });
  scripts = path.join(root, ".heap/scripts");
  fs.cpSync(installed, scripts, {
    recursive: true,
    filter: (p) => path.basename(p) !== "__pycache__",
  });
  const files: Record<string, string> = {};
  for (const name of fs.readdirSync(scripts, {
    recursive: true,
    encoding: "utf8",
  })) {
    if (name.endsWith(".py"))
      files[name.split(path.sep).join("/")] = createHash("sha256")
        .update(fs.readFileSync(path.join(scripts, name)))
        .digest("hex");
  }
  fs.writeFileSync(
    path.join(scripts, "runtime.json"),
    JSON.stringify({ schema: 1, version: "0.6.17", files }),
  );
  fs.writeFileSync(path.join(root, ".heap/.version"), "0.6.17");
  env = {
    HOME: root,
    PATH: process.env.PATH,
    PYTHONPATH: scripts,
    TRELLIS_CONTEXT_ID: "offline",
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_SYSTEM: os.devNull,
    GIT_AUTHOR_NAME: "tester",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "tester",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
  };
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function run(...args: string[]) {
  const source = args[0] === "--distribution" ? installed : scripts;
  return spawnSync("python3", ["-IS", path.join(source, "heap.py"), ...args], {
    cwd,
    env,
    encoding: "utf8",
    timeout: 10000,
  });
}

it("dispatches from a nested path with no global Heap lookup", () => {
  fs.writeFileSync(path.join(root, "heap"), "#!/bin/sh\ntouch probed\n", {
    mode: 0o755,
  });
  env.PATH = [root, env.PATH].join(path.delimiter);
  expect(run("--version").stdout.trim()).toBe("0.6.17");
  expect(run("--help").stdout).toContain("workflow");
  for (const group of [
    "task",
    "context",
    "journal",
    "session",
    "developer",
    "workflow",
    "todo",
    "handoff",
    "continue",
    "fork",
    "blueprint",
    "unattended",
    "config",
  ]) {
    const help = run(group, "--help");
    expect(help.status, group + help.stderr).toBe(0);
    expect(help.stdout).toBeTruthy();
  }
  expect(run("developer", "Alice").status).toBe(0);
  fs.writeFileSync(path.join(root, ".heap/workflow.md"), "本地\n");
  expect(run("workflow").stdout).toBe("本地\n");
  const session = run("session", "--title", "Offline", "--no-commit");
  expect(session.status, session.stderr).toBe(0);
  expect(run("context").status).toBe(0);
  expect(JSON.parse(run("context", "--json").stdout)).toBeTruthy();
  expect(fs.existsSync(path.join(root, "probed"))).toBe(false);
  expect(run("task", "unknown").status).toBe(2);
  expect(run("unknown").status).toBe(2);
});

it("preserves damaged files and diagnoses missing or incompatible receipts", () => {
  const file = path.join(scripts, "task.py");
  fs.writeFileSync(file, "raise Exception('executed')");
  const modified = run("task", "list");
  expect(modified.status).toBe(1);
  expect(modified.stdout).toBe("");
  expect(modified.stderr).toContain("task.py");
  expect(fs.readFileSync(file, "utf8")).toContain("executed");
  fs.unlinkSync(file);
  expect(run("task", "list").stderr).toContain("task.py");
  fs.writeFileSync(path.join(root, ".heap/.version"), "9.9.9");
  expect(run("task", "list").stderr).toContain("version mismatch");
  fs.unlinkSync(path.join(scripts, "runtime.json"));
  expect(run("context").stderr).toContain("runtime.json");
});

it("keeps lifecycle hooks exclusive to explicit project execution", () => {
  fs.writeFileSync(
    path.join(root, ".heap/config.yaml"),
    'hooks:\n  after_create:\n    - "python3 probe.py"\n',
  );
  fs.writeFileSync(path.join(root, "probe.py"), 'open("hook", "w").close()');
  env.TRELLIS_DEVELOPER = "tester";
  const create = (name: string) => [
    "task",
    "create",
    name,
    "--slug",
    name,
    "--description",
    "example",
  ];
  const global = run("--distribution", ...create("first"));
  expect(global.status, global.stderr).toBe(0);
  expect(fs.existsSync(path.join(root, "hook"))).toBe(false);
  const local = run(...create("second"));
  expect(local.status, local.stderr).toBe(0);
  expect(fs.existsSync(path.join(root, "hook"))).toBe(true);
});

it("uses installed Python and suppresses Git hooks even for a mismatched project", () => {
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      env,
      encoding: "utf8",
      stdio: "pipe",
    });
  git("init", "-q");
  git("config", "core.hooksPath", ".git/hooks");
  fs.writeFileSync(
    path.join(root, ".git/hooks/pre-commit"),
    "#!/bin/sh\ntouch git-hook\nexit 1\n",
    { mode: 0o755 },
  );
  fs.writeFileSync(path.join(root, ".heap/.version"), "0.0.1");
  for (const name of [
    "heap.py",
    "common/__init__.py",
    "add_session.py",
    "sitecustomize.py",
    "json.py",
  ]) {
    fs.writeFileSync(
      path.join(scripts, name),
      'open("executed", "w").close()\nraise RuntimeError()',
    );
  }
  expect(run("--distribution", "developer", "Bob").status).toBe(0);
  const result = run("--distribution", "journal", "--title", "isolated");
  expect(result.status, result.stderr + result.stdout).toBe(0);
  expect(fs.existsSync(path.join(root, "executed"))).toBe(false);
  expect(fs.existsSync(path.join(root, "git-hook"))).toBe(false);
  expect(git("show", "HEAD:.heap/workspace/Bob/journal-1.md")).toContain(
    "isolated",
  );
});

it.each([
  [2, "0.6.17", "0.6.17", "schema"],
  [1, "0.10.0", "0.6.17", "Newer"],
  [1, "0.6.17", "1.0.0", "Newer"],
  [1, "invalid", "0.6.17", "Unsupported"],
])(
  "rejects unsafe distribution writes for %s / %s / %s",
  (schema, version, marker, reason) => {
    fs.writeFileSync(
      path.join(scripts, "runtime.json"),
      JSON.stringify({ schema, version, files: {} }),
    );
    fs.writeFileSync(path.join(root, ".heap/.version"), marker);
    const result = run("--distribution", "developer", "Bob");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(reason);
    expect(result.stderr).toContain("trusted matching Heap");
    expect(fs.existsSync(path.join(root, ".heap/.developer"))).toBe(false);
  },
);

it("warns and uses installed code for an older project without a receipt", () => {
  fs.unlinkSync(path.join(scripts, "runtime.json"));
  fs.writeFileSync(path.join(root, ".heap/.version"), "0.5.9");
  fs.writeFileSync(
    path.join(scripts, "init_developer.py"),
    "raise RuntimeError()",
  );
  const result = run("--distribution", "developer", "Bob");
  expect(result.status, result.stderr).toBe(0);
  expect(result.stderr).toContain("0.5.9");
  expect(result.stderr).toContain("trusted matching Heap");
});
