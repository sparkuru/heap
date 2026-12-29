import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const installed = path.resolve("src/templates/trellis/scripts");
let tmp: string;
let home: string;
let project: string;
let cwd: string;
let scripts: string;
let env: NodeJS.ProcessEnv;

function installProject() {
  scripts = path.join(project, ".heap/scripts");
  fs.cpSync(installed, scripts, {
    recursive: true,
    filter: (entry) => path.basename(entry) !== "__pycache__",
  });
  const files: Record<string, string> = {};
  for (const name of fs.readdirSync(scripts, {
    recursive: true,
    encoding: "utf8",
  })) {
    if (name.endsWith(".py")) {
      files[name.split(path.sep).join("/")] = createHash("sha256")
        .update(fs.readFileSync(path.join(scripts, name)))
        .digest("hex");
    }
  }
  fs.writeFileSync(
    path.join(scripts, "runtime.json"),
    JSON.stringify({ schema: 1, version: "0.6.17", files }),
  );
  fs.writeFileSync(path.join(project, ".heap/.version"), "0.6.17");
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "heap-config-inspect-"));
  home = path.join(tmp, "home");
  project = path.join(tmp, "project");
  cwd = path.join(project, "nested");
  fs.mkdirSync(home);
  fs.mkdirSync(cwd, { recursive: true });
  installProject();
  env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    HEAP_CONTEXT_ID: "",
    TRELLIS_CONTEXT_ID: "",
    DSH_SESSION_ID: "",
    CLAUDE_CODE_SESSION_ID: "",
    CODEX_THREAD_ID: "",
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_SYSTEM: os.devNull,
  };
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function run(...args: string[]) {
  const distribution = args[0] === "--distribution";
  const entry = path.join(distribution ? installed : scripts, "heap.py");
  return spawnSync("python3", ["-IS", entry, ...args], {
    cwd,
    env,
    encoding: "utf8",
    timeout: 10000,
  });
}

function query(...args: string[]) {
  const result = run("--distribution", "config", ...args);
  expect(result.status, result.stderr + result.stdout).toBe(0);
  return JSON.parse(result.stdout);
}

function treeSnapshot(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return [entry.name + "/", ...treeSnapshot(full)];
    if (entry.isSymbolicLink())
      return [entry.name + " -> " + fs.readlinkSync(full)];
    return [entry.name + ":" + fs.readFileSync(full).toString("base64")];
  });
}

it("lists the six typed values and distinguishes explicit defaults", () => {
  fs.writeFileSync(
    path.join(project, ".heap/config.yaml"),
    "task_mode: development\n" +
      "testing_policy: focused\n" +
      "codex:\n  dispatch_mode: sub-agent\n" +
      "session_auto_commit: false\n" +
      'session_commit_message: "chore: keep local"\n' +
      "max_journal_lines: 123\n",
  );
  const before = treeSnapshot(path.join(project, ".heap"));
  const result = query("--json");
  expect(result.schemaVersion).toBe(1);
  expect(result.projectMode).toBe("shared");
  expect(result.items).toHaveLength(6);
  expect(result.items.map((item: { key: string }) => item.key)).toEqual([
    "task_mode",
    "testing_policy",
    "codex.dispatch_mode",
    "session_auto_commit",
    "session_commit_message",
    "max_journal_lines",
  ]);
  expect(result.items[0]).toMatchObject({
    default: "development",
    projectValue: "development",
    projectSource: "project",
    value: "development",
    source: "project",
  });
  expect(result.items[2]).toMatchObject({
    projectValue: "sub-agent",
    value: "auto",
    source: "project",
  });
  expect(result.items[3].value).toBe(false);
  expect(typeof result.items[3].value).toBe("boolean");
  expect(result.items[5].value).toBe(123);
  expect(typeof result.items[5].value).toBe("number");
  const local = run("config", "get", "session_auto_commit", "--json");
  expect(local.status, local.stderr).toBe(0);
  expect(JSON.parse(local.stdout).items[0].value).toBe(false);
  const humanGet = run("config", "get", "session_auto_commit");
  expect(humanGet.status, humanGet.stderr).toBe(0);
  expect(humanGet.stdout).toBe("false\n");
  const stringGet = run("config", "get", "session_commit_message");
  expect(stringGet.status, stringGet.stderr).toBe(0);
  expect(stringGet.stdout).toBe("chore: keep local\n");
  const explained = query("explain", "session_auto_commit", "--json");
  expect(explained.items).toHaveLength(1);
  expect(explained.items[0].explanation).toMatchObject({
    effectiveTime: expect.any(String),
    scope: expect.stringContaining("project Git repository"),
    adjustment: expect.any(String),
  });
  expect(explained.items[0].explanation.scope).toContain(
    "other task modes skip the auto-commit path",
  );
  expect(explained.items[0].explanation.scope).toContain("--no-commit");
  expect(treeSnapshot(path.join(project, ".heap"))).toEqual(before);
  expect(fs.existsSync(path.join(project, ".heap/scripts/__pycache__"))).toBe(
    false,
  );
  expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
});

