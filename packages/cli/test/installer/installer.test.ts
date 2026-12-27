import { stripVTControlCharacters } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { discoverInstallation } from "../../src/installer/discovery.js";
import ts from "typescript";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const root = fs.mkdtempSync("/tmp/heap installer ");
const payload = path.join(root, "distribution/payload");
const entry = path.join(payload, "dist/installer/index.js");
const fake = path.join(root, "tools");
let home: string;
let prefix: string;
let bin: string;

beforeAll(() => {
  // Exercise the source without requiring a root build or modifying dist.
  for (const file of [
    ...fs
      .readdirSync("src/installer")
      .filter((f) => f.endsWith(".ts"))
      .map((f) => "installer/" + f),
    "utils/atomic-write.ts",
  ]) {
    const out = path.join(payload, "dist", file.replace(/\.ts$/, ".js"));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(
      out,
      ts.transpileModule(fs.readFileSync("src/" + file, "utf8"), {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
        },
      }).outputText,
    );
  }
  for (const dir of ["cli-internal", "trellis/scripts"]) {
    fs.cpSync(
      "src/templates/" + dir,
      path.join(payload, "dist/templates", dir),
      { recursive: true },
    );
  }
  fs.writeFileSync(
    path.join(payload, "package.json"),
    '{"name":"@sparkuru/heap","type":"module","version":"0.6.17"}',
  );
  fs.writeFileSync(path.join(payload, "BUILD_ID"), "test-build");
  fs.mkdirSync(path.join(payload, "bin"));
  fs.symlinkSync("heap.js", path.join(payload, "bin/heap"));
  fs.writeFileSync(
    path.join(payload, "bin/heap.js"),
    `#!/usr/bin/env node
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const scripts=fileURLToPath(new URL("../dist/templates/trellis/scripts/heap.py",import.meta.url));
if(!scripts.startsWith(process.cwd()+"/"))process.exit(19);
import fs from "node:fs";
const status = spawnSync("python3",["-IS",scripts,"--distribution",...process.argv.slice(2)],{stdio:"inherit"}).status??1;
const fault = process.env.HOME + "/fail-after-" + process.argv[4];
if (!status && process.argv[3] === "install" && fs.existsSync(fault)) {
  if (fs.readFileSync(fault, "utf8") === "edit")
    fs.appendFileSync(process.env.HOME + "/.codex/hooks.json", "// external edit");
  console.error("injected failure after write");
  process.exit(20);
}
process.exit(status);
`,
    { mode: 0o755 },
  );
  fs.mkdirSync(fake);
  for (const name of ["codex", "omp"])
    fs.writeFileSync(
      path.join(fake, name),
      '#!/bin/sh\ntouch "$HOME/executed"\n',
      { mode: 0o755 },
    );
});
beforeEach(() => {
  home = fs.mkdtempSync(path.join(root, "home "));
  prefix = path.join(home, "app dir");
  bin = path.join(home, "bin");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function invoke(args: string[], input = "", env: NodeJS.ProcessEnv = {}) {
  return spawnSync(
    process.execPath,
    [entry, "--prefix", prefix, "--bin-dir", bin, ...args],
    {
      encoding: "utf8",
      cwd: root,
      input,
      env: { ...env, HOME: home, PATH: fake + ":/usr/bin:/bin" },
    },
  );
}
function cli(args: string[], ok = true) {
  const r = invoke(["--json", "--yes", ...args]);
  expect(r.status, r.stderr + r.stdout).toBe(ok ? 0 : 1);
  const output = JSON.parse(r.stdout);
  expect(output.success).toBe(ok);
  return output;
}

it("inspects without running host binaries or creating files, requires consent", () => {
  fs.mkdirSync(path.join(home, ".claude"), { mode: 0o700 });
  const result = cli(["--inspect"]);
  expect(result.platforms).toHaveLength(6);
  expect(result.platforms).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: "codex",
        executable: path.join(fake, "codex"),
        configured: false,
        authorization: "unknown",
      }),
      expect.objectContaining({
        id: "claude",
        executable: null,
        configured: true,
      }),
      expect.objectContaining({ id: "omp", supported: false }),
    ]),
  );
  expect(JSON.parse(invoke(["--json"]).stdout).success).toBe(false);
  cli(["--integrations", "omp"], false);
  cli(["--upgrade", "--rollback"], false);
  expect(invoke([], "1\nnone\nn\n").status).toBe(1);
  expect(fs.readdirSync(home)).toEqual([".claude"]);
});

it("accepts a menu selection and leaves hosts alone on repeated --yes", () => {
  const r = invoke([], "1\nnone\ny\n");
  expect(r.status, r.stderr).toBe(0);
  const before = fs.readlinkSync(path.join(prefix, "current"));
  cli([]);
  expect(fs.readlinkSync(path.join(prefix, "current"))).toBe(before);
  expect(fs.readdirSync(home).sort()).toEqual(["app dir", "bin"]);
});

