import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  check,
  digest,
  directory,
  dirName,
  note,
  parse,
  read,
  stat,
} from "./unattended-store.js";

// Apply the same restrictions to imported text and reviewed export fields.
// Free prose still requires human review for business-specific identifiers.
const prose = note.refine(
  (s) =>
    !/[\\/@$`<>{}|;&=~]|\.\.(?:\s|$)|\b(?:password|passwd|token|secret|credential|authorization|cookie|bearer|api[ _-]?key|private[ _-]?key|ssh-rsa|sudo|bash|powershell|eval|javascript|file:|https?:)\b|\b[A-Za-z0-9_-]{32,}\b|\.(?:heap|trellis|env|ssh|git)\b|\b(?:gh[pousr]_|github_pat_|sk-|glpat-|xox[baprs]-|AKIA|ASIA|npm_|pypi-)[\w-]+|\b(?:curl|wget|chmod|cmd\.exe|sh -c|node -e|python -c)\b/iu.test(
      s.normalize("NFKC"),
    ),
);
const id = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/)
  .pipe(prose);
const lines = z.array(prose).min(1).max(100);
const milestone = z.strictObject({
  id,
  goal: prose,
  dependsOn: z.array(id).max(100),
  acceptance: lines,
});
const content = z.strictObject({
  workflow: lines,
  architecture: z
    .array(
      z.strictObject({
        choice: prose,
        rationale: prose,
        alternative: prose.optional(),
      }),
    )
    .min(1)
    .max(64),
  milestones: z.array(milestone).min(1).max(100),
});
type Plan = z.infer<typeof content>;
const version = z.literal(1);
const bundle = z.strictObject({
  kind: z.literal("heap-blueprint"),
  version,
  plan: content,
});
const proof = note.refine(
  (s) =>
    s.length >= 3 &&
    !/^(unknown|pending|todo|none|n\/a|skipped|failed|rejected|cancelled|canceled|unverified|not delivered|not verified|未验证|未知|未交付|已取消)$/i.test(
      s,
    ),
);
const dependencyReview =
  "Sequential dependencies are suggestions. Review dependsOn before export.";
const draft = z.strictObject({
  kind: z.literal("heap-draft"),
  version,
  sources: z
    .array(
      z.strictObject({
        task: dirName,
        fingerprint: z.string(),
        evidence: proof,
        unassignedAcceptance: z.array(prose).max(0).optional(),
      }),
    )
    .min(1)
    .max(100),
  dependencyReview: z.literal(dependencyReview).optional(),
  plan: content,
});
const progress = z.strictObject({
  version,
  hash: z.string(),
  id,
  evidence: proof,
});
const limit = 1024 * 1024;
function load(file: string): string {
  check((stat(file)?.size ?? 0n) <= limit, "Blueprint input too large");
  return read(file);
}
function decode(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Invalid blueprint JSON");
  }
}
function document(file: string): unknown {
  const data = decode(load(file));
  check(
    z.object({ version }).safeParse(data).success,
    "Unsupported blueprint version. Expected 1",
  );
  return data;
}

// Publish complete, owner-only files without replacing an existing destination.
function publish(file: string, value: unknown): void {
  const raw = JSON.stringify(value, null, 2) + "\n";
  check(Buffer.byteLength(raw) <= limit, "Blueprint output too large");
  check(!stat(file), "Output already exists");
  const temp = path.join(path.dirname(file), "." + randomUUID());
  const fd = fs.openSync(temp, "wx", 0o600);
  try {
    fs.writeFileSync(fd, raw);
    fs.linkSync(temp, file);
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(temp);
  }
}
function heap(root: string): string {
  check(
    !stat(path.join(root, ".trellis")),
    "Legacy or dual project. Explicit migration required",
  );
  const home = path.join(root, ".heap");
  directory(home);
  return home;
}
function local(root: string, input: string): string {
  check(
    !input.split(/[\\/]/).includes("..") && !/[\p{Cc}\p{Cf}]/u.test(input),
    "Unsafe file path",
  );
  const file = path.resolve(root, input);
  let parent = path.dirname(file);
  while (true) {
    directory(parent);
    const next = path.dirname(parent);
    if (parent === next) break;
    parent = next;
  }
  return file;
}
function output(root: string, input: string): string {
  const file = local(root, input);
  check(
    file
      .split(path.sep)
      .every(
        (part) =>
          !part.startsWith(".") && !part.endsWith(" ") && !part.endsWith("."),
      ) &&
      !path.basename(file).includes(":") &&
      !/^(?:package|tsconfig|composer|deno|jsconfig|manifest|package-lock)\.json$/i.test(
        path.basename(file),
      ) &&
      /\.(?:json|draft|blueprint|heap)$/i.test(file),
    "Use a new local JSON data file outside hidden directories",
  );
  return file;
}

function validate(plan: Plan): void {
  const items = new Map(plan.milestones.map((m) => [m.id, m]));
  check(items.size === plan.milestones.length, "Duplicate milestone");
  const visiting = new Set<string>(),
    visited = new Set<string>();
  function visit(key: string): void {
    if (visited.has(key)) return;
    const item = items.get(key);
    check(item, "Missing dependency");
    check(!visiting.has(key), "Dependency cycle");
    check(
      new Set(item.dependsOn).size === item.dependsOn.length,
      "Duplicate dependency",
    );
    visiting.add(key);
    item.dependsOn.forEach(visit);
    visiting.delete(key);
    visited.add(key);
  }
  items.forEach((item) => visit(item.id));
}

interface Candidate {
  skipReason?: string;
  task: string;
  fingerprint: string;
  title: string;
  goals: string[];
  goalCount: number;
  acceptance: string[];
  workflow: string[];
  choices: string[];
  reasons: string[];
}
function source(home: string, name: string): Candidate {
  check(
    !/[\\/]/.test(name),
    "Use the archived task short name, e.g. --task 12-24-last-time, without a path",
  );
  const task = parse(dirName, name);
  check(task === name, "Expected exact task directory");
  const tasks = path.join(home, "tasks"),
    archive = path.join(tasks, "archive");
  directory(tasks);
  directory(archive);
  const matches: string[] = [];
  for (const month of fs.readdirSync(archive)) {
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    const folder = path.join(archive, month);
    directory(folder);
    if (fs.readdirSync(folder).includes(task))
      matches.push(path.join(folder, task));
  }
  check(matches.length === 1, "Expected exactly one archived task");
  const folder = matches[0];
  directory(folder);
  const optional = (file: string): string =>
    stat(path.join(folder, file)) ? load(path.join(folder, file)) : "";
  const raw = load(path.join(folder, "task.json"));
  const metadata = parse(
    z
      .object({
        status: z.literal("completed"),
        title: z.string().optional(),
        meta: z.record(z.string(), z.unknown()).optional(),
      })
      .passthrough(),
    decode(raw),
  );
  for (const fields of [metadata, metadata.meta ?? {}]) {
    for (const [key, value] of Object.entries(fields)) {
      if (
        /^(?:rejected|cancelled|canceled|failed|deferred|unverified)$/i.test(
          key,
        )
      )
        check(!value, "Excluded task");
      if (
        /^(?:outcome|result|delivery|verification|resolution|disposition|verified|delivered|accepted|category|(?:delivery|verification|review)_?status)$/i.test(
          key,
        )
      )
        check(
          value === true ||
            (key.toLowerCase() === "outcome" && value === "implemented") ||
            (typeof value === "string" &&
              /^(verified|passed|delivered|accepted|completed|success|long-term|temporary|unknown)$/i.test(
                value,
              )),
          "Unverified or excluded outcome",
        );
    }
  }
  const testing = optional("testing.json");
  let skipReason: string | undefined;
  if (stat(path.join(folder, "testing.json"))) {
    const { history, override } = parse(
      z.object({
        override: z.enum(["normal", "focused", "skip"]).optional(),
        history: z
          .array(
            z.object({
              task: z.literal(task),
              result: z.enum(["passed", "failed", "skipped"]),
              policy: z.string().optional(),
              source: z.string().optional(),
              reason: z.string().optional(),
            }),
          )
          .min(1),
      }),
      decode(testing),
    );
    const last = history[history.length - 1];
    if (last.result === "skipped") {
      // Archived policy is recorded at execution time. A skip never clears a failure.
      check(
        last.policy === "skip" &&
          (!override || override === "skip") &&
          (last.source === undefined ||
            last.source === "task" ||
            last.source === "project") &&
          !history.some((entry) => entry.result === "failed"),
        "Need explicit skip policy without unresolved failures",
      );
      skipReason = parse(proof, last.reason);
    } else check(last.result === "passed", "No matching passing test result");
  }
  const docs = ["prd.md", "design.md", "implement.md"].map(optional);

  // In private mode only explicitly marked reuse sections seed the plan.
  const privateMode = !!stat(path.join(home, ".private"));
  const fingerprint = digest(
    JSON.stringify([folder, privateMode, raw, testing, docs]),
  );
  const goalKeys = ["milestones", "里程碑", "goal", "目标"];
  let goalCount = 0;
  const sections = new Map<string, string[]>();
  for (const doc of docs) {
    let section = "",
      fenced = false;
    for (const line of doc.split(/\r?\n/)) {
      if (/^\s*(?:```|~~~)/.test(line)) {
        fenced = !fenced;
        continue;
      }
      if (fenced) continue;
      if (/^#/.test(line)) {
        const heading = line
          .replace(/^#+\s*/, "")
          .trim()
          .toLowerCase();
        section =
          privateMode && !/^(blueprint |蓝图)/.test(heading)
            ? ""
            : heading.replace(/^(blueprint |蓝图\s*)/, "");
        continue;
      }
      const match = /^\s*(?:[-*]|\d+\.)\s+(?:\[[xX]\]\s+)?(.+)$/.exec(line);
      if (
        !section ||
        !match ||
        /^\[ \]|rejected|cancelled|deferred|未通过|取消|拒绝/i.test(match[1])
      )
        continue;
      if (goalKeys.includes(section)) goalCount++;
      const text = prose.safeParse(match[1]);
      if (!text.success) continue;
      const entries = sections.get(section) ?? [];
      if (entries.length < 12) entries.push(text.data);
      sections.set(section, entries);
    }
  }
  const values = (...keys: string[]): string[] =>
    keys.flatMap((k) => sections.get(k) ?? []).slice(0, 12);
  const title = prose.safeParse(metadata.title);
  return {
    task,
    fingerprint,
    skipReason,
    goals: values(...goalKeys),
    goalCount,
    title: !privateMode && title.success ? title.data : "",
    acceptance: values("acceptance", "acceptance criteria", "验收", "验收条件"),
    workflow: values("workflow", "steps", "工作流", "实施步骤"),
    choices: values(
      "architecture",
      "architecture decisions",
      "架构",
      "架构选择",
    ),
    reasons: values("rationale", "tradeoffs", "理由", "设计理由"),
  };
}

