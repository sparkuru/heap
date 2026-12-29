/** Detach an external copy or remove local Heap files and managed guidance. */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import chalk from "chalk";
import inquirer from "inquirer";

import { detachForUninstall, probeUninstall } from "../cli/runtime.js";
import { isPrivateProject } from "../utils/private-init.js";
import { DIR_NAMES, FILE_NAMES } from "../constants/paths.js";
import {
  captureFileAccessSnapshot,
  preflightFileAtomic,
  writeFileAtomic,
} from "../utils/atomic-write.js";
import {
  isCwdHomedir,
  homedirGuardMessage,
  assertHeapProjectRoot,
  homedirBypassEnabled,
} from "../utils/cwd-guard.js";
import {
  COPILOT_INSTRUCTIONS_PATH,
  getCopilotInstructions,
} from "../templates/copilot/index.js";
import { findHeapBlock } from "../utils/managed-paths.js";
import { prepareProjectPlatformRemoval } from "../platforms/project.js";
import { hasProjectPlatformReceipt } from "./project-platform-lifecycle.js";

export interface UninstallOptions {
  yes?: boolean;
}

interface GuidanceChange {
  name: string;
  path: string;
  original: Buffer;
  content: Buffer;
}

/** Plan removal of complete managed blocks without changing surrounding bytes. */
function planGuidanceChange(
  cwd: string,
  kind: "agents" | "copilot",
): GuidanceChange | null {
  const name =
    kind === "agents" ? FILE_NAMES.AGENTS : COPILOT_INSTRUCTIONS_PATH;
  if (
    kind === "copilot" &&
    !fs
      .lstatSync(path.join(cwd, ".github"), { throwIfNoEntry: false })
      ?.isDirectory()
  )
    return null;
  const file = path.join(cwd, name);
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error(`Cannot safely edit ${name}: it is not a regular file.`);
  }

  const original = fs.readFileSync(file);
  const span = findHeapBlock(original, kind);
  if (span === "invalid") {
    throw new Error(
      `Cannot remove an incomplete or nested heap block or ambiguous markers in ${name}.`,
    );
  }
  if (span === "foreign") {
    console.warn(`Preserved ${name} with unverified TRELLIS markers.`);
    return null;
  }
  if (!span) return null;
  if (
    kind === "copilot" &&
    !span.legacy &&
    original
      .subarray(span.start, span.end)
      .toString()
      .replaceAll("\r\n", "\n") !==
      getCopilotInstructions().trimEnd().replaceAll("\r\n", "\n")
  ) {
    console.warn(`Preserved customized HEAP block in ${name}.`);
    return null;
  }
  const content = Buffer.concat([
    original.subarray(0, span.start),
    original.subarray(span.end),
  ]);
  return { name, path: file, original, content };
}

/** Context can be committed or ignored. Neither Git nor a dirty override authorizes removal. */
function assertNoContextData(frameworkDir: string): void {
  for (const parent of ["", ".runtime"]) {
    const base = path.join(frameworkDir, parent);
    const dir = path.join(base, "context");
    if (parent) {
      const runtime = fs.lstatSync(base, { throwIfNoEntry: false });
      if (!runtime) continue;
      if (!runtime.isDirectory()) {
        throw new Error(
          "Cannot safely inspect .heap/.runtime for workspace context.",
        );
      }
    }
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (stat && (!stat.isDirectory() || fs.readdirSync(dir).length > 0)) {
      const scope = path.posix.join(DIR_NAMES.WORKFLOW, parent, "context");
      throw new Error(
        `Cannot uninstall while ${scope} contains user data or is unsafe to inspect. Back up and move it outside ${DIR_NAMES.WORKFLOW} before retrying.`,
      );
    }
  }
}

