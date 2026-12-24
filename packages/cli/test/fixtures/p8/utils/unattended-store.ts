import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { z } from "zod";
import { writeFileAtomic } from "../../../../src/utils/atomic-write.js";

export function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

export const note = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .refine(
    (s) =>
      !/[\p{Cc}\p{Cf}]|(?:password|passwd|token|secret|pwd|passphrase|api[_-]?key|authorization|cookie|credential|private[_ -]?key)\s*["']?\s*[:=]|(?:bearer|basic)\s|:\/\/[^/\s]*@|glpat-|xox[baprs]-|gh[pousr]_|github_pat_|\bsk-[a-z0-9_-]{8,}|AKIA[A-Z0-9]{16}|-----BEGIN|eyJ[\w-]+\./iu.test(
        s,
      ),
  );
export const dirName = note.pipe(
  z
    .string()
    .regex(/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u)
    .refine((s) => !/^archive$/i.test(s) && !s.endsWith(".")),
);
export const actions = [
  "plan",
  "implement",
  "verify",
  "commit",
  "archive",
] as const;
const action = z.enum(actions);
const item = z.strictObject({
  dir: dirName,
  id: note,
  identity: z.string(),
  dependencies: z.array(dirName),
  done: z.array(
    z.strictObject({
      action,
      evidence: note,
      time: z.number(),
      testing: z.string().optional(),
    }),
  ),
  claim: z
    .strictObject({ action, time: z.number(), baseline: z.number() })
    .optional(),
  blocked: note.optional(),
  failures: z.int().nonnegative(),
});
export type Item = z.infer<typeof item>;
export const batchSchema = z.strictObject({
  version: z.literal(1),
  batch: z.uuid(),
  root: note,
  host: note,
  privateMode: z.boolean(),
  environment: note.optional(),
  scope: note,
  source: note,
  expires: z.number().optional(),
  retries: z.int().min(0).max(10),
  allow: z.array(action).nonempty(),
  tasks: z.array(item).nonempty(),
  revoked: note.optional(),
  event: z.strictObject({
    operation: note,
    time: z.number(),
    dir: dirName.optional(),
    evidence: note.optional(),
  }),
});
export type Batch = z.infer<typeof batchSchema>;
export function digest(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
export function stat(file: string): fs.BigIntStats | undefined {
  return fs.lstatSync(file, { throwIfNoEntry: false, bigint: true });
}
export function directory(file: string): string {
  const info = stat(file);
  check(info?.isDirectory() === true, "Missing or unsafe directory");
  return String(info.dev) + "-" + String(info.ino);
}
export function read(file: string): string {
  const info = stat(file);
  check(info?.isFile() && info.nlink === 1n, "Missing or unsafe file");
  return fs.readFileSync(file, "utf8");
}
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  check(
    result.success,
    "Invalid input or unsafe state. Use short, non-secret single-line values.",
  );
  return result.data;
}
export function json(file: string): unknown {
  const raw = read(file);
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Invalid JSON record");
  }
}

// Immutable generations: two writers observing N must both publish N+1.
// requireMissing uses an exclusive hard link, so a loser cannot overwrite a winner.
export function store(
  root: string,
  create: boolean,
): { heap: string; current: Batch | undefined; save: (batch: Batch) => void } {
  check(
    !stat(path.join(root, ".trellis")),
    "Legacy or dual project. Explicit migration required.",
  );
  const heap = path.join(root, ".heap");
  directory(heap);
  const runtime = path.join(heap, ".runtime");
  const folder = path.join(runtime, "unattended");
  for (const p of [runtime, folder]) {
    if (create && !stat(p)) {
      try {
        fs.mkdirSync(p, { mode: 0o700 });
      } catch (error) {
        if (!stat(p)) throw error;
      }
    }
    directory(p);
  }
  const identity = directory(folder);
  const files = fs
    .readdirSync(folder)
    .filter((f) => f.endsWith(".json"))
    .sort();
  const name = (n: number): string => String(n).padStart(12, "0") + ".json";
  check(
    files.every((f, i) => f === name(i + 1)),
    "Missing or unexpected checkpoint",
  );
  let current: Batch | undefined;
  if (files.length) {
    const last = parse(
      z.strictObject({ state: batchSchema, checksum: z.string() }),
      json(path.join(folder, name(files.length))),
    );
    check(
      digest(JSON.stringify(last.state)) === last.checksum,
      "Damaged checkpoint",
    );
    current = last.state;
  }
  return {
    heap,
    current,
    save(batch: Batch) {
      const state = parse(batchSchema, batch);
      check(
        directory(folder) === identity && !stat(path.join(root, ".trellis")),
        "Project changed",
      );
      writeFileAtomic(
        path.join(folder, name(files.length + 1)),
        JSON.stringify({ state, checksum: digest(JSON.stringify(state)) }) +
          "\n",
        { requireMissing: true },
      );
    },
  };
}
