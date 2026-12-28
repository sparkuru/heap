import { spawnSync } from "node:child_process";
import { z } from "zod";
import { localTemplates, moved, safeName } from "./migrate-plan.js";

// Never turn local state into a staging recommendation, even if indexed.
function local(name: string): boolean {
  return name
    .split("/")
    .some((part) =>
      /^(?:\.developer|\.private|\.current-task|\.runtime|\.ralph-state\.json|\.agents|\.agent-log|\.session-id|\.plan-log|hooks\.local\.json|blueprints|__pycache__|\.backup-.*|.*\.(?:tmp|new|pyc))$/.test(
        part,
      ),
    );
}

export const distributionBaseline = z.union([
  z.literal("private"),
  z.literal("unknown"),
  z.array(
    z
      .string()
      .refine(
        (name) =>
          name.startsWith(".trellis/") && safeName(name) && !local(name),
      ),
  ),
]);
type Baseline = z.infer<typeof distributionBaseline>;

// Match private-init's repository, index, config and pathspec overrides.
function gitOverrides(): string[] {
  return [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG_COUNT",
    "GIT_CONFIG_PARAMETERS",
    "GIT_LITERAL_PATHSPECS",
    "GIT_GLOB_PATHSPECS",
    "GIT_NOGLOB_PATHSPECS",
    "GIT_ICASE_PATHSPECS",
  ].filter((key) => process.env[key] !== undefined);
}

function git(
  root: string,
  args: string[],
  input?: string,
): Set<string> | undefined {
  const result = spawnSync(
    "git",
    ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args],
    {
      cwd: root,
      input,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
    },
  );
  if (
    result.error ||
    result.stderr ||
    (result.status !== 0 && !(input && result.status === 1)) ||
    result.stdout.includes("\uFFFD") ||
    (result.stdout && !result.stdout.endsWith("\0"))
  )
    return undefined;
  return new Set(result.stdout.split("\0").filter(Boolean));
}

export function captureDistribution(
  root: string,
  isPrivate: boolean,
): Baseline {
  if (isPrivate) return "private";
  if (gitOverrides().length) return "unknown";
  const index = git(root, ["ls-files", "--cached", "-z", "--", ".trellis/"]);
  if (!index) return "unknown";
  const parsed = distributionBaseline.safeParse(
    [...index].filter((name) => !local(name)),
  );
  return parsed.success ? parsed.data : "unknown";
}

const launcher = ".heap/bin/heap";
interface Entry {
  mode: string;
  stage: string;
}

function stagedFiles(root: string): Map<string, Entry[]> | undefined {
  // No trailing slash: .heap itself may be a link or gitlink.
  const records = git(root, ["ls-files", "--stage", "-z", "--", ".heap"]);
  if (!records) return undefined;
  const entries = new Map<string, Entry[]>();
  for (const record of records) {
    const tab = record.indexOf("\t");
    const header = /^(\d{6}) (?:[0-9a-f]{40}|[0-9a-f]{64}) ([0-3])$/.exec(
      record.slice(0, tab),
    );
    if (!header || tab < 0 || tab === record.length - 1) return undefined;
    const name = record.slice(tab + 1);
    const list = entries.get(name) ?? [];
    list.push({ mode: header[1], stage: header[2] });
    entries.set(name, list);
  }
  return entries;
}

function runtimeProblems(
  index: Map<string, Entry[]>,
  required: Set<string>,
): Set<string> {
  const problems = new Map<string, string>();
  const blocked = new Set<string>();
  // Git represents a directory by its children, without a directory entry.
  const directories = new Set<string>();
  for (const path of index.keys()) {
    for (
      let end = path.indexOf("/");
      end !== -1;
      end = path.indexOf("/", end + 1)
    ) {
      const parent = path.slice(0, end);
      if (required.has(parent)) directories.add(parent);
    }
  }
  for (const name of required) {
    if (directories.has(name) && !index.has(name)) {
      blocked.add(name);
      problems.set(
        name,
        `Git index ${name}: actual directory, expected ${name === launcher ? "100755" : "100644 or 100755"} stage 0. Review indexed children before sharing.`,
      );
      continue;
    }
    let prefix = "";
    for (const part of name.split("/")) {
      prefix = prefix ? prefix + "/" + part : part;
      const entries = index.get(prefix);
      if (!entries) continue;
      const ancestor = prefix !== name;
      const expected = ancestor
        ? "directory"
        : name === launcher
          ? "100755"
          : "100644 or 100755";
      const conflict = entries.length !== 1 || entries[0].stage !== "0";
      const mode = entries[0].mode;
      if (
        !ancestor &&
        !conflict &&
        (mode === "100755" || (mode === "100644" && name !== launcher))
      )
        break;
      blocked.add(name);
      const actual = entries
        .map((e) => e.mode + " stage " + e.stage)
        .join(", ");
      const action =
        !conflict && prefix === launcher && mode === "100644"
          ? "Review staged and working-tree content first. If identical and trusted, run git update-index --chmod=+x -- .heap/bin/heap"
          : "Review and resolve the index entry before sharing.";
      problems.set(
        prefix,
        `Git index ${conflict ? "conflict " : ""}${prefix}: actual ${actual}, expected ${expected}${ancestor ? "" : " stage 0"}. ${action}`,
      );
      break;
    }
  }
  for (const message of problems.values()) console.warn(message);
  return blocked;
}