/** List uncommitted user-authored framework data before removing the directory. */
export function collectUncommittedTrellisData(cwd: string): string[] {
  const w = DIR_NAMES.WORKFLOW;
  // Private installs exclude the whole root from Git. Never list its paths.
  try {
    if (isPrivateProject(cwd)) return [`${w}/ (private project)`];
  } catch {
    return [`${w}/ (cannot verify private marker)`];
  }

  const recordDirs = [`${w}/todo`, `${w}/fork`, `${w}/blueprints`].filter(
    (dir) => fs.lstatSync(path.join(cwd, dir), { throwIfNoEntry: false }),
  );
  const risks: string[] = [];
  // Workspace context has a separate, unconditional removal guard.
  const runtime = path.join(cwd, w, ".runtime");
  try {
    if (
      fs.lstatSync(runtime, { throwIfNoEntry: false })?.isDirectory() &&
      fs.lstatSync(path.join(runtime, "unattended"), { throwIfNoEntry: false })
    ) {
      recordDirs.push(`${w}/.runtime/unattended`);
    }
  } catch {
    risks.push(`${w}/.runtime/unattended (cannot verify checkpoints)`);
  }
  // Report only fixed scopes, never private record names.
  if (recordDirs.length > 0) {
    const scope = recordDirs.join(" or ");
    try {
      const status = execFileSync(
        "git",
        [
          "-C",
          cwd,
          "status",
          "--porcelain",
          "--ignored",
          "--untracked-files=all",
          "--",
          ...recordDirs,
        ],
        { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] },
      );
      if (status) risks.push(scope);
    } catch {
      risks.push(`${scope} (Git status unavailable)`);
    }
  }
  const userDataDirs = [
    `${w}/${DIR_NAMES.SPEC}`,
    `${w}/${DIR_NAMES.TASKS}`,
    `${w}/${DIR_NAMES.WORKSPACE}`,
  ];
  try {
    const out = execFileSync(
      "git",
      ["-C", cwd, "status", "--porcelain", "--", ...userDataDirs],
      { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] },
    );
    const paths = out
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.replace(/^\S+\s+/, "").replace(/^.*\s->\s/, ""));
    return risks.concat(paths);
  } catch {
    return risks;
  }
}

async function promptContinue(): Promise<boolean> {
  const { proceed } = await inquirer.prompt<{ proceed: boolean }>([
    { type: "confirm", name: "proceed", message: "Continue?", default: false },
  ]);
  return proceed;
}

async function confirmUninstall(options: UninstallOptions): Promise<boolean> {
  if (!options.yes) {
    if (!process.stdin.isTTY) {
      console.error(
        chalk.red(
          "Refusing to prompt for confirmation in a non-interactive shell. Pass --yes/-y to confirm.",
        ),
      );
      readline.createInterface({ input: process.stdin }).close();
      process.exit(1);
    }
    if (!(await promptContinue())) {
      console.log(chalk.yellow("Uninstall cancelled. No files modified."));
      return false;
    }
  }
  return true;
}

