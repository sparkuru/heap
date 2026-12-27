import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";

const cli = fileURLToPath(new URL("../../", import.meta.url));
const base = fs.mkdtempSync(path.join(os.tmpdir(), "heap global "));
const home = path.join(base, "home");
const cwd = path.join(home, "project");
const dir = path.join(home, "custom bin");
const launcher = path.join(dir, "heap");
const entry = path.join(home, ".local/bin/heap");
const projectVersion = path.join(cwd, ".heap/.version");
const data = path.join(home, ".heap/notes");
const env = {
  HOME: home,
  PATH: [home, path.dirname(process.execPath), "/usr/bin", "/bin"].join(":"),
  NO_COLOR: "1",
};

function run(file: string, args: string[], input = "") {
  return spawnSync(file, args, {
    cwd,
    env,
    input,
    encoding: "utf8",
    timeout: 10000,
  });
}

beforeAll(() => {
  fs.mkdirSync(path.dirname(projectVersion), { recursive: true });
  fs.writeFileSync(projectVersion, "0.0.1");
  fs.mkdirSync(path.dirname(data));
  fs.writeFileSync(data, "keep");
  fs.writeFileSync(
    path.join(home, "heap"),
    '#!/bin/sh\ntouch "$HOME/executed"\n',
    { mode: 0o755 },
  );
  // Resolve dependencies above both copies without including them in the receipt.
  fs.symlinkSync(
    path.join(cli, "node_modules"),
    path.join(base, "node_modules"),
    "dir",
  );
});

afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

it("refuses an unmanaged caller and never falls back to project uninstall", () => {
  const file = path.join(cli, "bin/heap.js");
  const result = run(process.execPath, [
    file,
    "uninstall",
    "--global",
    "--yes",
    "--json",
  ]);
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout)).toMatchObject({
    success: false,
    error: expect.stringContaining("managed"),
  });
  for (const extra of [["--json"], ["--purge"], ["--", "--global"]]) {
    expect(
      run(process.execPath, [file, "uninstall", "--yes", ...extra]).status,
    ).toBe(1);
  }
  expect(fs.readFileSync(projectVersion, "utf8")).toBe("0.0.1");
});

it("uses only the verified active installer after removing the distribution", () => {
  const payload = path.join(base, "distribution/payload");
  fs.mkdirSync(payload, { recursive: true });
  for (const file of ["dist", "bin/heap.js", "package.json"])
    fs.cpSync(path.join(cli, file), path.join(payload, file), {
      recursive: true,
    });
  fs.symlinkSync("heap.js", path.join(payload, "bin/heap"));
  fs.writeFileSync(path.join(payload, "BUILD_ID"), "test");
  const install = run(process.execPath, [
    path.join(payload, "dist/installer/index.js"),
    "--dir",
    dir,
    "--yes",
    "--json",
  ]);
  expect(install.status, install.stderr + install.stdout).toBe(0);
  fs.rmSync(path.dirname(payload), { recursive: true });

  for (const command of ["status", "doctor"]) {
    const report = run(launcher, [command, "--json"]);
    expect(JSON.parse(report.stdout)).toMatchObject({
      installation: { kind: "managed", launcher },
      pathMatches: false,
    });
  }
  const setup = run(entry, [
    "setup",
    "--integrations",
    "none",
    "--yes",
    "--json",
  ]);
  expect(setup.status, setup.stdout + setup.stderr).toBe(0);
  expect(JSON.parse(setup.stdout)).toMatchObject({ success: true });
  for (const extra of [["--purge"], ["--unknown"], ["unexpected"]]) {
    const invalid = run(entry, ["uninstall", "--global", "--yes", ...extra]);
    expect(invalid.status).toBe(1);
    expect(invalid.stderr).toMatch(/unknown option|too many arguments/);
  }
  const cancel = run(launcher, ["uninstall", "--global"], "\n");
  expect(cancel.status).toBe(1);
  expect(cancel.stdout).not.toContain("update available");
  expect(cancel.stdout).toContain("Confirm changes?");
  const installer = path.join(
    home,
    ".heap/runtime/current/dist/installer/index.js",
  );
  const original = fs.readFileSync(installer);
  fs.writeFileSync(installer, 'console.log("untrusted")');
  const args = ["uninstall", "--global", "--yes", "--json"];
  const changed = run(entry, args);
  expect(changed.status).toBe(1);
  expect(JSON.parse(changed.stdout)).toMatchObject({ success: false });
  fs.writeFileSync(installer, original);
  const result = run(entry, args);
  expect(result.status, result.stderr + result.stdout).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ success: true });
  for (const file of [entry, launcher, path.join(home, "executed")])
    expect(fs.lstatSync(file, { throwIfNoEntry: false })).toBeUndefined();
  expect(fs.readFileSync(projectVersion, "utf8")).toBe("0.0.1");
  expect(fs.readFileSync(data, "utf8")).toBe("keep");
}, 30000);
