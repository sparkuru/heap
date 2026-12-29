/** Full, reversible project-level heap ablation and exact restoration. */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import chalk from "chalk";
import inquirer from "inquirer";

import {
  ALL_MANAGED_DIRS,
  getConfiguredPlatforms,
} from "../configurators/index.js";
import { DIR_NAMES } from "../constants/paths.js";
import { prepareProjectPlatformRemoval } from "../platforms/project.js";
import { isPrivateProject } from "../utils/private-init.js";
import { hasProjectPlatformReceipt } from "./project-platform-lifecycle.js";
import {
  ABLATION_STATE_ROOT_ENV,
  assertExternalStateRoot,
  canonicalProjectRoot,
  clearMixedAblationGuard,
  expectedFileFingerprint,
  fingerprintPath,
  fingerprintsEqual,
  getAblationStateRoot,
  getTransactionPaths,
  guardMixedAblation,
  loadAblationTransaction,
  rollbackAblationTransaction,
  restoreAblationTransaction,
  stageAblationTransaction,
  transitionAblationState,
  verifyAblatedState,
  withAblationProjectLock,
  type AblationEntry,
  type FileFingerprint,
  type LoadedAblationTransaction,
  type PathFingerprint,
} from "../utils/ablation-store.js";
import {
  captureFileAccessSnapshot,
  preflightFileAtomic,
  writeFileAtomic,
} from "../utils/atomic-write.js";
import {
  assertHeapProjectRoot,
  homedirBypassEnabled,
  homedirGuardMessage,
  isCwdHomedir,
} from "../utils/cwd-guard.js";
import {
  buildManagedRemovalPlan,
  assertSafeManagedPath,
  lstatIfPresent,
  type ManagedRemovalPlan,
} from "../utils/managed-removal.js";
import { pruneOrphanManifestKeys } from "../utils/manifest-prune.js";
import { loadHashes } from "../utils/template-hash.js";

export interface AblateOptions {
  yes?: boolean;
}

export interface RestoreOptions {
  yes?: boolean;
}

interface ProjectPlatformChange {
  path: string;
  absPath: string;
  pre: FileFingerprint;
  content: Buffer | null;
}

function projectPlatformPath(
  projectRoot: string,
  relativePath: string,
): string {
  const absolute = assertSafeManagedPath(projectRoot, relativePath);
  let current = projectRoot;
  for (const part of relativePath.split("/")) {
    current = path.join(current, part);
    const stat = lstatIfPresent(current);
    if (!stat || stat.isSymbolicLink()) {
      throw new Error(`Unsafe project platform path: ${relativePath}`);
    }
    if (current !== absolute && !stat.isDirectory()) {
      throw new Error(`Unsafe project platform path: ${relativePath}`);
    }
    if (current === absolute && (!stat.isFile() || stat.nlink !== 1)) {
      throw new Error(`Unsafe project platform file: ${relativePath}`);
    }
  }
  return absolute;
}

/** Bind the preview to the exact bytes that will be backed up. */
function planProjectPlatformAblation(
  projectRoot: string,
): ProjectPlatformChange[] {
  const removal = prepareProjectPlatformRemoval(projectRoot);
  const paths = removal.paths.filter((name) => !isTrellisPath(name));
  const changes = removal.changes.filter(
    (change) => !isTrellisPath(change.path),
  );
  const expectedPaths = new Set(paths);
  if (expectedPaths.size !== paths.length || changes.length !== paths.length) {
    throw new Error("Invalid project platform removal preview.");
  }
  const seen = new Set<string>();
  return changes.map((change) => {
    if (
      !expectedPaths.has(change.path) ||
      seen.has(change.path) ||
      !(change.original instanceof Uint8Array) ||
      (change.content !== null && !(change.content instanceof Uint8Array))
    ) {
      throw new Error("Invalid project platform removal preview.");
    }
    seen.add(change.path);
    const absPath = projectPlatformPath(projectRoot, change.path);
    const pre = fingerprintPath(absPath);
    const original = Buffer.from(change.original);
    if (
      pre.kind !== "file" ||
      !fingerprintsEqual(pre, expectedFileFingerprint(original, pre.mode))
    ) {
      throw new Error(
        `Project platform path changed before ablation: ${change.path}`,
      );
    }
    return {
      path: change.path,
      absPath,
      pre,
      content: change.content === null ? null : Buffer.from(change.content),
    };
  });
}

