import { stripVTControlCharacters } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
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
    '{"type":"module","version":"0.6.17"}',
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
process.exit(spawnSync("python3",["-IS",scripts,"--distribution",...process.argv.slice(2)],{stdio:"inherit"}).status??1);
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

function invoke(args: string[], input = "") {
  return spawnSync(
    process.execPath,
    [entry, "--prefix", prefix, "--bin-dir", bin, ...args],
    {
      encoding: "utf8",
      cwd: root,
      input,
      env: { HOME: home, PATH: fake + ":/usr/bin:/bin" },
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
  for (const file of [rc, config])
    expect(fs.readFileSync(file, "utf8")).toContain(second.current);
  expect(cli(["--rollback"]).current).toBe(first.current);
  for (const file of [rc, config])
    expect(fs.readFileSync(file, "utf8")).toContain(first.current);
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

it("preserves a new shell block with user suffix across failed uninstall and retry", () => {
  cli(["--shell", "bash"]);
  cli(["--shell", "zsh"]);
  const rc = path.join(home, ".bashrc");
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
  expect(fs.readFileSync(rc, "utf8")).toBe("# user suffix\n");
});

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
      expect(plain).toContain("codex     yes  no      absent");
      expect(plain).toContain("Confirm changes? [y/N]:");
      if (colored) {
        expect(output).toContain("\x1b[32myes");
        expect(output).toContain("\x1b[2mproject only");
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
