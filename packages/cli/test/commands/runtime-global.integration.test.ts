import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "heap global "));
const dist = path.join(root, "dist");
const entry = path.join(dist, "templates/trellis/scripts/heap.py");
const project = path.join(root, "project");
const scripts = path.join(project, ".heap/scripts");
const groups = [
  "task",
  "todo",
  "handoff",
  "continue",
  "fork",
  "unattended",
  "blueprint",
  "config",
];

beforeAll(() => {
  // Copy only the built CLI entry points. Never replace a shared package script.
  fs.cpSync("dist/cli", path.join(dist, "cli"), { recursive: true });
  fs.copyFileSync("package.json", path.join(root, "package.json"));
  for (const dir of [
    "node_modules",
    "dist/commands",
    "dist/constants",
    "dist/installer",
    "dist/configurators",
    "dist/utils",
    "dist/types",
  ]) {
    fs.symlinkSync(path.resolve(dir), path.join(root, dir), "junction");
  }
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(
    entry,
    `import json, sys
assert sys.flags.isolated and sys.flags.no_site
print(json.dumps([sys.argv[1:], sys.stdin.read()]))
print("diagnostic", file=sys.stderr)
sys.exit(23)
`,
  );
  fs.mkdirSync(scripts, { recursive: true });
  fs.writeFileSync(path.join(project, ".heap/.version"), "0.0.1");
  for (const file of [
    "heap.py",
    "sitecustomize.py",
    "json.py",
    ...groups.map((g) => "heap_" + g + ".py"),
  ]) {
    fs.writeFileSync(
      path.join(scripts, file),
      'open("executed", "w").close()\n',
    );
  }
});

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function cli(args: string[], search = process.env.PATH) {
  return spawnSync(
    process.execPath,
    [path.join(dist, "cli/index.js"), ...args],
    {
      cwd: project,
      encoding: "utf8",
      input: "payload",
      env: {
        ...process.env,
        PATH: search,
        PYTHONPATH: scripts,
        PYTHONHOME: project,
      },
    },
  );
}

it("discovers groups without Python and forwards group help", () => {
  const help = cli(["--help"], "");
  expect(help.status).toBe(0);
  for (const group of groups) expect(help.stdout).toMatch(new RegExp(`^ +${group}\\s`, "m"));
  expect(JSON.parse(cli(["help", "task"]).stdout)[0]).toEqual([
    "--distribution",
    "task",
    "--help",
  ]);
});

it.each(groups)(
  "runs installed %s in isolation with original streams and arguments",
  (group) => {
    const args =
      group === "fork"
        ? ["init", "--version", "1.2.3"]
        : ["--", "--json", "a b", "$(touch executed)", ""];
    const result = cli([group, ...args]);
    expect(result.status, result.stderr).toBe(23);
    expect(JSON.parse(result.stdout)).toEqual([
      ["--distribution", group, ...args],
      "payload",
    ]);
    expect(result.stderr.trim()).toBe("diagnostic");
    expect(fs.existsSync(path.join(project, "executed"))).toBe(false);
  },
);

it("reports missing Python without falling back to project code", () => {
  const result = cli(["task", "list"], "");
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Python 3.9+");
  expect(result.stdout).toBe("");
});
