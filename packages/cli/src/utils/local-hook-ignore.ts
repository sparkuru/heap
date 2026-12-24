import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { isUtf8 } from "node:buffer";
import fs from "node:fs";
import path from "node:path";

import {
  captureFileAccessSnapshot,
  preflightFileAtomic,
  writeFileAtomic,
} from "./atomic-write.js";

const HOOK_CONFIG = ".heap/hooks.local.json";
export const LOCAL_HOOK_IGNORE_FILE = ".heap/.gitignore";
const RULE = "/hooks.local.json";
const HEADING = "# Machine-local hook configuration";

type GitChoice = "allowed" | "tracked" | "negated" | "not-repo" | "unavailable";

function git(cwd: string, args: string[], input?: string): SpawnSyncReturns<string> {
  return spawnSync("git", args, {
    cwd,
    input,
    encoding: "utf-8",
    env: { ...process.env, LC_ALL: "C", GIT_OPTIONAL_LOCKS: "0" },
    timeout: 5000,
    windowsHide: true,
  });
}

/** Inspect the index separately: check-ignore normally hides tracked files. */
export function localHookGitChoice(cwd: string): GitChoice {
  const repository = git(cwd, ["rev-parse", "--is-inside-work-tree"]);
  if (repository.error) return "unavailable";
  if (repository.status !== 0) {
    return repository.stderr?.includes("not a git repository") ? "not-repo" : "unavailable";
  }
  if (repository.stdout.trim() !== "true") return "not-repo";

  const tracked = git(cwd, ["ls-files", "--error-unmatch", "--", HOOK_CONFIG]);
  if (tracked.error) return "unavailable";
  if (tracked.status === 0) return "tracked";
  if (tracked.status !== 1) return "unavailable";

  const ignored = git(cwd, ["check-ignore", "--no-index", "-v", "-z", "--stdin"], `${HOOK_CONFIG}\0`);
  if (ignored.error) return "unavailable";
  if (ignored.status === 1) return "allowed";
  if (ignored.status !== 0) return "unavailable";
  const fields = ignored.stdout.split("\0");
  const pattern = fields[2];
  if (fields.length < 4 || pattern === undefined) return "unavailable";
  return pattern.startsWith("!") ? "negated" : "allowed";
}

export function localHookChoiceWarning(choice: GitChoice): string | undefined {
  const tracking = `\`git ls-files -- ${HOOK_CONFIG}\``;
  const ignore = `\`git check-ignore -v --no-index -- ${HOOK_CONFIG}\``;
  if (choice === "tracked")
    return `${HOOK_CONFIG} is already tracked by Git. Ignore rules do not untrack it. Verify with ${tracking}.`;
  if (choice === "negated")
    return `${HOOK_CONFIG} has an effective Git negation. The existing choice was preserved. Inspect the rule with ${ignore}.`;
  if (choice === "not-repo")
    return `Could not verify Git ignore rules for ${HOOK_CONFIG} outside a Git work tree. Existing rules were preserved. Check the project directory with \`git rev-parse --is-inside-work-tree\`.`;
  if (choice === "unavailable")
    return `Could not verify Git ignore rules for ${HOOK_CONFIG}. Existing rules were preserved. When Git is available, run ${tracking} and ${ignore}.`;
  return undefined;
}

/** Used for a new install when Git already records an explicit opposing choice. */
export function withoutLocalHookIgnore(template: string): string {
  return template.replace(`${HEADING}\n${RULE}\n`, "");
}

type IgnorePlan =
  | { kind: "unchanged" }
  | { kind: "skip"; reason: string }
  | { kind: "write"; original: string | null; content: string };

export function planLocalHookIgnore(cwd: string, template: string): IgnorePlan {
  const choice = localHookGitChoice(cwd);
  const reason = localHookChoiceWarning(choice);
  if (reason) return { kind: "skip", reason };

  const file = path.join(cwd, LOCAL_HOOK_IGNORE_FILE);
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { kind: "write", original: null, content: template };
    }
    throw error;
  }
  if (!stat.isFile() || stat.nlink !== 1) {
    return { kind: "skip", reason: `${LOCAL_HOOK_IGNORE_FILE} is not a single-link regular file; its contents were preserved.` };
  }
  const bytes = fs.readFileSync(file);
  if (!isUtf8(bytes)) {
    return { kind: "skip", reason: `${LOCAL_HOOK_IGNORE_FILE} is not valid UTF-8; its contents were preserved.` };
  }
  const original = bytes.toString("utf-8");
  if (original.split(/\r?\n/).some((line) => line.trim() === RULE)) {
    return { kind: "unchanged" };
  }
  const newline = original.includes("\r\n") ? "\r\n" : "\n";
  const separator = original && !original.endsWith("\n") ? newline : "";
  const content = `${original}${separator}${HEADING}${newline}${RULE}${newline}`;
  return { kind: "write", original, content };
}

/** Re-evaluate the Git choice and bind an atomic replacement to its prior identity. */
export function applyLocalHookIgnore(cwd: string, template: string): IgnorePlan {
  const plan = planLocalHookIgnore(cwd, template);
  if (plan.kind !== "write") return plan;
  const file = path.join(cwd, LOCAL_HOOK_IGNORE_FILE);
  const snapshot = plan.original === null ? undefined : captureFileAccessSnapshot(file);
  if (snapshot && fs.readFileSync(file, "utf-8") !== plan.original) {
    throw new Error(`${LOCAL_HOOK_IGNORE_FILE} changed while preparing the update`);
  }
  preflightFileAtomic(file);
  const choice = localHookGitChoice(cwd);
  const reason = localHookChoiceWarning(choice);
  if (reason) return { kind: "skip", reason };
  writeFileAtomic(file, plan.content, snapshot ? {
    requireExisting: true,
    expectedIdentity: snapshot.identity,
    expectedAccessFingerprint: snapshot.fingerprint,
  } : { requireMissing: true });
  return plan;
}