it("keeps runtime links relative and updates real hooks across switches", () => {
  const config = path.join(home, ".codex/hooks.json");
  fs.mkdirSync(path.dirname(config), { mode: 0o700 });
  fs.writeFileSync(config, '{"custom":1}', { mode: 0o600 });
  const first = cli(["--integrations", "auto"]);
  expect(first.integrations).toEqual(["codex"]);
  expect(fs.existsSync(path.join(home, "executed"))).toBe(false);
  const knowledge = path.join(home, ".heap/notes");
  fs.writeFileSync(knowledge, "keep");
  const current = path.join(prefix, "current");
  expect(fs.readlinkSync(path.join(current, "bin/heap"))).toBe("heap.js");
  const second = cli(["--upgrade"]);
  expect(second.current).not.toBe(first.current);
  checkManaged(config, second.current);
  expect(cli(["--rollback"]).current).toBe(first.current);
  checkManaged(config, first.current);
  fs.unlinkSync(path.join(bin, "heap"));
  cli(["--repair"]);
  expect(fs.realpathSync(path.join(bin, "heap"))).toBe(
    fs.realpathSync(path.join(current, "bin/heap")),
  );
  cli(["--manage", "--integrations", "none"]);
  expect(JSON.parse(fs.readFileSync(config, "utf8"))).toEqual({ custom: 1 });
  cli(["--uninstall"]);
  expect(fs.readFileSync(knowledge, "utf8")).toBe("keep");
  expect(fs.existsSync(prefix)).toBe(false);
}, 30000);

it("preserves linked Claude settings across managed switches", () => {
  const dots = path.join(home, "dotfiles");
  const claude = path.join(home, ".claude");
  for (const dir of [dots, claude]) {
    fs.mkdirSync(dir);
    fs.chmodSync(dir, 0o775);
  }
  const settings = path.join(claude, "settings.json");
  fs.writeFileSync(path.join(dots, "settings.json"), '{"custom":1}');
  fs.symlinkSync("../dotfiles/settings.json", settings);
  fs.chmodSync(settings, 0o664);

  const first = cli(["--integrations", "claude"]);
  const second = cli(["--upgrade"]);
  checkManaged(settings, second.current);
  expect(cli(["--rollback"]).current).toBe(first.current);
  checkManaged(settings, first.current);
  cli(["--uninstall"]);
  expect(fs.readlinkSync(settings)).toBe("../dotfiles/settings.json");
  expect(JSON.parse(fs.readFileSync(settings, "utf8"))).toEqual({ custom: 1 });
  expect(fs.statSync(settings).mode & 0o777).toBe(0o664);
}, 30000);

it.each(["missing", "settings.json", "."])(
  "rejects unsafe Claude settings link to %s before installing hosts",
  (link) => {
    const settings = path.join(home, ".claude/settings.json");
    fs.mkdirSync(path.dirname(settings));
    fs.symlinkSync(link, settings);
    cli(["--integrations", "codex,claude"], false);
    expect(fs.readlinkSync(settings)).toBe(link);
    expect(fs.existsSync(path.join(home, ".codex"))).toBe(false);
  },
);

it("refuses foreign links, unsafe ancestors, and unowned installations", () => {
  fs.symlinkSync(root, prefix);
  cli([], false);
  fs.unlinkSync(prefix);
  fs.mkdirSync(bin);
  const entry = path.join(bin, "heap");
  fs.symlinkSync("missing", entry);
  cli([], false);
  expect(fs.readlinkSync(entry)).toBe("missing");
  fs.unlinkSync(entry);
  fs.mkdirSync(prefix);
  fs.writeFileSync(path.join(prefix, "user"), "keep");
  cli(["--uninstall"], false);
  cli([], false);
  expect(fs.readdirSync(prefix)).toEqual(["user"]);
});

it("restores the previous integration if a later update fails and preserves edited files", () => {
  const initial = cli(["--integrations", "codex"]);
  const config = path.join(home, ".codex/hooks.json");
  const original = fs.readFileSync(config, "utf8");
  fs.mkdirSync(path.join(home, ".claude"), { mode: 0o700 });
  fs.writeFileSync(path.join(home, ".claude/settings.json"), "{invalid", {
    mode: 0o600,
  });
  cli(["--upgrade", "--integrations", "claude"], false);
  expect(cli(["--inspect"]).current).toBe(initial.current);
  expect(fs.readFileSync(config, "utf8")).toBe(original);
  const edited = original.replace("--distribution", "--edited");
  expect(edited).not.toBe(original);
  fs.writeFileSync(config, edited);
  cli(["--uninstall"], false);
  expect(fs.readFileSync(config, "utf8")).toBe(edited);
  expect(fs.existsSync(path.join(bin, "heap"))).toBe(true);
}, 20000);

it("never activates or deletes a changed rollback candidate", () => {
  const first = cli([]);
  const custom = path.join(prefix, "versions", first.current, "keep");
  cli(["--upgrade"]);
  fs.writeFileSync(custom, "user data");
  cli(["--rollback"], false);
  expect(cli(["--uninstall"]).warnings.join(" ")).toContain("Preserved");
  expect(fs.readFileSync(custom, "utf8")).toBe("user data");
});