it("reports built-in defaults when config.yaml is absent", () => {
  const result = query("list", "--json");
  expect(
    result.items.map((item: { projectSource: string }) => item.projectSource),
  ).toEqual(Array(6).fill("default"));
  expect(result.items.map((item: { value: unknown }) => item.value)).toEqual([
    "development",
    "normal",
    "auto",
    true,
    "chore: record journal",
    2000,
  ]);
});

it("reports the legacy private marker as the source for disabled auto-commit", () => {
  fs.writeFileSync(path.join(project, ".heap/.private"), "");
  const result = query("get", "session_auto_commit", "--json");
  expect(result.projectMode).toBe("legacy-private");
  expect(result.items[0]).toMatchObject({
    default: true,
    projectValue: true,
    projectSource: "default",
    value: false,
    source: "private_marker",
  });
});

it("compares only the requested task snapshot and testing override", () => {
  fs.writeFileSync(
    path.join(project, ".heap/config.yaml"),
    "task_mode: learning\ntesting_policy: focused\n",
  );
  const task = path.join(project, ".heap/tasks/selected");
  fs.mkdirSync(task, { recursive: true });
  fs.writeFileSync(
    path.join(task, "task.json"),
    JSON.stringify({ meta: { heap_mode: "creative" } }),
  );
  fs.writeFileSync(
    path.join(task, "testing.json"),
    JSON.stringify({ history: [], override: "skip" }),
  );
  const result = query("--task", "selected", "--json");
  expect(result.task).toBe("selected");
  expect(result.items[0]).toMatchObject({
    projectValue: "learning",
    projectSource: "project",
    value: "creative",
    source: "task_snapshot",
  });
  expect(result.items[1]).toMatchObject({
    projectValue: "focused",
    projectSource: "project",
    value: "skip",
    source: "task_override",
  });
  fs.writeFileSync(path.join(task, "testing.json"), "broken state");
  expect(
    query("get", "task_mode", "--task", "selected", "--json").items[0].value,
  ).toBe("creative");
  const testingError = run(
    "--distribution",
    "config",
    "get",
    "testing_policy",
    "--task",
    "selected",
    "--json",
  );
  expect(testingError.status).toBe(1);
  expect(JSON.parse(testingError.stdout).error.code).toBe("invalid_task");
});

