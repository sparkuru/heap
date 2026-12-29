import * as atomic from "../../src/utils/atomic-write.js";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { init } from "../../src/commands/init.js";
import { update } from "../../src/commands/update.js";

let root: string;
const file = (name: string) => path.join(root, name);
const read = (name: string) => fs.readFileSync(file(name), "utf8");
const write = (name: string, content: string) =>
  fs.writeFileSync(file(name), content);
function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" });
}

function dirtyRepo(): void {
  git("init", "-q");
  write("source.txt", "base");
  git("add", "source.txt");
  git(
    "-c",
    "user.name=Local",
    "-c",
    "user.email=local@example.invalid",
    "commit",
    "-qm",
    "base",
  );
  write("source.txt", "index");
  git("add", "source.txt");
  write("source.txt", "worktree");
  write("prd.md", "# Local plan");
}

const exclude = ".git/info/exclude";
const marker = ".heap/.private";
function legacyPrivate(): void {
  fs.mkdirSync(file(".heap"));
  write(marker, "[]");
  if (fs.existsSync(file(exclude))) write(exclude, read(exclude) + "\n/.heap/\n");
}

const setup = { yes: true, private: true, user: "fixture" };
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-private-integration-"));
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
  ])
    vi.stubEnv(key, undefined);
  vi.stubEnv("GIT_CONFIG_GLOBAL", os.devNull);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.stubEnv("GIT_OPTIONAL_LOCKS", "0");
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

it("keeps all six integrations, update copies, archives and journals out of a dirty index", async () => {
  dirtyRepo();
  legacyPrivate();
  write(".gitignore", "build/\n");
  write(".gitattributes", "*.txt text\n");
  fs.mkdirSync(file(".github"));
  write(".github/mine", "mine");
  const state = () => [
    git("rev-parse", "HEAD"),
    fs.readFileSync(file(".git/index")),
    git("status", "--porcelain", "-uall"),
    ...["source.txt", "prd.md", ".gitignore", ".gitattributes"].map(read),
  ];
  const before = state();
  await init({
    ...setup,
    claude: true,
    codex: true,
    opencode: true,
    copilot: true,
    dsh: true,
    omp: true,
    withStatusline: true,
  });
  expect(state()).toEqual(before);
  expect(read(exclude)).toContain("/.claude/hooks/statusline.py\n");
  const rules = read(exclude);
  await init({ yes: true });
  await update({ skipAll: true });
  expect(read(exclude)).toBe(rules);
  expect(state()).toEqual(before);
  write("AGENTS.md", "local\n");
  await update({ createNew: true });
  expect(read("AGENTS.md")).toBe("local\n");
  expect(read("AGENTS.md.new")).toContain("<!-- HEAP:START -->");
  expect(read(exclude)).toContain("/AGENTS.md.new\n");
  expect(
    fs.readdirSync(file(".heap")).some((n) => n.startsWith(".backup-")),
  ).toBe(true);
  await init({ yes: true });
  write(".heap/config.yaml", "session_auto_commit: true\n");
  const script = (name: string, ...args: string[]) => {
    const result = spawnSync(
      "python3",
      [".heap/scripts/" + name + ".py", ...args],
      { cwd: root, encoding: "utf8" },
    );
    expect(result.status, result.stderr).toBe(0);
    return result.stderr + result.stdout;
  };
  script(
    "task",
    "create",
    "Private task",
    "--slug",
    "local",
    "--description",
    "Check local archive",
  );
  const task = fs
    .readdirSync(file(".heap/tasks"))
    .find((n) => n.endsWith("-local"));
  expect(task).toBeDefined();
  expect(script("task", "archive", String(task))).toContain(
    "session_auto_commit: false",
  );
  expect(script("add_session", "--title", "Private journal")).toContain(
    "session_auto_commit: false",
  );
  expect(read(".heap/workspace/fixture/journal-1.md")).toContain(
    "Private journal",
  );
  expect(state()).toEqual(before);
}, 30000);

