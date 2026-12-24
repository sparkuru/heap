import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { addTodo, finishTodo, listTodos } from "../fixtures/p8/utils/todo-store.js";

const script = fileURLToPath(
  new URL("../../src/templates/trellis/scripts/heap_todo.py", import.meta.url),
);
let root: string;
let heap: string;
let dir: string;
let cwd: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "runtime-todo-"));
  heap = path.join(root, ".heap");
  dir = path.join(heap, "todo");
  cwd = path.join(root, "sub");
  fs.mkdirSync(heap);
  fs.mkdirSync(cwd);
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function invoke(args: string[], error = false, inject = "") {
  const runner = `
import runpy, sys
todo = runpy.run_path(sys.argv[1])
${inject}
sys.exit(todo["main"](sys.argv[2:]))
`;
  const result = spawnSync(
    "python3",
    ["-I", "-B", "-c", runner, script, ...args],
    {
      cwd,
      encoding: "utf8",
      timeout: 5000,
      env: { ...process.env, PYTHONPATH: cwd },
    },
  );
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(error ? 1 : 0);
  expect(error ? result.stdout : result.stderr).toBe("");
  expect(result.stderr).not.toContain("Traceback");
  return error ? result.stderr : result.stdout;
}

it("shares ideas and CRLF-normalized markers with the original store in both directions", () => {
  fs.writeFileSync(
    path.join(cwd, "hashlib.py"),
    "raise Exception('project import')",
  );
  expect(invoke([])).toBe("No pending ideas.\n");
  expect(invoke(["--all"])).toBe("No ideas.\n");
  expect(fs.existsSync(dir)).toBe(false);
  const pointer = path.join(heap, ".current-task");
  fs.writeFileSync(pointer, "unrelated");
  const text = "  试试 %s\n$(touch example)  \n";
  const output = invoke(["add", text]);
  const id = output.slice(0, 24);
  expect(id).toMatch(/^[a-f0-9]{24}$/);
  expect(output).toBe(`${id} ${text}\n`);
  expect(listTodos(root)[0]).toMatchObject({ id, text, done: false });
  finishTodo(root, id);
  const other = addTodo(root, "another");
  const file = path.join(dir, other.id + ".md");
  const bytes = fs.readFileSync(file, "utf8").replaceAll("\n", "\r\n");
  fs.writeFileSync(file, bytes);
  expect(invoke(["list"])).toBe(`[pending] ${other.id} another\n`);
  for (let i = 0; i < 2; i++)
    expect(invoke(["done", other.id])).toBe(`Handled ${other.id}\n`);
  expect(listTodos(root).every((item) => item.done)).toBe(true);
  expect(invoke(["list", "--all"])).toContain("[done] " + output);
  expect(fs.readFileSync(file, "utf8")).toBe(bytes);
  expect(fs.readFileSync(pointer, "utf8")).toBe("unrelated");
  expect(fs.existsSync(path.join(cwd, "example"))).toBe(false);
});

it("rejects invalid input before creating data and respects option termination", () => {
  for (const args of [
    ["add"],
    ["list", "x"],
    ["done", "a", "b"],
    ["add", "--all"],
    ["done", "../x"],
    ["done", "0".repeat(24)],
  ])
    invoke(args, true);
  for (const text of [" \n", "\ufeff", "a\u001b[2J", "a\u009b", "a\u202e"])
    expect(invoke(["add", text], true)).toContain("nonempty");
  expect(fs.existsSync(dir)).toBe(false);
  expect(invoke(["add", "--", "--help"])).toMatch(/ --help\n$/);
});

it("stops at legacy, ambiguous, linked and missing roots", () => {
  fs.mkdirSync(path.join(cwd, ".trellis"));
  expect(invoke(["add", "x"], true)).toContain("Legacy");
  fs.mkdirSync(path.join(cwd, ".heap"));
  expect(invoke([], true)).toContain("ambiguous");
  cwd = root;
  const sub = path.join(root, "sub");
  fs.symlinkSync(sub, dir, "dir");
  expect(invoke(["add", "x"], true)).toContain("real todo");
  fs.unlinkSync(dir);
  fs.rmdirSync(heap);
  expect(invoke([], true)).toContain("No .heap");
  fs.symlinkSync(sub, heap, "dir");
  expect(invoke([], true)).toContain("real .heap");
});

it("fails closed on linked, malformed and orphan records without partial output", () => {
  const { id } = addTodo(root, "safe");
  const file = path.join(dir, id + ".md");
  const other = path.join(root, "other");
  fs.linkSync(file, other);
  expect(invoke(["done", id], true)).toContain("Linked");
  fs.unlinkSync(file);
  fs.symlinkSync(other, file);
  expect(invoke([], true)).toContain("regular");
  fs.unlinkSync(file);
  fs.renameSync(other, file);
  const marker = path.join(dir, id + ".done");
  fs.writeFileSync(marker, "bad");
  expect(invoke(["done", id], true)).toContain("invalid");
  expect(fs.readFileSync(marker, "utf8")).toBe("bad");
  fs.unlinkSync(marker);
  const bad = path.join(dir, "0".repeat(24) + ".md");
  for (const bytes of [
    Buffer.from([255]),
    "# 2026-02-30T00:00:00.000Z\n\nx\n",
    "bad",
  ]) {
    fs.writeFileSync(bad, bytes);
    invoke([], true);
  }
  fs.renameSync(bad, bad + ".MD");
  expect(invoke([], true)).toContain("filename");
  fs.renameSync(bad + ".MD", bad.slice(0, -3) + ".done");
  expect(invoke([], true)).toContain("ENOENT");
});

it("accepts a racing completion only for identical content and retains evidence of edits", () => {
  const first = addTodo(root, "one");
  const race = `
import os, shutil
link = os.link
def race(source, target):
    shutil.copyfile(source, target)
    link(source, target)
os.link = race
`;
  invoke(["done", first.id], false, race);
  expect(listTodos(root)[0].done).toBe(true);
  const { id } = addTodo(root, "before");
  const edit = `
import os
link = os.link
def edit(source, target):
    with target.with_suffix(".md").open("a") as stream:
        stream.write("after")
    link(source, target)
os.link = edit
`;
  expect(invoke(["done", id], true, edit)).toContain("changed");
  expect(fs.readFileSync(path.join(dir, id + ".md"), "utf8")).toContain(
    "after",
  );
  expect(invoke([], true)).toContain("changed");
  expect(fs.readdirSync(dir)).toHaveLength(4);
});

it("never replaces a concurrent idea or publishes a failed write", () => {
  const collision = `
import os
link = os.link
def collide(source, target):
    target.write_text("other")
    link(source, target)
os.link = collide
`;
  invoke(["add", "mine"], true, collision);
  const [name] = fs.readdirSync(dir);
  expect(fs.readFileSync(path.join(dir, name), "utf8")).toBe("other");
  invoke(
    ["add", "mine"],
    true,
    `
import os
def fail(*args):
    raise OSError("storage failure")
os.link = fail
`,
  );
  expect(fs.readdirSync(dir)).toEqual([name]);
});
