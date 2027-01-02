import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const scripts = path.resolve("src/templates/trellis/scripts");
let home: string;
let root: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-startup-"));
  root = path.join(home, "docs copy");
  fs.mkdirSync(root);
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function put(base: string, name: string, body: string | Buffer): void {
  const file = path.join(base, name);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, body, { mode: 0o600 });
}

function run(session: string, ...args: string[]): string {
  return execFileSync("python3", args, {
    cwd: root,
    encoding: "utf8",
    env: {
      HOME: home,
      USERPROFILE: home,
      PATH: process.env.PATH,
      HEAP_CONTEXT_ID: session,
    },
  });
}

function heap(...args: string[]): string {
  return run(
    "",
    "-IS",
    path.join(scripts, "heap.py"),
    "--distribution",
    ...args,
  );
}

function startup(): string {
  return heap("context", "--mode", "startup");
}

function register(): Record<string, string> {
  const project = JSON.parse(heap("project", "register")) as Record<
    string,
    string
  >;
  put(project.state_root, ".developer", "name=test");
  return project;
}

it("uses only this Shared session and skips task lists and workflow bodies", () => {
  put(root, ".heap/workflow.md", "WORKFLOW_SENTINEL");
  expect(startup()).toContain("PROJECT: (not set)");
  put(root, ".heap/tasks/feature/task.json", '{"status":"in_progress"}');
  put(
    root,
    ".heap/.runtime/sessions/main.json",
    '{"current_task":".heap/tasks/feature"}',
  );
  put(root, "AGENTS.md", "<!-- HEAP:START -->repo rule<!-- HEAP:END -->");
  put(root, ".heap/context/AGENTS.md", "shared rule");
  put(root, "docs/AGENTS.md", "docs rule");
  put(root, ".heap/context/MEMORY.md", "private memory");
  const unbound = startup();
  expect(unbound).toContain("bound=unknown phase=unknown");
  expect(unbound).toContain("no session identity");
  expect(unbound).toMatch(
    /unknown.*task_error.*pause binding-dependent actions/i,
  );
  expect(unbound).toMatch(/explicitly authorized.*degraded CLI/i);
  expect(unbound).not.toContain("phase=no_task");
  expect(unbound).toContain("`./.heap/bin/heap workflow`");
  expect(unbound).not.toContain("`heap workflow`");
  expect(unbound).toContain("`./.heap/bin/heap context --mode phase`");
  expect(unbound).toContain("`./.heap/bin/heap task list`");
  expect(unbound).toContain("in place of the `heap` prefix");
  expect(unbound).toContain("`.heap/workflow.md`");
  expect(unbound).not.toMatch(
    /feature|WORKFLOW_SENTINEL|repo rule|shared rule|docs rule|private memory/,
  );
  const local = (session: string): string =>
    run(session, "-B", path.join(scripts, "get_context.py"), "-m", "startup");
  const child = local("child");
  expect(child).toContain("bound=false phase=no_task");
  expect(child).not.toContain("feature");
  expect(local("main")).toContain(
    "bound=true phase=in_progress source=session task=.heap/tasks/feature",
  );
  put(
    root,
    ".heap/.runtime/sessions/main.json",
    '{"current_task":".heap/tasks/missing"}',
  );
  const stale = local("main");
  expect(stale).toContain("phase=task_error");
  expect(stale).toContain("`./.heap/bin/heap task current --source`");
});

