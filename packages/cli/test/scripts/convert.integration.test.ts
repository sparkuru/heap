import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { conversionTemplates } from "../../src/commands/convert.js";
import { init } from "../../src/commands/init.js";
import { update } from "../../src/commands/update.js";

const scripts = path.resolve("src/templates/trellis/scripts");
let home: string;
let root: string;
const file = (name: string) => path.join(root, name);
const read = (name: string) => fs.readFileSync(file(name), "utf8");
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });

beforeEach(() => {
  home = fs.mkdtempSync("/tmp/heap-mode-");
  root = path.join(home, "business");
  fs.mkdirSync(root);
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.stubEnv("GIT_OPTIONAL_LOCKS", "0");
  for (const name of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
  ])
    vi.stubEnv(name, undefined);
  vi.spyOn(process, "cwd").mockImplementation(() => root);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  git("init", "-q");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

function run(...args: string[]) {
  return spawnSync(
    "python3",
    ["-IS", path.join(scripts, "heap.py"), "--distribution", ...args],
    {
      cwd: root,
      encoding: "utf8",
      input: args[0] === "convert" ? conversionTemplates() : undefined,
    },
  );
}

function success(...args: string[]) {
  const result = run(...args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as Record<string, string>;
}

function refused(...args: string[]) {
  const result = run("convert", ...args);
  expect(result.status, result.stdout).not.toBe(0);
  return result.stderr;
}

function startLocalBatch() {
  fs.mkdirSync(file(".heap/tasks/example"), { recursive: true });
  fs.writeFileSync(file(".heap/tasks/example/task.json"), '{"id":"example","status":"planning"}');
  const start = [
    "init", "--task", "example", "--source", "approval", "--scope", "test",
    "--allow", "plan",
  ];
  success("unattended", ...start);
  return start;
}

function checkpoints() {
  const directory = file(".heap/.runtime/unattended");
  return fs.readdirSync(directory).map((name) => [
    name,
    fs.readFileSync(path.join(directory, name), "utf8"),
  ]);
}

it("protects Shared claims, including revoked claims, until reconciled", async () => {
  await init({ yes: true, codex: true, user: "demo" });
  const start = startLocalBatch();
  expect(refused("--to", "private")).toContain("unattended batch");
  success("unattended", "begin", "example", "plan");
  const claimed = checkpoints();
  expect(refused("--to", "private")).toContain("unreconciled claims");
  expect(checkpoints()).toEqual(claimed);
  success("unattended", "revoke", "--reason", "stop");
  const revoked = checkpoints();
  expect(refused("--to", "private")).toContain("--evidence");
  expect(checkpoints()).toEqual(revoked);
  expect(success("probe").status).toBe("shared");

  success("unattended", ...start, "--evidence", "effects checked");
  success("unattended", "revoke", "--reason", "closed");
  const closed = checkpoints();
  fs.writeFileSync(file(".heap/scripts/heap_unattended.py"), "raise SystemExit(79)");
  const converted = success("convert", "--to", "private");
  for (const [name, data] of closed) {
    expect(fs.readFileSync(path.join(converted.backup, ".heap/.runtime/unattended", name), "utf8")).toBe(data);
  }
});

it("converts completed Shared batches but refuses damaged or in-flight checkpoints", async () => {
  await init({ yes: true, codex: true, user: "demo" });
  startLocalBatch();
  success("unattended", "begin", "example", "plan");
  success("unattended", "finish", "example", "plan", "--evidence", "done");
  const directory = file(".heap/.runtime/unattended");
  const first = path.join(directory, "000000000001.json");
  const original = fs.readFileSync(first, "utf8");
  fs.writeFileSync(first, original.replace('"scope":"test"', '"scope":"damaged"'));
  expect(refused("--to", "private")).toContain("damaged");
  fs.writeFileSync(first, original);
  const second = path.join(directory, "000000000002.json");
  const missing = path.join(directory, "000000000004.json");
  fs.renameSync(second, missing);
  expect(refused("--to", "private")).toContain("Cannot verify");
  fs.renameSync(missing, second);
  const staging = path.join(directory, "tmp-pending");
  fs.mkdirSync(staging);
  expect(refused("--to", "private")).toContain("in progress");
  fs.rmdirSync(staging);
  success("convert", "--to", "private");
});

it("blocks resume from an interrupted older conversion and preserves rollback", async () => {
  await init({ yes: true, codex: true, user: "demo" });
  startLocalBatch();
  success("unattended", "begin", "example", "plan");
  const before = checkpoints();
  // Simulate an older converter interrupted before registry publication.
  const fault = `import sys
sys.path.insert(0, sys.argv[1])
import heap
from common import conversion, identity_registry
conversion.guard_local_unattended = lambda source: None
def fail(projects):
    raise OSError("simulated publication failure")
identity_registry.save = fail
heap.main(["--distribution", "convert", "--to", "private"])`;
  const failure = spawnSync("python3", ["-ISB", "-c", fault, scripts], {
    cwd: root, encoding: "utf8", input: conversionTemplates(),
  });
  expect(failure.stderr).toContain("simulated publication failure");
  expect(refused("--resume")).toContain("unreconciled claims");
  success("convert", "--rollback", "--yes");
  expect(success("probe").status).toBe("shared");
  expect(checkpoints()).toEqual(before);
});

function sparse(name: string) {
  fs.mkdirSync(file("docs"));
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(
    file("docs/prd.md"),
    "Round trip without changing business Git",
  );
  fs.writeFileSync(file(name), "excluded");
  git("add", "--", "docs/prd.md", name);
  git(
    "-c",
    "user.name=T",
    "-c",
    "user.email=t@example.invalid",
    "commit",
    "-qm",
    "fixture",
  );
  git("sparse-checkout", "set", "--no-cone", "/docs/");
  const snapshot = () => [
    git("rev-parse", "HEAD"),
    git("symbolic-ref", "HEAD"),
    read(".git/info/sparse-checkout"),
    fs.readFileSync(file(".git/index")),
  ];
  const before = snapshot();
  return () => {
    expect(snapshot()).toEqual(before);
    expect(fs.existsSync(file(name))).toBe(false);
  };
}

it("round trips normal Codex init and mixed guidance in a docs-only checkout", async () => {
  const verify = sparse(".gitattributes");
  await init({ yes: true, codex: true, user: "alice" });
  fs.appendFileSync(file("AGENTS.md"), "my instructions\n");
  fs.writeFileSync(file(".codex/local.txt"), "mine");
  fs.writeFileSync(file(".heap/scripts/task.py"), "raise SystemExit(79)");
  fs.writeFileSync(file(".heap/config.yaml"), "task_mode: simple\n");
  fs.mkdirSync(file(".heap/tasks/example"));
  fs.writeFileSync(file(".heap/tasks/example/prd.md"), "私有知识");
  const originals = [
    "AGENTS.md",
    ".codex/hooks.json",
    ".heap/config.yaml",
    ".heap/workflow.md",
    ".heap/.developer",
    ".heap/tasks/example/prd.md",
    ".heap/workspace/alice/journal-1.md",
  ];
  const before = originals.map(read);
  const converted = success("convert", "--to", "private");
  expect(read("AGENTS.md")).toBe("my instructions\n");
  expect(read(".codex/local.txt")).toBe("mine");
  expect(fs.existsSync(file(".codex/hooks.json"))).toBe(false);
  expect(fs.existsSync(file(".heap"))).toBe(false);
  const { knowledge_root: knowledge } = success("probe");
  const workflow = fs.readFileSync(path.join(knowledge, "workflow.md"), "utf8");
  expect(workflow).toContain("Private project commands");
  expect(workflow).not.toContain("./.heap/bin/heap");
  expect(
    execFileSync(
      "git",
      ["-C", knowledge, "show", "HEAD:tasks/example/prd.md"],
      { encoding: "utf8" },
    ),
  ).toBe("私有知识");
  expect(
    fs.readFileSync(
      path.join(converted.backup, ".heap/scripts/task.py"),
      "utf8",
    ),
  ).toContain("79");
  verify();
  expect(refused("--to", "shared")).toContain("--yes");
  success("convert", "--to", "shared", "--yes");
  success("convert", "--rollback");
  expect(success("probe").project_id).toBe(converted.project_id);
  success("convert", "--to", "shared", "--yes");
  expect(originals.map(read)).toEqual(before);
  expect(read(".heap/scripts/task.py")).not.toContain("SystemExit(79)");
  execFileSync(file(".heap/bin/heap"), ["task", "list"], { cwd: root });
  verify();
});

it("exports new private data only, protects other bindings and rolls back by copy identity", async () => {
  await init({ private: true, user: "bob", yes: true });
  const project = success("probe");
  const other = path.join(home, "other");
  fs.mkdirSync(other);
  execFileSync("git", ["init", "-q", other]);
  const business = root;
  root = other;
  const attached = success("project", "attach", project.project_id);
  root = business;
  fs.writeFileSync(path.join(project.state_root, "token"), "private");
  fs.writeFileSync(path.join(project.knowledge_root, ".env"), "private");
  const secret = path.join(project.knowledge_root, "spec/credentials.json");
  fs.writeFileSync(secret, "private");
  expect(refused("--to", "shared", "--yes")).toContain("credentials");
  expect(success("probe")).toEqual(project);
  fs.unlinkSync(secret);
  fs.writeFileSync(path.join(project.knowledge_root, "spec/manual.md"), "new");
  success("convert", "--to", "shared", "--yes");
  for (const name of [".git", ".env", "token", ".runtime"])
    expect(fs.existsSync(file(".heap/" + name))).toBe(false);
  expect(read(".heap/.developer")).toContain("name=bob");
  expect(read(".heap/workflow.md")).toContain("./.heap/bin/heap");
  expect(read(".heap/spec/manual.md")).toBe("new");
  execFileSync(file(".heap/bin/heap"), ["task", "list"], { cwd: root });
  root = other;
  expect(success("probe")).toEqual(attached);
  root = business;
  fs.appendFileSync(file(".heap/spec/manual.md"), " edit");
  expect(refused("--rollback")).toContain("conflict");
  expect(read(".heap/spec/manual.md")).toBe("new edit");
  fs.writeFileSync(file(".heap/spec/manual.md"), "new");
  success("convert", "--rollback");
  expect(success("probe")).toEqual(project);
});

it("refuses sparse knowledge collisions before detaching", async () => {
  const verify = sparse(".heap/spec/excluded.md");
  await init({ private: true, yes: true });
  const before = success("probe");
  expect(refused("--to", "shared", "--yes")).toContain("sparse");
  expect(success("probe")).toEqual(before);
  verify();
});

it("refuses modified integrations and links before moving any original", async () => {
  await init({ codex: true, yes: true, user: "demo" });
  const hook = ".codex/hooks.json";
  const original = read(hook);
  fs.appendFileSync(file(hook), " edited");
  expect(refused("--to", "private")).toContain(hook);
  expect(read(hook)).toBe(original + " edited");
  fs.writeFileSync(file(hook), original);
  fs.symlinkSync(home, file(".heap/tasks/link"));
  refused("--to", "private");
  expect(read(hook)).toBe(original);
  expect(success("probe").status).toBe("shared");
});

it.each(["--resume", "--rollback"])(
  "recovers with %s after interrupted registry publication",
  async (action) => {
    await init({ yes: true, codex: true, user: "demo" });
    const fault = `import sys
sys.path.insert(0, sys.argv[1])
import heap
from common import identity_registry
def fail(projects):
    raise OSError("simulated publication failure")
identity_registry.save = fail
heap.main(["--distribution", "convert", "--to", "private"])`;
    const failure = spawnSync("python3", ["-ISB", "-c", fault, scripts], {
      cwd: root,
      encoding: "utf8",
      input: conversionTemplates(),
    });
    expect(failure.stderr).toContain("simulated publication failure");
    expect(fs.existsSync(file(".heap"))).toBe(false);
    expect(fs.existsSync(file(".gitattributes"))).toBe(false);
    fs.writeFileSync(file("AGENTS.md"), "concurrent edit");
    expect(refused(action, "--yes")).toContain("conflict");
    expect(read("AGENTS.md")).toBe("concurrent edit");
    fs.unlinkSync(file("AGENTS.md"));
    success("convert", action, "--yes");
    if (action === "--resume") success("convert", "--rollback", "--yes");
    expect(success("probe").status).toBe("shared");
    expect(read(".codex/hooks.json")).toContain("UserPromptSubmit");
  },
);

it.each(["*.png binary", "*.png binary\n", ""])(
  "restores exact tracked attributes %j and checks the index on recovery",
  async (original) => {
    const name = ".gitattributes";
    fs.writeFileSync(file(name), original);
    git("add", "--", name);
    git(
      "-c",
      "user.name=T",
      "-c",
      "user.email=t@example.invalid",
      "commit",
      "-qm",
      "attributes",
    );
    await init({ yes: true, codex: true, user: "demo" });
    const appended = read(name);
    expect(appended).toContain("merge=union");
    git("add", "--", name);
    expect(refused("--to", "private")).toContain("Staged");
    git("restore", "--staged", name);
    git("update-index", "--skip-worktree", name);
    expect(refused("--to", "private")).toContain("skip-worktree");
    git("update-index", "--no-skip-worktree", name);
    fs.appendFileSync(file(name), "# extra\n");
    expect(refused("--to", "private")).toContain(name);
    fs.writeFileSync(file(name), appended);
    const index = fs.readFileSync(file(".git/index"));
    success("convert", "--to", "private");
    expect(read(name)).toBe(original);
    expect(git("show", ":" + name)).toBe(original);
    expect(git("show", "HEAD:" + name)).toBe(original);
    expect(fs.readFileSync(file(".git/index"))).toEqual(index);
    git("update-index", "--skip-worktree", name);
    expect(refused("--rollback", "--yes")).toContain("skip-worktree");
    git("update-index", "--no-skip-worktree", name);
    success("convert", "--to", "shared", "--yes");
    expect(read(name)).toBe(appended);
    success("convert", "--rollback");
    expect(read(name)).toBe(original);
    success("convert", "--rollback", "--yes");
    expect(read(name)).toBe(appended);
  },
);

it("keeps unreceipted attributes and custom workflows across older installations", async () => {
  const template = JSON.parse(conversionTemplates()).integrations[
    ".gitattributes"
  ];
  fs.writeFileSync(file(".gitattributes"), template);
  await init({ yes: true, codex: true, user: "demo" });
  fs.mkdirSync(file(".heap/workflows"));
  fs.writeFileSync(file(".heap/workflows/mine.md"), "custom definition");
  fs.writeFileSync(file(".heap/workflow.md"), "custom ./.heap/bin/heap");
  fs.appendFileSync(file(".heap/.gitignore"), "private-extra\n");
  const ignore = read(".heap/.gitignore");
  fs.writeFileSync(file(".heap/notes.txt"), "keep");
  expect(refused("--to", "private")).toContain("notes.txt");
  fs.unlinkSync(file(".heap/notes.txt"));
  fs.writeFileSync(file(".heap/scripts/heap.py"), "# old version");
  success("convert", "--to", "private");
  const knowledge = success("probe").knowledge_root;
  expect(fs.readFileSync(path.join(knowledge, "workflow.md"), "utf8")).toBe(
    "custom ./.heap/bin/heap",
  );
  expect(
    fs.readFileSync(path.join(knowledge, "workflows/mine.md"), "utf8"),
  ).toBe("custom definition");
  expect(read(".gitattributes")).toBe(template);
  success("convert", "--to", "shared", "--yes");
  expect(read(".heap/workflow.md")).toBe("custom ./.heap/bin/heap");
  expect(read(".heap/workflows/mine.md")).toBe("custom definition");
  expect(read(".heap/.gitignore")).toBe(ignore);
  expect(read(".gitattributes")).toBe(template);
});

it("reattaches only this copy after interrupted detach and a sibling commit", async () => {
  await init({ private: true, yes: true, user: "alice" });
  const project = success("probe");
  const business = root;
  root = path.join(home, "sibling");
  fs.mkdirSync(root);
  git("init", "-q");
  const other = success("project", "attach", project.project_id);
  const sibling = root;
  root = business;
  const fault = `import sys
sys.path.insert(0, sys.argv[1])
import heap
from common import identity_registry
save = identity_registry.save
def fail(projects):
    save(projects)
    raise OSError("after detach")
identity_registry.save = fail
heap.main(["--distribution", "convert", "--to", "shared", "--yes"])`;
  const failure = spawnSync("python3", ["-ISB", "-c", fault, scripts], {
    cwd: root,
    encoding: "utf8",
    input: conversionTemplates(),
  });
  expect(failure.stderr).toContain("after detach");
  root = sibling;
  await init({ private: true, yes: true, user: "bob" });
  const log = run("history", "log");
  expect(log.status).toBe(0);
  root = business;
  expect(refused("--resume", "--yes")).toContain("changed");
  success("convert", "--rollback");
  expect(success("probe")).toEqual(project);
  expect(run("history", "log").stdout).toEqual(log.stdout);
  root = sibling;
  expect(success("probe")).toEqual(other);
});

it("keeps journal ownership through update without claiming identical user files", async () => {
  const name = ".gitattributes";
  const receipt = ".heap/.template-hashes.json";
  const baseline = () => {
    const record = JSON.parse(read(receipt)) as {
      hashes: Record<string, string>;
    };
    return record.hashes[name];
  };
  const templates = JSON.parse(conversionTemplates()) as {
    integrations: Record<string, string>;
  };
  const template = templates.integrations[name];
  fs.writeFileSync(file(name), template);
  await init({ yes: true, codex: true, user: "demo" });
  await update({ force: true });
  expect(baseline()).toBeUndefined();
  expect(read(name)).toBe(template);

  fs.unlinkSync(file(name));
  await update({ force: true });
  const owned = baseline();
  expect(owned).toMatch(/^[a-f0-9]{64}$/);
  fs.appendFileSync(file(name), "# user rules\n");
  await update({ force: true });
  expect(read(name)).toBe(template + "# user rules\n");
  expect(baseline()).toBe(owned);
  fs.writeFileSync(file(name), template);
  success("convert", "--to", "private");
  expect(fs.existsSync(file(name))).toBe(false);
});

it("requires exact context approval and keeps legacy guidance off the business root", async () => {
  await init({ private: true, yes: true });
  const project = success("probe");
  const knowledge = project.knowledge_root;
  const legacy = path.join(knowledge, "AGENTS.md");
  const modern = path.join(knowledge, "context/AGENTS.md");
  fs.mkdirSync(path.dirname(modern));
  fs.writeFileSync(legacy, "private rules");
  fs.writeFileSync(modern, "different rules");
  fs.writeFileSync(path.join(knowledge, "context/PROJECT.md"), "purpose");
  fs.writeFileSync(file("AGENTS.md"), "upstream");
  const args = ["--to", "shared", "--yes"];
  expect(refused(...args)).toContain("conflict");
  fs.unlinkSync(modern);
  expect(refused(...args)).toContain("--export-context AGENTS.md");
  args.push("--export-context", "AGENTS.md");
  expect(refused(...args)).toContain("--export-context context/PROJECT.md");
  expect(success("probe")).toEqual(project);
  expect(fs.existsSync(file(".heap"))).toBe(false);
  args.push("--export-context", "context/PROJECT.md");
  success("convert", ...args);
  expect(read("AGENTS.md")).toBe("upstream");
  expect(read(".heap/context/AGENTS.md")).toBe("private rules");
  expect(read(".heap/context/PROJECT.md")).toBe("purpose");
  success("convert", "--rollback");
  expect(success("probe")).toEqual(project);
  expect(fs.readFileSync(legacy, "utf8")).toBe("private rules");
});

it("imports shared project context without granting future export consent", async () => {
  await init({ yes: true, codex: true });
  fs.mkdirSync(file(".heap/context"));
  fs.writeFileSync(file(".heap/context/DESIGN.md"), "design");
  success("convert", "--to", "private");
  const knowledge = success("probe").knowledge_root;
  expect(
    execFileSync("git", ["-C", knowledge, "show", "HEAD:context/DESIGN.md"], {
      encoding: "utf8",
    }),
  ).toBe("design");
  expect(refused("--to", "shared", "--yes")).toContain("context/DESIGN.md");
  success("convert", "--rollback", "--yes");
  expect(read(".heap/context/DESIGN.md")).toBe("design");
});
