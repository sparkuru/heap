import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initializeHashes } from "../../src/utils/template-hash.js";
import {
  isPrivateProject,
  preparePrivateInit,
} from "../../src/utils/private-init.js";

let root: string;
const file = (name: string): string => path.join(root, name);
const git = (...args: string[]): string =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });
const exclude = ".git/info/exclude";
const outputs = ["AGENTS.md", ".github/prompts/start.md"];
const prepare = (): void => preparePrivateInit(root, outputs);
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-private-"));
  vi.stubEnv("GIT_CONFIG_GLOBAL", os.devNull);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  git("init", "-q");
  fs.writeFileSync(file(exclude), "# mine\r\n/notes");
  fs.chmodSync(file(exclude), 0o640);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

it("allows a shared workflow root only in ordinary mode without a marker", () => {
  fs.mkdirSync(file("shared"));
  fs.symlinkSync(file("shared"), file(".heap"), "dir");
  expect(isPrivateProject(root)).toBe(false);
  expect(prepare).toThrow(/Unsafe link/);

  fs.writeFileSync(file("shared/.private"), "");
  expect(() => isPrivateProject(root)).toThrow(/Unsafe link/);
  expect(prepare).toThrow(/Unsafe link/);
  expect(fs.readFileSync(file(exclude), "utf8")).toBe("# mine\r\n/notes");
});

it("preserves HEAD, index bytes, user changes and unrelated visibility across reruns", () => {
  fs.writeFileSync(file(".gitignore"), "build/\n");
  git("add", ".gitignore");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "-qm",
    "base",
  );
  fs.writeFileSync(file("source"), "staged");
  git("add", "source");
  fs.writeFileSync(file("source"), "dirty");
  const state = (): unknown => [
    git("rev-parse", "HEAD"),
    ...[".git/index", ".gitignore", "source"].map((n) =>
      fs.readFileSync(file(n)),
    ),
  ];
  const before = state();
  expect(isPrivateProject(root)).toBe(false);
  prepare();
  fs.mkdirSync(file(".heap"));
  fs.mkdirSync(file(".github/prompts"), { recursive: true });
  for (const n of [
    ...outputs,
    ".heap/.private",
    ".heap/task",
    ".github/prompts/other",
    "other/AGENTS.md",
  ]) {
    fs.mkdirSync(path.dirname(file(n)), { recursive: true });
    fs.writeFileSync(file(n), "keep");
  }
  expect(isPrivateProject(root)).toBe(true);
  prepare();
  expect(state()).toEqual(before);
  expect(fs.readFileSync(file(exclude), "utf8")).toBe(
    "# mine\r\n/notes\n/.heap/\n/AGENTS.md\n/.github/prompts/start.md\n",
  );
  expect(fs.statSync(file(exclude)).mode & 0o777).toBe(0o640);
  expect(git("ls-files", "--others", "--exclude-standard")).toBe(
    ".github/prompts/other\nother/AGENTS.md\n",
  );
});

it.each([
  "../outside",
  "/absolute",
  ".git/config",
  ".gitignore",
  "bad\nrule",
  "a/*",
  "a\\b",
  "a//b",
  ".heap/x",
])("rejects %j", (name) => {
  expect(() => preparePrivateInit(root, [name])).toThrow(/Unsafe/);
  expect(fs.readFileSync(file(exclude), "utf8")).toBe("# mine\r\n/notes");
});

it.each([
  "tracked",
  "user",
  "negation",
  "link",
  "broken index",
  "worktree",
  "hardlink",
  "marker",
])("refuses %s before writing", (kind) => {
  const target = file("AGENTS.md");
  if (kind === "tracked" || kind === "user") fs.writeFileSync(target, "mine");
  if (kind === "tracked") git("add", "AGENTS.md");
  if (kind === "negation")
    fs.writeFileSync(file(".gitignore"), "!/.github/prompts/start.md\n");
  if (kind === "link") fs.symlinkSync(root, file(".github"));
  if (kind === "broken index") fs.writeFileSync(file(".git/index"), "bad");
  if (kind === "worktree") fs.mkdirSync(file(".git/worktrees"));
  if (kind === "hardlink") fs.linkSync(file(exclude), file("copy"));
  if (kind === "marker") {
    fs.mkdirSync(file(".heap"));
    fs.symlinkSync(target, file(".heap/.private"));
  }
  expect(prepare).toThrow(
    /Tracked|Existing|Negated|link|git .*failed|worktree/,
  );
  expect(fs.readFileSync(file(exclude), "utf8")).toBe("# mine\r\n/notes");
});

it("warns outside Git without creating metadata", () => {
  fs.rmSync(file(".git"), { recursive: true });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  prepare();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("after git init"));
  expect(fs.readdirSync(root)).toEqual([]);
});

function install(): void {
  fs.mkdirSync(file(".heap"));
  fs.writeFileSync(file(".heap/.private"), "");
  fs.writeFileSync(file(".heap/.gitignore"), ".runtime/\n");
  fs.mkdirSync(file(".github/prompts"), { recursive: true });
  for (const name of outputs) fs.writeFileSync(file(name), "managed");
  initializeHashes(root, { trackedPaths: new Set(outputs) });
}

it("recovers only matching requested outputs after Git initialization", () => {
  fs.rmSync(file(".git"), { recursive: true });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  prepare();
  for (const line of [
    "Do not run git add",
    "/.heap/",
    "/AGENTS.md",
    "/.github/prompts/start.md",
  ])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(line));
  install();
  prepare();
  git("init", "-q");
  preparePrivateInit(root, ["AGENTS.md", "new.md"]);
  expect(git("ls-files", "--others", "--exclude-standard")).toBe(
    outputs[1] + "\n",
  );
  prepare();
  expect(git("ls-files", "--others", "--exclude-standard")).toBe("");
  expect(git("check-ignore", "new.md")).toBe("new.md\n");
});

it.each([
  "edited",
  "missing receipt",
  "new conflict",
  "nested Git",
  "nested ignore",
  "new negation",
])("blocks recovery for %s", (kind) => {
  install();
  if (kind === "edited") fs.writeFileSync(file(outputs[1]), "user");
  if (kind === "missing receipt")
    fs.unlinkSync(file(".heap/.template-hashes.json"));
  if (kind === "new conflict") fs.writeFileSync(file("new.md"), "user");
  if (kind === "nested Git")
    fs.mkdirSync(file(".heap/tasks/.git"), { recursive: true });
  if (kind === "nested ignore")
    fs.writeFileSync(file(".heap/.gitignore"), "!tasks/\n");
  if (kind === "new negation")
    fs.writeFileSync(file(".gitignore"), "!new.md\n");
  expect(() => preparePrivateInit(root, [...outputs, "new.md"])).toThrow(
    /Existing user file|Nested repository|Negated ignore/,
  );
  expect(fs.readFileSync(file(exclude), "utf8")).toBe("# mine\r\n/notes");
});
