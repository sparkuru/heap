import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

let home: string;
let cwd: string;
let entry: string;
let env: NodeJS.ProcessEnv;

function heap(...args: string[]) {
  return spawnSync("python3", ["-IS", entry, "--distribution", ...args], {
    cwd,
    env,
    encoding: "utf8",
  });
}

beforeEach(() => {
  home = fs.mkdtempSync("/tmp/heap shell-");
  cwd = path.join(home, "private project");
  fs.mkdirSync(cwd);
  env = { HOME: home, PATH: "/usr/bin:/bin", TERM: "dumb" };
  const runtime = path.join(home, "user's runtime");
  fs.cpSync("src/templates/trellis/scripts", runtime, { recursive: true });
  entry = path.join(runtime, "heap.py");
  const registered = heap("project", "register");
  expect(registered.status, registered.stderr).toBe(0);
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

for (const shell of ["bash", "zsh"]) {
  it.skipIf(spawnSync(shell, ["--version"]).status !== 0)(
    `handles startup, interactive changes and removal in ${shell}`,
    () => {
      const rc = path.join(home, `.${shell}rc`);
      const original = Buffer.from("PS1=''\n# keep \xff", "latin1");
      fs.writeFileSync(rc, original, { mode: 0o640 });
      const manage = (action: string) => {
        const result = heap("shell", action, "--shell", shell);
        expect(result.status, result.stderr).toBe(0);
      };
      manage("install");
      const installed = fs.readFileSync(rc);
      for (const action of ["install", "update", "doctor"]) manage(action);
      expect(fs.readFileSync(rc)).toEqual(installed);
      expect(fs.statSync(rc).mode & 0o777).toBe(0o640);
      const other = path.join(home, "other project");
      fs.mkdirSync(other);
      for (const file of [
        "json.py",
        "heap.py",
        ".bashrc",
        ".zshrc",
        "python3",
      ]) {
        fs.writeFileSync(path.join(other, file), "touch BAD", { mode: 0o755 });
      }
      const session = (input: string) => {
        const result = spawnSync(shell, ["-i"], {
          cwd,
          env: { ...env, PATH: ".:/usr/bin:/bin" },
          encoding: "utf8",
          input: input + "\nexit 0\n",
          timeout: 10000,
        });
        expect(result.status, result.stderr).toBe(0);
        return result.stdout.trim().split("\n");
      };
      const show = 'echo "hint=${HEAP_SHELL_HINT-}"';
      expect(
        session(
          [
            show,
            'cd "$HOME/other project"',
            show,
            'cd "$HOME/private project"',
            show,
            "HEAP_SHELL_DISABLE=1",
            show,
          ].join("\n"),
        ),
      ).toEqual([
        "hint=[heap private]",
        "hint=",
        "hint=[heap private]",
        "hint=",
      ]);
      expect(fs.existsSync(path.join(other, "BAD"))).toBe(false);
      expect(fs.readdirSync(cwd)).toEqual([]);
      manage("uninstall");
      manage("uninstall");
      expect(fs.readFileSync(rc)).toEqual(original);
      expect(session(show)).toEqual(["hint="]);
      expect(heap("probe").stdout).toContain('"private"');
    },
  );
}

for (const shell of ["bash", "zsh"]) {
  it(`edits a linked ${shell} RC in a dotfiles checkout without replacing the link`, () => {
    const rc = path.join(home, `.${shell}rc`);
    const target = path.join(home, "dotfiles", shell);
    fs.mkdirSync(path.join(home, "dotfiles", ".git"), { recursive: true });
    fs.writeFileSync(target, "# mine");
    fs.chmodSync(target, 0o664);
    const link = shell === "bash" ? path.relative(home, target) : target;
    fs.symlinkSync(link, rc);
    const inode = fs.lstatSync(rc).ino;
    for (const action of ["install", "doctor", "update", "uninstall"]) {
      const result = heap("shell", action, shell);
      expect(result.status, result.stderr).toBe(0);
      expect(fs.lstatSync(rc).ino).toBe(inode);
      expect(fs.readlinkSync(rc)).toBe(link);
      expect(fs.statSync(target).mode & 0o777).toBe(0o664);
      const content = fs.readFileSync(target, "utf8");
      if (action === "uninstall") expect(content).toBe("# mine");
      else expect(content).toContain("# mine\n# >>> heap shell");
    }
  });
}

it("keeps the target when a Heap-created RC was moved and linked", () => {
  const rc = path.join(home, ".bashrc");
  expect(heap("shell", "install", "bash").status).toBe(0);
  fs.renameSync(rc, path.join(home, "moved"));
  fs.symlinkSync("moved", rc);
  expect(heap("shell", "uninstall", "bash").status).toBe(0);
  expect(fs.readlinkSync(rc)).toBe("moved");
  expect(fs.readFileSync(rc, "utf8")).toBe("");
});

it("rejects unsafe RC targets and preserves conflicting user edits", () => {
  const rc = path.join(home, ".bashrc");
  const target = path.join(home, "target");
  fs.writeFileSync(target, "keep");
  const install = () => heap("shell", "install", "bash").status;
  for (const dest of ["missing", ".bashrc", ".", ".heap/registry.json"]) {
    fs.symlinkSync(dest, rc);
    expect(install()).toBe(1);
    expect(fs.readlinkSync(rc)).toBe(dest);
    fs.unlinkSync(rc);
  }
  fs.linkSync(target, rc);
  expect(install()).toBe(1);
  expect(fs.readFileSync(target, "utf8")).toBe("keep");
  fs.unlinkSync(rc);
  expect(install()).toBe(0);
  const changed = fs.readFileSync(rc, "utf8").replace("printf", "echo");
  fs.writeFileSync(rc, changed);
  for (const action of ["update", "uninstall", "doctor"]) {
    expect(heap("shell", action, "bash").status).toBe(1);
    expect(fs.readFileSync(rc, "utf8")).toBe(changed);
  }
});

it("keeps original bytes and mode when publication fails under lock", () => {
  const rc = path.join(home, ".bashrc");
  fs.symlinkSync("original", rc);
  fs.writeFileSync(path.join(home, "original"), "# original", { mode: 0o640 });
  const result = spawnSync(
    "python3",
    [
      "-IS",
      "-c",
      `
import os, runpy, sys
def fail(*args, **kwargs):
    raise OSError("publication failed")
os.replace = fail
sys.argv = sys.argv[1:]
runpy.run_path(sys.argv[0], run_name="__main__")
`,
      entry,
      "--distribution",
      "shell",
      "install",
      "bash",
    ],
    { cwd, env, encoding: "utf8" },
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("publication failed");
  expect(fs.readFileSync(rc, "utf8")).toBe("# original");
  expect(fs.statSync(rc).mode & 0o777).toBe(0o640);
  expect(
    fs
      .readdirSync(home)
      .filter((name) => name.startsWith(".heap-integration-")),
  ).toEqual([]);
});

it("manages the user RC from B before and after detaching the last project", () => {
  const registered = cwd;
  const other = path.join(home, "unregistered B");
  fs.mkdirSync(other);
  cwd = other;
  for (const action of ["install", "update", "doctor"]) {
    const result = heap("shell", action, "bash");
    expect(result.status, result.stderr).toBe(0);
  }
  expect(heap("probe").stdout).toContain('"unmanaged"');
  cwd = registered;
  expect(heap("project", "detach").status).toBe(0);
  cwd = other;
  expect(heap("shell", "uninstall", "bash").status).toBe(0);
  expect(fs.existsSync(path.join(home, ".bashrc"))).toBe(false);
  expect(fs.readdirSync(other)).toEqual([]);
});

it("rejects conflicting identities and HOME nested in a business tree", () => {
  fs.mkdirSync(path.join(cwd, ".heap"));
  expect(heap("probe").stdout).toContain('"conflict"');
  expect(heap("shell", "install", "bash").status).toBe(1);
  expect(fs.existsSync(path.join(home, ".bashrc"))).toBe(false);
  fs.rmdirSync(path.join(cwd, ".heap"));
  fs.mkdirSync(path.join(cwd, ".git"));
  fs.writeFileSync(path.join(cwd, ".git/HEAD"), "ref: refs/heads/main\n");
  const nested = path.join(cwd, "nested home");
  fs.mkdirSync(nested);
  env.HOME = nested;
  cwd = nested;
  expect(heap("shell", "install", "bash").status).toBe(1);
  expect(fs.readdirSync(nested)).toEqual([]);
});