it("rejects invalid task names and reports invalid settings without leaking unrelated config", () => {
  fs.writeFileSync(
    path.join(project, ".heap/config.yaml"),
    "testing_policy: skip\n" +
      "other_private_setting: should-not-appear\n" +
      "codex:\n  dispatch_mode: invalid-mode\n" +
      "session_auto_commit: maybe\n" +
      "max_journal_lines: many\n",
  );
  const invalidTask = run(
    "--distribution",
    "config",
    "--task",
    "../selected",
    "--json",
  );
  expect(invalidTask.status).toBe(1);
  expect(JSON.parse(invalidTask.stdout).error.code).toBe("invalid_task");
  expect(invalidTask.stdout).not.toContain("should-not-appear");

  const invalidMode = query("get", "codex.dispatch_mode", "--json");
  expect(invalidMode.items[0]).toMatchObject({
    projectSource: "project",
    projectValue: "invalid-mode",
    value: "inline",
    source: "fallback",
  });
  expect(JSON.stringify(invalidMode)).not.toContain("should-not-appear");
  const invalidFallbacks = run("--distribution", "config", "--json");
  expect(invalidFallbacks.status, invalidFallbacks.stderr).toBe(0);
  const fallbackItems = JSON.parse(invalidFallbacks.stdout).items;
  expect(
    fallbackItems.find(
      (item: { key: string }) => item.key === "session_auto_commit",
    ),
  ).toMatchObject({ value: true, source: "fallback" });
  expect(
    fallbackItems.find(
      (item: { key: string }) => item.key === "max_journal_lines",
    ),
  ).toMatchObject({ value: 2000, source: "fallback" });
  expect(invalidFallbacks.stderr).toContain("session_auto_commit is invalid");
  expect(invalidFallbacks.stderr).toContain("max_journal_lines is invalid");
  const unknown = run("--distribution", "config", "get", "unrelated", "--json");
  expect(unknown.status).toBe(2);
  expect(JSON.parse(unknown.stdout).error.code).toBe("unknown_key");
  fs.writeFileSync(
    path.join(project, ".heap/config.yaml"),
    "testing_policy: later\n",
  );
  const rejectedPolicy = run(
    "--distribution",
    "config",
    "get",
    "testing_policy",
    "--json",
  );
  expect(rejectedPolicy.status).toBe(1);
  expect(JSON.parse(rejectedPolicy.stdout).error.code).toBe(
    "invalid_configuration",
  );
  fs.writeFileSync(
    path.join(project, ".heap/config.yaml"),
    "max_journal_lines:\n  - private-list-entry\n",
  );
  const structuredValue = run(
    "--distribution",
    "config",
    "get",
    "max_journal_lines",
    "--json",
  );
  expect(structuredValue.status).toBe(1);
  expect(JSON.parse(structuredValue.stdout).error.code).toBe(
    "invalid_configuration",
  );
  expect(structuredValue.stdout).not.toContain("private-list-entry");
  const reader = path.join(tmp, "read-max-journal-lines.py");
  fs.writeFileSync(
    reader,
    [
      "import sys",
      "sys.dont_write_bytecode = True",
      "from pathlib import Path",
      `sys.path.insert(0, ${JSON.stringify(scripts)})`,
      "from common.config import get_max_journal_lines",
      `print(get_max_journal_lines(Path(${JSON.stringify(project)})))`,
      "",
    ].join("\n"),
  );
  const existingReader = spawnSync("python3", ["-IS", reader], {
    cwd,
    env,
    encoding: "utf8",
    timeout: 10000,
  });
  expect(existingReader.status, existingReader.stderr).toBe(0);
  expect(existingReader.stdout).toBe("2000\n");
  fs.writeFileSync(
    path.join(project, ".heap/config.yaml"),
    "codex: confidential-nested-value\n",
  );
  const privateNested = run(
    "--distribution",
    "config",
    "get",
    "codex.dispatch_mode",
    "--json",
  );
  expect(privateNested.status).toBe(0);
  expect(privateNested.stdout).not.toContain("confidential-nested-value");
  expect(JSON.parse(privateNested.stdout).items[0]).toMatchObject({
    projectValue: "<invalid>",
    value: "inline",
    source: "fallback",
  });
});