it("stops at a failed exclude rename and reports only missing rules", async () => {
  dirtyRepo();
  legacyPrivate();
  write(exclude, "# local rules\n/.heap/\n/AGENTS.md");
  const state = () => [
    git("rev-parse", "HEAD"),
    fs.readFileSync(file(".git/index")),
    read("source.txt"),
    read("prd.md"),
    read(exclude),
  ];
  const before = state();
  const cause = new Error("ENOSPC: exclude rename failed");
  const rename = fs.renameSync;
  vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (to === file(exclude)) throw cause;
    rename(from, to);
  });
  const result = init({ ...setup, claude: true, withStatusline: true });
  await expect(result).rejects.toMatchObject({ cause });
  await expect(result).rejects.toThrow(
    /ENOSPC: exclude rename failed[\s\S]*unprotected[\s\S]*Do not run git add[\s\S]*manually add[\s\S]*git check-ignore -v/,
  );
  await expect(result).rejects.not.toThrow(/\n\/\.heap\/\n/);
  await expect(result).rejects.toThrow("/.claude/hooks/statusline.py");
  await expect(result).rejects.not.toThrow(/\n\/AGENTS\.md$/m);
  expect(state()).toEqual(before);
  for (const name of [".claude", "AGENTS.md"])
    expect(fs.existsSync(file(name))).toBe(false);
});

it.each([
  "GIT_COMMON_DIR",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_CONFIG_COUNT",
  "GIT_GLOB_PATHSPECS",
])("rejects %s even when empty before changing excludes", async (key) => {
  git("init", "-q");
  legacyPrivate();
  const before = read(exclude);
  vi.stubEnv(key, "");
  await expect(init({ ...setup, coreOnly: true })).rejects.toThrow(
    `Unsafe Git environment overrides: ${key}`,
  );
  expect(read(exclude)).toBe(before);
  expect(fs.readdirSync(file(".heap"))).toEqual([".private"]);
});

it("protects a core-only non-Git installation after git init and when adding platforms", async () => {
  legacyPrivate();
  write("prd.md", "# Local plan");
  const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  await init({ ...setup, coreOnly: true });
  expect(warning).toHaveBeenCalledWith(expect.stringContaining("git init"));
  expect(fs.existsSync(file(marker))).toBe(true);
  git("init", "-q");
  await init({ yes: true });
  await init({ yes: true, codex: true });
  expect(git("status", "--porcelain", "-uall")).toBe("?? prd.md\n");
  expect(fs.existsSync(file(".gitattributes"))).toBe(false);
});

it.each(["AGENTS.md", ".claude/hooks/statusline.py"])(
  "rejects tracked %s before any private write",
  async (name) => {
    dirtyRepo();
    legacyPrivate();
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    write(name, "mine");
    git("add", name);
    const rules = read(exclude);
    await expect(
      init({ ...setup, claude: true, withStatusline: true, force: true }),
    ).rejects.toThrow(name);
    expect(read(exclude)).toBe(rules);
    expect(read(name)).toBe("mine");
    expect(fs.readdirSync(file(".heap"))).toEqual([".private"]);
  },
);

it("refuses user copies and tracked outputs before backups or new excludes", async () => {
  dirtyRepo();
  legacyPrivate();
  await init({ ...setup, coreOnly: true });
  write("AGENTS.md", "edited");
  write("AGENTS.md.new", "mine");
  const rules = read(exclude);
  const files = fs.readdirSync(file(".heap"));
  await expect(update({ createNew: true })).rejects.toThrow("AGENTS.md.new");
  git("add", "-f", "AGENTS.md");
  await expect(init({ yes: true, codex: true })).rejects.toThrow(
    "Tracked: AGENTS.md",
  );
  await expect(update({ force: true })).rejects.toThrow("Tracked: AGENTS.md");
  expect(read(exclude)).toBe(rules);
  expect(read("AGENTS.md.new")).toBe("mine");
  expect(read("AGENTS.md")).toBe("edited");
  expect(fs.readdirSync(file(".heap"))).toEqual(files);
});

it.each([
  { monorepo: true, coreOnly: true },
  { codex: true },
  { registry: "invalid", coreOnly: true },
])(
  "leaves no private plan after rejected options or layout %j",
  async (options) => {
    dirtyRepo();
    legacyPrivate();
    fs.mkdirSync(file(".codex"));
    write(".codex/skills", "mine");
    const before = read(exclude);
    const result = init({ ...setup, ...options });
    if ("registry" in options) await expect(result).rejects.toThrow();
    else await expect(result).rejects.toThrow(/monorepo|\.codex\/skills/);
    expect(fs.readdirSync(file(".heap"))).toEqual([".private"]);
    expect(read(exclude)).toBe(before);
    expect(read(".codex/skills")).toBe("mine");
  },
);