it("rejects installation media and replaceable directories, accepts a private group", () => {
  const safe = prefix;
  prefix = path.join(path.dirname(payload), "nested/app");
  cli([], false);
  prefix = safe;
  bin = path.join(path.dirname(payload), "tools");
  cli([], false);
  expect(fs.existsSync(bin)).toBe(false);
  bin = path.join(home, "bin");
  fs.mkdirSync(bin);
  fs.chmodSync(bin, 0o777);
  cli([], false);
  fs.chmodSync(bin, 0o775);
  expect(cli([]).installed).toBe(true);
});

it("preselects supported tools only after detection, reports builds and approval guidance", () => {
  const preview = invoke([], "1\n\nn\n");
  expect(preview.stdout).not.toContain("\x1b");
  expect(preview.stdout).not.toContain(fake);
  expect(preview.stdout).toContain("add codex");
  expect(preview.stdout).not.toContain("add omp");
  expect(preview.stdout).toContain("BUILD_ID test-build");
  expect(fs.readdirSync(home)).toEqual([]);
  const result = cli(["--integrations", "codex"]);
  expect(result.next_steps.join(" ")).toContain("/hooks");
  const status = cli(["--inspect"]);
  expect(status.previous).toEqual(status.incoming);
  expect(status.buildId).toBe("test-build");
  expect(status.platforms[0].integration).toBe("installed");
  const config = path.join(home, ".codex/hooks.json");
  const before = fs.statSync(config);
  cli(["--manage", "--integrations", "codex,claude"]);
  expect(fs.statSync(config).ino).toBe(before.ino);
  const extra = path.join(prefix, "current", "unexpected");
  fs.writeFileSync(extra, "changed");
  expect(cli(["--inspect"]).platforms[0].integration).toBe("needs_update");
  fs.unlinkSync(extra);
  fs.writeFileSync(config, "{}");
  expect(cli(["--inspect"]).platforms[0].integration).toBe("conflict");
  expect(fs.existsSync(path.join(home, "executed"))).toBe(false);
});

it("reports obsolete Python and missing Git without creating state", () => {
  const python = path.join(home, "python3");
  fs.writeFileSync(python, "#!/bin/sh\necho 3.8.18\n", { mode: 0o755 });
  const result = spawnSync(process.execPath, [entry, "--inspect", "--json"], {
    encoding: "utf8",
    env: { HOME: home, PATH: home },
  });
  expect(JSON.parse(result.stdout).prerequisites).toMatchObject({
    pythonOk: false,
    ready: false,
    git: null,
    pythonVersion: "3.8.18",
  });
  expect(fs.readdirSync(home)).toEqual(["python3"]);
});

it("serializes host changes across prefixes and rejects a second owner", () => {
  const lock = path.join(home, ".heap-installer-hosts.lock");
  fs.mkdirSync(lock);
  cli(["--integrations", "codex"], false);
  expect(fs.existsSync(path.join(home, ".codex/hooks.json"))).toBe(false);
  fs.rmdirSync(lock);
  cli(["--integrations", "codex"]);
  const prior = fs.readFileSync(path.join(home, ".codex/hooks.json"));
  prefix += "-other";
  bin += "-other";
  cli(["--integrations", "codex"], false);
  expect(fs.readFileSync(path.join(home, ".codex/hooks.json"))).toEqual(prior);
});

function runDirectory(args: string[], input = "") {
  return spawnSync(process.execPath, [entry, ...args], {
    encoding: "utf8",
    cwd: home,
    input,
    env: { HOME: home, PATH: fake + ":/usr/bin:/bin" },
  });
}

const duplicate = "~/cargo/bin/heap";
it.each([
  { prefill: false, answer: "", keep: false },
  { prefill: false, answer: "2", keep: true },
  { prefill: true, answer: "yes", keep: false },
  { prefill: true, answer: "n", keep: true },
])(
  "resolves duplicate heap (prefill=$prefill, keep=$keep)",
  ({ prefill, answer, keep }) => {
    const dir = duplicate + "/./";
    const result = runDirectory(
      prefill ? ["--dir", dir] : [],
      (prefill ? "" : dir + "\n") + answer + "\nnone\ny\n",
    );
    expect(result.status, result.stderr + result.stdout).toBe(0);
    const output = result.stdout;
    if (prefill) expect(output).not.toContain("Install directory");
    else
      expect(output).toMatch(
        /Heap will be installed as <directory>\/heap\.\s+Install directory/,
      );
    expect(output).toContain(
      "This will install Heap at ~/cargo/bin/heap/heap.",
    );
    expect(output).toContain("Did you mean ~/cargo/bin/heap instead?");
    expect(output).toContain("Yes, use ~/cargo/bin (default)");
    expect(output).toContain("No, keep ~/cargo/bin/heap");
    const target = keep ? duplicate + "/heap" : duplicate;
    expect(output).toContain("Executable: " + target + "\n");
    const file = path.join(home, target.slice(2));
    expect(fs.lstatSync(file).isFile()).toBe(true);
    expect(fs.readlinkSync(path.join(home, ".local/bin/heap"))).toBe(file);
    const repeat = runDirectory(["--dir", path.dirname(file)], "none\nn\n");
    expect(repeat.stdout).not.toContain("Did you mean");
    expect(repeat.stderr).toContain("Cancelled");
  },
);

