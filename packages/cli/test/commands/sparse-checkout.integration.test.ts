import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { init } from "../../src/commands/init.js";
import { update } from "../../src/commands/update.js";

let root: string;
const file = (name: string) => path.join(root, name);
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });
const options = { yes: true, user: "demo", codex: true, emptySpec: true };
const receipt = ".heap/.template-hashes.json";
const read = (name: string) => fs.readFileSync(file(name), "utf8");

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-sparse-"));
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
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  git("init", "-q");
  git("config", "user.name", "Local");
  git("config", "user.email", "local@example.invalid");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

function sparse(...names: string[]): () => void {
  for (const name of ["docs/readme.md", ...names]) {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(file(name), "# owner\n");
  }
  git("add", "-f", "--", "docs", ...names);
  git("commit", "-qm", "owner files");
  git("sparse-checkout", "set", "--no-cone", "/docs/");
  const state = () => [
    git("ls-files", "-t", "-z", "--stage"),
    read(".git/info/sparse-checkout"),
  ];
  const before = state();
  for (const name of names)
    expect(git("ls-files", "-t", "--", name)).toBe(`S ${name}\n`);
  return () => {
    expect(state()).toEqual(before);
    expect(git("diff", "--name-only")).toBe("");
    for (const name of names) expect(fs.existsSync(file(name))).toBe(false);
  };
}

it.each([false, true])(
  "stops docs-only init before any output (force=%s)",
  async (force) => {
    const verify = sparse("AGENTS.md", ".gitattributes", ".gitignore");
    await expect(init({ ...options, force })).rejects.toThrow(
      /AGENTS.md.*sparse checkout/,
    );
    for (const name of [".heap", ".codex", ".agents"])
      expect(fs.existsSync(file(name))).toBe(false);
    verify();
  },
);

it.each([
  ".heap/scripts/heap.py",
  ".heap/.gitignore",
  ".codex/config.toml",
  receipt,
])("protects excluded %s on initial install", async (name) => {
  const verify = sparse(name);
  await expect(init({ ...options, force: true })).rejects.toThrow(name);
  expect(fs.existsSync(file("AGENTS.md"))).toBe(false);
  expect(fs.existsSync(file(".heap"))).toBe(false);
  verify();
});

it("skips only optional attributes during init, no-op update and repair", async () => {
  const verify = sparse(
    ".gitattributes",
    ".gitignore",
    "src/main.ts",
    ".claude/settings.json",
    ".heap/spec/custom.md",
  );
  await init(options);
  expect(read(receipt)).toContain(".codex/config.toml");
  await update({ force: true });
  fs.writeFileSync(file(".heap/workflow.md"), "modified");
  await update({ force: true });
  expect(read(".heap/workflow.md")).not.toBe("modified");
  expect(
    vi
      .mocked(console.warn)
      .mock.calls.filter(([msg]) =>
        String(msg).includes("Skipping optional .gitattributes"),
      ),
  ).toHaveLength(3);
  verify();
});

it.each(["AGENTS.md", ".heap/workflow.md", ".codex/config.toml"])(
  "protects %s before force update, even without a stored hash",
  async (name) => {
    const verify = sparse(name);
    fs.mkdirSync(file(".heap"));
    fs.mkdirSync(file(".codex"));
    fs.writeFileSync(file(".heap/.version"), "0.6.16");
    const baseline = JSON.stringify({
      __version: 2,
      hashes: { ".codex/hooks.json": "installed" },
    });
    fs.writeFileSync(file(receipt), baseline);
    await expect(update({ force: true })).rejects.toThrow(name);
    expect(read(receipt)).toBe(baseline);
    expect(read(".heap/.version")).toBe("0.6.16");
    expect(fs.readdirSync(file(".heap")).sort()).toEqual([
      ".template-hashes.json",
      ".version",
    ]);
    expect(fs.existsSync(file(".gitattributes"))).toBe(false);
    verify();
  },
);

it("checks additions on the re-init path in a project subdirectory", async () => {
  const verify = sparse("app/.codex/config.toml", "AGENTS.md");
  fs.mkdirSync(file("app"), { recursive: true });
  vi.mocked(process.cwd).mockReturnValue(file("app"));
  await init({ yes: true, user: "demo", coreOnly: true, emptySpec: true });
  const before = read("app/" + receipt);
  await expect(init({ yes: true, codex: true })).rejects.toThrow(
    ".codex/config.toml",
  );
  expect(read("app/" + receipt)).toBe(before);
  verify();
});

it("checks conflict copies before backups and leaves unrelated .new paths alone", async () => {
  const verify = sparse(".heap/workflow.md.new", ".heap/other.new");
  await init(options);
  fs.writeFileSync(file(".heap/workflow.md"), "keep");
  const before = read(receipt);
  await expect(update({ createNew: true })).rejects.toThrow(
    ".heap/workflow.md.new",
  );
  expect(read(receipt)).toBe(before);
  expect(
    fs.readdirSync(file(".heap")).some((name) => name.startsWith(".backup-")),
  ).toBe(false);
  await update({ force: true });
  verify();
});

it("protects skip-worktree in a linked worktree without sparse checkout config", async () => {
  fs.writeFileSync(file("AGENTS.md"), "owner");
  git("add", "AGENTS.md");
  git("commit", "-qm", "owner");
  git("worktree", "add", "-q", "--detach", "linked");
  git("-C", "linked", "update-index", "--skip-worktree", "AGENTS.md");
  fs.unlinkSync(file("linked/AGENTS.md"));
  vi.mocked(process.cwd).mockReturnValue(file("linked"));
  await expect(init(options)).rejects.toThrow("AGENTS.md");
  expect(git("-C", "linked", "ls-files", "-t")).toBe("S AGENTS.md\n");
  expect(fs.existsSync(file("linked/AGENTS.md"))).toBe(false);
  expect(fs.existsSync(file("linked/.heap"))).toBe(false);
});

it("protects a local guide only when spec scaffolding is selected", async () => {
  const name = ".heap/spec/guides/index.md";
  const verify = sparse(name);
  await expect(init({ ...options, emptySpec: false })).rejects.toThrow(name);
  expect(fs.existsSync(file(".heap"))).toBe(false);
  await init(options);
  verify();
});

it("fails closed on an unreadable Git index", async () => {
  fs.writeFileSync(file(".git/index"), "broken");
  await expect(init(options)).rejects.toThrow(/Git index/);
  expect(fs.existsSync(file(".heap"))).toBe(false);
});
