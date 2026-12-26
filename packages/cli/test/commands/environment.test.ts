import * as subprocess from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerEnvironment, showHome } from "../../src/cli/environment.js";
import { recordOnExit, runDebug } from "../../src/cli/debug.js";

vi.mock("node:child_process", { spy: true });

const cwd = process.cwd();
const exitCode = process.exitCode;
let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-environment-"));
  vi.stubEnv("HOME", home);
  for (const key of [
    "CODEX_HOME",
    "CLAUDE_CONFIG_DIR",
    "XDG_CONFIG_HOME",
    "ZDOTDIR",
    "HEAP_INTEGRATION_DISABLE",
  ])
    vi.stubEnv(key, undefined);
  vi.stubEnv("PATH", home + ":/usr/bin:/bin");
  vi.stubEnv("HEAP_DEBUG", "1");
  process.chdir(home);
});
afterEach(() => {
  process.chdir(cwd);
  process.exitCode = exitCode;
  vi.restoreAllMocks();
  vi.mocked(subprocess.spawnSync).mockReset();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

async function run(...args: string[]): Promise<Record<string, unknown>> {
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const program = new Command();
  registerEnvironment(program);
  await program.parseAsync([...args, "--json"], { from: "user" });
  expect(log).toHaveBeenCalledTimes(1);
  const output = String(log.mock.calls[0][0]);
  log.mockRestore();
  return JSON.parse(output);
}

it("keeps home and environment inspection out of debug storage", () => {
  const before = process.listenerCount("exit");
  for (const args of [[], ["status"], ["doctor"], ["setup"]])
    recordOnExit(args);
  expect(process.listenerCount("exit")).toBe(before);
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  showHome();
  expect(log.mock.calls.flat().join(" ")).toContain("heap status");
  expect(fs.readdirSync(home)).toEqual([]);
});

const python = fs.existsSync("/usr/bin/python3");
it.skipIf(!python)(
  "uses the running package and isolated probe even with a shadowed PATH",
  async () => {
    for (const name of ["python3", "heap", "codex"])
      fs.writeFileSync(name, "#!/bin/sh\n/usr/bin/touch executed\n", {
        mode: 0o700,
      });
    fs.mkdirSync("project/.heap/scripts", { recursive: true });
    process.chdir("project");
    fs.writeFileSync(".heap/scripts/heap.py", 'open("executed","w")');
    fs.writeFileSync("sitecustomize.py", 'open("executed","w")');
    expect(await run("doctor")).toMatchObject({
      ok: true,
      pathMatches: false,
      pathInstallation: { kind: "foreign" },
      installation: { kind: "standalone" },
      project: { mode: "shared" },
      platforms: expect.arrayContaining([
        expect.objectContaining({
          id: "codex",
          integration: "absent",
          authorization: "unknown",
        }),
      ]),
    });
    expect(fs.existsSync("executed")).toBe(false);
  },
);

it.skipIf(!python)(
  "installs and removes only current bindings while preserving user text",
  async () => {
    fs.writeFileSync(".bashrc", "echo hi", { mode: 0o600 });
    expect(
      await run(
        "setup",
        "--yes",
        "--integrations",
        "codex,opencode",
        "--shell",
        "bash",
      ),
    ).toMatchObject({ success: true });
    vi.stubEnv("HEAP_INTEGRATION_DISABLE", "1");
    expect(await run("status")).toMatchObject({
      project: { mode: "unmanaged" },
      shells: { bash: "installed" },
      platforms: expect.arrayContaining([
        expect.objectContaining({
          id: "codex",
          integration: "installed",
          disabled: true,
          authorization: "unknown",
          effective: "unknown",
        }),
      ]),
    });
    expect(
      await run("setup", "--yes", "--integrations", "none", "--shell", "none"),
    ).toMatchObject({ success: true });
    expect(fs.readFileSync(".bashrc", "utf8")).toBe("echo hi");
    expect(fs.existsSync(".codex/hooks.json")).toBe(false);
  },
);

it.skipIf(!python)(
  "rejects an external plugin before adding any requested bindings",
  async () => {
    fs.mkdirSync(".config/opencode/plugins", { recursive: true, mode: 0o700 });
    const plugin = ".config/opencode/plugins/heap-private.js";
    fs.writeFileSync(plugin, "external", { mode: 0o600 });
    expect(
      await run(
        "setup",
        "--yes",
        "--integrations",
        "codex,opencode",
        "--shell",
        "bash",
      ),
    ).toMatchObject({ success: false });
    expect(fs.readFileSync(plugin, "utf8")).toBe("external");
    expect(fs.existsSync(".codex")).toBe(false);
    expect(fs.existsSync(".bashrc")).toBe(false);
  },
);

it("requires affirmative non-interactive choices", async () => {
  expect(await run("setup", "--yes")).toMatchObject({ success: false });
  expect(await run("setup", "--shell", "bash")).toMatchObject({
    success: false,
  });
  expect(fs.readdirSync(home)).toEqual([]);
});

it("keeps installation visible and refuses setup when system probes fail", async () => {
  vi.mocked(subprocess.spawnSync).mockImplementation(() => {
    throw new Error("unavailable");
  });
  expect(await run("status")).toMatchObject({
    installation: { kind: "standalone" },
    dependencies: { python: null },
    project: { mode: "unknown" },
    shells: { bash: "unknown" },
    platforms: expect.arrayContaining([
      expect.objectContaining({ id: "codex", integration: "unknown" }),
    ]),
  });
  expect(await run("setup", "--shell", "bash", "--yes")).toMatchObject({
    success: false,
  });
  expect(fs.readdirSync(home)).toEqual([]);
});

it.skipIf(!python)(
  "projects only the live native session and safe project metadata",
  async () => {
    vi.stubEnv("HEAP_CONTEXT_ID", "exact");
    vi.stubEnv("HEAP_DEVELOPER", undefined);
    vi.stubEnv("TRELLIS_DEVELOPER", undefined);
    fs.mkdirSync("repo/.heap/.runtime/sessions", { recursive: true });
    process.chdir("repo");
    const pointer = ".heap/.runtime/sessions/exact.json";
    const task = ".heap/tasks/selected";
    fs.mkdirSync(task, { recursive: true });
    fs.writeFileSync(task + "/task.json", JSON.stringify({ status: "review" }));
    fs.writeFileSync(".heap/.developer", "name=local-user\n");
    fs.writeFileSync(".heap/workflow.md", "workflow");
    fs.writeFileSync(pointer, JSON.stringify({ current_task: task }));
    expect(await run("status")).toMatchObject({
      dataDir: path.join(home, ".heap"),
      project: { name: "repo", developer: "local-user", workflow: "available" },
      session: { binding: "bound", task, phase: "review" },
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    runDebug({});
    expect(String(log.mock.calls[0][0])).not.toMatch(
      /local-user|tasks\/selected|workflow|review/,
    );
    log.mockRestore();
    vi.stubEnv("HEAP_CONTEXT_ID", "other");
    expect(await run("status")).toMatchObject({
      session: { binding: "unbound", task: null },
    });
    vi.stubEnv("HEAP_CONTEXT_ID", "exact");
    fs.renameSync(".heap/.developer", "outside");
    fs.symlinkSync("../outside", ".heap/.developer");
    fs.renameSync(task, "real");
    fs.symlinkSync("../../real", task);
    expect(await run("status")).toMatchObject({
      project: { developer: null },
      session: { task: null },
    });
    for (const ref of [".heap/tasks/../../real", ".heap/tasks/evil\x1b[2J"]) {
      fs.writeFileSync(pointer, JSON.stringify({ current_task: ref }));
      expect(await run("status")).toMatchObject({ session: { task: null } });
    }
  },
);

it.skipIf(!python)(
  "refuses to remove another runtime's valid shell block",
  async () => {
    const scripts = fileURLToPath(
      new URL("../../src/templates/trellis/scripts", import.meta.url),
    );
    fs.cpSync(scripts, "other", { recursive: true });
    const child = subprocess.spawnSync(
      "/usr/bin/python3",
      ["-ISB", "other/heap.py", "--distribution", "shell", "install", "bash"],
      { encoding: "utf8" },
    );
    expect(child.status, child.stderr).toBe(0);
    const original = fs.readFileSync(".bashrc", "utf8");
    expect(await run("setup", "--yes", "--shell", "none")).toMatchObject({
      success: false,
      error: expect.stringContaining("needs_update"),
    });
    expect(fs.readFileSync(".bashrc", "utf8")).toBe(original);
  },
);