it.each(["", "~/tools", "~/myheap"])(
  "skips duplicate heap choice for '%s'",
  (dir) => {
    const result = runDirectory([], dir + "\nnone\nn\n");
    expect(result.stdout).not.toContain("Did you mean");
    expect(result.stdout).toContain(
      "Executable: " + (dir || "~/.local/bin") + "/heap",
    );
    expect(result.stderr).toContain("Cancelled");
    expect(fs.readdirSync(home)).toEqual([]);
  },
);

it.each([
  ["", "Confirmation required"],
  ["oops\nnone\ny\n", "Invalid choice"],
  ["1\nnone\nn\n", "Cancelled"],
])("leaves HOME untouched on duplicate heap refusal (%s)", (input, error) => {
  const result = runDirectory(["--dir", duplicate], input);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(error);
  expect(fs.readdirSync(home)).toEqual([]);
});

it("keeps duplicate heap literal during inspection, JSON and unattended installation", () => {
  const args = ["--dir", duplicate];
  const launcher = path.join(home, "cargo/bin/heap/heap");
  const inspect = runDirectory([...args, "--inspect"]);
  expect(inspect.status, inspect.stderr).toBe(0);
  expect(inspect.stdout).toContain("Executable: ~/cargo/bin/heap/heap");
  expect(inspect.stdout).not.toContain("Did you mean");
  const json = runDirectory([...args, "--json"]);
  expect(JSON.parse(json.stdout)).toMatchObject({ success: false, launcher });
  expect(fs.readdirSync(home)).toEqual([]);
  const installed = runDirectory([...args, "--yes", "--json"]);
  expect(JSON.parse(installed.stdout)).toMatchObject({
    success: true,
    launcher,
  });
  expect(fs.readlinkSync(path.join(home, ".local/bin/heap"))).toBe(launcher);
});

it("previews piped installation and self-uninstall before any write", () => {
  const env = { HOME: home, PATH: fake + ":/usr/bin:/bin" };
  const run = (input: string) =>
    spawnSync(process.execPath, [entry], { encoding: "utf8", input, env });
  const declined = run("~/my tools\n\n\n");
  expect(declined.status).toBe(1);
  expect(declined.stdout).not.toContain("Choose [install]");
  expect(declined.stdout).toContain("none (CLI only)");
  expect(declined.stdout).toContain(
    "Command: ~/.local/bin/heap\n    → ~/my tools/heap",
  );
  expect(fs.readdirSync(home)).toEqual([]);
  const result = run("~/my tools\nnone\ny\n");
  expect(result.status, result.stderr).toBe(0);
  const runtime = path.join(home, ".heap/runtime");
  const commandDir = path.join(home, ".local/bin");
  const command = path.join(commandDir, "heap");
  const launcher = path.join(home, "my tools/heap");
  expect(fs.readlinkSync(command)).toBe(launcher);
  const current = fs.readlinkSync(path.join(runtime, "current"));
  const upgrade = spawnSync(process.execPath, [entry, "--upgrade"], {
    encoding: "utf8",
    env,
    input: "\n",
  });
  expect(upgrade.status).toBe(1);
  expect(upgrade.stdout).toMatch(
    /Installed:[\s\S]*Review: upgrade[\s\S]*my tools\/heap[\s\S]*Target:[\s\S]*Confirm changes/,
  );
  expect(upgrade.stderr).toContain("Cancelled");
  expect(fs.readlinkSync(path.join(runtime, "current"))).toBe(current);
  const uninstall = spawnSync(
    process.execPath,
    [
      path.join(runtime, "current/dist/installer/index.js"),
      "--uninstall",
      "--prefix",
      runtime,
      "--bin-dir",
      commandDir,
    ],
    { encoding: "utf8", env, input: "\n" },
  );
  expect(uninstall.status, uninstall.stderr).toBe(1);
  expect(uninstall.stdout).toMatch(
    /Remove managed[\s\S]*my tools\/heap[\s\S]*Keep user data[\s\S]*Confirm changes/,
  );
  expect(uninstall.stderr).toContain("Cancelled");
  expect(fs.readlinkSync(command)).toBe(launcher);
  expect(fs.statSync(launcher).isFile()).toBe(true);
});

