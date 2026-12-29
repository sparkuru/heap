import { execFileSync, type SpawnSyncOptionsWithStringEncoding } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stringify as stringifyYaml } from "yaml";
import inquirer from "inquirer";

vi.mock("figlet", () => ({ default: { textSync: vi.fn(() => "HEAP") } }));
vi.mock("inquirer", () => ({ default: { prompt: vi.fn() } }));
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const filesystem = await import("node:fs");
  const system = await import("node:os");
  const paths = await import("node:path");
  // This sandbox reports EPERM for Node's piped stdin even after successful
  // commands. Feed real child processes from a temporary file instead.
  const spawn = ((command: string, args: readonly string[], options: SpawnSyncOptionsWithStringEncoding) => {
    if (options.input === undefined) {
      return actual.spawnSync(command, args, {
        ...options,
        stdio: options.stdio ?? ["ignore", "pipe", "pipe"],
      });
    }
    const dir = filesystem.mkdtempSync(paths.join(system.tmpdir(), "heap-stdin-"));
    const file = paths.join(dir, "input");
    filesystem.writeFileSync(file, options.input);
    const fd = filesystem.openSync(file, "r");
    try {
      return actual.spawnSync(command, args, {
        ...options,
        input: undefined,
        stdio: [fd, "pipe", "pipe"],
      });
    } finally {
      filesystem.closeSync(fd);
      filesystem.rmSync(dir, { recursive: true, force: true });
    }
  });
  return {
    ...actual,
    spawnSync: spawn,
    execSync: vi.fn().mockImplementation((cmd: string) => {
      const python = process.platform === "win32" ? "python" : "python3";
      return cmd === `${python} --version` ? "Python 3.11.12" : "";
    }),
  };
});

import { ablate, restore } from "../../src/commands/ablate.js";
import { init } from "../../src/commands/init.js";
import { uninstall } from "../../src/commands/uninstall.js";
import { update } from "../../src/commands/update.js";
import { protectPrivateOutputs } from "../../src/configurators/private.js";
import { AI_TOOLS } from "../../src/types/ai-tools.js";
import { registerExtension, unregisterExtension } from "../../src/extensions/registry.js";
import {
  listConfiguredProjectPlatforms,
  prepareProjectPlatform,
} from "../../src/platforms/project.js";
import * as projectPlatforms from "../../src/platforms/project.js";
import { fingerprintPath, getTransactionPaths } from "../../src/utils/ablation-store.js";
import { computeHash, loadHashes, saveHashes } from "../../src/utils/template-hash.js";