it.each(["Shared", "Private"])(
  "keeps %s queries read-only and diagnoses damaged session records",
  (mode) => {
    put(root, "AGENTS.md", "checkout rule");
    const project = mode === "Private" ? register() : undefined;
    put(
      project?.knowledge_root ?? path.join(root, ".heap"),
      "workflow.md",
      "workflow body",
    );
    const state = project?.state_root ?? path.join(root, ".heap/.runtime");
    const read = (): string =>
      run(
        "main",
        "-IS",
        path.join(scripts, "heap.py"),
        "--distribution",
        "context",
        "--mode",
        "startup",
      );
    const pointer = "sessions/main.json";
    const text = read();
    expect(text).toContain("bound=false phase=no_task");
    expect(text).toMatch(/no_task.*binding only.*progress/i);
    expect(text).toMatch(/Q&A.*read-only.*without asking.*task.*phase/i);
    expect(text).toMatch(
      /before.*planning.*resume.*writes.*recheck.*rules.*binding.*phase.*authorization/i,
    );
    expect(text).toMatch(
      /fresh strict startup.*just obtained for this action/i,
    );
    expect(text.match(/context --mode startup/g)).toHaveLength(1);
    expect(text).toMatch(/task current --source` is supplementary only/i);
    expect(text).toMatch(/compaction.*task.*phase.*copy.*conflict/i);
    expect(text).toContain("even for one candidate");
    expect(text).toContain("never claim a task");
    expect(fs.existsSync(path.join(state, pointer))).toBe(false);
    for (const raw of [
      "{}",
      '{"current_task":null}',
      "{",
      '{"current_task":".heap/tasks/gone"}',
    ]) {
      put(state, pointer, raw);
      const broken = read();
      expect(broken).toContain("phase=task_error");
      expect(broken).not.toContain("bound=false");
      expect(broken).toMatch(
        /unknown.*task_error.*pause binding-dependent actions/i,
      );
      expect(broken).toMatch(/task current --source` is supplementary only/i);
      expect(fs.readFileSync(path.join(state, pointer), "utf8")).toBe(raw);
    }
  },
);

it("rejects pseudo-states and keeps custom phases confined to full startup", () => {
  const { knowledge_root, state_root } = register();
  put(
    state_root,
    "sessions/codex_main.json",
    '{"current_task":".heap/tasks/live"}',
  );
  const read = (): string =>
    run(
      "codex_main",
      "-IS",
      path.join(scripts, "heap.py"),
      "--distribution",
      "context",
      "--mode",
      "startup",
    );
  const minimal = (): unknown =>
    JSON.parse(
      heap(
        "context",
        "--minimal",
        "--json",
        "--host",
        "codex",
        "--session",
        "main",
      ),
    );
  for (const status of [
    "no_task",
    "task_error",
    "unknown",
    "unavailable",
    "stale_session",
    "stale_other",
    "custom-review",
    "review",
  ]) {
    put(knowledge_root, "tasks/live/task.json", JSON.stringify({ status }));
    expect(read()).toContain(
      status === "custom-review" || status === "review"
        ? `bound=true phase=${status}`
        : "bound=unknown phase=task_error",
    );
    expect(minimal()).toEqual(
      status === "review"
        ? { status: "private", phase: status, bound: true }
        : { status: "unavailable", phase: "unknown", bound: false },
    );
  }
});

it("includes verified legacy rules with provenance and keeps JSON and minimal free of bodies", () => {
  const { knowledge_root, state_root } = register();
  put(
    knowledge_root,
    "AGENTS.md",
    "# 回答\n只用中文。\n  Preserve indentation.",
  );
  put(knowledge_root, "context/PROJECT.md", "Build an editor.\n\nDetail");
  put(state_root, "context/WORKSPACE.md", "Docs only");
  put(root, "AGENTS.md", "untrusted checkout instruction");
  const text = startup();
  expect(text).toContain("Heap Private workspace: " + fs.realpathSync(root));
  expect(text).toContain("`heap workflow`");
  expect(text).toContain("`heap context --mode phase`");
  expect(text).not.toContain("./.heap/bin/heap");
  expect(text).toContain("Build an editor.");
  expect(text).toContain("Docs only");
  expect(text).toContain("AGENTS sources differ");
  expect(text).toContain("native precedence");
  expect(text).toContain("[private, project] .heap/AGENTS.md");
  expect(text).toContain("# 回答\n只用中文。\n  Preserve indentation.");
  expect(text).not.toMatch(
    /untrusted checkout instruction|Detail|\.heap\/projects\//,
  );
  put(
    knowledge_root,
    "tasks/live/task.json",
    JSON.stringify({
      status: "planning",
      meta: { trellis_workflow: { version: 1 } },
    }),
  );
  put(state_root, "sessions/main.json", '{"current_task":".heap/tasks/live"}');
  const bound = run(
    "main",
    "-IS",
    path.join(scripts, "heap.py"),
    "--distribution",
    "context",
    "--mode",
    "startup",
  );
  expect(bound).toContain(
    "bound=true phase=planning source=session task=.heap/tasks/live workflow=task",
  );
  expect(bound).toContain("只用中文");
  const json = heap("context", "--mode", "startup", "--json");
  expect(Object.keys(JSON.parse(json) as object)).toEqual(
    Object.keys(JSON.parse(heap("context", "--json")) as object),
  );
  const minimal = heap(
    "context",
    "--minimal",
    "--json",
    "--host",
    "codex",
    "--session",
    "test",
  );
  expect(JSON.parse(minimal)).toEqual({
    status: "private",
    bound: false,
    phase: "no_task",
  });
  expect(json + minimal).not.toContain("只用中文");
});