export function makeDraft(root: string, names: string[], out: string): void {
  const home = heap(root);
  check(
    names.length > 0 &&
      names.length <= 100 &&
      new Set(names).size === names.length,
    "Select distinct tasks",
  );
  const sources = names.map((n) => source(home, n));
  const plan: Plan = { workflow: [], architecture: [], milestones: [] };
  const reviewedSources = sources.map((s) => {
    const goals = s.goals.length ? s.goals : [s.title];
    plan.workflow.push(...(s.workflow.length ? s.workflow : goals));
    for (let i = 0; i < Math.max(1, s.choices.length, s.reasons.length); i++) {
      plan.architecture.push({
        choice: s.choices[i] ?? "",
        rationale: s.reasons[i] ?? "",
      });
    }
    const assigned = goals.map((): string[] => []);
    const unassignedAcceptance = new Set<string>();
    for (const criterion of s.acceptance) {
      const tagged = /^\[([^\]]+)\]\s+(.+)$/.exec(criterion);
      const owner = tagged ? goals.indexOf(tagged[1]) : -1;
      if (tagged && owner >= 0 && goals.lastIndexOf(tagged[1]) === owner) {
        assigned[owner].push(tagged[2]);
      } else if (!criterion.startsWith("[") && s.goalCount <= 1) {
        assigned[0].push(criterion);
      } else {
        unassignedAcceptance.add(criterion);
      }
    }
    for (const [index, goal] of goals.entries()) {
      const previous = plan.milestones.at(-1);
      plan.milestones.push({
        id: "m" + String(plan.milestones.length + 1),
        goal,
        dependsOn: previous ? [previous.id] : [],
        acceptance: assigned[index],
      });
    }
    return {
      task: s.task,
      fingerprint: s.fingerprint,
      evidence: "",
      unassignedAcceptance: [...unassignedAcceptance],
    };
  });
  check(
    plan.workflow.length <= 100 &&
      plan.architecture.length <= 64 &&
      plan.milestones.length <= 100,
    "Too many candidates. Select fewer tasks",
  );
  publish(output(root, out), {
    kind: "heap-draft",
    version: 1,
    sources: reviewedSources,
    dependencyReview,
    plan,
  });
}

