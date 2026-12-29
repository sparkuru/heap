import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { emptyTaskJson } from "../../src/utils/task-json.js";

const entry = path.resolve("src/templates/trellis/scripts/heap.py");
let home: string;
let cwd: string;
let env: NodeJS.ProcessEnv;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-plan-"));
  cwd = path.join(home, "business");
  fs.mkdirSync(cwd);
  env = {
    HOME: home,
    USERPROFILE: home,
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: "1",
  };
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function run(args: string[], input = "", status = 0) {
  const result = spawnSync(
    "python3",
    ["-IS", entry, "--distribution", ...args],
    {
      cwd,
      env,
      input,
      encoding: "utf8",
    },
  );
  expect(result.status, result.stderr).toBe(status);
  expect(result.stderr).not.toContain("Traceback");
  return result.stdout.trim();
}

function init(plan: object, status = 0) {
  return run(
    ["init-private", "--plan"],
    JSON.stringify({ version: 1, ...plan }),
    status,
  );
}

function probe() {
  return JSON.parse(run(["probe"])) as {
    knowledge_root: string;
    project_id: string;
    state_root: string;
  };
}

function git(dir: string, ...args: string[]) {
  return execFileSync("git", args, { cwd: dir, env, encoding: "utf8" });
}

it("records the selected knowledge in private Git and appends only missing spec files", () => {
  git(cwd, "init", "-q");
  fs.mkdirSync(path.join(cwd, ".trellis"));
  fs.writeFileSync(path.join(cwd, ".trellis/workflow.md"), "team");
  git(cwd, "add", ".");
  const index = fs.readFileSync(path.join(cwd, ".git/index"));
  const name = "00-bootstrap-guidelines";
  const task = emptyTaskJson({
    id: name,
    name,
    title: "Review evidence",
    relatedFiles: ["prd.md"],
  });
  const plan = {
    user: "dev",
    spec: { "后端/index.md": "规范\n" },
    workflow: "自选 ./.heap/bin/heap\n",
    mainline: "Evidence\n",
    bootstrap: { task, prd: "Review" },
  };
  init(plan);
  const { knowledge_root: root, state_root: state } = probe();
  const show = (file: string) => git(root, "show", "HEAD:" + file);
  const prd = `tasks/${name}/prd.md`;
  expect(fs.readFileSync(path.join(state, ".developer"), "utf8")).toContain(
    "name=dev",
  );
  expect(show("workflow.md")).toBe(plan.workflow);
  expect(show("mainline.md")).toBe(plan.mainline);
  expect(show("spec/后端/index.md")).toBe("规范\n");
  expect(show(prd)).toBe("Review");
  expect(JSON.parse(show(`tasks/${name}/task.json`))).toEqual(task);
  expect(run(["history", "status"])).toBe("");
  for (const file of [
    "workflow.md",
    "mainline.md",
    prd,
    "spec/后端/index.md",
    "extra.md",
  ]) {
    fs.writeFileSync(path.join(root, file), "edited");
  }
  init({ ...plan, spec: { "ignored.md": "ignored" } });
  run(["init-private", "another"]);
  expect(git(root, "rev-list", "--count", "HEAD")).toBe("1\n");
  expect(fs.readdirSync(path.join(root, "spec"))).toEqual(["后端"]);
  init({ append: true, spec: { ...plan.spec, "new.md": "new" } });
  expect(git(root, "diff", "--name-only", "HEAD^", "HEAD")).toBe(
    "spec/new.md\n",
  );
  expect(show("spec/new.md")).toBe("new");
  const status = run(["history", "status"]);
  expect(status).toContain("M mainline.md");
  expect(status).not.toContain("extra.md");
  for (const file of [
    "workflow.md",
    "mainline.md",
    prd,
    "spec/后端/index.md",
  ]) {
    expect(fs.readFileSync(path.join(root, file), "utf8")).toBe("edited");
  }
  expect(fs.readFileSync(path.join(cwd, ".git/index"))).toEqual(index);
  expect(fs.readdirSync(cwd).sort()).toEqual([".git", ".trellis"]);
  expect(fs.readFileSync(path.join(cwd, ".trellis/workflow.md"), "utf8")).toBe(
    "team",
  );
});

