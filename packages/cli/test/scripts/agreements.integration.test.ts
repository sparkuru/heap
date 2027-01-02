import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { recordOnExit } from "../../src/cli/debug.js";
import { isRuntimeCommand, runRuntime } from "../../src/cli/runtime.js";
import { scopeLabel } from "../../src/cli/help.js";

it("registers the installed-only agreement command with a private scope", () => {
  expect(isRuntimeCommand("agreement")).toBe(true);
  expect(scopeLabel("agreement")).toContain("User-private");
});

it("does not record agreement invocations in opt-in debug events", () => {
  const previous = process.env.HEAP_DEBUG;
  const onExit = vi.spyOn(process, "once");
  try {
    process.env.HEAP_DEBUG = "1";
    recordOnExit(["agreement", "add"]);
    recordOnExit(["agreement", "local", "set", "example"]);
    recordOnExit(["agreement", "local", "resolve", "example"]);
    recordOnExit(["agreement", "local", "prepare", "example"]);
    recordOnExit(["agreement", "local", "import", "example"]);
    recordOnExit(["agreement", "local", "discard", "example"]);
    recordOnExit(["help", "agreement"]);
    expect(onExit).not.toHaveBeenCalled();
  } finally {
    onExit.mockRestore();
    if (previous === undefined) delete process.env.HEAP_DEBUG;
    else process.env.HEAP_DEBUG = previous;
  }
});

it("does not select a project-provided Python for agreement commands", () => {
  const home = fs.mkdtempSync("/tmp/heap-agreements-python-");
  const root = path.join(home, "project");
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(path.join(root, ".heap"));
  fs.writeFileSync(path.join(bin, "python3"), "#!/bin/sh\nexit 79\n", {
    mode: 0o755,
  });
  const previousCwd = process.cwd();
  const previousPath = process.env.PATH;
  const previousHome = process.env.HOME;
  try {
    process.chdir(root);
    process.env.HOME = home;
    process.env.PATH = `${bin}:/usr/bin:/bin`;
    expect(runRuntime("agreement", ["--help"])).toBe(0);
  } finally {
    process.chdir(previousCwd);
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

it("checks agreement lifecycles and identity using isolated synthetic homes", () => {
  const home = fs.mkdtempSync("/tmp/heap-agreements-vitest-");
  try {
    const result = spawnSync(
      "python3",
      ["-IS", "-B", path.resolve("test/scripts/test_agreements.py"), "-v"],
      { env: { HOME: home, PATH: "/usr/bin:/bin" }, encoding: "utf8", timeout: 20_000 },
    );
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/Ran \d+ tests/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}, 25_000);

it("checks remote pins and rejects untrusted local-value paths", () => {
  const home = fs.mkdtempSync("/tmp/heap-agreements-remote-test-");
  try {
    const result = spawnSync(
      "python3",
      ["-IS", "-B", path.resolve("test/scripts/test_agreements_remote_local.py"), "-v"],
      { env: { HOME: home, PATH: "/usr/bin:/bin" }, encoding: "utf8", timeout: 20_000 },
    );
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/Ran \d+ tests/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}, 25_000);

it("checks file-mediated local values and alias-only authorization", () => {
  const home = fs.mkdtempSync("/tmp/heap-agreements-local-file-");
  try {
    const result = spawnSync(
      "python3",
      ["-IS", "-B", path.resolve("test/scripts/test_agreements_local_file.py"), "-v"],
      { env: { HOME: home, PATH: "/usr/bin:/bin" }, encoding: "utf8", timeout: 20_000 },
    );
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toMatch(/Ran \d+ tests/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}, 25_000);
