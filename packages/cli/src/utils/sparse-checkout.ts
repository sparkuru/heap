import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ALL_MANAGED_DIRS } from "../configurators/index.js";
import { FILE_NAMES } from "../constants/paths.js";

function hasGitMetadata(cwd: string): boolean {
  if (process.env.GIT_DIR || process.env.GIT_INDEX_FILE) return true;
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    // Includes linked worktrees and submodules whose .git is a file.
    const marker = path.join(dir, ".git");
    const stat = fs.lstatSync(marker, { throwIfNoEntry: false });
    // An empty ancestor .git directory can be a sandbox mount point.
    if (
      stat &&
      (dir === cwd || !stat.isDirectory() || fs.readdirSync(marker).length > 0)
    )
      return true;
    if (dir === path.dirname(dir)) return false;
  }
}

/** Git emits paths relative to cwd. Keep NUL framing even for unusual names. */
export function skippedPaths(cwd: string): string[] {
  if (!hasGitMetadata(cwd)) return [];
  // Avoid buffering unrelated source trees in large sparse repositories.
  const roots = new Set(ALL_MANAGED_DIRS.map((dir) => dir.split("/")[0]));
  const result = spawnSync(
    "git",
    [
      "ls-files",
      "-t",
      "-z",
      "--",
      ...roots,
      FILE_NAMES.AGENTS,
      FILE_NAMES.AGENTS + ".new",
      ".gitattributes",
    ],
    {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        LC_ALL: "C",
        GIT_OPTIONAL_LOCKS: "0",
        GIT_NO_LAZY_FETCH: "1",
      },
      timeout: 15000,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    },
  );
  if (result.error || result.status !== 0) {
    throw new Error(
      `Cannot inspect Git index for skip-worktree paths. Check git ls-files -t before retrying. ${result.error?.message ?? result.stderr?.trim()}`,
    );
  }
  return result.stdout
    .split("\0")
    .filter((line) => line.startsWith("S "))
    .map((line) => line.slice(2));
}

/** Reject file/directory collisions too, e.g. a skipped file named .heap. */
export function checkSparseOutputs(
  skipped: string[],
  outputs: Iterable<string>,
  directories: string[] = [],
): void {
  if (!skipped.length) return;
  const targets = new Set<string>();
  const parents = new Set(directories);
  for (const output of outputs) {
    const file = path
      .normalize(output)
      .split(path.sep)
      .join("/")
      .replace(/\/$/, "");
    targets.add(file);
    for (let i = file.indexOf("/"); i >= 0; i = file.indexOf("/", i + 1)) {
      parents.add(file.slice(0, i));
    }
  }
  const conflicts = skipped.filter((file) => {
    if (targets.has(file) || parents.has(file)) return true;
    for (let i = file.indexOf("/"); i >= 0; i = file.indexOf("/", i + 1)) {
      if (targets.has(file.slice(0, i))) return true;
    }
    return false;
  });
  if (conflicts.length) {
    throw new Error(
      `Git skip-worktree paths conflict with Heap: ${conflicts.join(", ")}. Expand your sparse checkout to include these paths and retry, or use heap init --private.`,
    );
  }
}

export function skipRootAttributes(skipped: string[]): boolean {
  const conflict = skipped.find(
    (file) => file === ".gitattributes" || file.startsWith(".gitattributes/"),
  );
  if (!conflict) return false;
  console.warn(
    `Skipping optional .gitattributes (Git skip-worktree: ${conflict}). Expand your sparse checkout and run heap update to add the journal merge rule.`,
  );
  return true;
}
