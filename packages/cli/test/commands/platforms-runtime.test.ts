import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, expect, it, vi } from "vitest";
import { registerPlatformsCommand } from "../../src/commands/platforms.js";

let root = "";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  if (root) fs.rmSync(root, { recursive: true, force: true });
});

it("retains the empty configured report outside a Heap project", async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-platform-runtime-"));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  fs.mkdirSync(home);
  fs.mkdirSync(project);
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.spyOn(process, "cwd").mockReturnValue(project);
  const output = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const program = new Command();
  program.exitOverride();
  registerPlatformsCommand(program);

  await program.parseAsync(["node", "heap", "platforms", "--json"]);

  expect(errors.mock.calls).toEqual([]);
  expect(JSON.parse(String(output.mock.calls[0][0]))).toEqual({ platforms: [] });
  expect(fs.readdirSync(home)).toEqual([]);
});

it("reports existing built-in platforms without requiring an extension runtime", async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-platform-legacy-"));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  fs.mkdirSync(home);
  fs.mkdirSync(path.join(project, ".heap"), { recursive: true });
  fs.writeFileSync(path.join(project, ".heap", ".template-hashes.json"), JSON.stringify({
    __version: 2,
    hashes: { ".claude/commands/heap/continue.md": "hash" },
  }));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.spyOn(process, "cwd").mockReturnValue(project);
  const output = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const program = new Command();
  program.exitOverride();
  registerPlatformsCommand(program);

  await program.parseAsync(["node", "heap", "platforms", "--json"]);

  expect(errors.mock.calls).toEqual([]);
  expect(JSON.parse(String(output.mock.calls[0][0]))).toEqual({ platforms: [
    { id: "claude-code", displayName: "Claude Code", configDir: ".claude" },
  ] });
  expect(fs.readdirSync(home)).toEqual([]);
});
