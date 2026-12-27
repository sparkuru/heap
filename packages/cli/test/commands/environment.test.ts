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

function human(command?: "status" | "doctor"): string {
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  if (command) {
    const program = new Command();
    registerEnvironment(program);
    program.parse([command], { from: "user" });
  } else showHome();
  const output = log.mock.calls.map((args) => args.join(" ")).join("\n");
  log.mockRestore();
  return output;
}

const python = fs.existsSync("/usr/bin/python3");
it.skipIf(!python)("offers explicit recovery only outside a project", () => {
  vi.stubEnv("COLUMNS", "40");
  fs.mkdirSync("29-myterm-docs");
  fs.mkdirSync(".local/bin", { recursive: true });
  fs.symlinkSync(
    fileURLToPath(new URL("../../bin/heap.js", import.meta.url)),
    ".local/bin/heap",
  );
  vi.stubEnv("PATH", path.join(home, ".local/bin") + ":/usr/bin:/bin");
  process.chdir("29-myterm-docs");
  expect(subprocess.spawnSync("/usr/bin/git", ["init", "-q"]).status).toBe(0);
  const overview = human();
  expect(overview).toMatch(/Name: +29-myterm-docs\n +Mode: +Not initialized/);
  expect(overview).toMatch(/CLI: +✓ Ready\n +Integrations: +○ Not configured/);
  const unmanaged = human("status");
  expect(unmanaged).toMatch(
    /Name: +29-myterm-docs\n +Mode: +Not initialized\n +Root: +~\/29-myterm-docs/,
  );
  expect(unmanaged).toMatch(
    /Installation: +Standalone installation\n +Data: +~\/.heap\n +Executable: +~\/.local\/bin\/heap/,
  );
  expect(unmanaged).toMatch(/Claude Code +No +No +○ Not configured/);
  for (const line of (unmanaged + "\n" + human("doctor")).split("\n"))
    expect(line.length).toBeLessThanOrEqual(40);
  process.chdir(home);
  expect(overview).toMatch(
    /Suggestions\n +heap init\s+Start a shared project\s+heap init --private/,
  );
  expect(overview).toMatch(
    /heap project list[\s\S]*heap project attach <project_id>[\s\S]*heap setup/,
  );
  for (const line of overview.split("\n"))
    expect(line.length).toBeLessThanOrEqual(40);
  fs.mkdirSync("repo/.heap", { recursive: true });
  process.chdir("repo");
  const shared = human();
  expect(shared).not.toMatch(/heap init|heap project (list|attach)/);
  expect(shared).toMatch(/heap context[\s\S]*heap task list[\s\S]*heap setup/);
  const status = human("status");
  expect(status).toMatch(
    /Project\n +Name: +repo\n +Mode: +Shared\n +Root: +~\/repo/,
  );
  expect(status).toMatch(/User\n[\s\S]*Hosts\n[\s\S]*Runtime\n/);
  expect(status).not.toContain(home);
  expect(status).not.toMatch(/Host approval|Running:|unbound/);
  expect(status).not.toContain("\x1b");
});