describe("project platform lifecycle", () => {
  let root: string;
  let project: string;
  let home: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-platform-lifecycle-"));
    project = path.join(root, "project");
    home = path.join(root, "home");
    fs.mkdirSync(project);
    fs.mkdirSync(home);
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.stubEnv("HEAP_ABLATION_STATE_ROOT", path.join(root, "ablation"));
    vi.stubEnv("HEAP_ALLOW_DIRTY_UNINSTALL", "1");
    vi.stubEnv("GIT_CONFIG_GLOBAL", os.devNull);
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
    for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY"]) {
      vi.stubEnv(key, undefined);
    }
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("network disabled"))));
    execFileSync("git", ["init", "-q", project], { stdio: "ignore" });
    fs.writeFileSync(path.join(project, "prd.md"), "# Project platform lifecycle\nPreserve user guidance through update, uninstall, ablation and restore.\n");
    vi.spyOn(process, "cwd").mockReturnValue(project);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function installPlatform(original: string | Buffer | null = "User instructions\r\nwithout final newline"): Promise<string> {
    const source = path.join(root, "source");
    fs.mkdirSync(source);
    fs.writeFileSync(path.join(source, "manifest.yaml"), stringifyYaml({
      schema: 1,
      id: "tools",
      version: "1.0.0",
      description: "Demo project instructions",
      entries: [{ kind: "platform", id: "demo", path: "platform.json" }],
    }));
    fs.writeFileSync(path.join(source, "platform.json"), JSON.stringify({
      schema: 1,
      displayName: "Demo",
      configDir: ".demo",
      instructions: "RULES.md",
    }));
    registerExtension(source, false);
    await init({ yes: true, coreOnly: true, emptySpec: true, user: "probe" });
    const instructions = path.join(project, ".demo", "RULES.md");
    fs.mkdirSync(path.dirname(instructions));
    if (original !== null) fs.writeFileSync(instructions, original);
    prepareProjectPlatform(project, "ext:tools/demo").apply();
    unregisterExtension("tools");
    return instructions;
  }

  it("upgrades uniquely identified legacy Codex alongside a project platform", async () => {
    const instructions = await installPlatform();
    const original = fs.readFileSync(instructions);
    const config = path.join(project, ".heap", "config.yaml");
    fs.appendFileSync(config, "\n# user's platform settings\n");
    const configBefore = fs.readFileSync(config);
    const marker = ".agents/skills/trellis-continue/SKILL.md";
    const markerPath = path.join(project, marker);
    fs.mkdirSync(path.dirname(markerPath), { recursive: true });
    fs.writeFileSync(markerPath, "old marker");
    const hashes = loadHashes(project);
    hashes[marker] = computeHash("old marker");
    saveHashes(project, hashes);

    await update({ force: true });
    expect(fs.existsSync(path.join(project, ".codex/agents/heap-implement.toml"))).toBe(true);
    expect(fs.readFileSync(instructions)).toEqual(original);
    expect(fs.readFileSync(config)).toEqual(configBefore);
    expect(listConfiguredProjectPlatforms(project).map((item) => item.id)).toEqual(["ext:tools/demo"]);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it("retains the legacy ambiguity guard alongside a project platform", async () => {
    const instructions = await installPlatform();
    const original = fs.readFileSync(instructions);
    const marker = ".agents/skills/trellis-continue/SKILL.md";
    const retired = ".gemini/settings.json";
    for (const [name, content] of [[marker, "old marker"], [retired, '{"legacy":true}\n']] as const) {
      const file = path.join(project, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
    const hashes = loadHashes(project);
    hashes[marker] = computeHash("old marker");
    hashes[retired] = computeHash('{"legacy":true}\n');
    saveHashes(project, hashes);

    await update({ skipAll: true });
    expect(fs.existsSync(path.join(project, ".codex"))).toBe(false);
    expect(fs.readFileSync(path.join(project, retired), "utf8")).toBe('{"legacy":true}\n');
    expect(fs.readFileSync(instructions)).toEqual(original);
  });

  it("uninstalls only the unchanged owned span and preserves surrounding bytes", async () => {
    const original = "User instructions\r\nwithout final newline";
    const instructions = await installPlatform(original);
    fs.appendFileSync(instructions, Buffer.from("\r\nUser footer\r\n"));
    fs.writeFileSync(path.join(project, ".demo", "settings.json"), '{"mine":true}\n');

    await uninstall({ yes: true });
    expect(fs.readFileSync(instructions)).toEqual(Buffer.from(`${original}\r\nUser footer\r\n`));
    expect(fs.readFileSync(path.join(project, ".demo", "settings.json"), "utf8")).toBe('{"mine":true}\n');
    expect(fs.existsSync(path.join(project, ".heap"))).toBe(false);
  });

  it("does not install a built-in host without a legacy marker, even with edited guidance", async () => {
    const instructions = await installPlatform();
    const changed = fs.readFileSync(instructions, "utf8").replace("Heap project workflow", "My project workflow");
    fs.writeFileSync(instructions, changed);
    const config = path.join(project, ".heap", "config.yaml");
    fs.appendFileSync(config, "\n# user's platform settings\n");
    const configBefore = fs.readFileSync(config);
    for (const { configDir } of Object.values(AI_TOOLS)) {
      expect(fs.existsSync(path.join(project, configDir))).toBe(false);
    }

    await update({ force: true });
    for (const { configDir } of Object.values(AI_TOOLS)) {
      expect(fs.existsSync(path.join(project, configDir))).toBe(false);
    }
    expect(fs.readFileSync(instructions, "utf8")).toBe(changed);
    expect(fs.readFileSync(config)).toEqual(configBefore);
  });

  it("preserves a user-modified managed span during uninstall", async () => {
    const instructions = await installPlatform();
    const text = fs.readFileSync(instructions, "utf8").replace("Heap project workflow", "My project workflow");
    fs.writeFileSync(instructions, text);

    await uninstall({ yes: true });
    expect(fs.readFileSync(instructions, "utf8")).toBe(text);
  });

  it("preserves the exact bytes around the managed span", async () => {
    const original = Buffer.from([0xff, 0x80, 0x0d, 0x0a, 0x41]);
    const footer = Buffer.from([0x0d, 0x0a, 0xfe, 0x42]);
    const instructions = await installPlatform(original);
    fs.appendFileSync(instructions, footer);

    await uninstall({ yes: true });
    expect(fs.readFileSync(instructions)).toEqual(Buffer.concat([original, footer]));
  });

  it("leaves the project untouched when uninstall is declined", async () => {
    await installPlatform();
    const before = fingerprintPath(project);
    const previous = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: true });
    vi.mocked(inquirer.prompt).mockResolvedValueOnce({ proceed: false });
    try {
      await uninstall();
      expect(fingerprintPath(project)).toEqual(before);
    } finally {
      if (previous) Object.defineProperty(process.stdin, "isTTY", previous);
      else Reflect.deleteProperty(process.stdin, "isTTY");
    }
  });

  it("ablates and restores mixed guidance with conflict protection", async () => {
    const instructions = await installPlatform();
    fs.appendFileSync(instructions, "\r\nUser footer\r\n");
    const before = fingerprintPath(project);
    await ablate({ yes: true });
    expect(fs.readFileSync(instructions, "utf8")).not.toContain("HEAP:PLATFORM:START");
    const ablated = fs.readFileSync(instructions);
    fs.appendFileSync(instructions, "edited during ablation\n");
    const conflict = fingerprintPath(project);
    await expect(restore({ yes: true })).rejects.toThrow(/changed while ablated/);
    expect(fingerprintPath(project)).toEqual(conflict);
    fs.writeFileSync(instructions, ablated);
    await restore({ yes: true });
    expect(fingerprintPath(project)).toEqual(before);
  });

  it("deletes a Heap-created file and restores its exact bytes after a conflict", async () => {
    const instructions = await installPlatform(null);
    if (process.platform !== "win32") fs.chmodSync(instructions, 0o640);
    const before = fingerprintPath(project);
    const original = fs.readFileSync(instructions);

    await ablate({ yes: true });
    expect(fs.existsSync(instructions)).toBe(false);
    fs.writeFileSync(instructions, "new user content\n");
    const conflict = fingerprintPath(project);
    await expect(restore({ yes: true })).rejects.toThrow(/changed while ablated/);
    expect(fingerprintPath(project)).toEqual(conflict);
    expect(fs.readFileSync(instructions, "utf8")).toBe("new user content\n");
    fs.unlinkSync(instructions);
    await restore({ yes: true });
    expect(fs.readFileSync(instructions)).toEqual(original);
    expect(fingerprintPath(project)).toEqual(before);
  });

  it("retains an originally empty user file during ablation", async () => {
    const instructions = await installPlatform("");
    const before = fingerprintPath(project);
    await ablate({ yes: true });
    expect(fs.readFileSync(instructions)).toEqual(Buffer.alloc(0));
    await restore({ yes: true });
    expect(fingerprintPath(project)).toEqual(before);
  });

  it("keeps user content added to a Heap-created file during ablation", async () => {
    const instructions = await installPlatform(null);
    const footer = Buffer.from("\r\nuser addition\r\n");
    fs.appendFileSync(instructions, footer);
    const before = fingerprintPath(project);
    await ablate({ yes: true });
    expect(fs.readFileSync(instructions)).toEqual(footer);
    await restore({ yes: true });
    expect(fingerprintPath(project)).toEqual(before);
  });

  it("uninstalls an unchanged Heap-created instruction file", async () => {
    const instructions = await installPlatform(null);
    await uninstall({ yes: true });
    expect(fs.existsSync(instructions)).toBe(false);
    expect(fs.existsSync(path.join(project, ".heap"))).toBe(false);
  });

  it.skipIf(process.platform === "win32")("refuses restore through an internally linked platform directory", async () => {
    const instructions = await installPlatform(null);
    const before = fingerprintPath(project);
    await ablate({ yes: true });
    const directory = path.dirname(instructions);
    const held = path.join(project, ".demo-held");
    fs.renameSync(directory, held);
    fs.symlinkSync(project, directory, "dir");

    await expect(restore({ yes: true })).rejects.toThrow(/platform parent|managed path/i);
    expect(fs.existsSync(path.join(project, "RULES.md"))).toBe(false);
    expect(fs.existsSync(path.join(project, ".heap"))).toBe(false);
    fs.unlinkSync(directory);
    fs.renameSync(held, directory);
    await restore({ yes: true });
    expect(fingerprintPath(project)).toEqual(before);
  });

  it("does not invoke platform discovery for a project without a receipt", async () => {
    await init({ yes: true, coreOnly: true, emptySpec: true, user: "probe" });
    const list = vi.spyOn(projectPlatforms, "listConfiguredProjectPlatforms");
    const prepare = vi.spyOn(projectPlatforms, "prepareProjectPlatformRemoval");
    await update({ yes: true });
    await ablate({ yes: true });
    await restore({ yes: true });
    await uninstall({ yes: true });
    expect(list).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });

  it("preserves the legacy Private lifecycle without invoking platform discovery", async () => {
    protectPrivateOutputs(project, []);
    await init({ yes: true, private: true, coreOnly: true, emptySpec: true, user: "probe" });
    const receipt = path.join(project, ".heap", "project-platforms.json");
    fs.writeFileSync(receipt, "private user data\n");
    const list = vi.spyOn(projectPlatforms, "listConfiguredProjectPlatforms");
    const prepare = vi.spyOn(projectPlatforms, "prepareProjectPlatformRemoval");
    await update({ yes: true });
    await ablate({ yes: true });
    await restore({ yes: true });
    expect(fs.readFileSync(receipt, "utf8")).toBe("private user data\n");
    await uninstall({ yes: true });
    expect(fs.existsSync(path.join(project, ".heap"))).toBe(false);
    expect(list).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === "win32")("rolls back a deleted platform file after a later failure", async () => {
    const instructions = await installPlatform(null);
    const original = fs.readFileSync(instructions);
    const before = fingerprintPath(project);
    const remove = fs.rmSync;
    let deletedBeforeFailure = false;
    vi.spyOn(fs, "rmSync").mockImplementation((target, options) => {
      if (String(target) === path.join(project, ".heap")) {
        deletedBeforeFailure = !fs.existsSync(instructions);
        throw new Error("injected framework removal failure");
      }
      return remove(target, options);
    });

    await expect(ablate({ yes: true })).rejects.toThrow(/injected framework removal failure/i);
    expect(deletedBeforeFailure).toBe(true);
    expect(fs.readFileSync(instructions)).toEqual(original);
    expect(fingerprintPath(project)).toEqual(before);
    expect(fs.existsSync(getTransactionPaths(project).transactionDir)).toBe(false);
  });

  it.skipIf(process.platform === "win32")("does not overwrite a file recreated before ablation rollback", async () => {
    const instructions = await installPlatform(null);
    const unlink = fs.unlinkSync;
    vi.spyOn(fs, "unlinkSync").mockImplementation((target) => {
      unlink(target);
      if (String(target) === instructions) fs.writeFileSync(instructions, "concurrent user data\n");
    });

    await expect(ablate({ yes: true })).rejects.toThrow(/rollback was incomplete/i);
    expect(fs.readFileSync(instructions, "utf8")).toBe("concurrent user data\n");
    expect(fs.existsSync(getTransactionPaths(project).transactionDir)).toBe(true);
  });

  it.skipIf(process.platform === "win32")("never follows a replaced platform directory symlink", async () => {
    const instructions = await installPlatform();
    const external = path.join(root, "external");
    fs.mkdirSync(external);
    const outside = path.join(external, "RULES.md");
    fs.writeFileSync(outside, "external user content\n");
    fs.renameSync(path.dirname(instructions), path.join(project, ".demo-original"));
    fs.symlinkSync(external, path.join(project, ".demo"), "dir");

    await expect(uninstall({ yes: true })).rejects.toThrow(/linked|unsafe/i);
    expect(fs.readFileSync(outside, "utf8")).toBe("external user content\n");
    expect(fs.existsSync(path.join(project, ".heap"))).toBe(true);
  });
});