export async function uninstall(options: UninstallOptions = {}): Promise<void> {
  if (isCwdHomedir() && !homedirBypassEnabled()) {
    console.error(chalk.red(homedirGuardMessage("uninstall")));
    process.exit(1);
  }

  const cwd = process.cwd();
  const frameworkDir = path.join(cwd, DIR_NAMES.WORKFLOW);
  const framework = fs.lstatSync(frameworkDir, { throwIfNoEntry: false });
  if (framework && !framework.isDirectory()) {
    throw new Error(
      `Cannot uninstall: ${DIR_NAMES.WORKFLOW} is not a directory.`,
    );
  }
  const identity = probeUninstall(cwd);
  if (identity.status === "unavailable") {
    console.error(
      chalk.red(
        "Cannot verify project identity (unavailable). Check heap probe and local markers.",
      ),
    );
    process.exit(1);
  }
  // Like init --private, allow an external copy alongside a team's .trellis.
  if (
    identity.status !== "private" ||
    framework ||
    !fs
      .lstatSync(path.join(cwd, ".trellis"), { throwIfNoEntry: false })
      ?.isDirectory()
  ) {
    assertHeapProjectRoot(cwd);
  }
  if (identity.status === "private" && !framework) {
    console.log(chalk.bold("\nheap uninstall plan — External Private\n"));
    console.log(
      "Detach only this copy and remove its local Git marker if present.",
    );
    console.log(
      "Keep external knowledge, history, state and all other copies. The working tree, host integrations and Heap CLI stay unchanged.",
    );
    if (!(await confirmUninstall(options))) return;
    detachForUninstall(cwd, identity);
    console.log(chalk.green("Detached this External Private copy."));
    return;
  }
  if (identity.status === "unmanaged" && !framework) {
    console.log(
      chalk.gray(
        "Unmanaged directory. Heap is not installed here. Nothing to uninstall.",
      ),
    );
    return;
  }
  if (
    !framework ||
    identity.status === "private" ||
    identity.status === "unmanaged"
  ) {
    throw new Error("Project identity changed. Check heap probe.");
  }
  assertNoContextData(frameworkDir);
  const projectPlatforms =
    identity.status === "shared" && hasProjectPlatformReceipt(cwd)
      ? prepareProjectPlatformRemoval(cwd)
      : undefined;
  const edits = (["agents", "copilot"] as const)
    .map((kind) => planGuidanceChange(cwd, kind))
    .filter((edit): edit is GuidanceChange => edit !== null);
  console.log(chalk.bold("\nheap uninstall plan\n"));
  console.log(
    chalk.red(
      `  - ${DIR_NAMES.WORKFLOW}/ (including specs, tasks, journals, and memory)`,
    ),
  );
  console.log(
    chalk.red(
      `  - ${DIR_NAMES.WORKFLOW}/todo/ inbox and completion history will be permanently deleted without backup.`,
    ),
  );
  console.log(
    chalk.red(
      `  - ${DIR_NAMES.WORKFLOW}/fork/ decisions and history will be permanently deleted without backup.`,
    ),
  );
  console.log(
    chalk.red(
      `  - ${DIR_NAMES.WORKFLOW}/blueprints/ plans (milestones and architecture) and ${DIR_NAMES.WORKFLOW}/.runtime/unattended batch checkpoints will be permanently deleted without backup.`,
    ),
  );
  for (const edit of edits)
    console.log(chalk.yellow(`  ~ ${edit.name} (remove heap-managed block)`));
  for (const name of projectPlatforms?.paths ?? []) {
    if (!name.startsWith(`${DIR_NAMES.WORKFLOW}/`)) {
      console.log(chalk.yellow(`  ~ ${name} (remove owned platform guidance)`));
    }
  }
  console.log();

  const uncommitted = collectUncommittedTrellisData(cwd);
  if (uncommitted.length > 0) {
    console.warn(
      chalk.red.bold(
        `\n⚠ ${uncommitted.length} uncommitted, ignored or unverified path(s) under ${DIR_NAMES.WORKFLOW}/ (spec, tasks, workspace, todo, fork, blueprints and unattended checkpoints) will be permanently deleted with no backup:`,
      ),
    );
    for (const file of uncommitted.slice(0, 20))
      console.warn(chalk.red(`    ${file}`));
    if (uncommitted.length > 20)
      console.warn(chalk.red(`    … and ${uncommitted.length - 20} more`));
    console.warn(
      chalk.yellow("Back up any data you want to keep outside the project.\n"),
    );
  }
  if (
    uncommitted.length > 0 &&
    options.yes &&
    (process.env.HEAP_ALLOW_DIRTY_UNINSTALL ??
      process.env.TRELLIS_ALLOW_DIRTY_UNINSTALL) !== "1"
  ) {
    console.error(
      chalk.red(
        `Refusing to uninstall with --yes while ${DIR_NAMES.WORKFLOW}/ has uncommitted, ignored or unverified user data (spec, tasks, workspace, todo, fork, blueprints and unattended checkpoints). Back it up, re-run without --yes to confirm interactively, or set HEAP_ALLOW_DIRTY_UNINSTALL=1 to override (legacy fallback: TRELLIS_ALLOW_DIRTY_UNINSTALL=1).`,
      ),
    );
    process.exit(1);
  }
  if (!(await confirmUninstall(options))) return;

  assertHeapProjectRoot(cwd);
  if (probeUninstall(cwd).status !== identity.status) {
    throw new Error(
      "Project identity changed during uninstall. Check heap probe.",
    );
  }
  if (
    identity.status === "shared" &&
    !projectPlatforms &&
    hasProjectPlatformReceipt(cwd)
  ) {
    throw new Error(
      "Project platform configuration changed during uninstall; no files were removed.",
    );
  }
  const current = fs.lstatSync(frameworkDir);
  if (
    !current.isDirectory() ||
    current.dev !== framework.dev ||
    current.ino !== framework.ino
  ) {
    throw new Error(
      `${DIR_NAMES.WORKFLOW} changed while uninstall was being prepared; no files were removed.`,
    );
  }
  assertNoContextData(frameworkDir);
  // Check every mixed file before publishing the first edit.
  const prepared = edits.map((edit) => {
    if (
      edit.name === COPILOT_INSTRUCTIONS_PATH &&
      !fs.lstatSync(path.dirname(edit.path)).isDirectory()
    )
      throw new Error("Unsafe Copilot instructions directory");
    const snapshot = captureFileAccessSnapshot(edit.path);
    if (!fs.readFileSync(edit.path).equals(edit.original)) {
      throw new Error(
        `${edit.name} changed while uninstall was being prepared; no files were removed.`,
      );
    }
    preflightFileAtomic(edit.path);
    return { edit, snapshot };
  });
  try {
    projectPlatforms?.apply();
    for (const { edit, snapshot } of prepared) {
      writeFileAtomic(edit.path, edit.content, {
        requireExisting: true,
        expectedIdentity: snapshot.identity,
        expectedAccessFingerprint: snapshot.fingerprint,
      });
    }
    assertNoContextData(frameworkDir);
    fs.rmSync(frameworkDir, { recursive: true, force: true });
  } catch (error) {
    try {
      projectPlatforms?.rollback();
    } catch (rollbackError) {
      throw new Error(
        `Uninstall failed and project platform rollback was incomplete: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`,
        { cause: error },
      );
    }
    throw error;
  }
  console.log(
    chalk.green(
      `Uninstalled heap: removed ${DIR_NAMES.WORKFLOW}/${edits.length ? ` and updated ${edits.map((edit) => edit.name).join(", ")}` : ""}.`,
    ),
  );
}
