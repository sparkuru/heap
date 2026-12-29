import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const installed = path.resolve("src/templates/trellis/scripts");
const configTemplate = path.resolve("src/templates/trellis/config.yaml");
let tmp: string;
let home: string;
let cwd: string;
let originalUmask: number;
let env: NodeJS.ProcessEnv;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "heap-config-umask-"));
  home = path.join(tmp, "home");
  fs.mkdirSync(home, { mode: 0o775 });
  fs.chmodSync(home, 0o775);
  cwd = tmp;
  originalUmask = process.umask();
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.stubEnv("HEAP_HOME", path.join(home, ".heap"));
  vi.stubEnv("HEAP_CONTEXT_ID", "");
  vi.stubEnv("TRELLIS_CONTEXT_ID", "");
  vi.stubEnv("DSH_SESSION_ID", "");
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", "");
  vi.stubEnv("CODEX_THREAD_ID", "");
  vi.stubEnv("GIT_CONFIG_GLOBAL", os.devNull);
  vi.stubEnv("GIT_CONFIG_SYSTEM", os.devNull);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.spyOn(process, "cwd").mockImplementation(() => cwd);
  env = { ...process.env };
});

afterEach(() => {
  process.umask(originalUmask);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function run(...args: string[]) {
  return spawnSync(
    "python3",
    ["-IS", path.join(installed, "heap.py"), "--distribution", ...args],
    { cwd, env, encoding: "utf8", timeout: 10000 },
  );
}

function installSharedProject(root: string) {
  fs.mkdirSync(root, { recursive: true });
  const heap = path.join(root, ".heap");
  const scripts = path.join(heap, "scripts");
  fs.mkdirSync(scripts, { recursive: true });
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
  fs.writeFileSync(path.join(heap, ".version"), "0.6.17");
  const previous = process.umask(0o002);
  try {
    fs.writeFileSync(
      path.join(heap, "config.yaml"),
      fs.readFileSync(configTemplate),
      { mode: 0o666 },
    );
  } finally {
    process.umask(previous);
  }
}

it("edits 0664 Shared config created under umask 002 inside and outside HOME", () => {
  process.umask(0o002);
  for (const root of [
    path.join(tmp, "shared-outside-home"),
    path.join(home, "shared-inside-home"),
  ]) {
    installSharedProject(root);
    cwd = root;
    const config = path.join(root, ".heap/config.yaml");
    expect(fs.statSync(config).mode & 0o777).toBe(0o664);
    const identity = run("probe", "--json");
    expect(identity.status, identity.stderr).toBe(0);
    expect(JSON.parse(identity.stdout).status).toBe("shared");

    const result = run(
      "config",
      "set",
      "session_auto_commit",
      "false",
      "--json",
    );
    expect(result.status, `${result.stderr}${result.stdout}`).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      projectMode: "shared",
      key: "session_auto_commit",
      after: { value: false, source: "project" },
      changed: true,
    });
    expect(fs.statSync(config).mode & 0o777).toBe(0o664);
    expect(fs.existsSync(path.join(root, ".git"))).toBe(false);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("edits Private knowledge config under a group-writable HOME and keeps its mode", () => {
  process.umask(0o002);
  const root = path.join(tmp, "private-business");
  fs.mkdirSync(root);
  cwd = root;
  const setup = path.join(tmp, "register-private.py");
  fs.writeFileSync(
    setup,
    "import sys\n" +
      "sys.dont_write_bytecode = True\n" +
      `sys.path.insert(0, ${JSON.stringify(installed)})\n` +
      "from common.project_identity import checked_write, manage\n" +
      "from common.private_history import initialize\n" +
      "with checked_write(manage('register')) as identity:\n" +
      "    initialize(identity)\n" +
      "    print(identity.knowledge_root)\n",
  );
  const registration = spawnSync("python3", ["-IS", setup], {
    cwd,
    env,
    encoding: "utf8",
    timeout: 10000,
  });
  expect(registration.status, registration.stderr).toBe(0);
  const knowledge = registration.stdout.trim();
  expect(fs.statSync(home).mode & 0o777).toBe(0o775);
  expect(fs.statSync(path.join(home, ".heap")).mode & 0o777).toBe(0o700);

  const config = path.join(knowledge, "config.yaml");
  const beforeMode = fs.existsSync(config)
    ? fs.statSync(config).mode & 0o777
    : undefined;
  const result = run("config", "set", "task_mode", "learning", "--json");
  expect(result.status, `${result.stderr}${result.stdout}`).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    projectMode: "external-private",
    key: "task_mode",
    after: { value: "learning", source: "project" },
    changed: true,
  });
  if (beforeMode !== undefined) {
    expect(fs.statSync(config).mode & 0o777).toBe(beforeMode);
  }
  expect(fs.readFileSync(config, "utf8")).toContain("task_mode: learning");
  expect(fs.existsSync(path.join(root, ".heap/config.yaml"))).toBe(false);
  expect(fs.existsSync(path.join(root, ".git"))).toBe(false);

  fs.unlinkSync(config);
  const previous = process.umask(0o002);
  try {
    fs.writeFileSync(config, "task_mode: learning\n", { mode: 0o666 });
  } finally {
    process.umask(previous);
  }
  expect(fs.statSync(config).mode & 0o777).toBe(0o664);
  const updateExisting = run(
    "config",
    "set",
    "task_mode",
    "creative",
    "--json",
  );
  expect(updateExisting.status, `${updateExisting.stderr}${updateExisting.stdout}`).toBe(
    0,
  );
  expect(JSON.parse(updateExisting.stdout).after.value).toBe("creative");
  expect(fs.statSync(config).mode & 0o777).toBe(0o664);
});
