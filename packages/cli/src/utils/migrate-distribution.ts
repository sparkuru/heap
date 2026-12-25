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

export function reportDistribution(
  root: string,
  baseline: Baseline | undefined,
  files: string[],
  exists: (name: string) => boolean,
): boolean {
  if (baseline === "private" || files.includes(".trellis/.private")) {
    console.log("Private project. Distribution check skipped.");
    return false;
  }
  if (!Array.isArray(baseline))
    console.warn(
      "Git index baseline unknown. Previously tracked paths cannot be verified.",
    );
  const tracked = new Set(Array.isArray(baseline) ? baseline : []);
  const templates = localTemplates();
  const targets = new Map<string, string>();
  for (const name of [...files, ...tracked]) {
    if (!name.startsWith(".trellis/") || local(name)) continue;
    const required =
      templates.has(name) &&
      /^\.trellis\/(?:scripts\/|bin\/heap(?:\.cmd)?$|\.gitattributes$)/.test(
        name,
      );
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
  const index = overrides.length
    ? undefined
    : git(root, ["ls-files", "--cached", "-z", "--", ".heap/"]);
  const pending = [...targets.keys()].filter((name) => !index?.has(name));
  const ignored = !index
    ? undefined
    : pending.length
      ? git(root, ["check-ignore", "-z", "--stdin"], pending.join("\0") + "\0")
      : new Set<string>();
  if (!ignored)
    console.warn(
      overrides.length
        ? `Git distribution unknown. Unset Git environment overrides (${overrides.join(", ")}) in a clean process and rerun heap migrate.`
        : "Git distribution unknown. Check repository access and ignore rules, then rerun heap migrate.",
    );
  let blocked = false;
  let visible = 0;
  const groups = new Map<string, { count: number; examples: string[] }>();
  for (const [name, kind] of targets) {
    const missing = !exists(name);
    const workspace = name.startsWith(".heap/workspace/");
    if (!missing && !ignored?.has(name)) {
      if (!ignored || index?.has(name)) continue;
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
      continue;
    }
    const paths = examples
      .map((name) => "'" + name.replaceAll("'", "'\\''") + "'")
      .join(" ");
    console.warn(
      summary +
        " Review before sharing. Narrow the rule only for intended files." +
        (paths ? "\ngit check-ignore -v -- " + paths : ""),
    );
  }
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
