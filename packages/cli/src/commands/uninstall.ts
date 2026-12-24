/** Remove the framework directory and its managed AGENTS.md block. */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import chalk from "chalk";
import inquirer from "inquirer";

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
  TRELLIS_BLOCK_END,
  TRELLIS_BLOCK_START,
} from "../utils/managed-paths.js";

export interface UninstallOptions {
  yes?: boolean;
  dryRun?: boolean;
}

interface AgentsChange {
  path: string;
  original: Buffer;
  content: Buffer;
}

/** Plan removal of complete managed blocks without changing surrounding bytes. */
function planAgentsChange(cwd: string): AgentsChange | null {
  const agentsPath = path.join(cwd, FILE_NAMES.AGENTS);
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(agentsPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error(
      `Cannot safely edit ${FILE_NAMES.AGENTS}: it is not a regular file.`,
    );
  }

  const original = fs.readFileSync(agentsPath);
  const startMarker = Buffer.from(TRELLIS_BLOCK_START);
  const endMarker = Buffer.from(TRELLIS_BLOCK_END);
  const kept: Buffer[] = [];
  let position = 0;
  let changed = false;
  while (true) {
    const start = original.indexOf(startMarker, position);
    const end = original.indexOf(endMarker, position);
    if (start < 0 && end < 0) break;
    const nested = original.indexOf(startMarker, start + startMarker.length);
    if (start < 0 || end < start || (nested >= 0 && nested < end)) {
      throw new Error(
        `Cannot remove an incomplete or nested heap block in ${FILE_NAMES.AGENTS}.`,
      );
    }
    kept.push(original.subarray(position, start));
    position = end + endMarker.length;
    changed = true;
  }
  if (!changed) return null;
  kept.push(original.subarray(position));
  return { path: agentsPath, original, content: Buffer.concat(kept) };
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

  const recordDirs = [`${w}/todo`, `${w}/fork`, `${w}/blueprints`].filter((dir) =>
    fs.lstatSync(path.join(cwd, dir), { throwIfNoEntry: false }),
  );
  const risks: string[] = [];
  // Only batch checkpoints are durable user data under .runtime.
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
        ["-C", cwd, "status", "--porcelain", "--ignored", "--untracked-files=all", "--", ...recordDirs],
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
    { type: "confirm", name: "proceed", message: "Continue?", default: true },
  ]);
  return proceed;
}

export async function uninstall(options: UninstallOptions = {}): Promise<void> {
  if (isCwdHomedir() && !homedirBypassEnabled()) {
    console.error(chalk.red(homedirGuardMessage("uninstall")));
    process.exit(1);
  }

  const cwd = process.cwd();
  assertHeapProjectRoot(cwd);
  const frameworkDir = path.join(cwd, DIR_NAMES.WORKFLOW);
  const framework = fs.lstatSync(frameworkDir, { throwIfNoEntry: false });
  if (!framework) {
    console.log(
      chalk.gray(
        `heap is not installed (no ${DIR_NAMES.WORKFLOW}/ directory found).`,
      ),
    );
    return;
  }

  if (!framework.isDirectory()) {
    throw new Error(
      `Cannot uninstall: ${DIR_NAMES.WORKFLOW} is not a directory.`,
    );
  }
  const agents = planAgentsChange(cwd);
  console.log(chalk.bold("\nheap uninstall plan\n"));
  console.log(
    chalk.red(
      `  - ${DIR_NAMES.WORKFLOW}/ (including specs, tasks, journals, and memory)`,
    ),
  );
  console.log(
    chalk.red(`  - ${DIR_NAMES.WORKFLOW}/todo/ inbox and completion history will be permanently deleted without backup.`),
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
  if (agents)
    console.log(
      chalk.yellow(`  ~ ${FILE_NAMES.AGENTS} (remove heap-managed block)`),
    );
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
  if (options.dryRun) {
    console.log(chalk.gray("Dry run — no files were modified."));
    return;
  }
  if (
    uncommitted.length > 0 &&
    options.yes &&
    process.env.TRELLIS_ALLOW_DIRTY_UNINSTALL !== "1"
  ) {
    console.error(
      chalk.red(
        `Refusing to uninstall with --yes while ${DIR_NAMES.WORKFLOW}/ has uncommitted, ignored or unverified user data (spec, tasks, workspace, todo, fork, blueprints and unattended checkpoints). Back it up, re-run without --yes to confirm interactively, or set TRELLIS_ALLOW_DIRTY_UNINSTALL=1 to override.`,
      ),
    );
    process.exit(1);
  }
  if (!options.yes) {
    if (!process.stdin.isTTY) {
      console.error(
        chalk.red(
          "Refusing to prompt for confirmation in a non-interactive shell. Pass --yes/-y to confirm or --dry-run to preview.",
        ),
      );
      readline.createInterface({ input: process.stdin }).close();
      process.exit(1);
    }
    if (!(await promptContinue())) {
      console.log(chalk.yellow("Uninstall cancelled. No files modified."));
      return;
    }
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
  if (agents) {
    const snapshot = captureFileAccessSnapshot(agents.path);
    if (!fs.readFileSync(agents.path).equals(agents.original)) {
      throw new Error(
        `${FILE_NAMES.AGENTS} changed while uninstall was being prepared; no files were removed.`,
      );
    }
    preflightFileAtomic(agents.path);
    writeFileAtomic(agents.path, agents.content, {
      requireExisting: true,
      expectedIdentity: snapshot.identity,
      expectedAccessFingerprint: snapshot.fingerprint,
    });
  }
  fs.rmSync(frameworkDir, { recursive: true, force: true });
  console.log(
    chalk.green(
      `Uninstalled heap: removed ${DIR_NAMES.WORKFLOW}/${agents ? ` and updated ${FILE_NAMES.AGENTS}` : ""}.`,
    ),
  );
}
