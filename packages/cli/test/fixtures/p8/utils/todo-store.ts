import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DIR_NAMES } from "../../../../src/constants/paths.js";
import { writeFileAtomic } from "../../../../src/utils/atomic-write.js";

const idPattern = /^[a-f0-9]{24}$/;

function inbox(cwd: string, create = false): string | undefined {
  let root = path.resolve(cwd);
  for (;;) {
    const heap = path.join(root, DIR_NAMES.WORKFLOW);
    const stat = fs.lstatSync(heap, { throwIfNoEntry: false });
    if (fs.lstatSync(path.join(root, ".trellis"), { throwIfNoEntry: false })) {
      throw new Error(
        "Legacy or ambiguous project root. Resolve .trellis before using todo.",
      );
    }
    if (stat) {
      if (!stat.isDirectory())
        throw new Error("Expected a real .heap directory.");
      const dir = path.join(heap, "todo");
      if (create) {
        try {
          fs.mkdirSync(dir);
        } catch (error) {
          if (
            !(
              error instanceof Error &&
              "code" in error &&
              error.code === "EEXIST"
            )
          )
            throw error;
        }
      }
      const entry = fs.lstatSync(dir, { throwIfNoEntry: false });
      if (!entry && !create) return undefined;
      if (!entry?.isDirectory())
        throw new Error("Expected a real todo directory.");
      return dir;
    }
    const parent = path.dirname(root);
    if (parent === root) throw new Error("No .heap project found.");
    root = parent;
  }
}

function read(file: string): string {
  const before = fs.lstatSync(file);
  if (!before.isFile()) throw new Error("Expected a regular todo file.");
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
  );
  try {
    const stat = fs.fstatSync(fd);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.dev !== before.dev ||
      stat.ino !== before.ino
    ) {
      throw new Error("Linked or changed todo file.");
    }
    // Git checkouts can change line endings without changing the idea.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
      .decode(fs.readFileSync(fd))
      .replaceAll("\r\n", "\n");
  } finally {
    fs.closeSync(fd);
  }
}

function validateText(text: string): void {
  if (
    !text.trim() ||
    /[\p{Cc}\p{Bidi_Control}\p{Cs}]/u.test(text.replaceAll("\n", ""))
  ) {
    throw new Error("Expected nonempty todo text without terminal controls.");
  }
}

interface Todo {
  id: string;
  created: string;
  text: string;
  done: boolean;
}

function item(dir: string, id: string): Todo {
  const content = read(path.join(dir, id + ".md"));
  const match =
    /^# (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)\n\n([\s\S]*)$/.exec(content);
  if (
    !match ||
    !Number.isFinite(Date.parse(match[1])) ||
    new Date(match[1]).toISOString() !== match[1]
  ) {
    throw new Error(`Malformed todo ${id}.`);
  }
  const text = match[2].replace(/\n$/, "");
  validateText(text);
  const marker = path.join(dir, id + ".done");
  const done = !!fs.lstatSync(marker, { throwIfNoEntry: false });
  if (done && read(marker) !== completion(id, content)) {
    throw new Error(
      `Todo ${id} changed or its completion is invalid. Review both files.`,
    );
  }
  return { id, created: match[1], text, done };
}

function completion(id: string, content: string): string {
  return `${id} ${createHash("sha256").update(content).digest("hex")}\n`;
}

export function addTodo(cwd: string, text: string): Todo {
  validateText(text);
  const dir = inbox(cwd, true);
  if (!dir) throw new Error("Missing todo directory.");
  const id = randomBytes(12).toString("hex");
  const content = `# ${new Date().toISOString()}\n\n${text}\n`;
  if (fs.lstatSync(path.join(dir, id + ".done"), { throwIfNoEntry: false })) {
    throw new Error("Todo ID already handled.");
  }
  writeFileAtomic(path.join(dir, id + ".md"), content, {
    requireMissing: true,
  });
  const saved = item(dir, id);
  if (saved.text !== text)
    throw new Error(`Todo ${id} changed during creation.`);
  return saved;
}

export function listTodos(cwd: string): Todo[] {
  const dir = inbox(cwd);
  if (!dir) return [];
  const ids = new Set<string>();
  for (const name of fs.readdirSync(dir)) {
    if (!/\.(md|done)$/i.test(name)) continue;
    const id = path.parse(name).name;
    if (!idPattern.test(id) || !/\.(md|done)$/.test(name))
      throw new Error("Invalid todo filename.");
    ids.add(id);
  }
  return Array.from(ids, (id) => item(dir, id)).sort(
    (a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id),
  );
}

export function finishTodo(cwd: string, id: string): void {
  if (!idPattern.test(id)) throw new Error("Use the full todo ID.");
  const dir = inbox(cwd);
  if (!dir) throw new Error("Unknown todo ID.");
  const file = path.join(dir, id + ".md");
  const marker = path.join(dir, id + ".done");
  const expected = completion(id, read(file));
  if (item(dir, id).done) return;
  if (inbox(cwd) !== dir || completion(id, read(file)) !== expected)
    throw new Error("Todo changed during completion.");
  try {
    writeFileAtomic(marker, expected, { requireMissing: true });
  } catch (error) {
    // Another process may have marked the same revision handled.
    if (
      !fs.lstatSync(marker, { throwIfNoEntry: false }) ||
      read(marker) !== expected
    )
      throw error;
  }
  if (!item(dir, id).done) throw new Error("Todo completion disappeared.");
}
