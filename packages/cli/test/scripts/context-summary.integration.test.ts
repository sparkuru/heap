import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const entry = path.resolve("src/templates/trellis/scripts/heap.py");
let home: string;
let root: string;
let other: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-summary-"));
  root = path.join(home, "docs copy");
  other = path.join(home, "dev");
  fs.mkdirSync(root);
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function put(base: string, name: string, body: string | Buffer): void {
  const file = path.join(base, name);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, body);
}

function heap(cwd: string, ...args: string[]): string {
  return execFileSync("python3", ["-IS", entry, "--distribution", ...args], {
    cwd,
    encoding: "utf8",
    env: { HOME: home, USERPROFILE: home, PATH: process.env.PATH },
  });
}

it("keeps Shared worktree boundaries separate without an active task", () => {
  const git = (...args: string[]): void => {
    execFileSync(
      "git",
      ["-c", "user.name=T", "-c", "user.email=t@test", ...args],
      {
        cwd: root,
        env: { HOME: home, PATH: process.env.PATH },
      },
    );
  };
  git("init", "-q");
  put(root, ".heap/.developer", "name=test");
  put(root, ".heap/.gitignore", ".runtime/");
  put(
    root,
    ".heap/context/PROJECT.md",
    "# Aim\n\nBuild a terminal\nfor users.\n\nHidden.",
  );
  put(
    root,
    "AGENTS.md",
    fs.readFileSync("src/templates/markdown/agents.md", "utf8") +
      "\nCustom rule",
  );
  put(root, "docs/AGENTS.md", "Docs rule");
  put(root, ".heap/context/AGENTS.md", "Supplement");
  git("add", ".");
  git("commit", "-qm", "unrelated commit");
  git("worktree", "add", "-q", "--detach", other);
  put(root, ".heap/.runtime/context/WORKSPACE.md", "Docs only");
  const docs = heap(root, "context");
  const dev = heap(other, "context");
  for (const text of [docs, dev]) {
    expect(text).toContain("## CURRENT TASK\n(none)");
    expect(text).toContain("Build a terminal for users.");
    expect(text).toContain("AGENTS [repository, docs]");
    expect(text).toContain("AGENTS [shared, project]");
    expect(text).toContain("includes Heap block");
    expect(text).toContain("AGENTS sources differ");
    for (const file of [
      "AGENTS.md",
      "docs/AGENTS.md",
      ".heap/context/AGENTS.md",
    ]) {
      expect(text).toContain("heap context show agents --source " + file);
    }
    expect(text).not.toMatch(/Hidden\.|Custom rule|Docs rule|Supplement/);
  }
  expect(docs).toContain("Docs only");
  expect(dev).toContain("WORKSPACE: (not set)");
  expect(dev).not.toContain("Docs only");
  expect(fs.existsSync(path.join(other, ".heap/.runtime/context"))).toBe(false);
  const json = heap(root, "context", "--json");
  expect(JSON.parse(json)).toBeTypeOf("object");
  expect(json + heap(root, "context", "--mode", "record")).not.toMatch(
    /Build a terminal|Docs only|context show/,
  );
});

it("shares Private knowledge and legacy rules through attach, preserving copy state on relocation", () => {
  fs.mkdirSync(other);
  const first = JSON.parse(heap(root, "project", "register")) as Record<
    string,
    string
  >;
  const second = JSON.parse(
    heap(other, "project", "attach", first.project_id),
  ) as Record<string, string>;
  for (const copy of [first, second])
    put(copy.state_root, ".developer", "name=test");
  put(first.knowledge_root, "context/PROJECT.md", "Long term aim");
  put(first.knowledge_root, "AGENTS.md", "Legacy rule");
  put(first.state_root, "context/WORKSPACE.md", "Only edit docs");
  put(root, "AGENTS.md", "Legacy rule");
  const moved = path.join(home, "moved");
  fs.renameSync(root, moved);
  heap(moved, "project", "relocate");
  const docs = heap(moved, "context");
  const dev = heap(other, "context");
  for (const text of [docs, dev]) {
    expect(text).toContain("Long term aim");
    expect(text).toContain("AGENTS [private, project]");
    expect(text).toContain("heap context show agents --source .heap/AGENTS.md");
    expect(text).not.toMatch(/Legacy rule|\.heap\/projects\//);
  }
  expect(docs).toContain("AGENTS sources are identical");
  expect(docs).toContain("Only edit docs");
  expect(dev).not.toContain("Only edit docs");
  expect(fs.readdirSync(other)).toEqual([]);
  expect(fs.readdirSync(moved)).toEqual(["AGENTS.md"]);
});

it("bounds all sources together and strips terminal and directional controls", () => {
  put(root, ".heap/.developer", "name=test");
  for (const prefix of ["", "docs/", ".heap/context/"]) {
    put(
      root,
      prefix + "PROJECT.md",
      prefix + "Purpose\u001b\u0007\u202e" + "文".repeat(3000),
    );
    put(root, prefix + "AGENTS.md", prefix + "rules");
  }
  put(
    root,
    ".heap/.runtime/context/WORKSPACE.md",
    "Scope " + "🌍".repeat(3000),
  );
  const summary = heap(root, "context")
    .split("\n\n## DEVELOPER")[0]
    .split("## PROJECT CONTEXT")[1];
  expect(Buffer.byteLength("## PROJECT CONTEXT" + summary)).toBeLessThanOrEqual(
    2048,
  );
  expect(summary).not.toMatch(/[\u202e�]/);
  expect(summary).not.toContain("\u001b");
  expect(summary).not.toContain("\u0007");
  expect(summary).toContain("Scope 🌍");
  expect(summary).toContain("docs/Purpose");
  expect(summary).toContain(
    "heap context show workspace --source .heap/.runtime/context/WORKSPACE.md",
  );
  expect(summary).toContain(
    "heap context show project --source docs/PROJECT.md",
  );
  expect(summary.match(/…/g)).toHaveLength(4);
});

it("reports absent purpose and unreadable rules even before developer setup", () => {
  put(root, ".heap/mainline.md", "Unsupported guess");
  put(root, "AGENTS.md", Buffer.from([0xff]));
  const text = heap(root, "context");
  expect(text).toContain("PROJECT: (not set)");
  expect(text).toContain("WORKSPACE: (not set)");
  expect(text).toContain("AGENTS [repository, project] unreadable");
  expect(text).not.toContain("Unsupported guess");
});
