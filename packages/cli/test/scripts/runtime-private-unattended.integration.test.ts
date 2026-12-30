import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { conversionTemplates } from "../../src/commands/convert.js";
import { init } from "../../src/commands/init.js";

// This is the isolated distribution entry invoked by the installed CLI, not
// the project-local launcher or the unattended module used by Shared tests.
const entry = path.resolve("src/templates/trellis/scripts/heap.py");
const python = process.platform === "win32" ? "python" : "python3";
interface Identity {
  project_id: string;
  copy_id: string;
  knowledge_root: string;
  state_root: string;
}
interface Result {
  status: number | null;
  stdout: string;
  stderr: string;
}
let home: string;
let cwd: string;
let env: NodeJS.ProcessEnv;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-private-batch-"));
  cwd = path.join(home, "first private project");
  fs.mkdirSync(cwd);
  for (const name of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_CONFIG_COUNT",
    "GIT_CONFIG_GLOBAL",
    "HEAP_CONTEXT_ID",
    "TRELLIS_CONTEXT_ID",
    "DSH_SESSION_ID",
    "CLAUDE_CODE_SESSION_ID",
  ])
    vi.stubEnv(name, undefined);
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.stubEnv("CODEX_THREAD_ID", "test-session");
  vi.spyOn(process, "cwd").mockImplementation(() => cwd);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  env = {
    HOME: home,
    USERPROFILE: home,
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    GIT_CONFIG_NOSYSTEM: "1",
    CODEX_THREAD_ID: "test-session",
    PYTHONUTF8: "1",
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

function run(dir: string, args: string[], input?: string): Result {
  return spawnSync(python, ["-IS", entry, "--distribution", ...args], {
    cwd: dir,
    env,
    encoding: "utf8",
    input,
  });
}

function runParallel(dir: string, args: string[]): Promise<Result> {
  return new Promise((resolve, reject) => {
    const child = spawn(python, ["-IS", entry, "--distribution", ...args], {
      cwd: dir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function heap(dir: string, ...args: string[]): string {
  const result = run(dir, args);
  expect(result.status, result.stderr + result.stdout).toBe(0);
  return result.stdout.trim();
}

function batch(dir: string, ...args: string[]): unknown {
  return JSON.parse(heap(dir, "unattended", ...args));
}

function refused(dir: string, ...args: string[]): string {
  const result = run(dir, args);
  expect(result.status, result.stdout + result.stderr).not.toBe(0);
  expect(result.stderr).not.toContain("Traceback");
  return result.stdout + result.stderr;
}

function git(dir: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args],
    { cwd: dir, env, encoding: "utf8" },
  );
}

async function privateProject(dir: string): Promise<Identity> {
  cwd = dir;
  await init({ private: true, yes: true, user: "tester" });
  return JSON.parse(heap(dir, "probe")) as Identity;
}

function task(dir: string, name = "secret-task"): string {
  return path.basename(
    heap(dir, "task", "create", name, "--description", "private fixture"),
  );
}

function approval(
  name: string,
  source: string,
  scope: string,
  allow = "plan,implement",
) {
  return [
    "init",
    "--task",
    name,
    "--source",
    source,
    "--scope",
    scope,
    "--allow",
    allow,
  ];
}

function ledger(project: Identity): string {
  return path.join(path.dirname(project.state_root), "unattended");
}

function checkpoints(project: Identity): [string, string][] {
  return fs
    .readdirSync(ledger(project))
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => [
      name,
      fs.readFileSync(path.join(ledger(project), name), "utf8"),
    ]);
}

it("keeps private lifecycle checkpoints out of business Git and knowledge history", async () => {
  const root = cwd;
  git(root, "init", "-q");
  fs.writeFileSync(path.join(root, "business.txt"), "baseline");
  git(root, "add", "business.txt");
  git(root, "commit", "-qm", "baseline");
  fs.writeFileSync(path.join(root, "business.txt"), "staged");
  git(root, "add", "business.txt");
  fs.writeFileSync(path.join(root, "business.txt"), "unstaged");
  fs.mkdirSync(path.join(root, "nested"));
  const project = await privateProject(root);
  const name = task(root);
  heap(root, "task", "start", name, "--allow-empty-context");
  const business = () => [
    git(root, "status", "--porcelain=v2"),
    git(root, "rev-parse", "HEAD"),
    fs.readFileSync(path.join(root, ".git/index")),
    fs.readFileSync(path.join(root, "business.txt")),
    fs.readdirSync(root).sort(),
  ];
  const before = business();
  const history = [
    heap(root, "history", "status"),
    heap(root, "history", "log"),
  ];
  const binding = heap(root, "task", "current", "--json");

  expect(fs.existsSync(ledger(project))).toBe(false);
  heap(root, "unattended", "--help");
  expect(refused(root, "unattended", "next")).toMatch(/no.*batch/i);
  expect(fs.existsSync(ledger(project))).toBe(false);
  expect(heap(root, "task", "current", "--json")).toBe(binding);

  const nested = path.join(root, "nested");
  expect(
    batch(nested, ...approval(name, "approval-reference", "limited-scope")),
  ).toMatchObject({ next: { dir: name, action: "plan" } });
  batch(root, "begin", name, "plan");
  batch(root, "block", name, "--reason", "check interrupted effects");
  batch(root, "resume", name, "--evidence", "effects checked");
  batch(
    root,
    "fail",
    name,
    "plan",
    "--reason",
    "retry",
    "--evidence",
    "no effect",
  );
  batch(root, "resume", name, "--evidence", "ready to retry");
  batch(root, "begin", name, "plan");
  expect(
    batch(root, "finish", name, "plan", "--evidence", "reviewed"),
  ).toMatchObject({ next: { dir: name, action: "implement" } });
  batch(root, "revoke", "--reason", "approval ended");

  expect(checkpoints(project).length).toBeGreaterThan(1);
  expect(fs.existsSync(path.join(project.state_root, "unattended"))).toBe(
    false,
  );
  expect(
    fs.existsSync(path.join(project.knowledge_root, ".runtime", "unattended")),
  ).toBe(false);
  expect([
    heap(root, "history", "status"),
    heap(root, "history", "log"),
  ]).toEqual(history);
  expect(git(project.knowledge_root, "ls-files")).not.toMatch(
    /unattended|\.runtime/,
  );
  expect(business()).toEqual(before);
  expect(heap(root, "task", "current", "--json")).toBe(binding);
}, 30000);

it("reverifies private business inputs and private task requirements independently", async () => {
  const root = cwd;
  git(root, "init", "-q");
  const business = path.join(root, "business.txt");
  fs.writeFileSync(business, "before\n");
  git(root, "add", "business.txt");
  git(root, "commit", "-qm", "baseline");
  const project = await privateProject(root);
  const name = task(root);
  heap(root, "task", "start", name, "--allow-empty-context");
  const requirements = path.join(project.knowledge_root, "tasks", name, "prd.md");
  const beginAndFinish = () => {
    batch(root, "begin", name, "verify");
    heap(root, "task", "testing", "--task", name, "--record", "passed", "--reason", "verified private inputs");
    return batch(root, "finish", name, "verify", "--evidence", "reviewed");
  };
  batch(root, ...approval(name, "approval", "private verification", "verify,commit"));
  expect(beginAndFinish()).toMatchObject({ next: { dir: name, action: "commit" } });
  const head = git(root, "rev-parse", "HEAD");
  const index = fs.readFileSync(path.join(root, ".git", "index"));

  fs.writeFileSync(business, "after!\n");
  expect(batch(root, "next")).toMatchObject({ next: { dir: name, action: "verify" } });
  expect(beginAndFinish()).toMatchObject({ next: { dir: name, action: "commit" } });
  fs.appendFileSync(requirements, "\nChanged private requirement.\n");
  expect(batch(root, "next")).toMatchObject({ next: { dir: name, action: "verify" } });
  expect(beginAndFinish()).toMatchObject({ next: { dir: name, action: "commit" } });
  expect(git(root, "rev-parse", "HEAD")).toBe(head);
  expect(fs.readFileSync(path.join(root, ".git", "index"))).toEqual(index);
  expect(fs.readFileSync(business, "utf8")).toBe("after!\n");
  expect(fs.existsSync(path.join(root, ".heap", "tasks", name))).toBe(false);
}, 30000);

it("serializes competing copies, redacts the owner and requires new approval", async () => {
  const first = cwd;
  const one = await privateProject(first);
  const name = task(first, "confidential-task");
  const second = path.join(home, "second private project");
  fs.mkdirSync(second);
  const attached = JSON.parse(
    heap(second, "project", "attach", one.project_id),
  ) as Identity;
  const two = await privateProject(second);
  expect(two.copy_id).toBe(attached.copy_id);
  expect(two.knowledge_root).toBe(one.knowledge_root);
  expect(two.state_root).not.toBe(one.state_root);

  const roots = [first, second];
  const sources = ["first-approval-secret", "second-approval-secret"];
  const scopes = ["first-scope-secret", "second-scope-secret"];
  const attempts = await Promise.all(
    roots.map((root, i) =>
      runParallel(root, [
        "unattended",
        ...approval(name, sources[i], scopes[i]),
      ]),
    ),
  );
  const winners = attempts
    .map((result, i) => (result.status === 0 ? i : -1))
    .filter((i) => i >= 0);
  expect(winners).toHaveLength(1);
  const owner = winners[0];
  const other = 1 - owner;
  const secret = [roots[owner], sources[owner], scopes[owner], name];
  const assertRedacted = (result: Result) => {
    const output = result.stdout + result.stderr;
    for (const value of secret) expect(output).not.toContain(value);
    expect(output).not.toContain("Traceback");
  };
  assertRedacted(attempts[other]);
  expect(ledger(one)).toBe(ledger(two));
  expect(checkpoints(one)).toHaveLength(1);

  const claims = await Promise.all(
    roots.map((root) =>
      runParallel(root, ["unattended", "begin", name, "plan"]),
    ),
  );
  expect(claims[owner].status, claims[owner].stderr).toBe(0);
  expect(claims[other].status).not.toBe(0);
  assertRedacted(claims[other]);
  const saved = checkpoints(one);
  const foreignNext = run(roots[other], ["unattended", "next"]);
  assertRedacted(foreignNext);
  if (foreignNext.status === 0) {
    expect(JSON.parse(foreignNext.stdout)).toMatchObject({ next: null });
  }
  for (const args of [
    ["finish", name, "plan", "--evidence", "other copy"],
    ["fail", name, "plan", "--reason", "other", "--evidence", "other"],
    ["block", name, "--reason", "other"],
    ["resume", name, "--evidence", "other"],
    ["revoke", "--reason", "other"],
  ]) {
    const result = run(roots[other], ["unattended", ...args]);
    expect(result.status).not.toBe(0);
    assertRedacted(result);
    expect(checkpoints(one)).toEqual(saved);
  }

  batch(roots[owner], "finish", name, "plan", "--evidence", "owner checked");
  batch(roots[owner], "revoke", "--reason", "owner closed");
  const fresh = batch(
    roots[other],
    ...approval(name, "fresh-approval", "new-scope", "plan"),
  );
  expect(fresh).toMatchObject({
    state: { source: "fresh-approval", scope: "new-scope", allow: ["plan"] },
    next: { dir: name, action: "plan" },
  });
  expect(JSON.stringify(fresh)).not.toContain(sources[owner]);
}, 30000);

it.each([
  { description: "requires", withEvidence: false },
  { description: "accepts", withEvidence: true },
])(
  "$description reconciliation evidence after another copy revokes a claim",
  async ({ withEvidence }) => {
    const first = cwd;
    const project = await privateProject(first);
    const claimed = task(first, "owner-private-task");
    heap(first, "task", "start", claimed, "--allow-empty-context");
    const nextTask = task(first, "new-approved-task");
    const second = path.join(home, "another private copy");
    fs.mkdirSync(second);
    heap(second, "project", "attach", project.project_id);
    const other = await privateProject(second);
    expect(other.copy_id).not.toBe(project.copy_id);

    batch(
      first,
      ...approval(
        claimed,
        "owner-private-approval",
        "owner-private-scope",
        "verify",
      ),
    );
    expect(batch(first, "begin", claimed, "verify")).toMatchObject({
      state: { tasks: [{ dir: claimed, claim: { action: "verify" } }] },
    });
    expect(
      batch(first, "revoke", "--reason", "owner-private-reason"),
    ).toMatchObject({
      state: { tasks: [{ dir: claimed, claim: { action: "verify" } }] },
    });
    const saved = checkpoints(project);
    const privateDetails = [
      first,
      project.copy_id,
      claimed,
      "owner-private-approval",
      "owner-private-scope",
      "owner-private-reason",
    ];

    const freshApproval = approval(
      nextTask,
      "new-approval",
      "new-scope",
      "plan",
    );
    const args = withEvidence
      ? [
          ...freshApproval,
          "--evidence",
          "reconciled effects with original owner",
        ]
      : freshApproval;
    const result = run(second, ["unattended", ...args]);
    const output = result.stdout + result.stderr;
    expect(output).not.toContain("Traceback");
    for (const value of privateDetails) expect(output).not.toContain(value);
    if (!withEvidence) {
      expect(result.status, output).not.toBe(0);
      expect(checkpoints(project)).toEqual(saved);
      return;
    }

    expect(result.status, output).toBe(0);
    const fresh: unknown = JSON.parse(result.stdout);
    expect(fresh).toMatchObject({
      state: { source: "new-approval", scope: "new-scope", allow: ["plan"] },
      next: { dir: nextTask, action: "plan" },
    });
  },
  30000,
);

it("allows unrelated private projects to maintain independent active claims", async () => {
  const first = cwd;
  const one = await privateProject(first);
  const a = task(first, "first-task");
  const second = path.join(home, "independent project");
  fs.mkdirSync(second);
  const two = await privateProject(second);
  const b = task(second, "second-task");
  expect(two.project_id).not.toBe(one.project_id);
  expect(ledger(two)).not.toBe(ledger(one));
  batch(first, ...approval(a, "approval-a", "scope-a"));
  batch(second, ...approval(b, "approval-b", "scope-b"));
  batch(first, "begin", a, "plan");
  batch(second, "begin", b, "plan");
  const other = checkpoints(two);
  batch(first, "finish", a, "plan", "--evidence", "checked");
  batch(first, "revoke", "--reason", "closed");
  expect(checkpoints(two)).toEqual(other);
  expect(batch(second, "next")).toMatchObject({
    stop: "Reconcile active claim",
  });
}, 30000);

it("refuses to roll back a claim when the newest private checkpoint is missing", async () => {
  const root = cwd;
  const project = await privateProject(root);
  const name = task(root);
  const start = approval(name, "approval", "scope", "plan");
  batch(root, ...start);

  const folder = ledger(project);
  const generations = () =>
    fs.readdirSync(folder).filter((file) => /^\d{12}\.json$/.test(file));
  const beforeBegin = new Set(generations());
  expect(batch(root, "begin", name, "plan")).toMatchObject({
    state: { tasks: [{ dir: name, claim: { action: "plan" } }] },
  });
  const created = generations().filter((file) => !beforeBegin.has(file));
  expect(created).toHaveLength(1);
  const latest = path.join(folder, created[0]);
  const displaced = path.join(home, "displaced-checkpoint.json");
  const otherFiles = fs
    .readdirSync(folder)
    .filter((file) => file !== created[0]);
  fs.renameSync(latest, displaced);
  expect(fs.readdirSync(folder)).toEqual(expect.arrayContaining(otherFiles));

  for (const args of [["next"], ["begin", name, "plan"], start]) {
    const result = run(root, ["unattended", ...args]);
    expect(result.status, result.stdout + result.stderr).not.toBeNull();
    expect(result.status, result.stdout + result.stderr).not.toBe(0);
    expect(result.stderr).not.toContain("Traceback");
    if (result.stdout.trim().startsWith("{")) {
      const report = JSON.parse(result.stdout) as {
        next?: { dir?: string; action?: string } | null;
      };
      expect(report.next?.dir === name && report.next?.action === "plan").toBe(
        false,
      );
    }
    expect(fs.existsSync(latest)).toBe(false);
    expect(fs.readdirSync(folder)).toEqual(expect.arrayContaining(otherFiles));
  }

  fs.renameSync(displaced, latest);
  expect(batch(root, "next")).toMatchObject({
    next: null,
    state: { tasks: [{ dir: name, claim: { action: "plan" } }] },
  });
}, 30000);

it.skipIf(process.platform === "win32")(
  "refuses linked project state and preserves damaged checkpoints for recovery",
  async () => {
    const root = cwd;
    const project = await privateProject(root);
    const name = task(root);
    const target = path.join(home, "outside-state");
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, "sentinel"), "preserve");
    fs.symlinkSync(target, ledger(project), "junction");
    refused(root, "unattended", ...approval(name, "approval", "scope"));
    expect(fs.readdirSync(target)).toEqual(["sentinel"]);
    expect(fs.readFileSync(path.join(target, "sentinel"), "utf8")).toBe(
      "preserve",
    );
    fs.unlinkSync(ledger(project));

    batch(root, ...approval(name, "approval", "scope"));
    const [file, valid] = checkpoints(project)[0];
    const checkpoint = path.join(ledger(project), file);
    const damaged = valid.slice(0, -4) + "BAD";
    fs.writeFileSync(checkpoint, damaged);
    refused(root, "unattended", "next");
    refused(root, "unattended", "revoke", "--reason", "must preserve evidence");
    expect(fs.readFileSync(checkpoint, "utf8")).toBe(damaged);
    expect(checkpoints(project)).toHaveLength(1);
    fs.writeFileSync(checkpoint, valid);
    expect(batch(root, "next")).toMatchObject({
      next: { dir: name, action: "plan" },
    });
  },
  30000,
);

it("blocks detach and conversion until the original copy closes its batch", async () => {
  const root = cwd;
  git(root, "init", "-q");
  fs.writeFileSync(path.join(root, "business.txt"), "business");
  git(root, "add", "business.txt");
  git(root, "commit", "-qm", "baseline");
  const project = await privateProject(root);
  const name = task(root);
  batch(root, ...approval(name, "approval", "scope"));
  const saved = checkpoints(project);
  expect(refused(root, "project", "detach")).toMatch(/batch|unattended/i);
  const convert = run(
    root,
    ["convert", "--to", "shared", "--yes"],
    conversionTemplates(),
  );
  expect(convert.status, convert.stdout + convert.stderr).not.toBe(0);
  expect(convert.stdout + convert.stderr).toMatch(/batch|unattended/i);
  expect(JSON.parse(heap(root, "probe"))).toMatchObject(project);
  expect(checkpoints(project)).toEqual(saved);
  batch(root, "revoke", "--reason", "closing before detach");
  heap(root, "project", "detach");
  expect(JSON.parse(heap(root, "probe"))).toMatchObject({
    status: "unmanaged",
  });
  expect(checkpoints(project).length).toBeGreaterThan(saved.length);
}, 30000);

it("allows a relocated owner to revoke but not continue the old approval", async () => {
  const original = cwd;
  const project = await privateProject(original);
  const name = task(original);
  batch(original, ...approval(name, "old-approval", "old-scope"));
  const moved = path.join(home, "relocated private project");
  fs.renameSync(original, moved);
  const next = run(moved, ["unattended", "next"]);
  if (next.status === 0)
    expect(JSON.parse(next.stdout)).toMatchObject({ next: null });
  refused(moved, "unattended", "begin", name, "plan");
  let revoked = run(moved, [
    "unattended",
    "revoke",
    "--reason",
    "path changed",
  ]);
  if (revoked.status !== 0) {
    heap(moved, "project", "relocate");
    refused(moved, "unattended", "begin", name, "plan");
    revoked = run(moved, ["unattended", "revoke", "--reason", "path changed"]);
  }
  expect(revoked.status, revoked.stderr).toBe(0);
  heap(moved, "project", "relocate");
  expect(JSON.parse(heap(moved, "probe"))).toMatchObject({
    project_id: project.project_id,
    copy_id: project.copy_id,
  });
  expect(
    batch(moved, ...approval(name, "new-approval", "new-scope", "plan")),
  ).toMatchObject({
    state: { source: "new-approval" },
    next: { dir: name, action: "plan" },
  });
}, 30000);