export function reportDistribution(
  root: string,
  baseline: Baseline | undefined,
  files: string[],
  fileMode: (name: string) => number | undefined,
): boolean {
  if (baseline === "private" || files.includes(".trellis/.private")) {
    console.log("Private project. Distribution check skipped.");
    return false;
  }
  const attention = new Map<string, number>();
  const note = (label: string, count = 1): void => {
    if (count > 0) attention.set(label, (attention.get(label) ?? 0) + count);
  };
  if (!Array.isArray(baseline)) {
    console.warn(
      "Git index baseline unknown. Previously tracked paths cannot be verified.",
    );
    note("unknown Git baseline");
  }
  const tracked = new Set(Array.isArray(baseline) ? baseline : []);
  const templates = localTemplates();
  const runtime = new Set<string>();
  const targets = new Map<string, string>();
  for (const name of [...files, ...tracked]) {
    if (!name.startsWith(".trellis/") || local(name)) continue;
    const required =
      templates.has(name) &&
      /^\.trellis\/(?:scripts\/|bin\/heap(?:\.cmd)?$|\.gitattributes$)/.test(
        name,
      );
    if (required) runtime.add(moved(name));
    targets.set(
      moved(name),
      tracked.has(name)
        ? "previously tracked"
        : required
          ? "required runtime"
          : "optional",
    );
  }
  const overrides = gitOverrides();
  const index = overrides.length ? undefined : stagedFiles(root);
  const invalid = index ? runtimeProblems(index, runtime) : new Set<string>();
  if (invalid.size) note("Git index entries", invalid.size);
  const pending = [...targets.keys()].filter(
    (name) => !index?.has(name) && !invalid.has(name),
  );
  const ignored = !index
    ? undefined
    : pending.length
      ? git(root, ["check-ignore", "-z", "--stdin"], pending.join("\0") + "\0")
      : new Set<string>();
  if (!ignored) {
    console.warn(
      overrides.length
        ? `Git distribution unknown. Unset Git environment overrides (${overrides.join(", ")}) in a clean process and rerun heap migrate.`
        : "Git distribution unknown. Check repository access and ignore rules, then rerun heap migrate.",
    );
    note("unconfirmed Git distribution");
  }
  let blocked = invalid.size > 0;
  let visible = 0;
  const groups = new Map<string, { count: number; examples: string[] }>();
  for (const [name, kind] of targets) {
    const mode = fileMode(name);
    const missing = mode === undefined;
    if (
      name === launcher &&
      !missing &&
      process.platform !== "win32" &&
      !(mode & 0o100)
    )
      console.warn(
        "Working tree .heap/bin/heap lacks owner execute permission. Check local permissions separately from the Git index.",
      );
    if (invalid.has(name) && !missing) {
      if (name === launcher && process.platform !== "win32" && mode & 0o100)
        console.warn(
          "Working tree .heap/bin/heap is executable locally. This does not repair the Git index.",
        );
      continue;
    }
    const workspace = name.startsWith(".heap/workspace/");
    if (!missing && !ignored?.has(name)) {
      if (index?.has(name)) continue;
      if (name === launcher && index)
        console.warn(
          "Unstaged .heap/bin/heap: no Git index entry. Expected 100755 after staging.",
        );
      if (!ignored) continue;
      if (!workspace) {
        visible++;
        continue;
      }
    } else if (kind !== "optional") blocked = true;
    else if (missing) continue;

    const status = missing
      ? "Missing"
      : ignored?.has(name)
        ? "Ignored"
        : "Untracked";
    const key = status + " " + (workspace ? "workspace" : kind);
    const group = groups.get(key) ?? { count: 0, examples: [] };
    group.count++;
    if (
      !workspace &&
      group.examples.length < 5 &&
      !/[\p{Cc}\p{Cf}]/u.test(name)
    )
      group.examples.push(name);
    groups.set(key, group);
  }
  for (const [key, { count, examples }] of groups) {
    if (key.endsWith(" workspace")) {
      console.warn(
        `${key} files: ${count}. Manual review required. Keep personal journals local unless explicitly approved for sharing.`,
      );
      note("workspace files to review", count);
      continue;
    }
    const labels = examples.map((name) => JSON.stringify(name)).join(", ");
    const summary =
      count === 1 && labels
        ? `${key} file ${labels}.`
        : `${key} files: ${count}.${labels ? " Examples: " + labels : ""}`;
    if (key.startsWith("Missing ")) {
      console.warn(
        summary + " Review and restore missing files from a trusted backup.",
      );
      note("missing files", count);
      continue;
    }
    note(
      key === "Ignored optional"
        ? "ignored optional files"
        : "ignored delivery files",
      count,
    );
    const paths = examples
      .map((name) => "'" + name.replaceAll("'", "'\\''") + "'")
      .join(" ");
    console.warn(
      summary +
        " Review before sharing. Narrow the rule only for intended files." +
        (paths ? "\ngit check-ignore -v -- " + paths : ""),
    );
  }
  if (attention.size)
    console.warn(
      `Needs attention: ${[...attention]
        .map(([label, count]) => `${label} (${count})`)
        .join(", ")}. ${
        blocked
          ? "Distribution is blocked; resolve these items and rerun heap migrate."
          : "Review these items before sharing."
      }`,
    );
  if (visible)
    console.log(
      `${visible} visible untracked files. Review intended changes before sharing.`,
    );
  if (blocked)
    console.warn(
      "Migration applied. Distribution incomplete. Rerun heap migrate after repairs.",
    );
  return blocked;
}