it("does not claim a user's file after interrupted private setup", async () => {
  dirtyRepo();
  fs.mkdirSync(file(".heap"));
  write(marker, JSON.stringify(["AGENTS.md"]));
  write(exclude, read(exclude) + "\n/.heap/\n/AGENTS.md\n");
  write("AGENTS.md", "mine");
  const rules = read(exclude);
  await expect(init({ ...setup, force: true, coreOnly: true })).rejects.toThrow(
    "AGENTS.md",
  );
  expect(read("AGENTS.md")).toBe("mine");
  expect(read(exclude)).toBe(rules);
  expect(fs.readdirSync(file(".heap"))).toEqual([".private"]);
});

it("saves stage evidence outside the receipt before publishing it", async () => {
  dirtyRepo();
  legacyPrivate();
  write("PRD.md", "# Another plan");
  const original = atomic.writeFileAtomic;
  const receipt = file(".heap/.template-hashes.json");
  const mainline = ".heap/mainline.md";
  const guide = ".heap/tasks/00-bootstrap-guidelines/prd.md";
  vi.spyOn(atomic, "writeFileAtomic").mockImplementation(
    (target, data, options) => {
      if (target === receipt) {
        expect(read(mainline)).toContain("prd.md");
        expect(read(guide)).toContain("PRD.md");
        expect(String(data)).not.toContain(mainline);
        expect(String(data)).not.toContain(guide);
      }
      original(target, data, options);
    },
  );
  await init({ ...setup, coreOnly: true });
  expect(fs.existsSync(receipt)).toBe(true);
});

function isolatedHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-team-home-"));
  onTestFinished(() => fs.rmSync(home, { recursive: true, force: true }));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  return home;
}

it("reuses external knowledge without importing or changing team files", async () => {
  const home = isolatedHome();
  dirtyRepo();
  fs.mkdirSync(file(".trellis/scripts"), { recursive: true });
  write(".trellis/scripts/init_developer.py", "raise RuntimeError('team script')");
  write(".trellis/workflow.md", "team workflow");
  write("AGENTS.md", "team rules");
  git("add", ".trellis", "AGENTS.md");
  const snapshot = () => [
    git("rev-parse", "HEAD"),
    git("ls-files", "--stage"),
    git("diff"),
    git("status", "--porcelain", "-uall"),
    read(exclude),
  ];
  const before = snapshot();
  const projects = path.join(home, ".heap/projects");
  await init(setup);
  const ids = fs.readdirSync(projects);
  expect(ids).toHaveLength(1);
  const knowledge = path.join(projects, ids[0], "knowledge");
  const workflow = path.join(knowledge, "workflow.md");
  expect(fs.readFileSync(workflow, "utf8")).not.toContain("team workflow");
  expect(fs.existsSync(path.join(knowledge, "scripts"))).toBe(false);
  fs.writeFileSync(workflow, "private edits");
  await init(setup);
  expect(fs.readdirSync(projects)).toEqual(ids);
  expect(fs.readFileSync(workflow, "utf8")).toBe("private edits");
  expect(fs.existsSync(file(".heap"))).toBe(false);
  expect(snapshot()).toEqual(before);
});

