import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it, vi } from "vitest";
import type { Command } from "commander";
import { handleRootHelp } from "../../src/cli/help.js";

const bin = fileURLToPath(new URL("../../bin/heap.js", import.meta.url));
const home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-help-"));
const cwd = path.join(home, "workspace");
fs.mkdirSync(path.join(cwd, ".heap"), { recursive: true });
fs.writeFileSync(path.join(cwd, ".heap/.version"), "0.0.1");
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

function run(...args: string[]): string {
  const result = spawnSync(process.execPath, [bin, ...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      COLUMNS: "40",
      NO_COLOR: "1",
    },
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).not.toMatch(/update available|Run: heap update/);
  expect(result.stdout).not.toContain("\x1b");
  return result.stdout;
}

it("lists commands by scope and wraps narrow plain output", () => {
  const all = run("--help");
  expect(all).toMatch(/\nUser\n[\s\S]+\nProject\n[\s\S]+\nLegacy\n/);
  expect(all.replace(/\s+/g, " ")).toContain(
    "Inspect, set, and reset project defaults; compare saved task policy",
  );
  expect(all).toContain("private-convert");
  expect(all).toContain("Heap " + run("--version").trim());
  expect(run("-h")).toBe(all);
  expect(run("help")).toBe(all);
  for (const line of all.split("\n"))
    expect(line.length).toBeLessThanOrEqual(40);
  const user = run("--help", "--user");
  expect(user).toContain("integration");
  expect(user).toContain("uninstall --global");
  expect(user).toMatch(/\nLegacy\n[\s\S]*upgrade/);
  expect(user).not.toMatch(/\nProject\n|private-convert|migrate|\n {4}init\n/);
  const project = run("--help", "--project");
  expect(project).toContain("uninstall");
  expect(project).not.toContain("--global");
  expect(project).toMatch(/\nLegacy\n[\s\S]*migrate[\s\S]*private-convert/);
  expect(project).not.toMatch(/\nUser\n|upgrade|\n {4}setup\n/);
});

it("describes config writes in the current overview help source", () => {
  const output: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((...args) => {
    output.push(args.map(String).join(" "));
  });
  const program = {
    configureHelp: () => undefined,
    commands: [],
  } as unknown as Command;
  try {
    expect(handleRootHelp(program, ["--help"])).toBe(true);
    expect(output.join(" ").replace(/\s+/g, " ")).toContain(
      "Inspect, set, and reset project defaults; compare saved task policy",
    );
  } finally {
    log.mockRestore();
  }
});

it("distinguishes command flags and nested help from root filters", () => {
  expect(run("init", "--user", "dev", "--help")).toContain("Scope: Project");
  expect(run("help", "setup")).toContain("Scope: User");
  expect(run("help", "uninstall")).toContain(
    "Project by default, User with --global",
  );
  expect(run("help", "project")).toBe(run("project", "--help"));
  expect(run("project", "-h")).toMatch(/register[\s\S]*Scope: Project/);
  expect(run("project", "attach", "--help")).toContain("project_id");
  expect(run("channel", "create", "--help")).toContain("heap channel create");
  expect(run("journal", "--help")).toContain("Scope: Project");
  expect(run("mem", "help")).toContain("Scope: User");
});

it("distinguishes user and project pack scope", () => {
  const all = run("--help");
  expect(all).toContain("pack register, list, unregister");
  expect(all).toContain("Apply or inspect project packs");
  expect(all).toContain("(add/status)");
  const user = run("--help", "--user");
  expect(user).toContain("pack register, list, unregister");
  expect(user).not.toContain("add/status");
  const project = run("--help", "--project");
  expect(project).toContain("Apply or inspect project packs");
  expect(project).toContain("(add/status)");
  expect(project).not.toContain("register");
  const packHelp = run("pack", "--help");
  expect(packHelp).toContain(
    "Scope: User (register/list/unregister), Project (add/status)",
  );
  const packHelpFlat = packHelp.replace(/\s+/g, " ");
  expect(packHelpFlat).toContain("ext:<id>/<entry>");
  expect(packHelpFlat).toContain("extension packs");
});

it("distinguishes user and project extension scope and pack handoff", () => {
  const flat = (text: string) => text.replace(/\s+/g, " ");
  const all = flat(run("--help"));
  expect(all).toContain("extension register, list, unregister");
  expect(all).toContain(
    "Manage personal content extension bundles in Heap home",
  );
  expect(all).toContain(
    "Apply a personal extension spec, agent or context entry to the project (Pack entries use heap pack add ext:<id>/<entry>)",
  );
  const user = flat(run("--help", "--user"));
  expect(user).toContain("extension register, list, unregister");
  expect(user).not.toContain("extension apply");
  const project = flat(run("--help", "--project"));
  expect(project).toContain("extension apply");
  expect(project).not.toContain("extension register");
  const extensionHelp = flat(run("extension", "--help"));
  expect(extensionHelp).toContain(
    "Scope: User (register/list/unregister), Project (apply spec/agent/context)",
  );
  expect(extensionHelp).toContain("heap pack add ext:<id>/<entry>");
  const applyHelp = flat(run("extension", "apply", "--help"));
  expect(applyHelp).toContain("spec, agent, context, or project platform");
  expect(applyHelp).toContain("heap pack add ext:<id>/<entry>");
});

it("mentions extension pack entries in init pack usage", () => {
  const initHelp = run("init", "--help").replace(/\s+/g, " ");
  expect(initHelp).toContain("ext:<id>/<entry> extension pack entry");
});

it("opens the overview by default and keeps machine output parseable", () => {
  expect(run()).toContain("heap status");
  expect(JSON.parse(run("platforms", "--json"))).toHaveProperty("platforms");
  expect(JSON.parse(run("status", "--json"))).toHaveProperty("installation");
});

it("keeps unknown commands on Commander's error path", () => {
  const result = spawnSync(process.execPath, [bin, "nonexistent"], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  expect(run("nonexistent", "--help")).toBe(run("--help"));
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("unknown command 'nonexistent'");
});