it.skipIf(!python)(
  "suggests private project work with Codex configured",
  async () => {
    const entry = fileURLToPath(
      new URL("../../src/templates/trellis/scripts/heap.py", import.meta.url),
    );
    fs.mkdirSync("29-myterm-docs");
    process.chdir("29-myterm-docs");
    const registered = subprocess.spawnSync(
      "/usr/bin/python3",
      ["-ISB", entry, "--distribution", "project", "register"],
      { encoding: "utf8" },
    );
    expect(registered.status, registered.stderr).toBe(0);
    expect(
      await run("setup", "--yes", "--integrations", "codex"),
    ).toMatchObject({ success: true });
    expect(await run("status")).toMatchObject({
      project: { mode: "private" },
      platforms: expect.arrayContaining([
        expect.objectContaining({
          id: "codex",
          integration: "installed",
          authorization: "unknown",
          effective: "unknown",
        }),
      ]),
    });
    for (const width of [40, 80]) {
      vi.stubEnv("COLUMNS", String(width));
      const homePage = human();
      expect(homePage).toMatch(/Integrations: +✓ Codex/);
      expect(homePage).toMatch(
        /Suggestions\n +heap context\s+Read project context\s+heap task list\s+Find a task\s+heap status/,
      );
      expect(homePage).toMatch(
        /heap status\s+Review project and user settings\s+heap --help\s+Browse all commands$/,
      );
      for (const output of [homePage, human("status"), human("doctor")]) {
        expect(output).not.toContain("\x1b");
        for (const line of output.split("\n"))
          expect(line.length, line).toBeLessThanOrEqual(width);
        if (output === homePage) continue;
        expect(output.replace(/\s+/g, " ")).toContain(
          "Host approval and hook execution are unknown",
        );
        expect(output).toContain("heap integration doctor codex");
        expect(output).toContain("/hooks");
        expect(output).not.toContain("heap integration doctor claude");
      }
    }
  },
);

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
  "installs and removes only current bindings while preserving linked Claude settings",
  async () => {
    fs.mkdirSync(".claude");
    fs.writeFileSync("settings.json", JSON.stringify({ custom: 1 }));
    const settings = ".claude/settings.json";
    fs.symlinkSync("../settings.json", settings);
    expect(
      await run("setup", "--yes", "--integrations", "codex,claude,opencode"),
    ).toMatchObject({ success: true });
    expect(fs.readlinkSync(settings)).toBe("../settings.json");
    expect(JSON.parse(fs.readFileSync(settings, "utf8"))).toHaveProperty(
      "hooks",
    );
    vi.stubEnv("HEAP_INTEGRATION_DISABLE", "1");
    expect(await run("status")).toMatchObject({
      project: { mode: "unmanaged" },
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
    expect(human()).not.toContain("heap setup");
    vi.stubEnv("COLUMNS", "80");
    expect(human("status")).toMatch(/Codex +– Missing +Found +! Disabled/);
    expect(human("doctor")).toContain("Codex (disabled)");
    expect(await run("setup", "--yes", "--integrations", "none")).toMatchObject(
      { success: true },
    );
    expect(fs.readlinkSync(settings)).toBe("../settings.json");
    expect(JSON.parse(fs.readFileSync(settings, "utf8"))).toEqual({
      custom: 1,
    });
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
      await run("setup", "--yes", "--integrations", "codex,opencode"),
    ).toMatchObject({ success: false });
    expect(fs.readFileSync(plugin, "utf8")).toBe("external");
    expect(fs.existsSync(".codex")).toBe(false);
  },
);

it("requires affirmative non-interactive choices", async () => {
  expect(await run("setup", "--yes")).toMatchObject({ success: false });
  expect(await run("setup", "--integrations", "codex")).toMatchObject({
    success: false,
  });
  expect(fs.readdirSync(home)).toEqual([]);
});

it("keeps installation visible and refuses setup when system probes fail", async () => {
  vi.mocked(subprocess.spawnSync).mockImplementation(() => {
    throw new Error("unavailable");
  });
  expect(human()).toMatch(/Suggestions\n +heap doctor[\s\S]*heap probe/);
  expect(human("doctor")).toContain("Needs attention");
  expect(process.exitCode).toBe(1);
  expect(await run("status")).toMatchObject({
    installation: { kind: "standalone" },
    dependencies: { python: null },
    project: { mode: "unknown" },
    platforms: expect.arrayContaining([
      expect.objectContaining({ id: "codex", integration: "unknown" }),
    ]),
  });
  expect(await run("setup", "--integrations", "codex", "--yes")).toMatchObject({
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
    expect(human()).toMatch(
      /Suggestions\n +heap task current[\s\S]*heap context/,
    );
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
  "refuses to remove another runtime's Codex integration",
  async () => {
    const scripts = fileURLToPath(
      new URL("../../src/templates/trellis/scripts", import.meta.url),
    );
    fs.cpSync(scripts, "other", { recursive: true });
    const child = subprocess.spawnSync(
      "/usr/bin/python3",
      [
        "-ISB",
        "other/heap.py",
        "--distribution",
        "integration",
        "install",
        "codex",
      ],
      { encoding: "utf8" },
    );
    expect(child.status, child.stderr).toBe(0);
    const original = fs.readFileSync(".codex/hooks.json", "utf8");
    expect(await run("setup", "--yes", "--integrations", "none")).toMatchObject(
      {
        success: false,
        error: expect.stringContaining("needs_update"),
      },
    );
    expect(fs.readFileSync(".codex/hooks.json", "utf8")).toBe(original);
  },
);
