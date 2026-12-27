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
  expect(invoke([], "1\nnone\nnone\nn\n").status).toBe(1);
  expect(fs.readdirSync(home)).toEqual([".claude"]);
});

it("accepts a menu selection and leaves hosts alone on repeated --yes", () => {
  const r = invoke([], "1\nnone\nnone\ny\n");
  expect(r.status, r.stderr).toBe(0);
  const before = fs.readlinkSync(path.join(prefix, "current"));
  cli([]);
  expect(fs.readlinkSync(path.join(prefix, "current"))).toBe(before);
  expect(fs.readdirSync(home).sort()).toEqual(["app dir", "bin"]);
});

it("keeps runtime links relative and updates real hooks across switches", () => {
  const rc = path.join(home, ".zshrc");
  fs.writeFileSync(rc, "# custom", { mode: 0o600 });
  const config = path.join(home, ".codex/hooks.json");
  fs.mkdirSync(path.dirname(config), { mode: 0o700 });
  fs.writeFileSync(config, '{"custom":1}', { mode: 0o600 });
  const first = cli(["--integrations", "auto", "--shell", "zsh"]);
  expect(first.integrations).toEqual(["codex"]);
  expect(fs.existsSync(path.join(home, "executed"))).toBe(false);
  const knowledge = path.join(home, ".heap/notes");
  fs.writeFileSync(knowledge, "keep");
  const current = path.join(prefix, "current");
  expect(fs.readlinkSync(path.join(current, "bin/heap"))).toBe("heap.js");
  const second = cli(["--upgrade"]);
  expect(second.current).not.toBe(first.current);
  for (const file of [rc, config]) checkManaged(file, second.current);
  expect(cli(["--rollback"]).current).toBe(first.current);
  for (const file of [rc, config]) checkManaged(file, first.current);
  fs.unlinkSync(path.join(bin, "heap"));
  cli(["--repair"]);
  expect(fs.realpathSync(path.join(bin, "heap"))).toBe(
    fs.realpathSync(path.join(current, "bin/heap")),
  );
  cli(["--manage", "--integrations", "none"]);
  expect(JSON.parse(fs.readFileSync(config, "utf8"))).toEqual({ custom: 1 });
  cli(["--uninstall"]);
  expect(fs.readFileSync(rc, "utf8")).toBe("# custom");
  expect(fs.readFileSync(knowledge, "utf8")).toBe("keep");
  expect(fs.existsSync(prefix)).toBe(false);
}, 30000);

it("preserves linked shell and Claude settings across managed switches", () => {
  const dots = path.join(home, "dotfiles");
  const claude = path.join(home, ".claude");
  for (const dir of [dots, claude]) {
    fs.mkdirSync(dir);
    fs.chmodSync(dir, 0o775);
  }
  const rc = path.join(home, ".zshrc");
  const settings = path.join(claude, "settings.json");
  fs.writeFileSync(path.join(dots, "zshrc"), "# custom");
  fs.writeFileSync(path.join(dots, "settings.json"), '{"custom":1}');
  fs.symlinkSync("dotfiles/zshrc", rc);
  fs.symlinkSync("../dotfiles/settings.json", settings);
  for (const file of [rc, settings]) fs.chmodSync(file, 0o664);

  const first = cli(["--integrations", "claude", "--shell", "zsh"]);
  const second = cli(["--upgrade"]);
  for (const file of [rc, settings]) checkManaged(file, second.current);
  expect(cli(["--rollback"]).current).toBe(first.current);
  for (const file of [rc, settings]) checkManaged(file, first.current);
  cli(["--uninstall"]);
  expect(fs.readlinkSync(rc)).toBe("dotfiles/zshrc");
  expect(fs.readlinkSync(settings)).toBe("../dotfiles/settings.json");
  expect(fs.readFileSync(rc, "utf8")).toBe("# custom");
  expect(JSON.parse(fs.readFileSync(settings, "utf8"))).toEqual({ custom: 1 });
  for (const file of [rc, settings])
    expect(fs.statSync(file).mode & 0o777).toBe(0o664);
}, 30000);