it.each(["batch", "long", "invalid", "dumb"])(
  "handles the directory menu on a PTY (%s)",
  (mode) => {
    const dir =
      mode === "long" ? "~/" + "路".repeat(40) + "/bin/heap" : duplicate;
    const result = spawnSync(
      "python3",
      [
        "-IS",
        path.resolve("test/installer/terminal.py"),
        "36",
        process.execPath,
        entry,
      ],
      {
        cwd: root,
        env: {
          HOME: home,
          PATH: fake + ":/usr/bin:/bin",
          TERM: mode === "dumb" ? "dumb" : "xterm",
          DIRECTORY_MENU: mode,
          INSTALL_DIR: dir,
        },
        encoding: "utf8",
        timeout: 15000,
      },
    );
    const output = stripVTControlCharacters(result.stdout);
    expect(result.stderr, output).toBe("");
    expect(result.status).toBe(1);
    expect(fs.readdirSync(home)).toEqual([]);
    if (mode === "invalid") {
      expect(output).toContain("Invalid choice");
      expect(output).not.toContain("Review: install");
      return;
    }
    if (mode === "dumb") {
      expect(output).toContain("2. No, keep ~/cargo/bin/heap");
    } else if (mode === "long") {
      expect(output).toContain("Did you mean " + dir + " instead?");
      expect(output).toMatch(/❯ No, keep …路{1,6}\/bin\/heap/);
      expect(output).toMatch(/❯ Yes, use …路{1,8}\/bin/g);
    } else {
      expect(output).toContain("❯ Yes, use ~/cargo/bin");
      expect(output).toContain("❯ No, keep ~/cargo/bin/heap");
    }
    expect(output).toContain(
      "Executable: " + (mode === "long" ? dir : dir + "/heap") + "\r\n",
    );
  },
);

it.each([
  { columns: 72, term: "xterm", noColor: false, cancel: false },
  { columns: 36, term: "xterm", noColor: false, cancel: false },
  { columns: 36, term: "dumb", noColor: false, cancel: false },
  { columns: 48, term: "xterm", noColor: true, cancel: false },
  { columns: 48, term: "xterm", noColor: true, cancel: true },
])(
  "redraws editable paths and cancels safely on a $columns-column $term PTY (cancel=$cancel)",
  ({ columns, term, noColor, cancel }) => {
    const result = spawnSync(
      "python3",
      [
        "-IS",
        path.resolve("test/installer/terminal.py"),
        String(columns),
        process.execPath,
        entry,
      ],
      {
        cwd: root,
        env: {
          HOME: home,
          PATH: fake + ":/usr/bin:/bin",
          TERM: term,
          ...(noColor ? { NO_COLOR: "1" } : {}),
          ...(cancel ? { CANCEL: "1" } : {}),
        },
        encoding: "utf8",
        timeout: 15000,
      },
    );
    const output = result.stdout;
    expect(result.status, result.stderr + output).toBe(1);
    expect(result.stderr, output).toBe("");
    const colored = !noColor && term !== "dumb";
    if (!colored) {
      for (const sequence of output.split("\x1b[").slice(1))
        expect(sequence).not.toMatch(/^[\d;]*m/);
    }
    expect(output).not.toContain("> ~/bad");
    if (term !== "dumb")
      expect(output).toMatch(/Install directory[^\r\n]*: ~\/bad(?!x)/);
    expect(output).toContain("Cancelled");
    if (!cancel) {
      const plain = stripVTControlCharacters(output);
      expect(plain).toMatch(
        columns >= 58
          ? /Codex +✓ Installed +Missing +○ Not configured/
          : /Codex +Yes +No +○ Not configured/,
      );
      expect(plain).not.toContain("Host approval");
      expect(plain).toContain("Confirm changes? [y/N]:");
      if (colored) {
        expect(output).toContain(
          columns >= 58 ? "\x1b[32m✓ Installed" : "\x1b[32mYes",
        );
        expect(output).toContain("\x1b[90mProject only");
        expect(output).toContain("\x1b[1mChanges:");
        expect(output).toContain("\x1b[33mAdd to PATH:");
      }
      expect(output).toMatch(
        new RegExp(
          "Executable: +~/" + (term === "dumb" ? "bad" : "bca") + "a{80}/heap",
        ),
      );
      expect(output).toContain("Command: ~/.local/bin/heap");
      expect(output).toContain("Runtime: ~/.heap/runtime");
      if (term !== "dumb") expect(plain).toContain("add claude");
    }
    expect(fs.readdirSync(home)).toEqual([]);
  },
  20000,
);

function standalone(dir: string): string {
  fs.mkdirSync(path.join(dir, "bin"), { recursive: true });
  fs.mkdirSync(path.join(dir, "dist/cli"), { recursive: true });
  fs.copyFileSync(
    path.join(payload, "package.json"),
    path.join(dir, "package.json"),
  );
  fs.writeFileSync(path.join(dir, "BUILD_ID"), "previous-build");
  fs.writeFileSync(path.join(dir, "dist/cli/index.js"), "");
  fs.writeFileSync(
    path.join(dir, "bin/heap.js"),
    '#!/bin/sh\ntouch "$HOME/executed"\n',
    { mode: 0o755 },
  );
  fs.symlinkSync("heap.js", path.join(dir, "bin/heap"));
  return path.join(dir, "bin/heap");
}

