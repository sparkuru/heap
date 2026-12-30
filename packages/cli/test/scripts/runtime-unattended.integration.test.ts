import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, it } from "vitest";

const script = fileURLToPath(
  new URL(
    "../../src/templates/trellis/scripts/heap_unattended.py",
    import.meta.url,
  ),
);
const taskScript = fileURLToPath(
  new URL("../../src/templates/trellis/scripts/task.py", import.meta.url),
);
const python = process.platform === "win32" ? "python" : "python3";
let root: string;
const file = (...parts: string[]) => path.join(root, ".heap", ...parts);
const ledger = () => file(".runtime", "unattended");
const start = [
  "init",
  "--task",
  "./.heap/tasks/a/",
  "--task",
  "b",
  "--task",
  "c",
  "--depends",
  "b:a",
  "--source",
  "批准 #2",
  "--scope",
  "docs",
  "--allow",
  "plan",
];
const evidence = ["--evidence", "checked effects"];
function environment(): NodeJS.ProcessEnv {
  return {
    HOME: root,
    USERPROFILE: root,
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    GIT_CONFIG_NOSYSTEM: "1",
    PYTHONUTF8: "1",
  };
}
function run(...args: string[]) {
  return spawnSync(python, ["-IS", script, ...args], {
    cwd: root,
    encoding: "utf8",
    env: environment(),
  });
}
function ok(...args: string[]): unknown {
  const p = run(...args);
  expect(p.status, p.stderr).toBe(0);
  expect(p.stderr).toBe("");
  return JSON.parse(p.stdout);
}
function refused(...args: string[]) {
  const p = run(...args);
  expect(p.status).toBe(1);
  expect(p.stdout).toBe("");
  expect(p.stderr).not.toContain("Traceback");
  return p.stderr;
}
function task(...args: string[]) {
  const p = spawnSync(python, ["-B", taskScript, ...args], {
    cwd: root,
    encoding: "utf8",
    env: environment(),
  });
  expect(p.status, p.stderr + p.stdout).toBe(0);
  return p.stdout;
}
function taskTesting(...args: string[]) {
  return task("testing", "--task", "a", ...args);
}
function startTask(name = "a") {
  task("start", name);
  expect(
    JSON.parse(fs.readFileSync(file("tasks", name, "task.json"), "utf8")),
  ).toMatchObject({ status: "in_progress" });
}
function git(...args: string[]) {
  return execFileSync(
    "git",
    [
      "-c",
      `core.hooksPath=${os.devNull}`,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      ...args,
    ],
    { cwd: root, encoding: "utf8", env: environment() },
  );
}
function gitProject() {
  git("init", "-q");
  fs.writeFileSync(path.join(root, "business.txt"), "initial\n");
  git("add", "business.txt");
  git("commit", "-qm", "baseline");
}
function updateTask(change: (data: Record<string, unknown>) => void) {
  const target = file("tasks", "a", "task.json");
  const data = JSON.parse(fs.readFileSync(target, "utf8")) as Record<
    string,
    unknown
  >;
  change(data);
  fs.writeFileSync(target, JSON.stringify(data));
}
function verifyApproval(allow = "verify,commit,archive") {
  return [
    "init",
    "--task",
    "a",
    "--source",
    "approval",
    "--scope",
    "checks",
    "--allow",
    allow,
  ];
}
function verify() {
  ok("begin", "a", "verify");
  taskTesting("--record", "passed", "--reason", "checked current inputs");
  return ok("finish", "a", "verify", ...evidence);
}
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-runtime-unattended-"));
  for (const id of ["a", "b", "c"]) {
    fs.mkdirSync(file("tasks", id), { recursive: true });
    fs.writeFileSync(
      file("tasks", id, "task.json"),
      JSON.stringify({ id, status: "planning" }),
    );
    fs.writeFileSync(
      file("tasks", id, "prd.md"),
      `# ${id}\n\nRequirements for ${id}.\n`,
    );
  }
  fs.writeFileSync(
    path.join(root, "socket.py"),
    "raise RuntimeError('project import')",
  );
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it("publishes one claim, preserves it across isolation and releases dependencies", async () => {
  const first = ok("--brief", ...start);
  expect(ok("next", "--brief")).toEqual(first);
  expect(fs.readdirSync(ledger())).toHaveLength(1);
  const begin = () =>
    promisify(execFile)(python, ["-IS", script, "begin", "a", "plan"], {
      cwd: root,
      env: environment(),
    });
  const results = await Promise.allSettled([begin(), begin()]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(fs.readdirSync(ledger())).toHaveLength(2);
  expect(ok("next", "--brief")).toMatchObject({
    stop: "Reconcile active claim",
    state: { claims: [{ dir: "a" }] },
  });
  fs.renameSync(file("tasks", "a"), file("tasks", "gone"));
  expect(ok("next")).toMatchObject({ next: { dir: "c" } });
  ok("block", "a", "--reason", "missing");
  ok("begin", "c", "plan");
  fs.renameSync(file("tasks", "gone"), file("tasks", "a"));
  expect(refused("resume", "a", ...evidence)).toContain("Another step active");
  ok("finish", "c", "plan", ...evidence);
  ok("resume", "a", ...evidence);
  expect(ok("finish", "a", "plan", ...evidence)).toMatchObject({
    next: { dir: "b" },
  });
});

it("requires fresh testing and the same moved directory, preserving JSON digests", () => {
  gitProject();
  startTask();
  startTask("b");
  startTask("c");
  fs.writeFileSync(path.join(root, "business.txt"), "edited!\n");
  const testing = file("tasks", "a", "testing.json");
  const record = (revision: string) => {
    const entry = {
      task: "a",
      time: new Date().toISOString(),
      policy: "normal",
      reason: "suite",
      revision,
      source: "default",
      result: "passed",
    };
    fs.writeFileSync(
      testing,
      JSON.stringify({
        history: [
          {
            extra: true,
            ...Object.fromEntries(Object.entries(entry).reverse()),
          },
        ],
      }),
    );
    return createHash("sha256")
      .update(JSON.stringify([entry]))
      .digest("hex");
  };
  ok(...start, "--allow", "archive,commit,verify");
  ok("begin", "a", "verify");
  refused("finish", "a", "verify", ...evidence);
  const hash = record("abc");
  expect(ok("finish", "a", "verify", ...evidence)).toMatchObject({
    next: { action: "commit" },
  });
  const raw = fs.readFileSync(path.join(ledger(), "000000000003.json"), "utf8");
  const snapshot = JSON.parse(raw) as { state: unknown; checksum: string };
  expect(snapshot.checksum).toBe(
    createHash("sha256").update(JSON.stringify(snapshot.state)).digest("hex"),
  );
  expect(raw).toContain("normal:passed:" + hash);
  ok("begin", "a", "commit");
  git("add", "business.txt");
  git("commit", "-qm", "verified work");
  ok("finish", "a", "commit", ...evidence);
  ok("begin", "a", "archive");
  refused("finish", "a", "archive", ...evidence);
  const falseArchive = file("tasks", "archive", "2000-01", "a");
  fs.mkdirSync(path.dirname(falseArchive), { recursive: true });
  fs.renameSync(file("tasks", "a"), falseArchive);
  expect(refused("finish", "a", "archive", ...evidence)).toMatch(
    /completed|archive/i,
  );
  expect(
    JSON.parse(fs.readFileSync(path.join(falseArchive, "task.json"), "utf8")),
  ).toMatchObject({ status: "in_progress" });
  fs.renameSync(falseArchive, file("tasks", "a"));
  const archived = task("archive", "a", "--no-commit").trim();
  expect(
    JSON.parse(fs.readFileSync(path.join(root, archived, "task.json"), "utf8")),
  ).toMatchObject({ id: "a", status: "completed" });
  expect(ok("finish", "a", "archive", ...evidence)).toMatchObject({
    next: { dir: "b" },
  });
});

it("does not advance an unstarted task after plan, even when start fails", () => {
  const manifest =
    JSON.stringify({ file: ".heap/tasks/a/prd.md", reason: "requirements" }) +
    "\n";
  for (const name of ["implement.jsonl", "check.jsonl"]) {
    fs.writeFileSync(file("tasks", "a", name), "");
  }
  ok(
    "init",
    "--task",
    "a",
    "--task",
    "b",
    "--source",
    "approval",
    "--scope",
    "work",
    "--allow",
    "plan,implement",
  );
  ok("begin", "a", "plan");
  const afterPlan = ok("finish", "a", "plan", ...evidence);
  expect(afterPlan).toMatchObject({ next: { dir: "b", action: "plan" } });
  expect(refused("begin", "a", "implement")).toMatch(
    /eligible|start|planning/i,
  );

  const failedStart = spawnSync(python, ["-B", taskScript, "start", "a"], {
    cwd: root,
    encoding: "utf8",
    env: environment(),
  });
  expect(failedStart.status, failedStart.stderr + failedStart.stdout).not.toBe(
    0,
  );
  expect(failedStart.stderr + failedStart.stdout).toMatch(/curated entries/i);
  expect(
    JSON.parse(fs.readFileSync(file("tasks", "a", "task.json"), "utf8")),
  ).toMatchObject({ status: "planning" });
  expect(ok("next")).toMatchObject({ next: { dir: "b", action: "plan" } });
  expect(refused("begin", "a", "implement")).toMatch(
    /eligible|start|planning/i,
  );

  for (const name of ["implement.jsonl", "check.jsonl"]) {
    fs.writeFileSync(file("tasks", "a", name), manifest);
  }
  startTask();
  expect(ok("next")).toMatchObject({ next: { dir: "a", action: "implement" } });
});

it.each([undefined, "unknown", "planning"])(
  "refuses verify when the task status becomes %s",
  (status) => {
    gitProject();
    startTask();
    ok(...verifyApproval("verify"));
    updateTask((data) => {
      if (status === undefined) delete data.status;
      else data.status = status;
    });
    const next = ok("next");
    expect(next).toMatchObject({ next: null, blocked: [{ dir: "a" }] });
    expect(JSON.stringify(next)).toMatch(/status|start|planning/i);
    expect(refused("begin", "a", "verify")).toMatch(/eligible|status|start/i);
  },
);

it("rejects a status change during verify, preserving the pending claim", () => {
  gitProject();
  startTask();
  ok(...verifyApproval("verify"));
  ok("begin", "a", "verify");
  updateTask((data) => {
    data.status = "planning";
  });
  taskTesting("--record", "passed", "--reason", "checked after begin");
  const generations = fs.readdirSync(ledger());
  expect(refused("finish", "a", "verify", ...evidence)).toMatch(
    /status|start|planning/i,
  );
  expect(fs.readdirSync(ledger())).toEqual(generations);
  expect(ok("next")).toMatchObject({
    state: { tasks: [{ claim: { action: "verify" } }] },
  });
});

it.each([
  ["learning", ["Goal", "Exercises", "Mastery evidence"]],
  [
    "discussion",
    ["Issue", "Alternatives", "Conclusion", "Unresolved disagreements"],
  ],
  ["creative", ["Brief", "Iterations", "Output", "Review"]],
] as const)(
  "requires complete and unchanged %s deliverables",
  (mode, sections) => {
    updateTask((data) => {
      data.meta = { heap_mode: mode };
    });
    const modeFile = file("tasks", "a", "MODE.md");
    gitProject();
    startTask();
    ok(...verifyApproval("verify,commit"));
    ok("begin", "a", "verify");
    taskTesting("--record", "passed", "--reason", "reviewed outcome");
    const generations = fs.readdirSync(ledger());
    for (const content of [
      undefined,
      "",
      sections.map((heading) => `## ${heading}\n\nTBD\n`).join("\n"),
      sections
        .slice(0, -1)
        .map((heading) => `## ${heading}\n\nCompleted.\n`)
        .join("\n"),
    ]) {
      if (content === undefined) fs.rmSync(modeFile, { force: true });
      else fs.writeFileSync(modeFile, content);
      expect(refused("finish", "a", "verify", ...evidence)).toMatch(
        /MODE\.md|evidence/i,
      );
      expect(fs.readdirSync(ledger())).toEqual(generations);
    }

    const complete = sections
      .map((heading) => `## ${heading}\n\nEvidence for ${heading}.\n`)
      .join("\n");
    fs.writeFileSync(modeFile, complete);
    expect(ok("finish", "a", "verify", ...evidence)).toMatchObject({
      next: { dir: "a", action: "commit" },
    });
    fs.writeFileSync(modeFile, complete.replace("Evidence", "Revision"));
    expect(ok("next")).toMatchObject({ next: { dir: "a", action: "verify" } });
    expect(refused("begin", "a", "commit")).toMatch(/eligible|verif/i);
    expect(verify()).toMatchObject({ next: { dir: "a", action: "commit" } });
  },
);

it("does not use development evidence after the task mode changes", () => {
  gitProject();
  startTask();
  ok(...verifyApproval("verify,commit"));
  verify();
  updateTask((data) => {
    data.meta = { heap_mode: "learning" };
  });
  fs.writeFileSync(
    file("tasks", "a", "MODE.md"),
    "## Goal\n\nLearn.\n\n## Exercises\n\nPracticed.\n\n## Mastery evidence\n\nDemonstrated.\n",
  );
  const next = ok("next") as { next: { action: string } | null };
  expect(next.next?.action).not.toBe("commit");
  expect(refused("begin", "a", "commit")).toMatch(/eligible|verif/i);
});

it("rejects a task mode change during verification", () => {
  gitProject();
  startTask();
  ok(...verifyApproval("verify,commit"));
  ok("begin", "a", "verify");
  updateTask((data) => {
    data.meta = { heap_mode: "learning" };
  });
  fs.writeFileSync(
    file("tasks", "a", "MODE.md"),
    "## Goal\n\nLearn.\n\n## Exercises\n\nPracticed.\n\n## Mastery evidence\n\nDemonstrated.\n",
  );
  taskTesting("--record", "passed", "--reason", "checked after mode change");
  expect(refused("finish", "a", "verify", ...evidence)).toMatch(
    /mode|reconcil|verif/i,
  );
  expect(ok("next")).toMatchObject({
    state: { tasks: [{ claim: { action: "verify" } }] },
  });
});

it("requires a new verify after a same-size change without replaying the commit", () => {
  gitProject();
  startTask();
  fs.writeFileSync(path.join(root, "business.txt"), "ready!!\n");
  ok(...verifyApproval());
  expect(verify()).toMatchObject({ next: { dir: "a", action: "commit" } });
  ok("begin", "a", "commit");
  git("add", "business.txt");
  git("commit", "-qm", "verified work");
  ok("finish", "a", "commit", ...evidence);
  const head = git("rev-parse", "HEAD");

  fs.writeFileSync(path.join(root, "business.txt"), "changed\n");
  expect(ok("next")).toMatchObject({ next: { dir: "a", action: "verify" } });
  const checked = verify();
  expect(checked).toMatchObject({ next: { dir: "a", action: "archive" } });
  expect(refused("begin", "a", "commit")).toMatch(
    /sequence|eligible|authorized/i,
  );
  expect(git("rev-parse", "HEAD")).toBe(head);
  ok("begin", "a", "archive");
  const archived = task("archive", "a", "--no-commit").trim();
  expect(
    JSON.parse(fs.readFileSync(path.join(root, archived, "task.json"), "utf8")),
  ).toMatchObject({ status: "completed" });
  const result = ok("finish", "a", "archive", ...evidence) as {
    state: { tasks: { done: { action: string }[] }[] };
  };
  expect(
    result.state.tasks[0].done.filter((row) => row.action === "commit"),
  ).toHaveLength(1);
  expect(
    result.state.tasks[0].done.filter((row) => row.action === "archive"),
  ).toHaveLength(1);
  expect(git("rev-parse", "HEAD")).toBe(head);
});

it("rechecks index content even when the worktree bytes stay unchanged", () => {
  gitProject();
  startTask();
  const business = path.join(root, "business.txt");
  fs.writeFileSync(business, "staged!\n");
  git("add", "business.txt");
  fs.writeFileSync(business, "working\n");
  ok(...verifyApproval("verify,commit"));
  expect(verify()).toMatchObject({ next: { dir: "a", action: "commit" } });
  git("add", "business.txt");
  expect(fs.readFileSync(business, "utf8")).toBe("working\n");
  expect(ok("next")).toMatchObject({ next: { dir: "a", action: "verify" } });
  expect(refused("begin", "a", "commit")).toMatch(/eligible|verif/i);
  expect(verify()).toMatchObject({ next: { dir: "a", action: "commit" } });
});

it("rejects an unverified commit even if the verified worktree is restored", () => {
  gitProject();
  startTask();
  const business = path.join(root, "business.txt");
  fs.writeFileSync(business, "six");
  ok(...verifyApproval("verify,commit"));
  expect(verify()).toMatchObject({ next: { dir: "a", action: "commit" } });
  ok("begin", "a", "commit");

  fs.writeFileSync(business, "bad");
  git("add", "business.txt");
  git("commit", "-qm", "unverified content");
  const head = git("rev-parse", "HEAD");
  expect(git("show", "HEAD:business.txt")).toBe("bad");
  fs.writeFileSync(business, "six");
  const generations = fs.readdirSync(ledger());

  refused("finish", "a", "commit", ...evidence);
  expect(fs.readdirSync(ledger())).toEqual(generations);
  expect(ok("next")).toMatchObject({
    next: null,
    state: { tasks: [{ dir: "a", claim: { action: "commit" } }] },
  });
  expect(git("rev-parse", "HEAD")).toBe(head);
  expect(fs.readFileSync(business, "utf8")).toBe("six");
});

it("does not reopen a complete or revoked approval after inputs change", () => {
  gitProject();
  startTask();
  ok(...verifyApproval("verify"));
  verify();
  fs.writeFileSync(path.join(root, "business.txt"), "changed\n");
  expect(ok("next")).toMatchObject({ stop: "Complete", next: null });
  expect(refused("begin", "a", "verify")).toMatch(/closed|complete/i);

  ok(...verifyApproval("verify,commit"));
  verify();
  ok("revoke", "--reason", "approval withdrawn");
  fs.writeFileSync(path.join(root, "business.txt"), "initial\n");
  expect(ok("next")).toMatchObject({ stop: "Revoked", next: null });
  expect(refused("begin", "a", "verify")).toMatch(/closed|revoked/i);
});

it("does not invent verify authority for a commit-only approval", () => {
  gitProject();
  startTask();
  const initial = ok(...verifyApproval("commit"));
  expect(initial).toMatchObject({ next: null, blocked: [{ dir: "a" }] });
  expect(JSON.stringify(initial)).toMatch(/verif|authoriz|scope/i);
  expect(refused("begin", "a", "verify")).toMatch(
    /eligible|authoriz|sequence/i,
  );
  expect(refused("begin", "a", "commit")).toMatch(/eligible|verif/i);
});

it("keeps an in-flight verify after input changes and offers a fail/retry path", () => {
  gitProject();
  startTask();
  ok(...verifyApproval("verify,commit"));
  ok("begin", "a", "verify");
  fs.writeFileSync(path.join(root, "business.txt"), "changed\n");
  taskTesting("--record", "passed", "--reason", "inputs changed during check");
  const generations = fs.readdirSync(ledger());
  expect(refused("finish", "a", "verify", ...evidence)).toMatch(
    /fail|reconcil|retry|reverif/i,
  );
  expect(fs.readdirSync(ledger())).toEqual(generations);
  expect(ok("next")).toMatchObject({
    state: { tasks: [{ claim: { action: "verify" } }] },
  });
  ok("fail", "a", "verify", "--reason", "inputs changed", ...evidence);
  ok("resume", "a", ...evidence);
  expect(verify()).toMatchObject({ next: { dir: "a", action: "commit" } });
});

it("requires re-verification for a legacy batch without an input digest", () => {
  gitProject();
  startTask();
  ok(...verifyApproval("verify,commit"));
  verify();
  const latest = path.join(
    ledger(),
    fs
      .readdirSync(ledger())
      .filter((name) => name.endsWith(".json"))
      .sort()
      .at(-1) as string,
  );
  const checkpoint = JSON.parse(fs.readFileSync(latest, "utf8")) as {
    state: Record<string, unknown> & { tasks: Record<string, unknown>[] };
    checksum: string;
  };
  checkpoint.state.version = 1;
  const legacyTaskKeys = new Set([
    "dir",
    "id",
    "identity",
    "dependencies",
    "done",
    "claim",
    "blocked",
    "failures",
  ]);
  const legacyDoneKeys = new Set(["action", "evidence", "time", "testing"]);
  checkpoint.state.tasks = checkpoint.state.tasks.map((item) => {
    const legacy = Object.fromEntries(
      Object.entries(item).filter(([key]) => legacyTaskKeys.has(key)),
    );
    legacy.done = (legacy.done as Record<string, unknown>[]).map((row) =>
      Object.fromEntries(
        Object.entries(row).filter(([key]) => legacyDoneKeys.has(key)),
      ),
    );
    return legacy;
  });
  checkpoint.checksum = createHash("sha256")
    .update(JSON.stringify(checkpoint.state))
    .digest("hex");
  fs.writeFileSync(latest, JSON.stringify(checkpoint));
  expect(ok("next")).toMatchObject({ next: { dir: "a", action: "verify" } });
  expect(refused("begin", "a", "commit")).toMatch(/sequence|eligible|verif/i);
  expect(verify()).toMatchObject({ next: { dir: "a", action: "commit" } });
});

it("explains the manual boundary for a non-Git verification", () => {
  startTask();
  const initial = ok(...verifyApproval("verify,archive"));
  const checked = verify();
  expect(JSON.stringify([initial, checked])).toMatch(/manual|human/i);
  expect(checked).toMatchObject({ next: { dir: "a", action: "archive" } });
});

it("does not blindly reverify an archive already moved when inputs change", () => {
  gitProject();
  startTask();
  ok(...verifyApproval("verify,archive"));
  verify();
  ok("begin", "a", "archive");
  task("archive", "a", "--no-commit");
  fs.writeFileSync(path.join(root, "business.txt"), "changed\n");
  expect(refused("finish", "a", "archive", ...evidence)).toMatch(
    /chang|reconcil|verif/i,
  );
  const next = ok("next");
  expect(next).toMatchObject({ next: null });
  expect(JSON.stringify(next)).toMatch(/archive|reconcil/i);
  expect(refused("begin", "a", "verify")).toMatch(
    /claim|eligible|sequence|reconcil/i,
  );
});

it("describes optional skips without waiving required checks", () => {
  const output = taskTesting("--set", "skip");
  expect(output).toMatch(/skip only optional.*automatic tests/i);
  expect(output).toMatch(/mandatory.*project.*workflow.*TDD/i);
  expect(output).toMatch(/required check.*forbidden.*conflict.*pause/i);
});

it.each([
  ["task", "passed"],
  ["task", "skipped"],
  ["project", "passed"],
])(
  "accepts fresh %s skip policy evidence as %s without changing its result",
  (source, result) => {
    gitProject();
    startTask();
    if (source === "task") taskTesting("--set", "skip");
    else fs.writeFileSync(file("config.yaml"), "testing_policy: skip\n");
    ok(
      "init",
      "--task",
      "a",
      "--source",
      "approval",
      "--scope",
      "checks",
      "--allow",
      "verify,commit",
    );
    ok("begin", "a", "verify");
    taskTesting("--record", "skipped", "--reason", "optional tests omitted");
    if (result === "passed") {
      taskTesting("--record", "passed", "--reason", "mandatory check passed");
    }

    expect(ok("finish", "a", "verify", ...evidence)).toMatchObject({
      next: { dir: "a", action: "commit" },
      state: {
        tasks: [
          {
            done: [
              {
                action: "verify",
                testing: expect.stringMatching(
                  new RegExp(`^skip:${result}:[a-f0-9]{64}$`),
                ),
              },
            ],
          },
        ],
      },
    });

    if (result === "passed") {
      const testing = file("tasks", "a", "testing.json");
      const saved = JSON.parse(fs.readFileSync(testing, "utf8")) as {
        history: { reason: string }[];
      };
      saved.history[0].reason = "optional tests changed";
      fs.writeFileSync(testing, JSON.stringify(saved));
      expect(ok("next")).toMatchObject({
        next: { dir: "a", action: "verify" },
      });
      expect(refused("begin", "a", "commit")).toMatch(/eligible|verif/i);
    }
  },
);

it.each([
  ["skip", "failed"],
  ["normal", "skipped"],
  ["focused", "skipped"],
])(
  "rejects a latest %s/%s result despite an earlier pass",
  (policy, result) => {
    startTask();
    taskTesting("--set", policy);
    ok(
      "init",
      "--task",
      "a",
      "--source",
      "approval",
      "--scope",
      "checks",
      "--allow",
      "verify",
    );
    ok("begin", "a", "verify");
    taskTesting("--record", "passed", "--reason", "earlier check");
    taskTesting("--record", result, "--reason", "latest check");
    const generations = fs.readdirSync(ledger());
    expect(refused("finish", "a", "verify", ...evidence)).toMatch(
      /matching.*testing evidence/i,
    );
    expect(fs.readdirSync(ledger())).toEqual(generations);
  },
);

it("keeps freshness, task, policy, source and future-time guards under skip", () => {
  startTask();
  taskTesting("--set", "skip");
  taskTesting("--record", "passed", "--reason", "before verify");
  ok(
    "init",
    "--task",
    "a",
    "--source",
    "approval",
    "--scope",
    "checks",
    "--allow",
    "verify",
  );
  ok("begin", "a", "verify");
  expect(refused("finish", "a", "verify", ...evidence)).toMatch(
    /fresh.*after begin/i,
  );
  taskTesting("--record", "passed", "--reason", "required check");

  const testing = file("tasks", "a", "testing.json");
  const valid = fs.readFileSync(testing, "utf8");
  const generations = fs.readdirSync(ledger());
  for (const change of [
    { task: "b" },
    { policy: "normal" },
    { source: "project" },
    { time: new Date(Date.now() + 60_000).toISOString() },
  ]) {
    const state = JSON.parse(valid) as { history: Record<string, unknown>[] };
    Object.assign(state.history[state.history.length - 1], change);
    fs.writeFileSync(testing, JSON.stringify(state));
    expect(refused("finish", "a", "verify", ...evidence)).toMatch(
      /matching.*testing evidence/i,
    );
    expect(fs.readdirSync(ledger())).toEqual(generations);
  }
  fs.writeFileSync(testing, valid);
  expect(ok("finish", "a", "verify", ...evidence)).toMatchObject({
    state: {
      tasks: [{ done: [{ testing: expect.stringMatching(/^skip:passed:/) }] }],
    },
  });
});

it("limits retries and requires revoked claim reconciliation across private mode changes", () => {
  ok(...start, "--retries", "0");
  ok("begin", "a", "plan");
  ok("fail", "a", "plan", "--reason", "blocked", ...evidence);
  expect(refused("resume", "a", ...evidence)).toContain("exhausted");
  ok("begin", "c", "plan");
  fs.writeFileSync(file(".private"), "");
  expect(ok("next")).toMatchObject({ stop: "Private mode changed" });
  refused("finish", "c", "plan", ...evidence);
  ok("revoke", "--reason", "stop");
  expect(refused(...start)).toContain("Reconcile");
  expect(ok(...start, ...evidence)).toMatchObject({ private: true });
});

it("rejects unsafe inputs and damaged or noncontiguous generations without overwriting", () => {
  for (const extra of [
    ["--task", "../d"],
    ["--task", "a"],
    ["--depends", "a:b"],
    ["--expires", "2020-01-01T00:00:00Z"],
    ["--environment", "token=example"],
  ]) {
    expect(refused(...start, ...extra)).not.toContain("example");
  }
  expect(fs.readdirSync(ledger())).toEqual([]);
  ok(...start);
  const checkpoint = path.join(ledger(), "000000000001.json");
  const damaged = fs
    .readFileSync(checkpoint, "utf8")
    .replace("docs", "changed");
  fs.writeFileSync(checkpoint, damaged);
  expect(refused("begin", "a", "plan")).toContain("Damaged checkpoint");
  expect(fs.readFileSync(checkpoint, "utf8")).toBe(damaged);
  fs.renameSync(checkpoint, path.join(ledger(), "000000000002.json"));
  expect(refused("next")).toContain("Missing or unexpected");
});

it.skipIf(process.platform === "win32")(
  "refuses linked inputs and dual roots",
  () => {
    fs.symlinkSync(file("tasks", "a"), file("tasks", "alias"));
    refused(...start, "--task", "alias");
    fs.linkSync(file("tasks", "a", "task.json"), file("copy"));
    expect(refused(...start)).toContain("unsafe file");
    fs.mkdirSync(path.join(root, ".trellis"));
    expect(refused(...start)).toContain("Legacy or dual");
  },
);