function isTrellisPath(relativePath: string): boolean {
  return (
    relativePath === DIR_NAMES.WORKFLOW ||
    relativePath.startsWith(`${DIR_NAMES.WORKFLOW}/`)
  );
}

function backupPath(relativePath: string): string {
  return `backup/${relativePath}`;
}

function promptContinue(message: string): Promise<boolean> {
  return inquirer
    .prompt<{
      proceed: boolean;
    }>([{ type: "confirm", name: "proceed", message, default: false }])
    .then(({ proceed }) => proceed);
}

function refuseNonInteractivePrompt(command: "ablate" | "restore"): never {
  console.error(
    chalk.red(
      `Refusing to prompt for ${command} confirmation in a non-interactive shell. ` +
        "Pass --yes/-y to confirm.",
    ),
  );
  readline.createInterface({ input: process.stdin }).close();
  process.exit(1);
}

function assertCommandCwd(command: "ablate" | "restore"): void {
  if (isCwdHomedir() && !homedirBypassEnabled()) {
    console.error(chalk.red(homedirGuardMessage(command)));
    process.exit(1);
  }
}

function renderAblatePlan(
  plan: ManagedRemovalPlan,
  projectPlatformChanges: readonly ProjectPlatformChange[],
  prunableDirectories: readonly string[],
  transactionDir: string,
): void {
  const deletions = plan.deletions.filter(
    (entry) => !entry.missing && !isTrellisPath(entry.posixPath),
  );
  const platformDeletions = projectPlatformChanges.filter(
    (change) => change.content === null,
  );
  console.log(chalk.bold("\nheap full ablation plan\n"));
  console.log(
    chalk.red.bold(
      `Will be removed (${deletions.length + platformDeletions.length + 1} managed entries):`,
    ),
  );
  for (const entry of deletions)
    console.log(`  ${chalk.red("-")} ${entry.posixPath}`);
  for (const entry of platformDeletions)
    console.log(`  ${chalk.red("-")} ${entry.path}`);
  console.log(`  ${chalk.red("-")} ${DIR_NAMES.WORKFLOW}/`);
  if (plan.modifications.length > 0) {
    console.log(
      chalk.yellow.bold(
        `\nWill be scrubbed (${plan.modifications.length} mixed files):`,
      ),
    );
    for (const entry of plan.modifications) {
      console.log(`  ${chalk.yellow("~")} ${entry.posixPath}`);
    }
  }
  for (const change of projectPlatformChanges) {
    if (change.content === null) continue;
    console.log(
      `  ${chalk.yellow("~")} ${change.path} (owned platform guidance)`,
    );
  }
  if (prunableDirectories.length > 0) {
    console.log(
      chalk.gray(
        `\n${prunableDirectories.length} empty managed directories will be pruned.`,
      ),
    );
  }
  console.log(chalk.gray(`\nRecovery transaction: ${transactionDir}`));
  console.log(
    chalk.yellow(
      "Recovery copies exact .heap task/spec/workspace bytes, which may contain user-authored sensitive text. " +
        "The private transaction is retained until verified restore.\n",
    ),
  );
}

function renderRestorePlan(transaction: LoadedAblationTransaction): void {
  console.log(chalk.bold("\nheap restore plan\n"));
  console.log(
    `Will restore ${transaction.state.entries.length} managed path(s) from ${transaction.paths.transactionDir}`,
  );
  console.log(
    chalk.gray(
      `Transaction created with heap ${transaction.state.trellisVersion} at ${transaction.state.createdAt}.\n`,
    ),
  );
}

function relativeFromRoot(projectRoot: string, absPath: string): string {
  return path.relative(projectRoot, absPath).split(path.sep).join("/");
}

