import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerTodoCommand } from "../fixtures/p8/commands/todo.js";
import { addTodo, finishTodo, listTodos } from "../fixtures/p8/utils/todo-store.js";

let root: string;
let heap: string;
let dir: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-todo-"));
  heap = path.join(root, ".heap");
  dir = path.join(heap, "todo");
  fs.mkdirSync(heap);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

function invoke(...args: string[]): string {
  const output: string[] = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => {
    output.push(line);
  });
  const program = new Command();
  registerTodoCommand(program);
  program.parse(["todo", ...args], { from: "user" });
  return output.join("\n");
}

it("captures and handles ideas independently of the active task", () => {
  const sub = path.join(root, "src");
  fs.mkdirSync(sub);
  vi.spyOn(process, "cwd").mockReturnValue(sub);
  expect(invoke()).toBe("No pending ideas.");
  expect(fs.existsSync(dir)).toBe(false);
  const text = "  试试 %s\n$(touch example)  ";
  const result = invoke("add", text);
  const id = result.split(" ")[0];
  expect(result).toBe(id + " " + text);
  expect(fs.readdirSync(heap)).toEqual(["todo"]);
  const pointer = path.join(heap, ".current-task");
  fs.writeFileSync(pointer, "unrelated");
  invoke("add", "another");
  expect(invoke()).toContain(text);
  const file = path.join(dir, id + ".md");
  const original = fs.readFileSync(file);
  invoke("done", id);
  invoke("done", id);
  expect(invoke()).not.toContain(text);
  expect(invoke("list")).toContain("another");
  expect(invoke("list", "--all")).toContain("[done] " + result);
  expect(fs.readFileSync(file)).toEqual(original);
  expect(fs.readFileSync(pointer, "utf8")).toBe("unrelated");
});

it("stops at missing, legacy, ambiguous and linked roots", () => {
  fs.rmdirSync(heap);
  expect(() => addTodo(root, "idea")).toThrow();
  fs.mkdirSync(heap);
  const sub = path.join(root, "sub");
  fs.mkdirSync(sub);
  fs.mkdirSync(path.join(sub, ".trellis"));
  expect(() => addTodo(sub, "idea")).toThrow(/Legacy/);
  fs.mkdirSync(path.join(sub, ".heap"));
  expect(() => addTodo(sub, "idea")).toThrow(/ambiguous/);
  expect(fs.existsSync(dir)).toBe(false);
  fs.symlinkSync(sub, dir, "dir");
  expect(() => addTodo(root, "idea")).toThrow(/directory/);
  fs.unlinkSync(dir);
  fs.rmdirSync(heap);
  fs.symlinkSync(sub, heap, "dir");
  expect(() => listTodos(root)).toThrow(/directory/);
});

it("rejects empty or unsafe text and incomplete, unknown or traversal IDs", () => {
  for (const text of [" \n", "a\u001b[2J", "a\u009b", "a\u202e"]) {
    expect(() => addTodo(root, text)).toThrow();
  }
  expect(fs.existsSync(dir)).toBe(false);
  const { id } = addTodo(root, "idea");
  for (const bad of [id.slice(0, 8), "../" + id, "0".repeat(24)]) {
    expect(() => finishTodo(root, bad)).toThrow();
  }
  expect(fs.readdirSync(dir)).toEqual([id + ".md"]);
});

it("refuses linked and malformed records without overwriting them", () => {
  const { id } = addTodo(root, "idea");
  const file = path.join(dir, id + ".md");
  const other = path.join(root, "other");
  fs.linkSync(file, other);
  expect(() => finishTodo(root, id)).toThrow();
  fs.unlinkSync(file);
  fs.symlinkSync(other, file);
  expect(() => listTodos(root)).toThrow();
  fs.unlinkSync(file);
  fs.renameSync(other, file);
  const marker = path.join(dir, id + ".done");
  fs.writeFileSync(marker, "bad");
  expect(() => finishTodo(root, id)).toThrow(/invalid/);
  expect(fs.readFileSync(marker, "utf8")).toBe("bad");
  fs.unlinkSync(marker);
  fs.writeFileSync(file, Buffer.from([255]));
  expect(() => listTodos(root)).toThrow();
});

it("detects an external edit during publication and preserves both revisions' evidence", () => {
  const { id } = addTodo(root, "before");
  const file = path.join(dir, id + ".md");
  const link = fs.linkSync;
  vi.spyOn(fs, "linkSync").mockImplementationOnce((source, target) => {
    fs.appendFileSync(file, "after");
    link(source, target);
  });
  expect(() => finishTodo(root, id)).toThrow(/changed/);
  expect(fs.readFileSync(file, "utf8")).toContain("after");
  expect(() => listTodos(root)).toThrow(/changed/);
});

it("accepts a competing completion of the same revision", () => {
  const { id } = addTodo(root, "idea");
  const link = fs.linkSync;
  vi.spyOn(fs, "linkSync").mockImplementationOnce((source, target) => {
    fs.copyFileSync(source, target);
    link(source, target);
  });
  finishTodo(root, id);
  expect(listTodos(root)[0].done).toBe(true);
});