it("shows the development link before actions and keeps it when installing alongside", () => {
  bin = path.join(home, ".local/bin");
  fs.mkdirSync(bin, { recursive: true });
  const dir = path.join(home, "repo/debug/dist");
  const pkg = path.join(dir, "build");
  standalone(pkg);
  fs.symlinkSync("build", path.join(dir, "current"));
  const link = path.join(bin, "heap");
  const target = path.join(dir, "current/bin/heap");
  fs.symlinkSync(target, link);
  const r = spawnSync(process.execPath, [entry], {
    encoding: "utf8",
    env: { HOME: home, PATH: bin + ":/usr/bin:/bin" },
    input: "\n\n",
  });
  expect(r.status, r.stderr).toBe(0);
  expect(r.stdout).toMatch(
    /development[\s\S]*previous-build[\s\S]*heap setup[\s\S]*Install directory/,
  );
  expect(r.stdout).toContain("→ ~/repo/debug/dist/current/bin/heap");
  expect(r.stdout).toContain("Proposed: ~/.local/bin/heap");
  expect(r.stdout).toContain("Press Enter to keep");
  expect(r.stdout).toContain("--prefix and --bin-dir");
  expect(r.stdout + r.stderr).not.toMatch(/Refusing|Protected|Type replace/);
  const status = cli(["--inspect"]);
  expect(status.linkTarget).toBe(target);
  expect(status.plannedTarget).toBe(path.join(prefix, "current/bin/heap"));
  expect(status.installation).toMatchObject({ kind: "development", root: pkg });
  expect(status.conflict).toContain(link);
  expect(status.next_steps.join(" ")).toContain("--bin-dir");
  cli([], false);
  expect(invoke([], "1\nreplace\nnone\ny\n").status).toBe(1);
  expect(fs.existsSync(prefix)).toBe(false);
  const parallel = invoke([], "1\nchange\n~/tools\nnone\ny\n");
  expect(parallel.status, parallel.stderr).toBe(0);
  expect(parallel.stdout).toContain(
    "Executable: ~/tools/heap\n    → ~/app dir/current/bin/heap",
  );
  expect(fs.existsSync(path.join(home, "tools/heap"))).toBe(true);
  expect(fs.readlinkSync(link)).toBe(target);
  expect(fs.existsSync(path.join(home, "executed"))).toBe(false);
});

it("requires explicit replacement and confirmation, leaves a restorable link", () => {
  fs.mkdirSync(bin);
  const link = path.join(bin, "heap");
  const target = standalone(path.join(home, "standalone"));
  fs.symlinkSync(target, link);
  cli([], false);
  const launcher = target + ".js";
  expect(invoke([], "1\nreplace\nnone\ny\n").status).toBe(1);
  expect(fs.readlinkSync(link)).toBe(target);
  fs.copyFileSync(path.join(payload, "bin/heap.js"), launcher);
  expect(invoke([], "1\nreplace\nnone\nn\n").status).toBe(1);
  expect(fs.readdirSync(bin)).toEqual(["heap"]);
  expect(fs.readlinkSync(link)).toBe(target);
  const result = invoke([], "1\nreplace\nnone\ny\n");
  expect(result.status, result.stderr).toBe(0);
  expect(discoverInstallation(home, link).kind).toBe("managed");
  cli(["--uninstall"]);
  const files = fs.readdirSync(bin);
  expect(files).toHaveLength(1);
  const backup = path.join(bin, files[0]);
  expect(result.stderr).toContain(files[0]);
  expect(fs.readlinkSync(backup)).toBe(target);
  expect(fs.existsSync(path.join(home, "executed"))).toBe(false);
});

it("protects ordinary files and links managed by another prefix", () => {
  fs.mkdirSync(bin);
  const link = path.join(bin, "heap");
  fs.writeFileSync(link, "keep");
  expect(cli(["--inspect"]).installation.kind).toBe("foreign");
  expect(invoke([], "1\nreplace\nnone\ny\n").status).toBe(1);
  expect(fs.readFileSync(link, "utf8")).toBe("keep");
  fs.unlinkSync(link);
  cli([]);
  const original = fs.readlinkSync(link);
  prefix += "-second";
  expect(cli(["--inspect"]).installation.kind).toBe("managed");
  expect(invoke([], "1\nreplace\nnone\ny\n").status).toBe(1);
  expect(fs.readlinkSync(link)).toBe(original);
});