function isManagedDirectoryTerritory(relativeDir: string): boolean {
  if (relativeDir === DIR_NAMES.WORKFLOW || isTrellisPath(relativeDir)) {
    return false;
  }
  return ALL_MANAGED_DIRS.filter(
    (managedDir) => managedDir !== DIR_NAMES.WORKFLOW,
  ).some(
    (root) =>
      relativeDir === root ||
      relativeDir.startsWith(`${root}/`) ||
      root.startsWith(`${relativeDir}/`),
  );
}

/** Predict directories that become empty after every planned deletion. */
function collectPrunableDirectories(
  projectRoot: string,
  plan: ManagedRemovalPlan,
): string[] {
  const deleted = new Set(
    plan.deletions
      .filter((entry) => !entry.missing && !isTrellisPath(entry.posixPath))
      .map((entry) => path.resolve(entry.absPath)),
  );
  const candidates = new Set<string>();
  for (const deletedPath of deleted) {
    let current = path.dirname(deletedPath);
    while (
      current !== projectRoot &&
      current.startsWith(`${projectRoot}${path.sep}`)
    ) {
      const relative = relativeFromRoot(projectRoot, current);
      if (!isManagedDirectoryTerritory(relative)) break;
      candidates.add(current);
      current = path.dirname(current);
    }
  }

  const memo = new Map<string, boolean>();
  const willBeEmpty = (directory: string): boolean => {
    const cached = memo.get(directory);
    if (cached !== undefined) return cached;
    const stat = lstatIfPresent(directory);
    if (!stat || !stat.isDirectory() || stat.isSymbolicLink()) {
      memo.set(directory, false);
      return false;
    }
    const empty = fs.readdirSync(directory).every((name) => {
      const child = path.join(directory, name);
      if (deleted.has(path.resolve(child))) return true;
      const childStat = lstatIfPresent(child);
      return Boolean(
        childStat?.isDirectory() &&
        !childStat.isSymbolicLink() &&
        candidates.has(child) &&
        willBeEmpty(child),
      );
    });
    memo.set(directory, empty);
    return empty;
  };

  return [...candidates]
    .filter((directory) => willBeEmpty(directory))
    .map((directory) => relativeFromRoot(projectRoot, directory))
    .sort((left, right) => right.split("/").length - left.split("/").length);
}

function addEntry(
  entries: AblationEntry[],
  seen: Set<string>,
  relativePath: string,
  pre: PathFingerprint,
  expectedAblated: PathFingerprint,
  noSymlinkParents = false,
): void {
  if (seen.has(relativePath)) return;
  seen.add(relativePath);
  entries.push({
    relativePath,
    pre,
    expectedAblated,
    ...(noSymlinkParents ? { noSymlinkParents: true as const } : {}),
    ...(pre.kind === "absent" ? {} : { backupPath: backupPath(relativePath) }),
  });
}

function buildAblationEntries(
  projectRoot: string,
  plan: ManagedRemovalPlan,
  prunableDirectories: readonly string[],
  projectPlatformChanges: readonly ProjectPlatformChange[],
): AblationEntry[] {
  const entries: AblationEntry[] = [];
  const seen = new Set<string>();

  for (const deletion of plan.deletions) {
    if (isTrellisPath(deletion.posixPath)) continue;
    const pre = fingerprintPath(deletion.absPath);
    if (pre.kind === "directory") {
      throw new Error(
        `Manifest entry is a directory rather than a managed leaf: ${deletion.posixPath}`,
      );
    }
    addEntry(entries, seen, deletion.posixPath, pre, { kind: "absent" });
  }

  for (const modification of plan.modifications) {
    const pre = fingerprintPath(modification.absPath);
    if (pre.kind !== "file") {
      throw new Error(
        `Mixed managed path is not a regular file: ${modification.posixPath}`,
      );
    }
    addEntry(
      entries,
      seen,
      modification.posixPath,
      pre,
      expectedFileFingerprint(modification.result.content, pre.mode),
    );
  }

  for (const change of projectPlatformChanges) {
    if (
      seen.has(change.path) ||
      prunableDirectories.some(
        (directory) =>
          change.path === directory || change.path.startsWith(`${directory}/`),
      )
    ) {
      throw new Error(
        `Overlapping project platform ablation path: ${change.path}`,
      );
    }
    const expected =
      change.content === null
        ? { kind: "absent" as const }
        : expectedFileFingerprint(change.content, change.pre.mode);
    addEntry(entries, seen, change.path, change.pre, expected, true);
  }

  for (const relativeDir of prunableDirectories) {
    addEntry(
      entries,
      seen,
      relativeDir,
      fingerprintPath(path.join(projectRoot, ...relativeDir.split("/"))),
      { kind: "absent" },
    );
  }

  const trellisPath = path.join(projectRoot, DIR_NAMES.WORKFLOW);
  addEntry(entries, seen, DIR_NAMES.WORKFLOW, fingerprintPath(trellisPath), {
    kind: "absent",
  });
  return entries;
}