export function exportPlan(
  root: string,
  input: string,
  out: string,
  reviewed: boolean,
): void {
  const home = heap(root);
  check(reviewed, "Review the draft and pass --reviewed");
  const result = draft.safeParse(document(local(root, input)));
  if (
    !result.success &&
    result.error.issues.some((issue) =>
      issue.path.includes("unassignedAcceptance"),
    )
  ) {
    throw new Error(
      "Review sources[].unassignedAcceptance. Move each criterion to its milestone acceptance and clear the list before export.",
    );
  }
  check(
    result.success,
    "Fill each source evidence with reviewed delivery proof and complete safe plan fields including acceptance for every milestone",
  );
  const { sources, plan } = result.data;
  check(
    new Set(sources.map((s) => s.task)).size === sources.length,
    "Duplicate source",
  );
  for (const s of sources) {
    const current = source(home, s.task);
    check(current.fingerprint === s.fingerprint, "Source changed. Draft again");
    if (current.skipReason) {
      check(
        s.evidence.normalize("NFKC").toLowerCase() !==
          current.skipReason.normalize("NFKC").toLowerCase(),
        "Provide independent delivery evidence, not the skip reason",
      );
    }
  }
  validate(plan);
  publish(output(root, out), { kind: "heap-blueprint", version: 1, plan });
}