it("keeps an empty spec and native workflow across reinit and refuses linked targets", () => {
  init({ spec: {} });
  init({});
  const { knowledge_root: root } = probe();
  expect(fs.readdirSync(path.join(root, "spec"))).toEqual([]);
  expect(fs.existsSync(path.join(root, "config.yaml"))).toBe(false);
  expect(run(["workflow"])).toContain("heap context --mode packages");
  fs.symlinkSync(cwd, path.join(root, "spec/link"), "dir");
  init({ append: true, spec: { "link/escape.md": "bad" } }, 1);
  expect(fs.readdirSync(cwd)).toEqual([]);
});

it("writes validated package config atomically and reads it back through packages context", () => {
  const packages = [
    {
      name: "cli",
      path: "packages/cli",
      isSubmodule: false,
      isGitRepo: false,
    },
    {
      name: "docs",
      path: "docs-site",
      isSubmodule: true,
      isGitRepo: false,
    },
    {
      name: "sdk",
      path: "packages/sdk",
      isSubmodule: false,
      isGitRepo: true,
    },
  ];
  init({
    spec: {
      "cli/backend/index.md": "cli spec\n",
      "docs/api/index.md": "docs spec\n",
      "sdk/index.md": "sdk spec\n",
      "guides/index.md": "shared guide\n",
    },
    packages,
    defaultPackage: "cli",
  });
  const { knowledge_root: root } = probe();
  const config = fs.readFileSync(path.join(root, "config.yaml"), "utf8");
  expect(config).toContain("# Auto-detected monorepo packages");
  expect(config).toContain("packages:\n  cli:\n    path: packages/cli\n");
  expect(config).toContain(
    "  docs:\n    path: docs-site\n    type: submodule\n",
  );
  expect(config).toContain(
    "  sdk:\n    path: packages/sdk\n    git: true\n",
  );
  expect(config).toContain("default_package: cli");
  expect(git(root, "show", "HEAD:config.yaml")).toBe(config);
  expect(run(["history", "status"])).toBe("");
  expect(
    JSON.parse(run(["context", "--mode", "packages", "--json"])),
  ).toEqual({
    mode: "monorepo",
    packages: [
      {
        name: "cli",
        path: "packages/cli",
        type: "local",
        default: true,
        specLayers: ["backend"],
        isSubmodule: false,
        isGitRepo: false,
      },
      {
        name: "docs",
        path: "docs-site",
        type: "submodule",
        default: false,
        specLayers: ["api"],
        isSubmodule: true,
        isGitRepo: false,
      },
      {
        name: "sdk",
        path: "packages/sdk",
        type: "local",
        default: false,
        specLayers: [],
        isSubmodule: false,
        isGitRepo: true,
      },
    ],
    defaultPackage: "cli",
    specScope: null,
    activeTaskPackage: null,
  });
});

it("preserves an existing private config and rejects linked config targets", () => {
  init({ spec: {} });
  const { knowledge_root: root } = probe();
  const config = path.join(root, "config.yaml");
  const custom = "packages:\n  old:\n    path: old\ndefault_package: old\n";
  fs.writeFileSync(config, custom);
  const packages = [
    {
      name: "cli",
      path: "packages/cli",
      isSubmodule: false,
      isGitRepo: false,
    },
  ];
  init({
    append: true,
    packages,
    defaultPackage: "cli",
    spec: { "cli/new.md": "new" },
  });
  expect(fs.readFileSync(config, "utf8")).toBe(custom);
  expect(git(root, "show", "HEAD:spec/cli/new.md")).toBe("new");
  fs.unlinkSync(config);
  const outside = path.join(home, "outside.yaml");
  fs.writeFileSync(outside, "outside\n");
  fs.symlinkSync(outside, config, "file");
  init(
    {
      append: true,
      packages,
      defaultPackage: "cli",
      spec: { "cli/next.md": "next" },
    },
    1,
  );
  expect(fs.readFileSync(outside, "utf8")).toBe("outside\n");
  expect(fs.readlinkSync(config)).toBe(outside);
  expect(fs.existsSync(path.join(root, "spec/cli/next.md"))).toBe(false);
});