function applyAblationPlan(
  projectRoot: string,
  plan: ManagedRemovalPlan,
  prunableDirectories: readonly string[],
  transaction: LoadedAblationTransaction,
  accessFingerprints: Map<string, string>,
  projectPlatformChanges: readonly ProjectPlatformChange[],
  assertReceiptUnchanged: () => void,
): void {
  const preByPath = new Map(
    transaction.state.entries.map((entry) => [entry.relativePath, entry.pre]),
  );
  for (const change of projectPlatformChanges) {
    const absolute = projectPlatformPath(projectRoot, change.path);
    const pre = preByPath.get(change.path);
    if (!pre || !fingerprintsEqual(pre, fingerprintPath(absolute))) {
      throw new Error(`Project path changed before ablation: ${change.path}`);
    }
    if (change.content === null) {
      const before = fs.lstatSync(absolute, { bigint: true });
      const fingerprint = fingerprintPath(absolute);
      const after = fs.lstatSync(absolute, { bigint: true });
      if (
        !before.isFile() ||
        before.nlink !== 1n ||
        before.dev !== after.dev ||
        before.ino !== after.ino ||
        before.size !== after.size ||
        before.mode !== after.mode ||
        before.mtimeNs !== after.mtimeNs ||
        before.ctimeNs !== after.ctimeNs ||
        !fingerprintsEqual(pre, fingerprint)
      ) {
        throw new Error(`Project path changed before ablation: ${change.path}`);
      }
      fs.unlinkSync(absolute);
    } else {
      const access = captureFileAccessSnapshot(absolute);
      if (!fingerprintsEqual(pre, fingerprintPath(absolute))) {
        throw new Error(`Project path changed before ablation: ${change.path}`);
      }
      accessFingerprints.set(change.path, access.fingerprint);
      writeFileAtomic(absolute, change.content, {
        requireExisting: true,
        expectedIdentity: access.identity,
        expectedAccessFingerprint: access.fingerprint,
      });
    }
  }
  for (const modification of plan.modifications) {
    const pre = preByPath.get(modification.posixPath);
    if (
      !pre ||
      !fingerprintsEqual(pre, fingerprintPath(modification.absPath))
    ) {
      throw new Error(
        `Project path changed before ablation: ${modification.posixPath}`,
      );
    }
    const access = captureFileAccessSnapshot(modification.absPath);
    if (!fingerprintsEqual(pre, fingerprintPath(modification.absPath))) {
      throw new Error(
        `Project path changed before ablation: ${modification.posixPath}`,
      );
    }
    writeFileAtomic(modification.absPath, modification.result.content, {
      requireExisting: true,
      expectedIdentity: access.identity,
      expectedAccessFingerprint: access.fingerprint,
    });
    accessFingerprints.set(modification.posixPath, access.fingerprint);
  }

  for (const deletion of plan.deletions) {
    if (deletion.missing || isTrellisPath(deletion.posixPath)) continue;
    const stat = fs.lstatSync(deletion.absPath);
    if (stat.isDirectory() && !stat.isSymbolicLink()) {
      throw new Error(
        `Refusing to unlink managed directory: ${deletion.posixPath}`,
      );
    }
    fs.unlinkSync(deletion.absPath);
  }

  assertReceiptUnchanged();
  const trellisPath = path.join(projectRoot, DIR_NAMES.WORKFLOW);
  const trellisStat = lstatIfPresent(trellisPath);
  if (trellisStat?.isSymbolicLink()) {
    fs.unlinkSync(trellisPath);
  } else if (trellisStat) {
    fs.rmSync(trellisPath, { recursive: true, force: false });
  }

  for (const relativeDir of prunableDirectories) {
    const directory = path.join(projectRoot, ...relativeDir.split("/"));
    if (fs.existsSync(directory) && fs.readdirSync(directory).length === 0) {
      fs.rmdirSync(directory);
    }
  }
}