function destination(root: string, name: string, create = false): string {
  const base = path.join(heap(root), "blueprints");
  check(parse(id, name) === name, "Expected exact plan name");
  check(!/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name), "Reserved name");
  if (create && !stat(base)) fs.mkdirSync(base, { mode: 0o700 });
  directory(base);
  return path.join(base, name);
}
export function importPlan(root: string, input: string, name: string): void {
  const { plan } = parse(bundle, document(local(root, input)));
  validate(plan);
  const target = destination(root, name, true);
  check(!stat(target), "Plan already exists");
  fs.mkdirSync(target, { mode: 0o700 });
  try {
    publish(path.join(target, "plan.json"), {
      kind: "heap-plan",
      version: 1,
      plan,
    });
  } catch (error) {
    fs.rmdirSync(target);
    throw error;
  }
}

// Append-only generations prevent concurrent completions overwriting evidence.
// Any semantic plan change invalidates the previous generation as a whole.
export function status(
  root: string,
  name: string,
  completion?: { id: string; evidence: string },
): {
  completed: number;
  total: number;
  done: string[];
  next: Plan["milestones"];
} {
  const folder = destination(root, name);
  directory(folder);
  const file = path.join(folder, "plan.json");
  const { plan } = parse(
    bundle.extend({ kind: z.literal("heap-plan") }),
    document(file),
  );
  validate(plan);
  const hash = digest(JSON.stringify([directory(folder), plan]));
  const done = new Set<string>();
  const records = fs
    .readdirSync(folder)
    .filter((n) => /^progress-\d+\.json$/.test(n));
  const record = (index: number): string =>
    path.join(folder, `progress-${index}.json`);
  const ready = (): Plan["milestones"] =>
    plan.milestones.filter(
      (m) => !done.has(m.id) && m.dependsOn.every((d) => done.has(d)),
    );
  for (let i = 1; i <= records.length; i++) {
    const event = parse(progress, document(record(i)));
    if (event.hash !== hash) {
      done.clear();
      continue;
    }
    check(
      ready().some((m) => m.id === event.id),
      "Invalid completion order",
    );
    done.add(event.id);
  }
  if (completion) {
    check(
      ready().some((m) => m.id === completion.id),
      "Unknown, completed or blocked milestone",
    );
    const event = parse(progress, {
      version: 1,
      hash,
      id: completion.id,
      evidence: completion.evidence,
    });
    publish(record(records.length + 1), event);
    done.add(event.id);
  }
  return {
    completed: done.size,
    total: plan.milestones.length,
    done: [...done],
    next: ready(),
  };
}