it.each(["missing", ".bashrc", "."])(
  "rejects unsafe rc link to %s before installing hosts",
  (link) => {
    const rc = path.join(home, ".bashrc");
    fs.symlinkSync(link, rc);
    cli(["--integrations", "codex", "--shell", "bash"], false);
    expect(fs.readlinkSync(rc)).toBe(link);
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
  const initial = cli(["--integrations", "codex", "--shell", "bash"]);
  const rc = path.join(home, ".bashrc");
  const config = path.join(home, ".codex/hooks.json");
  const original = fs.readFileSync(config, "utf8");
  fs.mkdirSync(path.join(home, ".claude"), { mode: 0o700 });
  fs.writeFileSync(path.join(home, ".claude/settings.json"), "{invalid", {
    mode: 0o600,
  });
  cli(["--upgrade", "--integrations", "claude"], false);
  expect(cli(["--inspect"]).current).toBe(initial.current);
  expect(fs.readFileSync(config, "utf8")).toBe(original);
  fs.writeFileSync(
    rc,
    fs.readFileSync(rc, "utf8").replace("__heap_refresh", "edited"),
  );
  cli(["--uninstall"], false);
  expect(fs.readFileSync(rc, "utf8")).toContain("edited");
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
  const preview = invoke([], "1\n\n\nn\n");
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
  cli(["--manage", "--shell", "bash"]);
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
  cli(["--shell", "bash"], false);
  expect(fs.existsSync(path.join(home, ".bashrc"))).toBe(false);
  fs.rmdirSync(lock);
  cli(["--shell", "bash"]);
  const prior = fs.readFileSync(path.join(home, ".bashrc"));
  prefix += "-other";
  bin += "-other";
  cli(["--shell", "bash"], false);
  expect(fs.readFileSync(path.join(home, ".bashrc"))).toEqual(prior);
});

it.each([false, true])(
  "preserves a new shell block with user suffix across failed uninstall and retry (linked %s)",
  (linked) => {
    cli(["--shell", "bash"]);
    cli(["--shell", "zsh"]);
    const rc = path.join(home, ".bashrc");
    if (linked) {
      fs.renameSync(rc, path.join(home, "bashrc"));
      fs.symlinkSync("bashrc", rc);
      fs.chmodSync(rc, 0o664);
    }
    fs.appendFileSync(rc, "# user suffix\n");
    const before = fs.readFileSync(rc);
    fs.chmodSync(bin, 0o500);
    cli(["--uninstall"], false);
    fs.chmodSync(bin, 0o700);
    expect(fs.readFileSync(rc)).toEqual(before);
    const failure = spawnSync(
      process.execPath,
      [entry, "--prefix", prefix, "--uninstall", "--yes", "--json"],
      {
        encoding: "utf8",
        env: { HOME: home, PATH: "/usr/bin:/bin", ZDOTDIR: root },
      },
    );
    expect(JSON.parse(failure.stdout).error).toContain("shell uninstall zsh");
    expect(fs.readFileSync(rc)).toEqual(before);
    cli(["--uninstall"]);
    if (linked) {
      expect(fs.readlinkSync(rc)).toBe("bashrc");
      expect(fs.statSync(rc).mode & 0o777).toBe(0o664);
    }
    expect(fs.readFileSync(rc, "utf8")).toBe("# user suffix\n");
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
      expect(output).toMatch(/Program directory[^\r\n]*: ~\/bad(?!x)/);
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
          "Program: +~/" + (term === "dumb" ? "bad" : "bca") + "a{80}\\r?\\n",
        ),
      );
      expect(output).toMatch(/Executable:\s+~\/bin\/heap/);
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
    input: "1\n\n\n\n",
  });
  expect(r.status, r.stderr).toBe(0);
  expect(r.stdout).toMatch(
    /development[\s\S]*previous-build[\s\S]*heap setup[\s\S]*Choose/,
  );
  expect(r.stdout).toContain("→ ~/repo/debug/dist/current/bin/heap");
  expect(r.stdout).toContain("→ ~/.local/opt/heap/current/bin/heap");
  expect(r.stdout).toContain("Press Enter to keep");
  expect(r.stdout).toContain("Type change");
  expect(r.stdout + r.stderr).not.toMatch(/Refusing|Protected|Type replace/);
  const status = cli(["--inspect"]);
  expect(status.linkTarget).toBe(target);
  expect(status.plannedTarget).toBe(path.join(prefix, "current/bin/heap"));
  expect(status.installation).toMatchObject({ kind: "development", root: pkg });
  expect(status.conflict).toContain(link);
  expect(status.next_steps.join(" ")).toContain("--bin-dir");
  cli([], false);
  expect(invoke([], "1\nreplace\nnone\nnone\ny\n").status).toBe(1);
  expect(fs.existsSync(prefix)).toBe(false);
  const parallel = invoke([], "1\nchange\n~/tools\nnone\nnone\ny\n");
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
  expect(invoke([], "1\nreplace\nnone\nnone\ny\n").status).toBe(1);
  expect(fs.readlinkSync(link)).toBe(target);
  fs.copyFileSync(path.join(payload, "bin/heap.js"), launcher);
  expect(invoke([], "1\nreplace\nnone\nnone\nn\n").status).toBe(1);
  expect(fs.readdirSync(bin)).toEqual(["heap"]);
  expect(fs.readlinkSync(link)).toBe(target);
  const result = invoke([], "1\nreplace\nnone\nnone\ny\n");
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
  expect(invoke([], "1\nreplace\nnone\nnone\ny\n").status).toBe(1);
  expect(fs.readFileSync(link, "utf8")).toBe("keep");
  fs.unlinkSync(link);
  cli([]);
  const original = fs.readlinkSync(link);
  prefix += "-second";
  expect(cli(["--inspect"]).installation.kind).toBe("managed");
  expect(invoke([], "1\nreplace\nnone\nnone\ny\n").status).toBe(1);
  expect(fs.readlinkSync(link)).toBe(original);
});