function rollbackFailedAblation(
  transaction: LoadedAblationTransaction,
  originalError: unknown,
  accessFingerprints: ReadonlyMap<string, string>,
  projectPlatformChanges: readonly ProjectPlatformChange[],
  lockHeld = false,
): never {
  try {
    const protectedPaths = new Set(
      projectPlatformChanges.map((change) => change.path),
    );
    if (
      projectPlatformChanges.length > 0 ||
      hasProjectPlatformReceipt(transaction.state.projectRoot)
    ) {
      protectedPaths.add(DIR_NAMES.WORKFLOW);
    }
    rollbackAblationTransaction(transaction, {
      lockHeld,
      accessFingerprints,
      protectedPaths,
    });
  } catch (rollbackError) {
    if (
      transaction.state.status !== "preparing" &&
      transaction.state.status !== "restoring"
    ) {
      transitionAblationState(transaction, "conflict");
    }
    throw new Error(
      `Ablation failed and automatic rollback was incomplete. Recovery state remains at ${transaction.paths.transactionDir}. ` +
        `Original error: ${originalError instanceof Error ? originalError.message : String(originalError)}. ` +
        `Rollback error: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`,
    );
  }
  throw originalError;
}

export async function ablate(options: AblateOptions = {}): Promise<void> {
  assertCommandCwd("ablate");
  const projectRoot = canonicalProjectRoot(process.cwd());
  assertHeapProjectRoot(projectRoot);
  const stateRoot = getAblationStateRoot();
  assertExternalStateRoot(projectRoot, stateRoot);
  const transactionPaths = getTransactionPaths(projectRoot, stateRoot);
  if (fs.existsSync(transactionPaths.transactionDir)) {
    throw new Error(
      "This project is already ablated or has an interrupted ablation. Run `heap restore` first.",
    );
  }

  const trellisPath = path.join(projectRoot, DIR_NAMES.WORKFLOW);
  if (!lstatIfPresent(trellisPath)) {
    console.log(chalk.gray("heap is not installed in this project."));
    return;
  }
  const hashes = loadHashes(projectRoot);
  if (Object.keys(hashes).length === 0) {
    throw new Error(
      "heap manifest is missing or not v2. Run the current `heap update` before ablation.",
    );
  }

  const configuredPlatforms = getConfiguredPlatforms(projectRoot);
  const receiptPath = path.join(
    projectRoot,
    DIR_NAMES.WORKFLOW,
    "project-platforms.json",
  );
  const receiptBefore = fingerprintPath(receiptPath);
  const hasReceipt = hasProjectPlatformReceipt(projectRoot);
  const legacyPrivate = hasReceipt && isPrivateProject(projectRoot);
  const projectPlatformChanges =
    hasReceipt && !legacyPrivate
      ? planProjectPlatformAblation(projectRoot)
      : [];
  const assertReceiptUnchanged = (): void => {
    if (
      !legacyPrivate &&
      !fingerprintsEqual(receiptBefore, fingerprintPath(receiptPath))
    ) {
      throw new Error(
        "Project platform configuration changed during ablation.",
      );
    }
    if (hasReceipt && !legacyPrivate && isPrivateProject(projectRoot)) {
      throw new Error("Project identity changed during ablation.");
    }
  };
  assertReceiptUnchanged();
  const { hashes: prunedManifest, pruned } = pruneOrphanManifestKeys(
    projectRoot,
    [...configuredPlatforms],
    hashes,
    { persist: false },
  );
  if (pruned.length > 0) {
    console.log(
      chalk.gray(`Pruned ${pruned.length} orphan manifest entries in memory.`),
    );
  }
  let plan: ManagedRemovalPlan;
  try {
    plan = buildManagedRemovalPlan(projectRoot, prunedManifest, {
      strictPaths: true,
    });
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)} ` +
        "Restore the managed file to its heap-generated form or remove its stale manifest entry, then retry.",
      { cause: error },
    );
  }
  const prunableDirectories = collectPrunableDirectories(projectRoot, plan);
  renderAblatePlan(
    plan,
    projectPlatformChanges,
    prunableDirectories,
    transactionPaths.transactionDir,
  );
  if (!options.yes) {
    if (!process.stdin.isTTY) refuseNonInteractivePrompt("ablate");
    if (
      !(await promptContinue("Temporarily remove all project heap surfaces?"))
    ) {
      console.log(chalk.yellow("Ablation cancelled. No files modified."));
      return;
    }
  }

  for (const change of projectPlatformChanges) {
    if (change.content !== null) preflightFileAtomic(change.absPath);
  }
  const entries = buildAblationEntries(
    projectRoot,
    plan,
    prunableDirectories,
    projectPlatformChanges,
  );
  const hasMixedChanges =
    plan.modifications.length > 0 ||
    projectPlatformChanges.some((change) => change.content !== null);
  withAblationProjectLock(transactionPaths, () => {
    assertReceiptUnchanged();
    if (lstatIfPresent(transactionPaths.transactionDir)) {
      throw new Error(
        "This project is already ablated or has an interrupted ablation. Run `heap restore` first.",
      );
    }
    const transaction = stageAblationTransaction(
      {
        projectRoot,
        configuredPlatforms: [...configuredPlatforms],
        manifest: prunedManifest,
        entries,
      },
      { lockHeld: true },
    );
    const accessFingerprints = new Map<string, string>();
    try {
      if (hasMixedChanges) guardMixedAblation(transaction);
      applyAblationPlan(
        projectRoot,
        plan,
        prunableDirectories,
        transaction,
        accessFingerprints,
        projectPlatformChanges,
        assertReceiptUnchanged,
      );
      verifyAblatedState(transaction);
      transitionAblationState(transaction, "applied");
    } catch (error) {
      rollbackFailedAblation(
        transaction,
        error,
        accessFingerprints,
        projectPlatformChanges,
        true,
      );
    }
    if (hasMixedChanges) {
      try {
        clearMixedAblationGuard(transaction);
      } catch (error) {
        throw new Error(
          `Ablation succeeded, but its mixed-file recovery guard could not be removed. Automatic restore is blocked; inspect the transaction at ${transaction.paths.transactionDir}.`,
          { cause: error },
        );
      }
    }
  });

  console.log(chalk.green("heap is fully ablated for this project."));
  console.log(
    chalk.yellow("Start a fresh agent session before comparing behavior."),
  );
  console.log(
    chalk.gray(
      "Git may show heap-managed deletions. The global CLI, channel logs, and host transcripts were not removed.",
    ),
  );
}

export async function restore(options: RestoreOptions = {}): Promise<void> {
  assertCommandCwd("restore");
  const projectRoot = canonicalProjectRoot(process.cwd());
  assertHeapProjectRoot(projectRoot);
  const transaction = loadAblationTransaction(projectRoot);
  if (!transaction) {
    console.log(
      chalk.gray("No heap ablation transaction exists for this project."),
    );
    return;
  }
  renderRestorePlan(transaction);
  if (!options.yes) {
    if (!process.stdin.isTTY) refuseNonInteractivePrompt("restore");
    if (!(await promptContinue("Restore the exact pre-ablation heap state?"))) {
      console.log(chalk.yellow("Restore cancelled. No files modified."));
      return;
    }
  }

  restoreAblationTransaction(transaction, {
    deleteAfterRestore: true,
  });
  console.log(chalk.green("heap project state restored exactly."));
  console.log(chalk.yellow("Start a fresh agent session to resume with heap."));
}

export { ABLATION_STATE_ROOT_ENV };
