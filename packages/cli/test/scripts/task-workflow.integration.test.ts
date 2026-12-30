import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPTS = path.resolve(__dirname, "../../src/templates/trellis/scripts");
const TEMPLATES = path.resolve(__dirname, "../../src/templates");

function hasPython(): boolean {
  try {
    execFileSync("python3", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function workflow(label: string): string {
  return `# ${label}\n\n## Phase Index\n${label} overview\n[workflow-state:planning]\n${label} breadcrumb\n[/workflow-state:planning]\n\n## Phase 1: Plan\n#### 1.1 Plan\n${label} step\n`;
}

function run(repo: string, session: string | null, script: string, ...args: string[]) {
  const env: NodeJS.ProcessEnv = { ...process.env, TRELLIS_DEVELOPER: "tester" };
  delete env.TRELLIS_CONTEXT_ID;
  delete env.CODEX_THREAD_ID;
  delete env.CLAUDE_CODE_SESSION_ID;
  delete env.DSH_SESSION_ID;
  if (session) env.TRELLIS_CONTEXT_ID = session;
  return spawnSync("python3", [`.heap/scripts/${script}.py`, ...args], {
    cwd: repo,
    env,
    encoding: "utf-8",
  });
}

function create(repo: string, session: string | null, slug: string, name?: string) {
  return run(repo, session, "task", "create", slug, "--description", "workflow fixture", "--slug", slug,
    ...(name ? ["--workflow", name] : []));
}

function runHook(repo: string, session: string, hook: string) {
  return spawnSync("python3", [path.join(TEMPLATES, hook)], {
    cwd: repo,
    env: { ...process.env, TRELLIS_CONTEXT_ID: session },
    input: JSON.stringify({ cwd: repo }),
    encoding: "utf-8",
  });
}

describe.skipIf(!hasPython())("task-specific workflows", () => {
  let repo: string;
  let definitions: string;

  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-task-workflow-"));
    fs.mkdirSync(path.join(repo, ".heap"), { recursive: true });
    fs.cpSync(SCRIPTS, path.join(repo, ".heap/scripts"), { recursive: true });
    fs.writeFileSync(path.join(repo, ".heap/workflow.md"), workflow("project"));
    definitions = path.join(repo, ".heap/workflows");
    fs.mkdirSync(definitions);
    fs.writeFileSync(path.join(definitions, "feature.md"), workflow("feature"));
    fs.writeFileSync(path.join(definitions, "bugfix.md"), workflow("bugfix"));
  });

  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  it.each(["workflow.md", "workflows/tdd.md", "workflows/channel-driven-subagent-dispatch.md"])(
    "preserves shared testing and review guidance across dispatch modes in each isolated execution step of %s",
    (file) => {
      fs.copyFileSync(path.join(TEMPLATES, "trellis", file), path.join(definitions, "feature.md"));
      const task = create(repo, "main", "policy", "feature");
      expect(task.status, task.stderr).toBe(0);
      for (const step of ["2.1", "2.2"]) {
        const result = run(repo, "worker", "get_context", "--mode", "phase",
          "--task", task.stdout.trim(), "--step", step);
        expect(result.status, result.stderr).toBe(0);
        const shared = result.stdout.split(/^\[(?:Claude Code|codex-inline)/m)[0];
        expect(shared).toContain("heap task testing --task <task-directory-name>");
        expect(shared).not.toContain("task.py testing");
        expect(shared).toContain("--record");
        expect(shared).toMatch(step === "2.1" ? /owner/i : /independent review/i);
        if (step === "2.1") expect(shared).toMatch(/worktree.*HEAD.*untracked/i);
        if (step === "2.2") {
          expect(shared).toMatch(/required.*optional.*checks/i);
          expect(shared).toMatch(/after commit.*pending/i);
          expect(shared).toMatch(/evidence.*environment.*target.*artifact/i);
        }
        for (const platform of ["codex-inline", "codex-sub-agent"]) {
          const filtered = run(repo, "worker", "get_context", "--mode", "phase",
            "--task", task.stdout.trim(), "--step", step, "--platform", platform);
          expect(filtered.status, filtered.stderr).toBe(0);
          expect(filtered.stdout).toContain(shared.trim());
          if (platform === "codex-sub-agent") {
            expect(filtered.stdout).toContain("Active task: <task path>");
          }
          expect(filtered.stdout.includes("Agent type") || filtered.stdout.includes("heap channel spawn"))
            .toBe(platform === "codex-sub-agent");
        }
        if (file === "workflows/tdd.md") expect(shared).toMatch(/skip.*red.*green/i);
      }
      for (const platform of ["codex-inline", "codex-sub-agent"]) {
        for (const step of ["3.4", "3.5"]) {
          const result = run(repo, "worker", "get_context", "--mode", "phase",
            "--task", task.stdout.trim(), "--step", step, "--platform", platform);
          expect(result.status, result.stderr).toBe(0);
          if (step === "3.4") {
            expect(result.stdout).toMatch(/skip.*optional.*mandatory.*project.*workflow.*TDD/i);
            expect(result.stdout).toMatch(/required check.*forbidden.*conflict.*pause/i);
            expect(result.stdout).toMatch(/pre-commit.*during.*commit/i);
            expect(result.stdout).toMatch(/CI.*after.*commit.*pending.*does not.*prevent/i);
            expect(result.stdout).toMatch(/prerequisite.*conflict.*pause/i);
            expect(result.stdout).toMatch(/unrelated staged.*pause/i);
            expect(result.stdout).toMatch(/entire index.*exactly match.*current approved batch/i);
            expect(result.stdout).toMatch(/commit ID.*diff against.*hook effects/i);
            expect(result.stdout).not.toContain("#### 3.5");
          } else {
            expect(result.stdout).toMatch(/post-commit CI.*only.*require/i);
            expect(result.stdout).toMatch(/build.*packag.*install.*use/i);
            expect(result.stdout).toMatch(/artifact.*version.*target.*isolated/i);
            expect(result.stdout).toMatch(/Private.*--no-commit/i);
            expect(result.stdout).toMatch(/every strategy.*target HEAD content.*ancestry alone is insufficient.*cleanup/i);
          }
        }
      }
    },
  );

  it("keeps delivery guidance available after the native Private rendering", () => {
    const source = path.join(TEMPLATES, "trellis/workflow.md");
    const rendered = spawnSync("python3", ["-B", "-c", [
      "import sys",
      "from pathlib import Path",
      "sys.path.insert(0, sys.argv[1])",
      "from private_runtime_entry import render_workflow",
      "print(render_workflow(Path(sys.argv[2]).read_text(encoding='utf-8')))"
    ].join("\n"), SCRIPTS, source], { cwd: repo, encoding: "utf-8" });
    expect(rendered.status, rendered.stderr).toBe(0);
    fs.writeFileSync(path.join(repo, ".heap/workflow.md"), rendered.stdout);

    for (const [step, gate] of [
      ["2.2", /after commit.*pending/i],
      ["3.4", /CI.*after.*commit.*pending.*does not.*prevent/i],
      ["3.5", /build.*packag.*install.*use/i],
    ] as const) {
      const result = run(repo, null, "get_context", "--mode", "phase",
        "--step", step, "--platform", "codex-sub-agent");
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toMatch(gate);
      expect(result.stdout).not.toContain("./.heap/bin/heap");
    }
  });

  it("keeps each session on its task snapshot after source and project workflows change", () => {
    const a = create(repo, "session-a", "feature-task", "feature");
    const b = create(repo, "session-b", "bugfix-task", "bugfix");
    expect(a.status, a.stderr).toBe(0);
    expect(b.status, b.stderr).toBe(0);
    const taskA = a.stdout.trim();
    const taskB = b.stdout.trim();
    const metadata = JSON.parse(fs.readFileSync(path.join(repo, taskA, "task.json"), "utf-8"));
    expect(metadata.meta.trellis_workflow).toMatchObject({ version: 1, name: "feature", sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });

    fs.writeFileSync(path.join(definitions, "feature.md"), workflow("changed definition"));
    fs.unlinkSync(path.join(definitions, "bugfix.md"));
    fs.writeFileSync(path.join(repo, ".heap/workflow.md"), workflow("changed project"));

    expect(run(repo, "session-a", "get_context", "--mode", "phase").stdout).toContain("feature overview");
    expect(run(repo, "session-b", "get_context", "--mode", "phase", "--step", "1.1").stdout).toContain("bugfix step");
    expect(run(repo, "missing-session", "get_context", "--mode", "phase").stdout).toContain("changed project overview");
    expect(run(repo, null, "get_context", "--mode", "phase", "--task", taskB).stdout).toContain("bugfix overview");
  });

  it("keeps unbound tasks on the live project default", () => {
    const task = create(repo, "legacy-session", "legacy");
    expect(task.status, task.stderr).toBe(0);
    fs.writeFileSync(path.join(repo, ".heap/workflow.md"), workflow("new project"));
    expect(run(repo, "legacy-session", "get_context", "--mode", "phase").stdout).toContain("new project overview");
  });

  it.each([
    "shared-hooks/session-start.py",
    "codex/hooks/session-start.py",
    "copilot/hooks/session-start.py",
    "shared-hooks/inject-workflow-state.py",
  ])("injects the selected workflow for the exact session in %s", (hook) => {
    expect(create(repo, "session-a", "feature-task", "feature").status).toBe(0);
    expect(create(repo, "session-b", "bugfix-task", "bugfix").status).toBe(0);
    const a = runHook(repo, "session-a", hook);
    const b = runHook(repo, "session-b", hook);
    const other = runHook(repo, "missing-session", hook);
    expect(a.status, a.stderr).toBe(0);
    expect(b.status, b.stderr).toBe(0);
    expect(a.stdout).toContain("feature ");
    expect(a.stdout).not.toContain("bugfix ");
    expect(b.stdout).toContain("bugfix ");
    expect(b.stdout).not.toContain("feature ");
    expect(other.stdout).not.toContain("feature ");
    expect(other.stdout).not.toContain("bugfix ");
    if (hook === "shared-hooks/inject-workflow-state.py") {
      expect(a.stdout).toContain("supersedes earlier workflow summaries");
      expect(a.stdout).toContain("feature-task/workflow.md");
    }
  });

  it.each([
    { hook: "shared-hooks/session-start.py", platform: "claude", inputKey: "session_id" },
    { hook: "shared-hooks/inject-workflow-state.py", platform: "claude", inputKey: "session_id" },
    { hook: "codex/hooks/session-start.py", platform: "codex", inputKey: "session_id" },
    { hook: "copilot/hooks/session-start.py", platform: "copilot", inputKey: "session_id" },
  ])("resolves task workflow from the native $platform event in $hook", ({ hook, platform, inputKey }) => {
    const sessionId = "event-session";
    const task = create(repo, `${platform}_${sessionId}`, "event-task", "feature");
    expect(task.status, task.stderr).toBe(0);
    const result = spawnSync("python3", [path.join(TEMPLATES, hook)], {
      cwd: repo,
      encoding: "utf-8",
      input: JSON.stringify({ cwd: repo, [inputKey]: sessionId }),
      env: {
        ...process.env,
        TRELLIS_CONTEXT_ID: "",
        CODEX_THREAD_ID: "",
        CLAUDE_CODE_SESSION_ID: "",
        ...(platform === "claude" ? { CLAUDE_PROJECT_DIR: repo } : {}),
      },
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("feature ");
    expect(result.stdout).not.toContain("project breadcrumb");
  });

  it("reports missing or malformed bindings instead of using the project workflow", () => {
    const task = create(repo, "broken-session", "broken", "feature");
    expect(task.status, task.stderr).toBe(0);
    const taskDir = path.join(repo, task.stdout.trim());
    fs.unlinkSync(path.join(taskDir, "workflow.md"));
    let result = run(repo, "broken-session", "get_context", "--mode", "phase");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/bound task workflow/i);
    expect(result.stdout).not.toContain("project overview");

    const recordPath = path.join(taskDir, "task.json");
    const record = JSON.parse(fs.readFileSync(recordPath, "utf-8"));
    record.meta.trellis_workflow = { version: 99 };
    fs.writeFileSync(recordPath, JSON.stringify(record));
    result = run(repo, "broken-session", "get_context", "--mode", "phase");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/invalid task workflow binding/i);
  });

  it.each([
    { label: "empty", content: Buffer.from("  \n") },
    { label: "non-UTF-8", content: Buffer.from([0xff, 0xfe]) },
  ])("rejects a $label bound snapshot instead of falling back", ({ content }) => {
    const task = create(repo, "invalid-snapshot", "invalid-snapshot", "feature");
    expect(task.status, task.stderr).toBe(0);
    fs.writeFileSync(path.join(repo, task.stdout.trim(), "workflow.md"), content);
    const result = run(repo, "invalid-snapshot", "get_context", "--mode", "phase");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/bound task workflow/i);
    expect(result.stdout).not.toContain("project overview");
  });

  it.each([
    "shared-hooks/session-start.py",
    "codex/hooks/session-start.py",
    "copilot/hooks/session-start.py",
    "shared-hooks/inject-workflow-state.py",
  ])("makes a missing task workflow visible in %s", (hook) => {
    const task = create(repo, "broken-session", "broken", "feature");
    expect(task.status, task.stderr).toBe(0);
    fs.unlinkSync(path.join(repo, task.stdout.trim(), "workflow.md"));
    const result = runHook(repo, "broken-session", hook);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("Cannot load task workflow");
    expect(result.stdout).not.toContain("project overview");
    expect(result.stdout).not.toContain("project breadcrumb");
  });

  it.each(["../escape", "missing", "", "a".repeat(65)])("rejects an invalid or missing workflow before creating a task: %s", (name) => {
    const result = run(repo, null, "task", "create", "invalid", "--description", "fixture", "--workflow", name);
    expect(result.status).not.toBe(0);
    expect(fs.existsSync(path.join(repo, ".heap/tasks"))).toBe(false);
  });

  it.each([
    { label: "empty", content: Buffer.from("\n") },
    { label: "non-UTF-8", content: Buffer.from([0xff, 0xfe]) },
  ])("rejects an $label definition before creating a task", ({ content }) => {
    fs.writeFileSync(path.join(definitions, "invalid.md"), content);
    const result = create(repo, null, "invalid", "invalid");
    expect(result.status).not.toBe(0);
    expect(fs.existsSync(path.join(repo, ".heap/tasks"))).toBe(false);
  });

  it("rejects an explicit task reference outside the project", () => {
    const result = run(repo, null, "get_context", "--mode", "phase", "--task", "/etc");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/task cannot be resolved/i);
    expect(result.stdout).not.toContain("project overview");
  });

  it("does not overwrite a previously bound task even with --force", () => {
    const first = create(repo, "same", "existing", "feature");
    expect(first.status, first.stderr).toBe(0);
    const taskDir = path.join(repo, first.stdout.trim());
    const record = fs.readFileSync(path.join(taskDir, "task.json"), "utf-8");
    const snapshot = fs.readFileSync(path.join(taskDir, "workflow.md"), "utf-8");
    for (const options of [[], ["--workflow", "bugfix"]]) {
      const result = run(repo, "same", "task", "create", "existing", "--description", "fixture", "--slug", "existing", "--force", ...options);
      expect(result.status).not.toBe(0);
      expect(fs.readFileSync(path.join(taskDir, "task.json"), "utf-8")).toBe(record);
      expect(fs.readFileSync(path.join(taskDir, "workflow.md"), "utf-8")).toBe(snapshot);
    }
    fs.writeFileSync(path.join(taskDir, "task.json"), "{broken");
    const broken = run(repo, "same", "task", "create", "existing", "--description", "fixture", "--slug", "existing", "--force");
    expect(broken.status).not.toBe(0);
    expect(fs.readFileSync(path.join(taskDir, "task.json"), "utf-8")).toBe("{broken");
    expect(fs.readFileSync(path.join(taskDir, "workflow.md"), "utf-8")).toBe(snapshot);
  });

  it("reserves workflow metadata from generic create and set-meta commands", () => {
    const invalid = run(repo, null, "task", "create", "invalid", "--description", "fixture", "--meta", "trellis_workflow=broken");
    expect(invalid.status).not.toBe(0);
    expect(invalid.stderr).toMatch(/reserved/i);
    expect(fs.existsSync(path.join(repo, ".heap/tasks"))).toBe(false);

    const task = create(repo, "meta-session", "bound", "feature");
    expect(task.status, task.stderr).toBe(0);
    const recordPath = path.join(repo, task.stdout.trim(), "task.json");
    const original = fs.readFileSync(recordPath, "utf-8");
    const result = run(repo, "meta-session", "task", "set-meta", task.stdout.trim(), "trellis_workflow", "broken");
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/reserved/i);
    expect(fs.readFileSync(recordPath, "utf-8")).toBe(original);
  });

  it.skipIf(process.platform === "win32")("rejects a symlinked definition", () => {
    fs.symlinkSync(path.join(definitions, "feature.md"), path.join(definitions, "alias.md"));
    const result = create(repo, null, "link-task", "alias");
    expect(result.status).not.toBe(0);
    expect(fs.existsSync(path.join(repo, ".heap/tasks"))).toBe(false);
  });

  it.skipIf(process.platform === "win32")("rejects a symlinked bound snapshot", () => {
    const task = create(repo, "link-session", "link-task", "feature");
    expect(task.status, task.stderr).toBe(0);
    const snapshot = path.join(repo, task.stdout.trim(), "workflow.md");
    fs.unlinkSync(snapshot);
    fs.symlinkSync(path.join(definitions, "feature.md"), snapshot);
    const result = run(repo, "link-session", "get_context", "--mode", "phase");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/bound task workflow.*regular file/i);
    expect(result.stdout).not.toContain("feature overview");
  });

  it.skipIf(process.platform === "win32")("does not create task data through a symlinked tasks directory", () => {
    const outside = path.join(repo, "outside");
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(repo, ".heap/tasks"), "dir");
    const result = create(repo, null, "linked", "feature");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/symlink/i);
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("allows the .heap root itself to be a symlink", () => {
    const store = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-workflow-store-"));
    try {
      const destination = path.join(store, "trellis");
      fs.renameSync(path.join(repo, ".heap"), destination);
      fs.symlinkSync(destination, path.join(repo, ".heap"), "dir");
      const task = create(repo, "linked-root", "linked-root", "feature");
      expect(task.status, task.stderr).toBe(0);
      const phase = run(repo, "linked-root", "get_context", "--mode", "phase");
      expect(phase.status, phase.stderr).toBe(0);
      expect(phase.stdout).toContain("feature overview");
    } finally {
      fs.rmSync(store, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")("does not force-create a workflow through a symlinked task directory", () => {
    const task = create(repo, null, "linked");
    expect(task.status, task.stderr).toBe(0);
    const taskDir = path.join(repo, task.stdout.trim());
    const outside = path.join(repo, "outside-task");
    fs.renameSync(taskDir, outside);
    fs.symlinkSync(outside, taskDir, "dir");
    const before = fs.readFileSync(path.join(outside, "task.json"), "utf-8");
    const result = run(repo, null, "task", "create", "linked", "--description", "fixture", "--slug", "linked", "--workflow", "feature", "--force");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/symlink/i);
    expect(fs.readFileSync(path.join(outside, "task.json"), "utf-8")).toBe(before);
    expect(fs.existsSync(path.join(outside, "workflow.md"))).toBe(false);
  });
});