it("allows only intact active self-management with the recorded paths", () => {
  const active = cli(["--integrations", "claude"]);
  const dir = path.join(prefix, "versions", active.current);
  const manage = (action: string, dest = bin, reviewed?: string) =>
    spawnSync(
      process.execPath,
      [
        path.join(dir, "dist/installer/index.js"),
        action,
        "--yes",
        "--json",
        "--prefix",
        prefix,
        "--bin-dir",
        dest,
        "--integrations",
        "codex",
      ],
      {
        encoding: "utf8",
        env: {
          HOME: home,
          PATH: "/usr/bin:/bin",
          HEAP_SETUP_REVIEWED_CHANGES: reviewed,
        },
      },
    );
  expect(manage("--manage", bin + "-other").status).toBe(1);
  expect(manage("--upgrade").status).toBe(1);
  const settings = path.join(home, ".claude/settings.json");
  const before = fs.readFileSync(settings);
  const stale = manage("--manage", bin, "add codex");
  expect(stale.status).toBe(1);
  expect(JSON.parse(stale.stdout).error).toContain("Configuration changed");
  expect(fs.readFileSync(settings)).toEqual(before);
  expect(fs.existsSync(path.join(home, ".codex/hooks.json"))).toBe(false);
  const result = manage("--manage", bin, "add codex,remove claude");
  expect(result.status, result.stdout).toBe(0);
  expect(JSON.parse(result.stdout).integrations).toEqual(["codex"]);
  fs.writeFileSync(path.join(dir, "changed"), "");
  expect(manage("--manage").status).toBe(1);
});

const script = "dist/templates/trellis/scripts/heap.py";

function checkManaged(file: string, version: string) {
  const stable = path.join(prefix, "current", script);
  expect(fs.readFileSync(file, "utf8")).toContain(stable);
  expect(fs.realpathSync(stable)).toBe(
    path.join(prefix, "versions", version, script),
  );
}

function development(hosts: string[]) {
  bin = path.join(home, ".local/bin");
  fs.mkdirSync(bin, { recursive: true });
  const checkout = path.join(home, "checkout");
  const dist = path.join(checkout, "debug/dist");
  const name = "aaaaaaaaaaaa-abcdef";
  const pkg = path.join(dist, name);
  fs.cpSync(payload, pkg, { recursive: true, verbatimSymlinks: true });
  fs.mkdirSync(path.join(pkg, "dist/cli"));
  fs.writeFileSync(path.join(pkg, "dist/cli/index.js"), "");
  fs.writeFileSync(path.join(pkg, "BUILD_ID"), "aaaaaaaaaaaa\n");
  fs.writeFileSync(path.join(checkout, "debug/pack.mjs"), "");
  fs.mkdirSync(path.join(checkout, "packages/cli"), { recursive: true });
  fs.copyFileSync(
    path.join(pkg, "package.json"),
    path.join(checkout, "packages/cli/package.json"),
  );
  const env = { HOME: home, PATH: "/usr/bin:/bin" };
  expect(spawnSync("git", ["init", "-q", checkout], { env }).status).toBe(0);
  const current = path.join(dist, "current");
  const link = path.join(bin, "heap");
  const target = path.join(current, "bin/heap");
  fs.symlinkSync(name, current);
  fs.symlinkSync(target, link);
  for (const id of hosts) {
    const result = spawnSync(
      process.execPath,
      [link, "integration", "install", id],
      { cwd: pkg, env, encoding: "utf8" },
    );
    expect(result.status, result.stderr).toBe(0);
  }
  // Any accidental execution during discovery or recovery would leave evidence.
  fs.writeFileSync(
    path.join(pkg, script),
    "from pathlib import Path\n(Path.home() / 'executed').touch()\nraise SystemExit(1)\n",
  );
  return { checkout, current, link, target, pkg };
}

it("transfers only confirmed development bindings and follows formal upgrade and rollback offline", () => {
  const { checkout, current, link, target, pkg } = development([
    "codex",
    "opencode",
  ]);
  const args = ["--takeover-dev", "--integrations", "codex,opencode"];
  cli([], false);
  cli(["--takeover-dev", "--upgrade"], false);
  expect(invoke([...args, "--json"]).status).toBe(1);
  expect(invoke(args, "n\n").status).toBe(1);
  expect(
    cli(["--takeover-dev", "--integrations", "codex"], false).error,
  ).toContain("opencode");
  expect(fs.readlinkSync(link)).toBe(target);
  expect(fs.existsSync(prefix)).toBe(false);
  const first = cli(args);
  expect(first.transfers).toEqual(["codex", "opencode"]);
  expect(fs.readlinkSync(first.backup)).toBe(target);
  expect(fs.readlinkSync(current)).toBe(path.basename(pkg));
  const files = [
    ".codex/hooks.json",
    ".heap/integrations/codex.owner.json",
    ".config/opencode/plugins/heap-private.js",
  ].map((name) => path.join(home, name));
  const verify = (version: string) => {
    for (const file of files) checkManaged(file, version);
    expect(fs.realpathSync(link)).toBe(
      path.join(prefix, "versions", version, "bin/heap.js"),
    );
    expect(cli(["--inspect"]).platforms[0].integration).toBe("installed");
  };
  fs.unlinkSync(current);
  fs.symlinkSync("cccccccccccc-abcdef", current);
  fs.renameSync(checkout, checkout + "-offline");
  verify(first.current);
  const next = cli(["--upgrade"]);
  expect(next.integrations).toEqual(["codex", "opencode"]);
  expect(next.current).not.toBe(first.current);
  verify(next.current);
  expect(cli(["--rollback"]).current).toBe(first.current);
  verify(first.current);
  expect(fs.existsSync(path.join(home, "executed"))).toBe(false);
}, 30000);