it("allows only intact active self-management with the recorded paths", () => {
  const active = cli(["--shell", "zsh"]);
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
        "--shell",
        "bash",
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
  const zsh = path.join(home, ".zshrc");
  const before = fs.readFileSync(zsh);
  const stale = manage("--manage", bin, "add bash");
  expect(stale.status).toBe(1);
  expect(JSON.parse(stale.stdout).error).toContain("Configuration changed");
  expect(fs.readFileSync(zsh)).toEqual(before);
  expect(fs.existsSync(path.join(home, ".bashrc"))).toBe(false);
  const result = manage("--manage", bin, "add bash,remove zsh");
  expect(result.status, result.stdout).toBe(0);
  expect(JSON.parse(result.stdout).shells).toEqual(["bash"]);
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
      [
        link,
        ["bash", "zsh"].includes(id) ? "shell" : "integration",
        "install",
        id,
      ],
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
    "bash",
    "zsh",
  ]);
  const args = [
    "--takeover-dev",
    "--integrations",
    "codex,opencode",
    "--shell",
    "bash,zsh",
  ];
  cli([], false);
  cli(["--takeover-dev", "--upgrade"], false);
  expect(invoke([...args, "--json"]).status).toBe(1);
  expect(invoke(args, "n\n").status).toBe(1);
  expect(cli(args.slice(0, 3), false).error).toContain("bash");
  expect(fs.readlinkSync(link)).toBe(target);
  expect(fs.existsSync(prefix)).toBe(false);
  const first = cli(args);
  expect(first.transfers).toEqual(["codex", "opencode", "bash", "zsh"]);
  expect(fs.readlinkSync(first.backup)).toBe(target);
  expect(fs.readlinkSync(current)).toBe(path.basename(pkg));
  const files = [
    ".codex/hooks.json",
    ".heap/integrations/codex.owner.json",
    ".config/opencode/plugins/heap-private.js",
    ".bashrc",
    ".zshrc",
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
  expect(next.shells).toEqual(["bash", "zsh"]);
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

it.each(["codex", "bash"])(
  "recovers a completed %s write even when the child exits with an error",
  (id) => {
    const { link, target } = development(["codex", "bash"]);
    const files = [
      ".codex/hooks.json",
      ".heap/integrations/codex.owner.json",
      ".bashrc",
    ].map((name) => path.join(home, name));
    const originals = files.map((file) => fs.readFileSync(file));
    fs.writeFileSync(path.join(home, "fail-after-" + id), "");
    const result = cli(
      ["--takeover-dev", "--integrations", "codex", "--shell", "bash"],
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

it.each(["bash", "zsh"])(
  "restores disabled %s after a failed takeover write",
  (shell) => {
    const { link, target } = development([shell]);
    const rc = path.join(home, "." + shell + "rc");
    fs.appendFileSync(rc, "# user suffix\n");
    const before = fs.readFileSync(rc);
    fs.writeFileSync(path.join(home, "fail-after-" + shell), "");
    const result = invoke(
      ["--yes", "--json", "--takeover-dev", "--shell", shell],
      "",
      { HEAP_SHELL_DISABLE: "1" },
    );
    const report = JSON.parse(result.stdout);
    expect(report.error).toContain("injected failure after write");
    expect(report.warnings.join(" ")).not.toContain("Recovery failed");
    expect(fs.readFileSync(rc)).toEqual(before);
    expect(fs.readlinkSync(link)).toBe(target);
    expect(fs.existsSync(prefix)).toBe(false);
  },
);

it("removes a newly installed disabled shell after a failed write", () => {
  fs.writeFileSync(path.join(home, "fail-after-bash"), "");
  const result = invoke(["--yes", "--json", "--shell", "bash"], "", {
    HEAP_SHELL_DISABLE: "1",
  });
  expect(JSON.parse(result.stdout).error).toContain(
    "injected failure after write",
  );
  expect(fs.existsSync(path.join(home, ".bashrc"))).toBe(false);
  expect(fs.existsSync(prefix)).toBe(false);
});