it("keeps private monorepo configuration and specs outside the business repository", async () => {
  const home = isolatedHome();
  dirtyRepo();
  fs.mkdirSync(file("packages/web"), { recursive: true });
  fs.mkdirSync(file("packages/api"), { recursive: true });
  write(
    "packages/web/package.json",
    JSON.stringify({ name: "@scope/web", dependencies: { react: "18" } }),
  );
  write("packages/api/go.mod", "module example.com/api\n\ngo 1.22\n");
  write("pnpm-workspace.yaml", "packages:\n  - packages/*\n");
  const snapshot = () => [
    git("rev-parse", "HEAD"),
    fs.readFileSync(file(".git/index")),
    git("status", "--porcelain", "-uall"),
    read("source.txt"),
    read("packages/web/package.json"),
    read("packages/api/go.mod"),
  ];
  const before = snapshot();
  await init({ ...setup, monorepo: true });
  const projects = path.join(home, ".heap/projects");
  const ids = fs.readdirSync(projects);
  expect(ids).toHaveLength(1);
  const knowledge = path.join(projects, ids[0], "knowledge");
  const config = fs.readFileSync(path.join(knowledge, "config.yaml"), "utf8");
  expect(config).toContain("# Auto-detected monorepo packages\npackages:\n");
  expect(config).toMatch(/ {2}web:\n {4}path: packages\/web\n/);
  expect(config).toMatch(/ {2}api:\n {4}path: packages\/api\n/);
  expect(config).toMatch(/default_package: (?:web|api)\n/);
  expect(fs.existsSync(path.join(knowledge, "spec/web/frontend/index.md"))).toBe(
    true,
  );
  expect(fs.existsSync(path.join(knowledge, "spec/api/backend/index.md"))).toBe(
    true,
  );
  const entry = new URL(
    "../../src/templates/trellis/scripts/heap.py",
    import.meta.url,
  );
  const context = JSON.parse(
    execFileSync(
      "python3",
      [
        "-IS",
        fileURLToPath(entry),
        "--distribution",
        "context",
        "--mode",
        "packages",
        "--json",
      ],
      { cwd: root, encoding: "utf8" },
    ),
  ) as {
    mode: string;
    packages: { name: string; specLayers: string[]; default: boolean }[];
    defaultPackage: string;
  };
  expect(context.mode).toBe("monorepo");
  expect(context.packages.map((pkg) => pkg.name).sort()).toEqual([
    "api",
    "web",
  ]);
  expect(context.packages.find((pkg) => pkg.default)?.name).toBe(
    context.defaultPackage,
  );
  expect(
    context.packages.find((pkg) => pkg.name === "web")?.specLayers,
  ).toEqual(["frontend"]);
  expect(
    context.packages.find((pkg) => pkg.name === "api")?.specLayers,
  ).toEqual(["backend"]);
  expect(snapshot()).toEqual(before);
  const beforeRepeat = fs.readFileSync(
    path.join(knowledge, "config.yaml"),
    "utf8",
  );
  await init({ ...setup, monorepo: true });
  expect(
    fs.readFileSync(path.join(knowledge, "config.yaml"), "utf8"),
  ).toBe(beforeRepeat);
  expect(snapshot()).toEqual(before);
});

it.each([
  [".trellis", "file"],
  [".trellis", "link"],
  [".trellis", "dangling"],
  [".heap", "directory"],
  [".heap", "file"],
  [".heap", "link"],
  [".heap", "dangling"],
])("rejects a team checkout with %s as a %s", async (name, kind) => {
  const home = isolatedHome();
  if (name === ".heap") fs.mkdirSync(file(".trellis"));
  if (kind === "directory") legacyPrivate();
  else if (kind === "file") write(name, "occupied");
  else {
    if (kind === "link") {
      fs.mkdirSync(file("target"));
      write("target/.private", "invalid");
    }
    fs.symlinkSync(file("target"), file(name), "dir");
  }
  await expect(init(setup)).rejects.toThrow(/Found \.trellis/);
  expect(fs.readdirSync(home)).toEqual([]);
});

it("keeps Shared and invalid external options blocked alongside a team", async () => {
  const home = isolatedHome();
  fs.mkdirSync(file(".trellis"));
  await expect(init({ yes: true })).rejects.toThrow(/Found \.trellis/);
  await expect(init({ ...setup, overwrite: true })).rejects.toThrow(/--overwrite/);
  expect(fs.readdirSync(home)).toEqual([]);
  expect(fs.readdirSync(root)).toEqual([".trellis"]);
});

it("allows an empty private spec alongside a team after project register", async () => {
  isolatedHome();
  fs.mkdirSync(file(".trellis"));
  write(".trellis/workflow.md", "team workflow");
  const entry = new URL("../../src/templates/trellis/scripts/heap.py", import.meta.url);
  const registration = execFileSync(
    "python3",
    ["-IS", fileURLToPath(entry), "--distribution", "project", "register"],
    { cwd: root, encoding: "utf8" },
  );
  const { knowledge_root: knowledge } = JSON.parse(registration);
  expect(fs.existsSync(knowledge)).toBe(false);
  await init({ ...setup, emptySpec: true });
  expect(fs.readdirSync(path.join(knowledge, "spec"))).toEqual([]);
  expect(fs.readFileSync(path.join(knowledge, "workflow.md"), "utf8")).not.toContain("team workflow");
  expect(read(".trellis/workflow.md")).toBe("team workflow");
  expect(fs.readdirSync(root)).toEqual([".trellis"]);
});
