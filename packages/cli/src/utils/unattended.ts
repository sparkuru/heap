import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { z } from "zod";
import {
  actions,
  check,
  digest,
  directory,
  dirName,
  json,
  note,
  parse,
  read,
  stat,
  store,
  type Batch,
  type Item,
} from "./unattended-store.js";

export interface Options {
  task?: string[];
  allow?: string;
  source?: string;
  scope?: string;
  environment?: string;
  expires?: string;
  retries?: string;
  depends?: string[];
  reason?: string;
  evidence?: string;
}
function normalize(value: string): string {
  return parse(
    dirName,
    value.replace(/^([.]\/)?\.heap\/tasks\//, "").replace(/\/$/, ""),
  );
}
function inspect(
  heap: string,
  dir: string,
  archived = false,
): { id: string; identity: string; folder: string } {
  const tasks = path.join(heap, "tasks");
  directory(tasks);
  let folder = path.join(tasks, dir);
  if (archived) {
    check(!stat(folder), "Task still active");
    const archive = path.join(tasks, "archive");
    directory(archive);
    const matches = fs.readdirSync(archive).filter((month) => {
      if (!/^\d{4}-\d{2}$/.test(month)) return false;
      directory(path.join(archive, month));
      return !!stat(path.join(archive, month, dir));
    });
    check(matches.length === 1, "Expected one matching archive");
    folder = path.join(archive, matches[0], dir);
  }
  const identity = directory(folder);
  const { id } = parse(
    z.object({ id: note }),
    json(path.join(folder, "task.json")),
  );
  check(
    id === dir || id === dir.replace(/^\d\d-\d\d-/, ""),
    "Task identity mismatch",
  );
  return { id, identity, folder };
}
function locate(heap: string, item: Item, archived = false): string {
  const actual = inspect(heap, item.dir, archived);
  check(
    actual.id === item.id && actual.identity === item.identity,
    "Task replaced",
  );
  return actual.folder;
}

const policy = z.enum(["normal", "focused", "skip"]);
const testing = z.object({
  override: policy.optional(),
  history: z.array(
    z.object({
      task: dirName,
      time: z.iso.datetime({ offset: true }),
      policy,
      reason: z.string().trim().nonempty(),
      revision: z.string().trim().nonempty(),
      source: z.enum(["task", "project", "default"]),
      result: z.enum(["passed", "failed", "skipped"]),
    }),
  ),
});
function tests(
  heap: string,
  folder: string,
): {
  history: z.infer<typeof testing>["history"];
  policy: string;
  source: string;
} {
  const file = path.join(folder, "testing.json");
  const record = stat(file)
    ? parse(testing, json(file))
    : { history: [], override: undefined };
  const config = path.join(heap, "config.yaml");
  const lines = stat(config)
    ? read(config)
        .split(/\r?\n/)
        .filter((line) => /^\s*testing_policy\s*:/.test(line))
    : [];
  check(lines.length <= 1, "Conflicting testing policy");
  const project = lines.length
    ? parse(
        policy,
        lines[0]
          .split(":")[1]
          .split("#")[0]
          .trim()
          .replace(/^(['"])(.*)\1$/, "$2"),
      )
    : "normal";
  return {
    history: record.history,
    policy: record.override ?? project,
    source: record.override ? "task" : lines.length ? "project" : "default",
  };
}
function verified(heap: string, item: Item, folder: string): string {
  const { history, policy, source } = tests(heap, folder);
  const last = history.at(-1);
  check(
    last?.task === item.dir &&
      last.policy === policy &&
      last.source === source &&
      last.result === (policy === "skip" ? "skipped" : "passed") &&
      Date.parse(last.time) <= Date.now(),
    "Need matching task.py testing evidence. Only explicit skip policy permits skipped.",
  );
  if (item.claim?.action === "verify")
    check(
      history.length > item.claim.baseline &&
        Date.parse(last.time) >= item.claim.time,
      "Record fresh testing results after begin",
    );
  return policy + ":" + last.result + ":" + digest(JSON.stringify(history));
}
function init(heap: string, root: string, o: Options): Batch {
  const names = (o.task ?? []).map(normalize);
  const tasks: Item[] = names.map((dir) => {
    const { id, identity } = inspect(heap, dir);
    return { dir, id, identity, dependencies: [], done: [], failures: 0 };
  });
  check(
    new Set(tasks.map((t) => t.identity)).size === tasks.length,
    "Duplicate task",
  );
  for (const edge of o.depends ?? []) {
    const parts = edge.split(":").map(normalize);
    const target = tasks.find((t) => t.dir === parts[0]);
    check(
      parts.length === 2 && target && names.includes(parts[1]),
      "Expected --depends task:prerequisite within batch",
    );
    target.dependencies.push(parts[1]);
  }
  const remaining = new Set(names);
  while (remaining.size) {
    const ready = tasks.find(
      (t) =>
        remaining.has(t.dir) && t.dependencies.every((d) => !remaining.has(d)),
    );
    check(ready, "Dependency cycle");
    remaining.delete(ready.dir);
  }
  const requested = o.allow?.split(",").map((a) => a.trim()) ?? [];
  check(requested.length && names.length, "Tasks and permissions required");
  const allow = actions.filter((a) => requested.includes(a));
  check(allow.length === requested.length, "Unknown or duplicate action");
  const expires =
    o.expires === undefined
      ? undefined
      : Date.parse(parse(z.iso.datetime({ offset: true }), o.expires));
  check(expires === undefined || expires > Date.now(), "Approval expired");
  check(/^([0-9]|10)$/.test(o.retries ?? "1"), "Expected 0-10 retries");
  return {
    version: 1,
    batch: randomUUID(),
    host: hostname(),
    privateMode: !!stat(path.join(heap, ".private")),
    root,
    scope: parse(note, o.scope),
    source: parse(note, o.source),
    environment: o.environment,
    expires,
    retries: Number(o.retries ?? 1),
    allow,
    tasks,
    event: { operation: "init", time: Date.now() },
  };
}
function complete(b: Batch): boolean {
  return b.tasks.every((t) => t.done.length === b.allow.length);
}
function constraint(b: Batch, root: string, heap: string): string | undefined {
  if (b.revoked) return "Revoked";
  if (b.privateMode !== !!stat(path.join(heap, ".private")))
    return "Private mode changed";
  if (root !== b.root || hostname() !== b.host)
    return "Host or project changed";
  if (b.expires !== undefined && Date.now() >= b.expires)
    return "Approval expired";
  if (complete(b)) return "Complete";
}
function gate(heap: string, b: Batch, t: Item): string | undefined {
  const action = b.allow[t.done.length];
  if (!action) return;
  if (t.failures > b.retries)
    return "Retries exhausted. New approval required: " + t.blocked;
  if (t.blocked) return t.blocked;
  if (
    t.dependencies.some(
      (d) =>
        !b.tasks.some((x) => x.dir === d && x.done.length === b.allow.length),
    )
  )
    return "Waiting for prerequisites";
  try {
    if (t.claim?.action === "archive")
      return "Check archive destination and finish confirmed move. Never repeat blindly";
    const folder = locate(heap, t);
    if (t.claim) return "Reconcile in-flight effects before finish or fail";
    if (action === "verify") tests(heap, folder);
    if (action === "commit" || action === "archive") {
      const proof = t.done.find((d) => d.action === "verify");
      if (!proof)
        return "Verify not authorized. Renew scope before commit/archive";
      if (proof.testing !== verified(heap, t, folder))
        return "Testing changed. Reverify under fresh approval";
    }
  } catch {
    return "Missing, archived or changed task or testing evidence. Reconcile before continuing";
  }
}
interface Report {
  state: Batch;
  private: boolean;
  blocked: { dir: string; reason: string | undefined }[];
  stop?: string;
  next: { dir: string; action: string } | null;
  instructions: string;
}
function report(heap: string, root: string, b: Batch): Report {
  const stop = constraint(b, root, heap);
  const blocked = b.tasks
    .map((t) => ({ dir: t.dir, reason: gate(heap, b, t) }))
    .filter((x) => x.reason);
  // Missing sources are quarantined, never reassigned or inferred complete.
  const busy = b.tasks.some((t) => {
    if (!t.claim || t.blocked) return false;
    try {
      locate(heap, t);
      return true;
    } catch {
      return false;
    }
  });
  const next =
    stop || busy
      ? undefined
      : b.tasks.find(
          (t) =>
            b.allow[t.done.length] && !blocked.some((x) => x.dir === t.dir),
        );
  return {
    state: b,
    private: !!stat(path.join(heap, ".private")),
    blocked,
    stop:
      stop ??
      (busy
        ? "Reconcile active claim"
        : next
          ? undefined
          : "No eligible tasks"),
    next: next ? { dir: next.dir, action: b.allow[next.done.length] } : null,
    instructions:
      "Context only. Check source, environment, scope, host permission, HANDOFF.md, ownership and actual effects. Check independence even without declared dependencies. Block conflicts and stop other work before isolating a claim. Always use --no-commit for archive and journal. Never stage private/runtime files. Skipped is not passed.",
  };
}
export function unattended(
  root: string,
  operation: string,
  o: Options = {},
  name?: string,
  action?: string,
): Report {
  const { heap, current, save } = store(root, operation === "init");
  if (operation === "init") {
    check(
      !current || complete(current) || current.revoked,
      "Active batch exists. Reconcile or revoke first",
    );
    const batch = init(heap, root, o);
    if (current?.tasks.some((t) => t.claim))
      check(o.evidence, "Reconcile revoked claims first. Provide --evidence");
    batch.event.evidence = o.evidence;
    save(batch);
    return report(heap, root, batch);
  }
  check(current, "No batch");
  if (operation === "next") return report(heap, root, current);
  check(!current.revoked && !complete(current), "Batch closed");
  const time = Date.now();
  if (operation === "revoke") {
    current.revoked = parse(note, o.reason);
  } else {
    const stop = constraint(current, root, heap);
    check(!stop, stop ?? "Stopped");
    const dir = normalize(name ?? "");
    const t = current.tasks.find((item) => item.dir === dir);
    check(t, "Outside approved tasks");
    const expected = current.allow[t.done.length];
    check(expected, "Task complete");
    if (action !== undefined)
      check(action === expected, "Unauthorized or out of sequence");
    switch (operation) {
      case "begin": {
        const next = report(heap, root, current).next;
        check(
          next?.dir === dir && action === expected,
          "Not eligible. Inspect next and reconcile claims.",
        );
        const folder = locate(heap, t);
        t.claim = {
          action: expected,
          time,
          baseline:
            expected === "verify" ? tests(heap, folder).history.length : 0,
        };
        break;
      }
      case "block":
        check(!t.blocked, "Already blocked");
        t.blocked = parse(note, o.reason);
        break;
      case "resume":
        check(
          !t.claim ||
            !current.tasks.some((x) => x !== t && x.claim && !x.blocked),
          "Another step active",
        );
        check(
          t.blocked && t.failures <= current.retries,
          "Not blocked or retries exhausted",
        );
        parse(note, o.evidence);
        delete t.blocked;
        break;
      case "fail":
        check(t.claim && action === expected, "No matching claim");
        parse(note, o.evidence);
        locate(heap, t);
        t.failures++;
        t.blocked = parse(note, o.reason);
        delete t.claim;
        break;
      case "finish": {
        check(t.claim && action === expected, "No matching claim");
        const folder = locate(heap, t, expected === "archive");
        const testing =
          expected === "verify" ? verified(heap, t, folder) : undefined;
        if (expected === "commit" || expected === "archive")
          check(
            verified(heap, t, folder) ===
              t.done.find((d) => d.action === "verify")?.testing,
            "Testing evidence changed",
          );
        t.done.push({
          action: expected,
          time,
          evidence: parse(note, o.evidence),
          testing,
        });
        delete t.claim;
        delete t.blocked;
        t.failures = 0;
        break;
      }
      default:
        throw new Error("Unknown operation");
    }
  }
  current.event = {
    operation,
    time,
    dir: name ? normalize(name) : undefined,
    evidence: o.evidence,
  };
  save(current);
  return report(heap, root, current);
}