it("rejects invalid package plans before registering", () => {
  const pkg = (overrides: Record<string, unknown> = {}) => ({
    name: "cli",
    path: "packages/cli",
    isSubmodule: false,
    isGitRepo: false,
    ...overrides,
  });
  const spec = { "cli/index.md": "spec\n" };
  const valid = { spec, packages: [pkg()], defaultPackage: "cli" };
  for (const invalid of [
    { spec, packages: [pkg()] },
    { spec, defaultPackage: "cli" },
    { spec, packages: [], defaultPackage: "cli" },
    { packages: [pkg()], defaultPackage: "cli" },
    { spec, packages: [pkg({ type: "local" })], defaultPackage: "cli" },
    { spec, packages: [pkg({ name: "../x" })], defaultPackage: "../x" },
    { spec, packages: [pkg({ name: "a/b" })], defaultPackage: "a/b" },
    { spec, packages: [pkg({ name: "guides" })], defaultPackage: "guides" },
    { spec, packages: [pkg({ name: "Guides" })], defaultPackage: "Guides" },
    { spec, packages: [pkg({ name: ".hidden" })], defaultPackage: ".hidden" },
    {
      spec,
      packages: [pkg({ name: "cli\nevil: true" })],
      defaultPackage: "cli\nevil: true",
    },
    {
      spec,
      packages: [pkg({ name: "Foo" }), pkg({ name: "foo", path: "packages/other" })],
      defaultPackage: "Foo",
    },
    {
      spec,
      packages: [
        pkg({ name: "caf\u00e9", path: "packages/a" }),
        pkg({ name: "cafe\u0301", path: "packages/b" }),
      ],
      defaultPackage: "caf\u00e9",
    },
    {
      spec,
      packages: [pkg({ path: "packages/a" }), pkg({ name: "web", path: "Packages/A" })],
      defaultPackage: "cli",
    },
    { spec, packages: [pkg({ path: "../outside" })], defaultPackage: "cli" },
    { spec, packages: [pkg({ path: "packages/../cli" })], defaultPackage: "cli" },
    { spec, packages: [pkg({ path: "/abs/cli" })], defaultPackage: "cli" },
    { spec, packages: [pkg({ path: "packages//cli" })], defaultPackage: "cli" },
    { spec, packages: [pkg({ path: "packages/./cli" })], defaultPackage: "cli" },
    { spec, packages: [pkg({ path: "packages\\cli" })], defaultPackage: "cli" },
    { spec, packages: [pkg({ path: "C:/cli" })], defaultPackage: "cli" },
    { spec, packages: [pkg({ path: ".git/config" })], defaultPackage: "cli" },
    { spec, packages: [pkg({ isSubmodule: 1 })], defaultPackage: "cli" },
    {
      spec,
      packages: [pkg({ isSubmodule: true, isGitRepo: true })],
      defaultPackage: "cli",
    },
    { spec, packages: [pkg()], defaultPackage: "web" },
    { spec, packages: [pkg()], defaultPackage: "CLI" },
    { spec, packages: [pkg()], defaultPackage: "" },
    {
      spec: { "other/index.md": "outside\n" },
      packages: [pkg()],
      defaultPackage: "cli",
    },
    { ...valid, config: "hooks:\n  after_create: []\n" },
    { ...valid, packages: [pkg({ path: "packages/c\u0000li" })] },
  ])
    init(invalid, 1);
  expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
  expect(fs.readdirSync(cwd)).toEqual([]);
});

