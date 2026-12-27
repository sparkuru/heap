import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { discoverInstallation } from "../../src/installer/discovery.js";

const root = fs.mkdtempSync("/tmp/heap launcher ");
const template = path.join(root, "template");
const installer = "dist/installer/index.js";
const script = "dist/templates/trellis/scripts/heap.py";
const copy = { recursive: true, verbatimSymlinks: true };
let home: string;
let payload: string;
let prefix: string;
let receipt: string;
let bin: string;
let entry: string;
let dir: string;
let launcher: string;

beforeAll(() => {
  // Use the working tree even when the checkout has an older dist.
  const sources = fs
    .readdirSync("src/installer")
    .filter((name) => name.endsWith(".ts"))
    .map((name) => "installer/" + name);
  for (const file of [...sources, "utils/atomic-write.ts"]) {
    const out = path.join(template, "dist", file.replace(/\.ts$/, ".js"));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const { outputText } = ts.transpileModule(
      fs.readFileSync("src/" + file, "utf8"),
      {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
        },
      },
    );
    fs.writeFileSync(out, outputText);
  }
  for (const name of ["cli-internal", "trellis/scripts"]) {
    fs.cpSync(
      "src/templates/" + name,
      path.join(template, "dist/templates", name),
      copy,
    );
  }
  fs.copyFileSync("package.json", path.join(template, "package.json"));
  fs.writeFileSync(path.join(template, "BUILD_ID"), "first");
  fs.mkdirSync(path.join(template, "bin"));
  fs.copyFileSync("bin/heap.js", path.join(template, "bin/heap.js"));
  fs.chmodSync(path.join(template, "bin/heap.js"), 0o755);
  fs.symlinkSync("heap.js", path.join(template, "bin/heap"));
  fs.mkdirSync(path.join(template, "dist/cli"));
  // Make the running build observable. Delegate probes and hooks to Heap.
  fs.writeFileSync(
    path.join(template, "dist/cli/index.js"),
    `
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
if (process.argv[2] === "--version") {
  console.log(fs.readFileSync(new URL("../../BUILD_ID", import.meta.url), "utf8"));
} else {
  const file = fileURLToPath(new URL("../../${script}", import.meta.url));
  process.exitCode = spawnSync("python3", ["-IS", file, "--distribution", ...process.argv.slice(2)], {stdio:"inherit"}).status ?? 1;
}
`,
  );
});

