import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  listAvailableProjectPlatforms,
  prepareProjectPlatform,
} from "../platforms/project.js";
import { sanitizeExtensionText } from "./extension-apply-common.js";

export type AvailableInitPlatform = ReturnType<
  typeof listAvailableProjectPlatforms
>["platforms"][number];

interface InitPlatformSelection {
  reference: string;
  fingerprint?: string;
}

export interface InitPlatformPlan {
  reference: string;
  path: string;
  verify(): void;
  apply(): void;
  rollback(): void;
}

/** Discovery reads metadata only; a selected entry is resolved separately. */
export function availableInitPlatforms(): AvailableInitPlatform[] {
  try {
    const { platforms, warnings } = listAvailableProjectPlatforms();
    for (const warning of warnings)
      console.warn(sanitizeExtensionText(warning));
    return platforms;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `Project platforms could not be listed: ${sanitizeExtensionText(detail)}`,
    );
    return [];
  }
}

export function initPlatformLabel(platform: AvailableInitPlatform): string {
  return `${sanitizeExtensionText(platform.id)} (${sanitizeExtensionText(platform.version)}) — ${sanitizeExtensionText(platform.description)}`;
}

export function prepareInitPlatforms(
  cwd: string,
  selections: InitPlatformSelection[],
): InitPlatformPlan[] {
  const references = new Set<string>();
  const destinations = new Set<string>();
  const plans: InitPlatformPlan[] = [];
  for (const { reference, fingerprint } of selections) {
    if (references.has(reference)) {
      throw new Error(`Project platform selected more than once: ${reference}`);
    }
    references.add(reference);
    const plan = prepareProjectPlatform(cwd, reference, fingerprint);
    const destination = path.posix.normalize(plan.path.replace(/\\/g, "/"));
    if (
      path.posix.isAbsolute(destination) ||
      destination === "." ||
      destination === ".." ||
      destination.startsWith("../") ||
      /^[A-Za-z]:/.test(destination)
    ) {
      throw new Error(`Invalid project platform destination: ${plan.path}`);
    }
    const key = destination.toLowerCase();
    if (
      [...destinations].some(
        (other) =>
          key === other ||
          key.startsWith(`${other}/`) ||
          other.startsWith(`${key}/`) ||
          key.split("/")[0] === other.split("/")[0],
      )
    ) {
      throw new Error(`Project platform destinations conflict: ${destination}`);
    }
    destinations.add(key);
    plans.push({
      reference,
      path: plan.path,
      verify: () => plan.verify(),
      apply: () => plan.apply(),
      rollback: () => plan.rollback(),
    });
  }
  for (const plan of plans) {
    console.log(
      `  Project platform ${sanitizeExtensionText(plan.reference)} → ${sanitizeExtensionText(plan.path)}`,
    );
  }
  return plans;
}

function hasGitMetadata(cwd: string): boolean {
  if (process.env.GIT_DIR || process.env.GIT_INDEX_FILE) return true;
  for (let directory = cwd; ; directory = path.dirname(directory)) {
    const stat = fs.lstatSync(path.join(directory, ".git"), {
      throwIfNoEntry: false,
    });
    if (
      stat &&
      (directory === cwd ||
        !stat.isDirectory() ||
        fs.readdirSync(path.join(directory, ".git")).length > 0)
    )
      return true;
    if (directory === path.dirname(directory)) return false;
  }
}

export function checkPlatformSparsePaths(
  cwd: string,
  plans: readonly { path: string }[],
): void {
  if (!plans.length || !hasGitMetadata(cwd)) return;
  const result = spawnSync(
    "git",
    [
      "ls-files",
      "-t",
      "-z",
      "--",
      ".heap/project-platforms.json",
      ...plans.map((plan) => plan.path),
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
      `Cannot inspect Git index for project platform paths: ${result.error?.message ?? result.stderr.trim()}`,
    );
  }
  const skipped = result.stdout
    .split("\0")
    .filter((entry) => entry.startsWith("S "));
  if (skipped.length) {
    throw new Error(
      `Git skip-worktree paths conflict with project platforms: ${skipped.map((entry) => entry.slice(2)).join(", ")}. Expand the sparse checkout before retrying.`,
    );
  }
}

export function verifyInitPlatforms(
  cwd: string,
  plans: InitPlatformPlan[],
): void {
  checkPlatformSparsePaths(cwd, plans);
  for (const plan of plans) plan.verify();
}

export function applyInitPlatforms(
  cwd: string,
  plans: InitPlatformPlan[],
): void {
  verifyInitPlatforms(cwd, plans);
  const applied: InitPlatformPlan[] = [];
  try {
    for (const [index, plan] of plans.entries()) {
      if (index > 0) checkPlatformSparsePaths(cwd, [plan]);
      plan.verify();
      plan.apply();
      applied.push(plan);
    }
  } catch (error) {
    const failures: string[] = [];
    for (const plan of applied.reverse()) {
      try {
        plan.rollback();
      } catch (rollbackError) {
        const detail =
          rollbackError instanceof Error
            ? rollbackError.message
            : String(rollbackError);
        failures.push(
          `${sanitizeExtensionText(plan.reference)}: ${sanitizeExtensionText(detail)}`,
        );
      }
    }
    if (failures.length) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Project platform application failed: ${sanitizeExtensionText(detail)}. Rollback incomplete: ${failures.join("; ")}`,
        { cause: error },
      );
    }
    throw error;
  }
}