it("restores formatted development hooks byte for byte when a later integration fails", () => {
  const { link, target } = development(["codex"]);
  const files = [
    ".codex/hooks.json",
    ".heap/integrations/codex.owner.json",
  ].map((name) => path.join(home, name));
  const hooks = JSON.parse(fs.readFileSync(files[0], "utf8"));
  const formatted = JSON.stringify(hooks, null, 2)
    .replaceAll("/debug/", "\\/debug\\/")
    .replace('"command":', '/* keep this comment */ "command":');
  fs.writeFileSync(files[0], formatted + "\n");
  fs.appendFileSync(files[1], "\n\n");
  const originals = files.map((file) => fs.readFileSync(file));
  fs.mkdirSync(path.join(home, ".claude"));
  fs.writeFileSync(path.join(home, ".claude/settings.json"), "{invalid");
  const result = cli(
    ["--takeover-dev", "--integrations", "codex,claude"],
    false,
  );
  expect(result.error).toContain("integration install claude");
  expect(result.warnings.join(" ")).not.toContain("Recovery failed");
  expect(files.map((file) => fs.readFileSync(file))).toEqual(originals);
  expect(fs.readlinkSync(link)).toBe(target);
  expect(fs.readdirSync(bin)).toEqual(["heap"]);
  expect(fs.existsSync(prefix)).toBe(false);
  expect(fs.existsSync(path.join(home, "executed"))).toBe(false);
}, 15000);

it("rejects unselected, edited and foreign hooks and an indirect development link", () => {
  const { link, target, checkout } = development(["codex"]);
  const config = path.join(home, ".codex/hooks.json");
  const receipt = path.join(home, ".heap/integrations/codex.owner.json");
  const args = ["--takeover-dev", "--integrations", "codex"];
  expect(cli(["--takeover-dev"], false).error).toContain("codex");
  const before = fs.readFileSync(config, "utf8");
  fs.writeFileSync(config, "{}");
  cli(args, false);
  expect(fs.readFileSync(config, "utf8")).toBe("{}");
  fs.writeFileSync(config, before);
  for (const file of [receipt, config])
    fs.writeFileSync(
      file,
      fs.readFileSync(file, "utf8").replaceAll(checkout, checkout + "-other"),
    );
  expect(cli(args, false).error).toContain("Foreign");
  expect(fs.readlinkSync(link)).toBe(target);
  fs.unlinkSync(link);
  const alias = path.join(home, "alias");
  fs.symlinkSync(target, alias);
  fs.symlinkSync(alias, link);
  expect(cli(args, false).error).toContain("verified development link");
  expect(fs.existsSync(prefix)).toBe(false);
  expect(fs.existsSync(path.join(home, "executed"))).toBe(false);
}, 15000);

it.each(["codex", "opencode"])(
  "recovers a completed %s write even when the child exits with an error",
  (id) => {
    const { link, target } = development(["codex", "opencode"]);
    const files = [
      ".codex/hooks.json",
      ".heap/integrations/codex.owner.json",
      ".config/opencode/plugins/heap-private.js",
      ".heap/integrations/opencode.owner.json",
    ].map((name) => path.join(home, name));
    const originals = files.map((file) => fs.readFileSync(file));
    fs.writeFileSync(path.join(home, "fail-after-" + id), "");
    const result = cli(
      ["--takeover-dev", "--integrations", "codex,opencode"],
      false,
    );
    expect(result.error).toContain("injected failure after write");
    expect(files.map((file) => fs.readFileSync(file))).toEqual(originals);
    expect(fs.readlinkSync(link)).toBe(target);
    expect(fs.existsSync(prefix)).toBe(false);
  },
  15000,
);

it("keeps concurrent edits and recovery evidence after a failed child write", () => {
  const { link, target } = development(["codex"]);
  fs.writeFileSync(path.join(home, "fail-after-codex"), "edit");
  const result = cli(["--takeover-dev", "--integrations", "codex"], false);
  expect(result.error).toContain("injected failure after write");
  expect(result.warnings.join(" ")).toContain("Retained for recovery");
  expect(
    fs.readFileSync(path.join(home, ".codex/hooks.json"), "utf8"),
  ).toContain("// external edit");
  expect(fs.readlinkSync(link)).toBe(target);
  expect(fs.readdirSync(path.join(prefix, "versions"))).toHaveLength(1);
});

it("removes a new hook and receipt after a post-write failure", () => {
  fs.writeFileSync(path.join(home, "fail-after-codex"), "");
  expect(cli(["--integrations", "codex"], false).error).toContain(
    "injected failure after write",
  );
  expect(fs.existsSync(path.join(home, ".codex/hooks.json"))).toBe(false);
  expect(
    fs.existsSync(path.join(home, ".heap/integrations/codex.owner.json")),
  ).toBe(false);
  expect(fs.existsSync(prefix)).toBe(false);
});