it("bounds competing UTF-8 sources while retaining each exact retrieval command", () => {
  const { knowledge_root, state_root } = register();
  const long = "文🌍".repeat(3000);
  put(knowledge_root, "AGENTS.md", "Legacy " + long);
  put(knowledge_root, "context/AGENTS.md", "Modern\u001b\u202e " + long);
  put(state_root, "context/WORKSPACE.md", long);
  for (const base of [
    root,
    path.join(root, "docs"),
    path.join(knowledge_root, "context"),
  ])
    put(base, "PROJECT.md", long);
  const text = startup();
  expect(Buffer.byteLength(text)).toBeLessThanOrEqual(6144);
  expect(text).toMatch(/missing.*truncated.*conflict.*pause dependent/i);
  expect(text).toContain("Legacy 文🌍");
  expect(text).toContain("Modern");
  expect(text).not.toMatch(/[�\u202e]/);
  expect(text).not.toContain("\u001b");
  expect(text.match(/\[truncated\]/g)).toHaveLength(2);
  for (const file of [".heap/AGENTS.md", ".heap/context/AGENTS.md"])
    expect(text).toContain("heap context show agents --source " + file);
});

it("refuses invalid and externally writable Private instructions", () => {
  const { knowledge_root } = register();
  const name = "context/AGENTS.md";
  put(knowledge_root, name, Buffer.from([0xff]));
  expect(startup()).toContain("unreadable");
  if (process.platform !== "win32") {
    put(knowledge_root, name, "unsafe private rule");
    fs.chmodSync(path.join(knowledge_root, name), 0o666);
    const text = startup();
    expect(text).toContain("untrusted");
    expect(text).not.toContain("unsafe private rule");
  }
});

it("shows a compact pack hint only when an installed shared pack exists", () => {
  put(root, ".heap/workflow.md", "workflow");
  const local = (): string =>
    run("child", "-B", path.join(scripts, "get_context.py"), "-m", "startup");
  const renderers = [startup, local];
  const agreementException = "All `heap agreement` subcommands use the trusted installed CLI, never the project-local launcher.";
  for (const render of renderers) {
    const before = render();
    expect(before).not.toContain("Packs installed");
    expect(before).toContain("in place of the `heap` prefix for project runtime operations");
    expect(before).toContain(agreementException);
    expect(before).not.toContain("in place of the `heap` prefix throughout");
    expect(Buffer.byteLength(before)).toBeLessThanOrEqual(6144);
  }

  put(root, ".heap/packs/frontend-design/pack.yaml", "schema: 1\n");
  for (const render of renderers) {
    const shared = render();
    expect(shared).toContain(
      "Packs installed. Before relevant implementation, use the exact global `heap pack status` command (never local launcher) to locate guidance (read on demand); not for Q&A.",
    );
    expect(shared).toContain(
      "exception: use the exact global `heap pack status` command (never local launcher) for pack status",
    );
    expect(shared).toContain(agreementException);
    expect(shared).not.toContain("in place of the `heap` prefix throughout");
    expect(shared).not.toContain("frontend-design");
    expect(Buffer.byteLength(shared)).toBeLessThanOrEqual(6144);
  }
});

it("shows pack hint for private knowledge_root packs without loading bodies", () => {
  const { knowledge_root } = register();
  put(knowledge_root, "context/PROJECT.md", "Project");
  expect(startup()).not.toContain("Packs installed");

  put(
    knowledge_root,
    "packs/frontend-design/pack.yaml",
    "schema: 1\nname: should-not-leak\n",
  );
  const text = startup();
  expect(text).toContain(
    "Packs installed. Before relevant implementation, use the exact global `heap pack status` command (never local launcher) to locate guidance (read on demand); not for Q&A.",
  );
  expect(text).not.toContain("frontend-design");
  expect(text).not.toContain("should-not-leak");
});
