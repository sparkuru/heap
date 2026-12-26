import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const bin = fileURLToPath(new URL("../../bin/heap.js", import.meta.url));
let cwd: string;

beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), "heap-root-"));
});

afterEach(() => {
  fs.rmSync(cwd, { recursive: true, force: true });
});

function run(...args: string[]) {
  return spawnSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8" });
}

it("reserves the local update reminder for ordinary project output", () => {
  fs.mkdirSync(path.join(cwd, ".heap"));
  fs.writeFileSync(path.join(cwd, ".heap/.version"), "0.0.1");
  const help = run("--help");
  expect(help.status).toBe(0);
  expect(help.stdout).toContain("Usage: heap");
  expect(help.stdout).not.toContain("heap update available:");
  expect(help.stdout).not.toContain("Run: heap update");

  const result = run("platforms");
  expect(result.status).toBe(0);
  expect(result.stdout).toContain("heap update available:");
  expect(result.stdout).toContain("Run: heap update");
});

for (const mixed of [false, true]) {
  for (const dangling of [false, true]) {
    it.each(["init --force --yes", "update --force", "uninstall --yes"])(
      `refuses %s before writes (mixed=${mixed}, dangling=${dangling})`,
      (command) => {
        const legacy = path.join(cwd, ".trellis");
        if (dangling) {
          fs.symlinkSync(path.join(cwd, "missing"), legacy, "junction");
        } else {
          fs.mkdirSync(legacy);
          fs.writeFileSync(path.join(legacy, "data"), "legacy");
        }
        const root = path.join(cwd, ".heap");
        if (mixed) {
          fs.mkdirSync(root);
          fs.writeFileSync(path.join(root, ".version"), "0.0.1");
        }
        const before = fs.readdirSync(cwd, { recursive: true }).sort();
        const result = run(...command.split(" "));
        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(/\.trellis.*explicit migration.*\.heap/i);
        expect(fs.readdirSync(cwd, { recursive: true }).sort()).toEqual(before);
        expect(fs.lstatSync(legacy).isSymbolicLink()).toBe(dangling);
        if (!dangling) {
          expect(fs.readFileSync(path.join(legacy, "data"), "utf8")).toBe("legacy");
        }
        if (mixed) {
          expect(fs.readFileSync(path.join(root, ".version"), "utf8")).toBe("0.0.1");
        }
      },
    );
  }
}