it("stops on unsupported YAML and returns one JSON error without echoing source lines", () => {
  fs.writeFileSync(
    path.join(project, ".heap/config.yaml"),
    "task_mode: creative\nprivate_notes: |\n  confidential line\n",
  );
  const result = run("--distribution", "config", "--json");
  expect(result.status).toBe(1);
  expect(result.stderr).toBe("");
  expect(JSON.parse(result.stdout).error.code).toBe("config_unsupported");
  expect(result.stdout).not.toContain("confidential line");
});

it("rejects non-file config paths without printing their contents or path", () => {
  const config = path.join(project, ".heap/config.yaml");
  fs.mkdirSync(config);
  fs.writeFileSync(path.join(config, "private.txt"), "private path content");
  const result = run("--distribution", "config", "--json");
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).error.code).toBe("config_unreadable");
  expect(result.stdout).not.toContain("private path content");
  expect(result.stdout).not.toContain(config);
});

it("reads External Private knowledge without writing session or repair state", () => {
  fs.rmSync(project, { recursive: true, force: true });
  project = path.join(tmp, "private-project");
  cwd = project;
  fs.mkdirSync(path.join(project, ".heap"), { recursive: true });
  const knowledge = path.join(tmp, "external-knowledge");
  fs.mkdirSync(knowledge);
  fs.writeFileSync(
    path.join(knowledge, "config.yaml"),
    "task_mode: learning\nsession_auto_commit: false\n",
  );
  const runner = path.join(tmp, "private-config-runner.py");
  fs.writeFileSync(
    runner,
    "import sys\n" +
      "sys.dont_write_bytecode = True\n" +
      `sys.path.insert(0, ${JSON.stringify(installed)})\n` +
      "from pathlib import Path\n" +
      "import common.project_identity as project_identity\n" +
      "from common.project_identity import Identity\n" +
      `identity = Identity("private", Path(${JSON.stringify(project)}), ` +
      `knowledge_root=Path(${JSON.stringify(knowledge)}), ` +
      `state_root=Path(${JSON.stringify(path.join(tmp, "private-state"))}))\n` +
      "project_identity.probe = lambda: identity\n" +
      "import heap\n" +
      'raise SystemExit(heap.main(["--distribution", "config", *sys.argv[1:]]))\n',
  );
  const before = treeSnapshot(knowledge);
  const result = spawnSync("python3", ["-IS", runner, "list", "--json"], {
    cwd,
    env,
    encoding: "utf8",
    timeout: 10000,
  });
  expect(result.status, result.stderr).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload.projectMode).toBe("external-private");
  expect(payload.items[0].value).toBe("learning");
  expect(
    payload.items.find(
      (item: { key: string }) => item.key === "session_auto_commit",
    ),
  ).toMatchObject({
    value: false,
    projectSource: "project",
    source: "project",
  });
  expect(result.stdout).not.toContain(knowledge);

  const explained = spawnSync(
    "python3",
    ["-IS", runner, "explain", "session_auto_commit", "--json"],
    { cwd, env, encoding: "utf8", timeout: 10000 },
  );
  expect(explained.status, explained.stderr).toBe(0);
  const explanation = JSON.parse(explained.stdout).items[0].explanation;
  expect(explanation.scope).toContain(
    "External Private knowledge Git repository",
  );
  expect(explanation.scope).toContain("all task modes");
  expect(treeSnapshot(knowledge)).toEqual(before);
  expect(fs.existsSync(path.join(project, ".heap/.runtime"))).toBe(false);
});

it("returns a machine readable no-project error without creating project files", () => {
  const outside = path.join(tmp, "outside");
  fs.mkdirSync(outside);
  const result = spawnSync(
    "python3",
    [
      "-IS",
      path.join(installed, "heap.py"),
      "--distribution",
      "config",
      "--json",
    ],
    { cwd: outside, env, encoding: "utf8", timeout: 10000 },
  );
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).error.code).toBe("no_project");
  expect(fs.readdirSync(outside)).toEqual([]);
});