it("keeps the legacy positional user and built-in defaults", () => {
  run(["init-private", "legacy"]);
  const { knowledge_root: root, state_root: state } = probe();
  expect(fs.readFileSync(path.join(state, ".developer"), "utf8")).toContain(
    "name=legacy",
  );
  expect(git(root, "show", "HEAD:spec/backend/index.md")).not.toBe("");
});

it("rejects invalid stdin and unsafe paths before registering", () => {
  for (const invalid of [
    { version: true },
    { user: "../x" },
    { host: "codex" },
    { append: 1 },
    { workflow: null },
    { mainline: "\0" },
    { spec: [] },
    { spec: { "../escape.md": "" } },
    { spec: { "a\\b.md": "" } },
    { spec: { ".git/config.md": "" } },
    { spec: { "setup.py": "" } },
    { spec: { "a.md": "", "a.md/b.md": "" } },
    { bootstrap: { task: emptyTaskJson({ id: "../task" }), prd: "" } },
  ])
    init(invalid, 1);
  for (const input of [
    "{",
    '{"version":1,"version":1}',
    " ".repeat(16 * 1024 * 1024 + 1),
  ]) {
    run(["init-private", "--plan"], input, 1);
  }
  expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
  expect(fs.readdirSync(cwd)).toEqual([]);
});

// Kill only the isolated entry process, leaving its real filesystem state for retry.
function interrupt(plan: object, fault: string) {
  const code = `import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]).parent))
import heap
from common import private_history as history
${fault}
sys.exit(heap.main(["--distribution", "init-private", "--plan"]))`;
  const result = spawnSync("python3", ["-ISB", "-c", code, entry], {
    cwd,
    env,
    input: JSON.stringify({ version: 1, ...plan }),
    encoding: "utf8",
  });
  expect(result.status, result.stderr).toBe(73);
}

it("resumes a killed first publication and refuses changed pending files", () => {
  interrupt(
    { user: "alice", workflow: "custom", spec: { "first.md": "original" } },
    `link = os.link
def stop(src, dst):
    link(src, dst)
    if Path(dst).name == "workflow.md":
        os._exit(73)
os.link = stop`,
  );
  const { knowledge_root: root, state_root: state } = probe();
  const workflow = path.join(root, "workflow.md");
  fs.writeFileSync(workflow, "manual");
  init({}, 1);
  expect(fs.readFileSync(workflow, "utf8")).toBe("manual");
  fs.writeFileSync(workflow, "custom");
  init({});
  expect(git(root, "show", "HEAD:workflow.md")).toBe("custom");
  expect(git(root, "show", "HEAD:spec/first.md")).toBe("original");
  expect(fs.readFileSync(path.join(state, ".developer"), "utf8")).toContain(
    "name=alice",
  );
  expect(run(["history", "status"])).toBe("");
});

it("recovers a killed package config publication and refuses pending config edits", () => {
  const packages = [
    {
      name: "cli",
      path: "packages/cli",
      isSubmodule: false,
      isGitRepo: false,
    },
  ];
  interrupt(
    {
      user: "alice",
      spec: { "cli/index.md": "A" },
      packages,
      defaultPackage: "cli",
    },
    `link = os.link
def stop(src, dst):
    link(src, dst)
    if Path(dst).name == "config.yaml":
        os._exit(73)
os.link = stop`,
  );
  const { knowledge_root: root } = probe();
  const config = path.join(root, "config.yaml");
  const original = fs.readFileSync(config, "utf8");
  fs.writeFileSync(config, "manual");
  init({}, 1);
  expect(fs.readFileSync(config, "utf8")).toBe("manual");
  fs.writeFileSync(config, original);
  init({});
  expect(git(root, "show", "HEAD:config.yaml")).toBe(original);
  expect(git(root, "show", "HEAD:spec/cli/index.md")).toBe("A");
  expect(run(["history", "status"])).toBe("");
});

