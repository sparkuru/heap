import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

let root: string;
let config: string;
const create = [
  "create",
  "demo",
  "--slug",
  "demo",
  "--description",
  "Mode lifecycle",
];

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-mode-"));
  config = path.join(root, ".heap/config.yaml");
  fs.mkdirSync(path.join(root, ".codex"));
  fs.cpSync(
    path.resolve(__dirname, "../../src/templates/trellis/scripts"),
    path.join(root, ".heap/scripts"),
    { recursive: true, filter: (src) => path.basename(src) !== "__pycache__" },
  );
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function run(args: string[], ok = true, session = "mine") {
  const result = spawnSync("python3", [".heap/scripts/task.py", ...args], {
    cwd: root,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      TRELLIS_DEVELOPER: "tester",
      TRELLIS_CONTEXT_ID: session,
      PYTHONUTF8: "1",
    },
  });
  expect(result.status, result.stderr + result.stdout).toBe(ok ? 0 : 1);
  return (ok ? result.stdout : result.stderr + result.stdout).trim();
}

function record(dir: string) {
  return JSON.parse(
    fs.readFileSync(path.resolve(root, dir, "task.json"), "utf8"),
  );
}

it.each([
  ["learning", ["Read a map", "Plot route A", "Reached A without help"]],
  [
    "discussion",
    ["Budget", "Cut or defer", "Defer", "Team B still favors cuts"],
  ],
  ["creative", ["Poster", "Two drafts", "poster.svg", "Readable at distance"]],
] as const)(
  "archives %s evidence without a branch or curated manifests",
  (mode, answers) => {
    fs.writeFileSync(config, "task_mode: development\n");
    const dir = run([...create, "--mode", mode]);
    const file = path.join(root, dir, "MODE.md");
    expect(record(dir).meta.heap_mode).toBe(mode);
    expect(
      fs.readFileSync(path.join(root, dir, "implement.jsonl"), "utf8"),
    ).toBe("");
    run(["start", dir], true, "");
    expect(record(dir).status).toBe("in_progress");
    run(["mode", "--set", "development"], false);
    run([...create, "--force"], false);
    const archive = ["archive", dir];
    const template = fs.readFileSync(file, "utf8");
    let index = 0;
    const filled = template.replace(
      /^## .+$/gm,
      (heading) => heading + "\n" + answers[index++],
    );
    expect(index).toBe(answers.length);
    const lastAnswer = answers[answers.length - 1];
    if (lastAnswer === undefined) throw new Error("Missing final answer");
    fs.writeFileSync(
      file,
      filled.replace(lastAnswer, "<!-- incomplete -->"),
    );
    expect(run([...archive, "--skip-branch-validation"], false)).toContain(
      "MODE.md",
    );
    expect(record(dir).status).toBe("in_progress");
    fs.writeFileSync(file, filled);
    const archived = run(archive);
    expect(record(archived).status).toBe("completed");
    expect(run(["mode", "--task", archived])).toContain(filled.trim());
    run(["mode", "--task", archived, "--set", "development"], false);
    run([...create, "--force"], false);
  },
);