beforeEach(() => {
  const sandbox = fs.mkdtempSync(path.join(root, "case "));
  payload = path.join(sandbox, "archive/payload");
  fs.cpSync(template, payload, copy);
  home = path.join(sandbox, "home");
  fs.mkdirSync(home);
  prefix = path.join(home, ".heap/runtime");
  receipt = path.join(prefix, ".heap-installer.json");
  bin = path.join(home, ".local/bin");
  entry = path.join(bin, "heap");
  dir = path.join(home, "cargo tools/bin");
  launcher = path.join(dir, "heap");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function environment(): NodeJS.ProcessEnv {
  return {
    HOME: home,
    PATH: [bin, path.dirname(process.execPath), "/usr/bin", "/bin"].join(":"),
  };
}

interface Report {
  success: boolean;
  current: string;
  error: string;
  backup: string;
}

function cli(
  args: string[] = [],
  ok = true,
  source = payload,
  nodeArgs: string[] = [],
): Report {
  const result = spawnSync(
    process.execPath,
    [...nodeArgs, path.join(source, installer), "--json", "--yes", ...args],
    {
      cwd: home,
      env: environment(),
      encoding: "utf8",
    },
  );
  expect(result.status, result.stderr + result.stdout).toBe(ok ? 0 : 1);
  const report: Report = JSON.parse(result.stdout);
  expect(report.success).toBe(ok);
  return report;
}

function checkEntries(id: string, build: string, file = launcher): void {
  expect(fs.lstatSync(file).isFile()).toBe(true);
  if (file !== entry) expect(fs.readlinkSync(entry)).toBe(file);
  for (const command of new Set([entry, file])) {
    expect(discoverInstallation(home, command)).toMatchObject({
      kind: "managed",
      prefix,
      binDir: bin,
      launcher: file,
      root: path.join(prefix, "versions", id),
      buildId: build,
    });
    const result = spawnSync(command, ["--version"], {
      env: environment(),
      cwd: home,
      encoding: "utf8",
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe(build);
  }
}

function absent(file: string): void {
  expect(fs.lstatSync(file, { throwIfNoEntry: false })).toBeUndefined();
}

it("installs one regular executable by default without a self-link or extra program tree", () => {
  const first = cli();
  expect(first).toMatchObject({ prefix, executable: entry, launcher: entry });
  checkEntries(first.current, "first", entry);
  expect(fs.readdirSync(path.join(home, ".local"))).toEqual(["bin"]);
  expect(fs.readdirSync(bin)).toEqual(["heap"]);
  cli(["--uninstall"]);
  absent(entry);
});

it("reuses the receipted directory and refuses an implicit move", () => {
  const first = cli(["--dir", dir]);
  expect(first).toMatchObject({ prefix, executable: entry, launcher });
  const before = fs.readFileSync(receipt, "utf8");
  expect(JSON.parse(before)).toMatchObject({
    format: 1,
    home,
    prefix,
    binDir: bin,
    launcher,
  });
  expect(cli().current).toBe(first.current);
  expect(cli(["--dir", dir]).current).toBe(first.current);
  const other = path.join(home, "other");
  cli(["--dir", other], false);
  absent(path.join(other, "heap"));
  expect(fs.readFileSync(receipt, "utf8")).toBe(before);
  expect(fs.readdirSync(dir)).toEqual(["heap"]);
  expect(fs.readdirSync(path.join(home, ".local"))).toEqual(["bin"]);
  fs.rmSync(path.dirname(payload), { recursive: true });
  checkEntries(first.current, "first");
});

it.each(["default", "custom"])(
  "repairs a missing %s launcher at its recorded path",
  (layout) => {
    const custom = layout === "custom";
    const file = custom ? launcher : entry;
    cli(custom ? ["--dir", dir] : []);
    fs.unlinkSync(file);
    const repaired = cli(["--repair"]);
    checkEntries(repaired.current, "first", file);
  },
);

it("keeps a legacy default receipt and its original link across maintenance", () => {
  const legacy = path.join(home, ".local/opt/heap");
  const first = cli(["--prefix", legacy]);
  expect(cli()).toMatchObject({ prefix: legacy, current: first.current });
  expect(cli(["--upgrade"]).current).not.toBe(first.current);
  expect(cli(["--rollback"]).current).toBe(first.current);
  expect(fs.readlinkSync(entry)).toBe(path.join(legacy, "current/bin/heap"));
  expect(discoverInstallation(home, entry)).toMatchObject({
    kind: "managed",
    prefix: legacy,
  });
  absent(prefix);
  cli(["--uninstall"]);
  absent(entry);
});

it.each(["--prefix", "--bin-dir"])("rejects --dir with %s", (option) => {
  cli(["--dir", dir, option, path.join(home, "legacy")], false);
  expect(fs.readdirSync(home)).toEqual([]);
});

it.each(["command", "launcher"])(
  "protects an occupied %s before publishing either entry",
  (which) => {
    const occupied = which === "command" ? entry : launcher;
    fs.mkdirSync(path.dirname(occupied), { recursive: true });
    fs.writeFileSync(occupied, "mine");
    cli(["--dir", dir], false);
    expect(fs.readFileSync(occupied, "utf8")).toBe("mine");
    absent(occupied === entry ? launcher : entry);
    absent(receipt);
  },
);

it("rejects launcher directories inside user data or the installation media", () => {
  for (const unsafe of [
    path.join(home, ".heap/notes"),
    path.dirname(payload),
  ]) {
    cli(["--dir", unsafe], false);
    absent(path.join(unsafe, "heap"));
  }
  absent(entry);
  absent(receipt);
});

it.each([".heap-installer-hosts.lock", ".heap-installer-hosts.lock/bin"])(
  "reserves the host lock tree against --dir ~/%s",
  (relative) => {
    cli(["--dir", path.join(home, relative)], false);
    absent(path.join(home, ".heap-installer-hosts.lock"));
    absent(entry);
    absent(receipt);
  },
);

it.each(["launcher", "link", "receipt"])(
  "refuses maintenance after a changed %s",
  (changed) => {
    cli(["--dir", dir]);
    const foreign = path.join(home, "mine");
    fs.writeFileSync(foreign, "keep");
    if (changed === "launcher") fs.appendFileSync(launcher, "\n# edited\n");
    if (changed === "link") {
      fs.unlinkSync(entry);
      fs.symlinkSync(foreign, entry);
    }
    if (changed === "receipt") {
      const state = JSON.parse(fs.readFileSync(receipt, "utf8"));
      fs.writeFileSync(
        receipt,
        JSON.stringify({ ...state, launcher: foreign }),
      );
    }
    const snapshot = () => [
      fs.readlinkSync(entry),
      fs.readlinkSync(path.join(prefix, "current")),
      ...[receipt, launcher, foreign].map((file) =>
        fs.readFileSync(file, "utf8"),
      ),
    ];
    const before = snapshot();
    for (const action of ["--upgrade", "--repair", "--uninstall"]) {
      cli([action], false);
      expect(snapshot()).toEqual(before);
    }
  },
);

it("restores the active build and both entries when receipt publication fails", () => {
  const first = cli(["--dir", dir]);
  const before = fs.readFileSync(receipt);
  fs.writeFileSync(path.join(payload, "BUILD_ID"), "second");
  // Fail only the final atomic rename, after the new current link is visible.
  const fault = path.join(home, "fault.cjs");
  fs.writeFileSync(
    fault,
    `
const fs = require("node:fs");
const rename = fs.renameSync;
fs.renameSync = (from, to) => {
  if (to === ${JSON.stringify(receipt)} &&
      fs.readlinkSync(${JSON.stringify(path.join(prefix, "current"))}) !== "versions/${first.current}")
    throw new Error("receipt publish failed");
  return rename(from, to);
};
`,
  );
  expect(
    cli(["--upgrade"], false, payload, ["--require", fault]).error,
  ).toContain("receipt publish failed");
  expect(fs.readFileSync(receipt)).toEqual(before);
  expect(fs.readdirSync(path.join(prefix, "versions"))).toEqual([
    first.current,
  ]);
  checkEntries(first.current, "first");
});

it("switches both entries and managed hooks, then self-uninstalls offline without deleting user data", () => {
  const hooks = path.join(home, ".codex/hooks.json");
  fs.mkdirSync(path.dirname(hooks), { mode: 0o700 });
  fs.writeFileSync(hooks, '{"custom":1}', { mode: 0o600 });
  const first = cli(["--dir", dir, "--integrations", "codex"]);
  const notes = path.join(home, ".heap/notes");
  const sibling = path.join(dir, "other");
  for (const file of [notes, sibling]) fs.writeFileSync(file, "keep");
  fs.writeFileSync(path.join(payload, "BUILD_ID"), "second");
  const stable = path.join(prefix, "current", script);
  for (const [action, build] of [
    ["--upgrade", "second"],
    ["--rollback", "first"],
  ]) {
    const { current } = cli([action]);
    if (action === "--rollback") expect(current).toBe(first.current);
    checkEntries(current, build);
    expect(fs.readFileSync(hooks, "utf8")).toContain(stable);
    expect(fs.realpathSync(stable)).toBe(
      path.join(prefix, "versions", current, script),
    );
  }
  fs.rmSync(path.dirname(payload), { recursive: true });
  const active = path.join(prefix, "versions", first.current);
  const paths = ["--prefix", prefix, "--bin-dir", bin];
  cli(["--manage", ...paths, "--integrations", "codex"], true, active);
  cli(["--uninstall", ...paths], true, active);
  for (const file of [
    entry,
    launcher,
    receipt,
    active,
    path.join(home, ".heap/integrations/codex.owner.json"),
  ])
    absent(file);
  expect(JSON.parse(fs.readFileSync(hooks, "utf8"))).toEqual({ custom: 1 });
  for (const file of [notes, sibling])
    expect(fs.readFileSync(file, "utf8")).toBe("keep");
}, 30000);

function developmentLink(): {
  checkout: string;
  current: string;
  version: string;
  target: string;
} {
  const checkout = path.join(home, "checkout");
  const dist = path.join(checkout, "debug/dist");
  const version = "aaaaaaaaaaaa-abcdef";
  const pkg = path.join(dist, version);
  const current = path.join(dist, "current");
  const target = path.join(current, "bin/heap");
  fs.cpSync(template, pkg, copy);
  fs.writeFileSync(path.join(pkg, "BUILD_ID"), "aaaaaaaaaaaa");
  fs.writeFileSync(path.join(checkout, "debug/pack.mjs"), "");
  fs.mkdirSync(path.join(checkout, "packages/cli"), { recursive: true });
  fs.copyFileSync(
    "package.json",
    path.join(checkout, "packages/cli/package.json"),
  );
  fs.mkdirSync(path.join(checkout, ".git"));
  fs.writeFileSync(path.join(checkout, ".git/HEAD"), "ref: refs/heads/main\n");
  fs.symlinkSync(version, current);
  fs.mkdirSync(bin, { recursive: true });
  fs.symlinkSync(target, entry);
  return { checkout, current, version, target };
}

it("takes over a verified development link only on request and keeps its backup", () => {
  const { checkout, current, version, target } = developmentLink();
  cli([], false);
  expect(fs.readlinkSync(entry)).toBe(target);
  const installed = cli(["--takeover-dev"]);
  expect(fs.readlinkSync(installed.backup)).toBe(target);
  expect(fs.readlinkSync(current)).toBe(version);
  fs.renameSync(checkout, checkout + "-offline");
  checkEntries(installed.current, "first", entry);
});

it.skipIf(!fs.existsSync("/proc/self/fd"))(
  "keeps the development link when closing the default takeover launcher fails",
  () => {
    const { current, version, target } = developmentLink();
    const fault = path.join(home, "close-fault.cjs");
    fs.writeFileSync(
      fault,
      `
const fs = require("node:fs");
const path = require("node:path");
const close = fs.closeSync;
fs.closeSync = (fd) => {
  const file = fs.readlinkSync("/proc/self/fd/" + fd);
  // The descriptor may still name the temporary file or the published entry.
  const written = path.dirname(file) === ${JSON.stringify(bin)} && fs.fstatSync(fd).size > 0;
  close(fd);
  if (written) {
    fs.closeSync = close;
    throw new Error("launcher close failed");
  }
};
`,
    );
    const result = cli(["--takeover-dev"], false, payload, [
      "--require",
      fault,
    ]);
    expect(result.error).toContain("launcher close failed");
    expect(fs.readlinkSync(entry)).toBe(target);
    expect(fs.readlinkSync(current)).toBe(version);
    expect(discoverInstallation(home, entry).kind).toBe("development");
    expect(fs.readdirSync(bin)).toEqual(["heap"]);
    absent(receipt);
  },
);