it("rejects a tampered pending package config before publishing", () => {
  const packages = [
    {
      name: "cli",
      path: "packages/cli",
      isSubmodule: false,
      isGitRepo: false,
    },
  ];
  interrupt(
    {
      user: "alice",
      spec: { "cli/index.md": "A" },
      packages,
      defaultPackage: "cli",
    },
    `link = os.link
def stop(src, dst):
    if Path(dst).name == "config.yaml":
        os._exit(73)
    link(src, dst)
os.link = stop`,
  );
  const { knowledge_root: root } = probe();
  const config = path.join(root, "config.yaml");
  const pending = path.join(path.dirname(root), "init-pending.json");
  const original = fs.readFileSync(pending, "utf8");
  const injected = JSON.parse(original);
  injected.files["config.yaml"] +=
    "\nhooks:\n  after_create:\n    - touch pwned\n";
  fs.writeFileSync(pending, JSON.stringify(injected));
  init({}, 1);
  expect(fs.existsSync(config)).toBe(false);
  const altered = JSON.parse(original);
  altered.packages[0].path = "packages/other";
  fs.writeFileSync(pending, JSON.stringify(altered));
  init({}, 1);
  expect(fs.existsSync(config)).toBe(false);
  fs.writeFileSync(pending, original);
  init({});
  const written = fs.readFileSync(config, "utf8");
  expect(written).not.toContain("touch pwned");
  expect(written).not.toMatch(/^hooks:/m);
  expect(written).toContain("path: packages/cli");
  expect(git(root, "show", "HEAD:config.yaml")).toBe(written);
  expect(run(["history", "status"])).toBe("");
});

it("recovers append writes and supports history retry without duplicate commits", () => {
  init({ spec: {} });
  const { knowledge_root: root } = probe();
  fs.writeFileSync(path.join(root, "spec/manual.md"), "unrelated");
  interrupt(
    { append: true, spec: { "a.md": "A", "b.md": "B" } },
    `link = os.link
def stop(src, dst):
    if Path(dst).name == "b.md":
        os._exit(73)
    link(src, dst)
os.link = stop`,
  );
  init({});
  expect(git(root, "diff", "--name-only", "HEAD^", "HEAD")).toBe(
    "spec/a.md\nspec/b.md\n",
  );
  interrupt(
    { append: true, spec: { "c.md": "C" } },
    "history.publish = lambda *args: os._exit(73)",
  );
  expect(run(["history", "status"])).toContain("Pending private commit");
  run(["history", "retry"]);
  init({});
  expect(git(root, "rev-list", "--count", "HEAD")).toBe("3\n");
  expect(git(root, "show", "HEAD:spec/c.md")).toBe("C");
  expect(run(["history", "status"])).toBe("?? spec/manual.md");
});

it("refuses incomplete knowledge without a pending record", () => {
  run(["project", "register"]);
  const { knowledge_root: root } = probe();
  fs.mkdirSync(path.join(root, "spec"), { recursive: true, mode: 0o700 });
  init({}, 1);
  expect(fs.readdirSync(root)).toEqual(["spec"]);
});

it("reports ownership and commits only files created for an attached developer", () => {
  init({ user: "alice", spec: {} });
  const { knowledge_root: root, project_id: id } = probe();
  expect(init({ user: "bob" })).toContain(
    "belongs to alice. Developer not switched to bob",
  );
  expect(init({})).not.toContain("not switched");
  expect(fs.readdirSync(path.join(root, "workspace"))).toEqual(["alice"]);
  fs.writeFileSync(path.join(root, "workflow.md"), "manual");
  git(root, "add", "workflow.md");
  cwd = path.join(home, "copy");
  fs.mkdirSync(cwd);
  run(["project", "attach", id]);
  init({ user: "bob" });
  expect(git(root, "diff", "--name-only", "HEAD^", "HEAD")).toBe(
    "workspace/bob/index.md\nworkspace/bob/journal-1.md\n",
  );
  expect(git(root, "status", "--porcelain")).toBe("M  workflow.md\n");
});
