import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { DIR_NAMES } from "../../../../src/constants/paths.js";
import { writeFileAtomic } from "../../../../src/utils/atomic-write.js";
import { digest, safeText } from "./fork-git.js";

const oid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
const text = z.string().transform(safeText);
const pair = z.object({ local: oid, upstream: oid });
const change = z.object({
  commit: oid,
  status: text,
  path: text,
  from: text.optional(),
});
export const intent = z.object({
  task: text.optional(),
  reason: text.optional(),
  category: z.enum(["long-term", "temporary", "rejected"]).optional(),
  exitCondition: text.optional(),
});
export const decision = intent.extend({
  action: z.enum([
    "merge",
    "keep",
    "adapt",
    "replace",
    "rewrite",
    "drop",
    "defer",
  ]),
  reason: text,
  scope: text.optional(),
  result: z.enum(["verified", "failed", "deferred", "stopped"]).optional(),
  evidence: text.optional(),
  commit: oid.optional(),
  alternative: text.optional(),
});
export const entry = z.discriminatedUnion("type", [
  pair.extend({
    type: z.literal("init"),
    base: oid,
    baseRef: text,
    ref: text,
    version: text.optional(),
  }),
  pair.extend({
    type: z.literal("capture"),
    changes: z.array(change),
    annotation: intent.optional(),
  }),
  pair.extend({
    type: z.literal("review"),
    start: pair,
    items: z.array(
      z.object({
        id: oid,
        change,
        kind: text,
        shared: z.array(change),
        candidates: z.array(
          z.object({ local: change, common: z.array(text), assessment: text }),
        ),
      }),
    ),
    localOnly: z.array(change),
    dirty: z.array(text),
  }),
  pair.extend({
    type: z.literal("decide"),
    id: oid,
    phase: z.enum(["proposed", "approved", "outcome"]),
    decision,
  }),
  pair.extend({ type: z.literal("sync-point") }),
]);
export type Entry = z.infer<typeof entry>;
const root = DIR_NAMES.WORKFLOW;
const dir = path.join(root, "fork");

function directory(file: string): boolean {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) throw new Error("Unsafe directory");
  return !!stat;
}

export function checkTask(task: string): void {
  const parts = task.split("/");
  if (parts[0] === root && parts[1] === "tasks") parts.splice(0, 2);
  let current = path.join(root, "tasks");
  if (!directory(current) || !parts.length)
    throw new Error("Expected a Heap task directory");
  for (const part of parts) {
    if (!/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(part) || part.endsWith("."))
      throw new Error("Unsafe task path");
    current = path.join(current, part);
    if (!directory(current)) throw new Error("Missing task directory");
  }
}

// Sequential create-only entries serialize competing writers without a stale lock.
export function ledger(): {
  history: Entry[];
  append: (input: Entry) => Entry;
} {
  if (!directory(root) || fs.lstatSync(".trellis", { throwIfNoEntry: false }))
    throw new Error("Expected only a .heap project");
  const exists = directory(dir);
  const names = exists
    ? fs
        .readdirSync(dir)
        .filter((n) => /^\d{8}\.json$/.test(n))
        .sort()
    : [];
  const filename = (index: number): string =>
    String(index + 1).padStart(8, "0") + ".json";
  const history: Entry[] = [];
  let previous = "origin";
  for (const name of names) {
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file);
    if (name !== filename(history.length) || !stat.isFile() || stat.nlink !== 1)
      throw new Error("Unsafe or incomplete fork history");
    const raw = fs.readFileSync(file, "utf8");
    try {
      const record = z
        .object({
          previous: z.literal(previous),
          event: entry,
          checksum: z.string(),
        })
        .parse(JSON.parse(raw));
      if (record.checksum !== digest([previous, record.event]))
        throw new Error();
      history.push(record.event);
      previous = record.checksum;
    } catch {
      throw new Error(
        "Invalid fork record. Restore history and keep manual notes separately.",
      );
    }
  }
  function append(input: Entry): Entry {
    const event = entry.parse(input);
    if (!directory(dir)) {
      if (history.length) throw new Error("Missing fork history");
      fs.mkdirSync(dir, { mode: 0o700 });
    }
    const checksum = digest([previous, event]);
    writeFileAtomic(
      path.join(dir, filename(history.length)),
      JSON.stringify({ previous, event, checksum }, null, 2) + "\n",
      { requireMissing: true },
    );
    return event;
  }
  return { history, append };
}