it("rejects placeholder-only sections and accepts substantive lists", () => {
  const dir = run([...create, "--mode", "discussion"]);
  run(["start", dir], true, "");
  const file = path.join(root, dir, "MODE.md");
  const answers = [
    "- A clear issue",
    "1. Compare two options",
    "- [ ] TODO: decide after comparing the options",
    "- none",
  ];
  let index = 0;
  const template = fs.readFileSync(file, "utf8");
  const filled = template.replace(
    /^## .+$/gm,
    (heading) => heading + "\n" + answers[index++],
  );
  expect(index).toBe(answers.length);

  fs.writeFileSync(file, template.replace(/^## .+$/gm, "$&\n- TBD"));
  expect(run(["archive", dir, "--skip-branch-validation"], false)).toContain(
    "Missing MODE.md evidence: Issue, Alternatives, Conclusion, Unresolved disagreements",
  );

  const placeholders = [
    "TODO", "tbd", "...", "- TBD", "* todo", "+ ...", "1. TBD", "2) TODO",
    "- [ ] TBD", "3. [ ] ...", "- [x] TODO", "-", "*", "+", "1.", "2)",
    "[ ]", "- [ ]", "- [x]", "- TODO\n* TBD\n1. [ ] ...",
  ];
  for (const placeholder of placeholders) {
    fs.writeFileSync(file, filled.replace("- A clear issue", placeholder));
    expect(run(["archive", dir, "--skip-branch-validation"], false)).toContain(
      "Missing MODE.md evidence: Issue",
    );
  }
  expect(record(dir).status).toBe("in_progress");
  fs.writeFileSync(file, filled);
  expect(record(run(["archive", dir])).status).toBe("completed");
});

it("preserves planning notes, session isolation, testing and workflow binding", () => {
  fs.writeFileSync(config, "task_mode: learning\n");
  fs.mkdirSync(path.join(root, ".heap/workflows"));
  fs.writeFileSync(
    path.join(root, ".heap/workflows/demo.md"),
    "# Demo\n## Phase Index\nExample\n## Phase 1: Plan\n#### 1.1 Plan\nExample\n",
  );
  const dir = run([...create, "--workflow", "demo", "--meta", "ticket=A"]);
  const before = record(dir);
  expect(before.status).toBe("planning");
  expect(before.meta.heap_mode).toBe("learning");
  fs.writeFileSync(config, "task_mode: creative\n");
  expect(run(["mode"])).toContain("Mastery evidence");
  run(["mode", "--set", "discussion"], false, "other");
  run(["testing", "--set", "focused"]);
  const file = path.join(root, dir, "MODE.md");
  fs.appendFileSync(file, "Personal notes\n");
  expect(run(["mode", "--set", "discussion"])).toContain("Personal notes");
  expect(record(dir).meta).toEqual({ ...before.meta, heap_mode: "discussion" });
  expect(run(["testing"])).toContain("focused");
  run(["start", dir]);
  run(["mode", "--task", dir, "--set", "creative"], false);
  run(["set-meta", dir, "heap_mode", "creative"], false);
  expect(run(["mode"])).toContain("Task mode: discussion");
});

it("keeps legacy development gates and rejects invalid or reserved values", () => {
  run([...create, "--meta", "heap_mode=creative"], false);
  fs.writeFileSync(config, "task_mode: other\n");
  run(create, false);
  fs.writeFileSync(config, "");
  const dir = run(create);
  const data = record(dir);
  expect(data.meta).toEqual({});
  delete data.meta;
  fs.writeFileSync(path.resolve(root, dir, "task.json"), JSON.stringify(data));
  fs.writeFileSync(config, "task_mode: creative\n");
  expect(run(["mode"])).toContain("development");
  expect(run(["start", dir], false)).toContain("no curated entries");
  run(["start", dir, "--allow-empty-context"]);
  run([...create, "--force"], false);
  run(["mode", "--set", "creative"], false);
  const archived = run(["archive", dir, "--no-commit"]);
  expect(run(["mode", "--task", archived])).toContain("development");
});

it.skipIf(process.platform === "win32")(
  "refuses linked evidence without touching its target",
  () => {
    const dir = run(create);
    const external = path.join(root, "notes.md");
    fs.writeFileSync(external, "private notes");
    fs.symlinkSync(external, path.join(root, dir, "MODE.md"));
    expect(run(["mode", "--set", "learning"], false)).toContain("MODE.md");
    expect(record(dir).meta).toEqual({});
    expect(fs.readFileSync(external, "utf8")).toBe("private notes");
  },
);

it.each(["development", "learning"])(
  "keeps %s locked across repeated force rebuilds",
  (mode) => {
    const args = [...create, "--mode", mode];
    run([...args, "--meta", "heap_mode_locked=true"], false);
    const dir = run(args);
    run(["set-meta", dir, "heap_mode_locked", "true"], false);
    run(["start", dir, "--allow-empty-context"], true, "");
    for (let i = 0; i < 2; i++) {
      run([...args, "--force"]);
      expect(record(dir).status).toBe("planning");
      expect(record(dir).meta).toEqual(
        mode === "development" ? {} : { heap_mode: mode },
      );
      run(["set-meta", dir, "heap_mode_locked", "false"], false);
      run(["mode", "--task", dir, "--set", "creative"], false);
      run([...create, "--force", "--mode", "creative"], false);
      expect(run(["mode", "--task", dir])).toContain("Task mode: " + mode);
    }
  },
);

it("removes the override on return to development during planning", () => {
  fs.writeFileSync(config, "task_mode: learning\n");
  const dir = run([...create, "--meta", "ticket=A"]);
  run([...create, "--meta", "ticket=A", "--force"]);
  run(["mode", "--set", "development"]);
  expect(record(dir).meta).toEqual({ ticket: "A" });
  expect(run(["mode"])).toContain("Task mode: development");
});
