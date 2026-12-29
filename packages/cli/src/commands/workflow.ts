/**
 * `heap workflow` — list, switch the project default, or save a reusable definition.
 *
 * Behavior contracts:
 *
 * - Hash boundary: after writing native content, refresh the
 *   `.heap/workflow.md` entry in `.template-hashes.json`. After writing
 *   any non-native content, remove that entry. This prevents `heap update`
 *   from silently restoring native bytes over a user-selected variant
 *   (see design.md "Durable-state contract").
 *
 * - Modified-file protection: if the on-disk workflow has been edited (hash
 *   mismatch and it isn't already byte-identical to the chosen template),
 *   interactive runs prompt; non-interactive runs fail unless `--force` or
 *   `--create-new` was passed.
 *
 * - `--create-new`: never touches `.heap/workflow.md`; writes
 *   `.heap/workflow.md.new` and leaves the hash file alone.
 *
 * - Personal extension entries are re-verified immediately before writes so
 *   changes between preview and publication are refused. Private projects
 *   target their external knowledge root and never the business checkout.
 */

import fs from "node:fs";
import path from "node:path";
import chalk from "chalk";
import inquirer from "inquirer";

import { probePackLocation } from "../cli/runtime.js";
import { assertHeapProjectRoot } from "../utils/cwd-guard.js";
import { DIR_NAMES, PATHS } from "../constants/paths.js";
import { collectMissingAgents } from "../utils/agent-refs.js";
import { replacePythonCommandLiterals } from "../configurators/shared.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import {
  assertSafeTemplateFile,
  createSafeTemplateDirectory,
} from "../utils/remote-template-installer.js";
import {
  computeHash,
  loadHashes,
  preflightHashes,
  removeHash,
  updateHashes,
} from "../utils/template-hash.js";
import {
  assertWorkflowListingMatches,
  assertWorkflowTemplateFresh,
  isExtensionWorkflowReference,
  listExtensionWorkflowTemplates,
  listWorkflowTemplates,
  resolveWorkflowTemplate,
  NATIVE_WORKFLOW_ID,
  WorkflowResolveError,
  type ResolvedWorkflowTemplate,
  type WorkflowTemplateListing,
} from "../utils/workflow-resolver.js";

export interface WorkflowCommandOptions {
  template?: string;
  marketplace?: string;
  list?: boolean;
  offline?: boolean;
  saveAs?: string;
  force?: boolean;
  createNew?: boolean;
}

interface WorkflowTarget {
  cwd: string;
  root: string;
  external: boolean;
}

function resolveWorkflowTarget(cwd: string): WorkflowTarget {
  if (fs.existsSync(path.join(cwd, DIR_NAMES.WORKFLOW))) {
    assertHeapProjectRoot(cwd);
    return { cwd, root: cwd, external: false };
  }
  try {
    const location = probePackLocation(cwd);
    if (location.status === "private") {
      return { cwd, root: location.knowledgeRoot, external: true };
    }
  } catch {
    // Fall through to the standard project-missing diagnostic.
  }
  assertHeapProjectRoot(cwd);
  throw new WorkflowCommandError(
    "No .heap/ directory found. Run `heap init` first.",
  );
}

function assertWorkflowTargetCurrent(target: WorkflowTarget): void {
  if (!target.external) return;
  let current: ReturnType<typeof probePackLocation>;
  try {
    current = probePackLocation(target.cwd);
  } catch (error) {
    throw new WorkflowCommandError(
      `Cannot re-verify Private project identity: ${
        error instanceof Error ? error.message : String(error)
      }. Aborting without writing.`,
    );
  }
  if (current.status !== "private" || current.knowledgeRoot !== target.root) {
    throw new WorkflowCommandError(
      "Private project identity or knowledge root changed. Aborting without writing.",
    );
  }
}

function workflowFilePath(target: WorkflowTarget): string {
  return target.external
    ? path.join(target.root, "workflow.md")
    : path.join(target.root, PATHS.WORKFLOW_GUIDE_FILE);
}

function workflowDisplayPath(target: WorkflowTarget): string {
  return target.external ? "workflow.md" : PATHS.WORKFLOW_GUIDE_FILE;
}

function workflowsDirectory(target: WorkflowTarget): string {
  return target.external
    ? path.join(target.root, "workflows")
    : path.join(target.root, DIR_NAMES.WORKFLOW, "workflows");
}

function workflowsTrustedRoot(target: WorkflowTarget): string {
  return target.external
    ? target.root
    : path.join(target.root, DIR_NAMES.WORKFLOW);
}

function lstatOrNull(filePath: string): fs.Stats | null {
  try {
    return fs.lstatSync(filePath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw error;
  }
}

interface ContainedWorkflowFile {
  lexicalPath: string;
  actualPath: string;
}

function containedWorkflowFile(
  target: WorkflowTarget,
  filePath: string,
  label: string,
): ContainedWorkflowFile {
  const trustedRoot = workflowsTrustedRoot(target);
  let resolvedRoot: string;
  let rootStat: fs.Stats;
  try {
    resolvedRoot = fs.realpathSync(trustedRoot);
    rootStat = fs.lstatSync(resolvedRoot);
  } catch (error) {
    throw new WorkflowCommandError(
      `Cannot resolve ${label} root: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  if (!rootStat.isDirectory()) {
    throw new WorkflowCommandError(
      `${label} root is not a directory: ${trustedRoot}`,
    );
  }
  const lexicalRoot = path.resolve(trustedRoot);
  const lexicalPath = path.resolve(filePath);
  const relative = path.relative(lexicalRoot, lexicalPath);
  if (
    !relative ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative) ||
    relative
      .split(path.sep)
      .some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new WorkflowCommandError(
      `${label} path escapes the workflow root: ${filePath}`,
    );
  }
  const segments = relative.split(path.sep);
  let current = resolvedRoot;
  for (const segment of segments.slice(0, -1)) {
    current = path.join(current, segment);
    const stat = lstatOrNull(current);
    if (!stat) {
      throw new WorkflowCommandError(
        `Missing parent directory for ${label}: ${current}`,
      );
    }
    if (stat.isSymbolicLink()) {
      throw new WorkflowCommandError(
        `Refusing symlink directory for ${label}: ${current}`,
      );
    }
    if (!stat.isDirectory()) {
      throw new WorkflowCommandError(
        `Parent path for ${label} is not a directory: ${current}`,
      );
    }
  }
  return {
    lexicalPath,
    actualPath: path.join(resolvedRoot, relative),
  };
}

function isSymlinkOpenError(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ELOOP";
}

function assertWorkflowEntrySafe(
  target: WorkflowTarget,
  filePath: string,
  label = "workflow file",
): { lexicalPath: string; actualPath: string; stat: fs.Stats | null } {
  const { lexicalPath, actualPath } = containedWorkflowFile(
    target,
    filePath,
    label,
  );
  const stat = lstatOrNull(actualPath);
  if (!stat) return { lexicalPath, actualPath, stat: null };
  if (stat.isSymbolicLink()) {
    throw new WorkflowCommandError(`Refusing symlink ${label}: ${lexicalPath}`);
  }
  if (!stat.isFile()) {
    throw new WorkflowCommandError(
      `Refusing non-regular ${label}: ${lexicalPath}`,
    );
  }
  if (stat.nlink !== 1) {
    throw new WorkflowCommandError(
      `Refusing hard-linked ${label}: ${lexicalPath}`,
    );
  }
  return { lexicalPath, actualPath, stat };
}

/** Read an existing active workflow only through a checked regular-file descriptor. */
function readExistingWorkflow(
  target: WorkflowTarget,
  filePath: string,
  label = "workflow file",
): string | null {
  const { lexicalPath, actualPath, stat } = assertWorkflowEntrySafe(
    target,
    filePath,
    label,
  );
  if (!stat) return null;
  let fd: number | undefined;
  try {
    fd = fs.openSync(
      actualPath,
      fs.constants.O_RDONLY |
        (fs.constants.O_NOFOLLOW ?? 0) |
        (fs.constants.O_NONBLOCK ?? 0),
    );
    const opened = fs.fstatSync(fd);
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      opened.dev !== stat.dev ||
      opened.ino !== stat.ino
    ) {
      throw new WorkflowCommandError(
        `${label} changed while reading: ${lexicalPath}`,
      );
    }
    return fs.readFileSync(fd, "utf-8");
  } catch (error) {
    if (error instanceof WorkflowCommandError) throw error;
    if (isSymlinkOpenError(error)) {
      throw new WorkflowCommandError(
        `Refusing symlink ${label}: ${lexicalPath}`,
      );
    }
    throw error;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // Best-effort cleanup must not mask the read result.
      }
    }
  }
}

function writeWorkflowContent(
  target: WorkflowTarget,
  filePath: string,
  content: string,
  options: {
    label?: string;
    requireMissing?: boolean;
    requireExisting?: boolean;
  } = {},
): void {
  const { lexicalPath, actualPath } = containedWorkflowFile(
    target,
    filePath,
    options.label ?? "workflow file",
  );
  try {
    writeFileAtomic(actualPath, content, {
      ...(options.requireMissing ? { requireMissing: true } : {}),
      ...(options.requireExisting ? { requireExisting: true } : {}),
    });
  } catch (error) {
    throw new WorkflowCommandError(
      error instanceof Error
        ? `${error.message} (${lexicalPath})`
        : String(error),
    );
  }
}

function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY);
}

function printListing(templates: WorkflowTemplateListing[]): void {
  console.log(chalk.cyan("\nAvailable workflow templates:\n"));
  for (const t of templates) {
    const tag =
      t.source === "bundled"
        ? chalk.gray(" (bundled)")
        : t.source === "extension"
          ? chalk.gray(
              t.registryReference
                ? ` (offline registry ${t.registryReference})`
                : ` (personal extension ${
                    t.extensionId ?? t.id
                  }@${t.extensionVersion ?? "?"})`,
            )
          : chalk.gray(" (marketplace)");
    console.log(`  ${chalk.green(t.id)}${tag} — ${t.name}`);
    if (t.description) {
      console.log(chalk.gray(`    ${t.description}`));
    }
  }
  console.log("");
}

/**
 * Decide whether the existing workflow.md is byte-identical to the resolved
 * template (treat as "safe to overwrite"), pristine (matches tracked hash —
 * also safe), or user-modified (needs confirmation / --force).
 */
function classifyExistingWorkflow(
  target: WorkflowTarget,
  newContent: string,
):
  | { kind: "missing" }
  | { kind: "identical" }
  | { kind: "pristine" }
  | { kind: "modified" } {
  const filePath = workflowFilePath(target);
  const current = readExistingWorkflow(target, filePath);
  if (current === null) {
    return { kind: "missing" };
  }
  if (current === newContent) {
    return { kind: "identical" };
  }
  const hashes = target.external ? {} : loadHashes(target.root);
  const storedHash = hashes[PATHS.WORKFLOW_GUIDE_FILE];
  if (storedHash && storedHash === computeHash(current)) {
    return { kind: "pristine" };
  }
  return { kind: "modified" };
}

function templateChoiceLabel(template: WorkflowTemplateListing): string {
  if (template.source === "extension") {
    if (template.registryReference) {
      return `${template.id} — ${template.name}`;
    }
    return template.description
      ? `${template.id} — ${template.description}`
      : template.id;
  }
  return `${template.id} — ${template.name}${
    template.source === "bundled" ? " (bundled)" : " (marketplace)"
  }`;
}

async function chooseTemplateInteractively(
  templates: WorkflowTemplateListing[],
): Promise<string | null> {
  if (templates.length === 0) return null;
  const choices: (
    | { name: string; value: string }
    | { type: "separator"; line: string }
  )[] = [];
  const bundled = templates.filter((t) => t.source === "bundled");
  const extensions = templates.filter(
    (t) => t.source === "extension" && !t.registryReference,
  );
  const registryTemplates = templates.filter(
    (t) => t.source === "extension" && t.registryReference,
  );
  const marketplace = templates.filter((t) => t.source === "marketplace");
  for (const template of bundled) {
    choices.push({ name: templateChoiceLabel(template), value: template.id });
  }
  let currentExtension: string | undefined;
  for (const template of extensions) {
    const group = `${template.extensionId ?? "extension"}@${
      template.extensionVersion ?? "?"
    }`;
    if (group !== currentExtension) {
      choices.push({
        type: "separator",
        line: `Personal extension: ${group}`,
      });
      currentExtension = group;
    }
    choices.push({ name: templateChoiceLabel(template), value: template.id });
  }
  let currentRegistry: string | undefined;
  for (const template of registryTemplates) {
    const group = template.registryReference ?? "offline registry";
    if (group !== currentRegistry) {
      choices.push({
        type: "separator",
        line: `Offline registry: ${group}`,
      });
      currentRegistry = group;
    }
    choices.push({ name: templateChoiceLabel(template), value: template.id });
  }
  if (marketplace.length) {
    if (extensions.length || registryTemplates.length || bundled.length) {
      choices.push({ type: "separator", line: "Marketplace registry" });
    }
    for (const template of marketplace) {
      choices.push({
        name: templateChoiceLabel(template),
        value: template.id,
      });
    }
  }
  const { id } = await inquirer.prompt<{ id: string }>([
    {
      type: "list",
      name: "id",
      message: "Select a workflow template:",
      choices,
    },
  ]);
  return id;
}

async function confirmOverwriteInteractively(): Promise<
  "overwrite" | "skip" | "create-new"
> {
  const { action } = await inquirer.prompt<{ action: string }>([
    {
      type: "list",
      name: "action",
      message:
        "Your .heap/workflow.md has local edits. What do you want to do?",
      choices: [
        { name: "Overwrite (replace local edits)", value: "overwrite" },
        {
          name: "Write to .heap/workflow.md.new and keep current",
          value: "create-new",
        },
        { name: "Skip (no changes)", value: "skip" },
      ],
    },
  ]);
  return action as "overwrite" | "skip" | "create-new";
}

function applyHashContract(
  target: WorkflowTarget,
  template: Pick<ResolvedWorkflowTemplate, "id" | "source">,
  content?: string,
): void {
  if (target.external) return;
  const relPath = PATHS.WORKFLOW_GUIDE_FILE;
  if (template.source === "bundled" && template.id === NATIVE_WORKFLOW_ID) {
    const filePath = workflowFilePath(target);
    const current = content ?? readExistingWorkflow(target, filePath);
    if (current === null) {
      throw new WorkflowCommandError(
        `Missing workflow file for receipt update: ${filePath}`,
      );
    }
    const files = new Map<string, string>();
    files.set(relPath, current);
    updateHashes(target.root, files);
  } else {
    // Non-native workflow is user-managed local content. Drop the hash entry
    // so `heap update` treats it as modified and does not silently restore
    // native bytes.
    removeHash(target.root, relPath);
  }
}

function assertReadyToWrite(
  target: WorkflowTarget,
  template: ResolvedWorkflowTemplate,
): void {
  assertWorkflowTemplateFresh(template);
  assertWorkflowTargetCurrent(target);
}

async function writeWorkflow(
  target: WorkflowTarget,
  template: ResolvedWorkflowTemplate,
  options: WorkflowCommandOptions,
): Promise<void> {
  const filePath = workflowFilePath(target);
  const finalContent = replacePythonCommandLiterals(template.content);
  const displayPath = workflowDisplayPath(target);

  // `--create-new` always writes the `.new` sibling, regardless of disk state.
  if (options.createNew) {
    assertReadyToWrite(target, template);
    assertWorkflowEntrySafe(target, filePath);
    const newPath = `${filePath}.new`;
    writeWorkflowContent(target, newPath, finalContent, {
      label: `${displayPath}.new`,
    });
    console.log(
      chalk.cyan(
        `  + Wrote ${path.relative(target.root, newPath)} (${displayPath} unchanged)`,
      ),
    );
    return;
  }

  const classification = classifyExistingWorkflow(target, finalContent);

  if (classification.kind === "identical") {
    assertReadyToWrite(target, template);
    console.log(
      chalk.gray(
        `  ○ ${displayPath} already matches "${template.id}"${
          target.external ? "" : " — refreshing hash entry"
        }`,
      ),
    );
    applyHashContract(target, template, finalContent);
    return;
  }

  if (classification.kind === "modified" && !options.force) {
    const explicitTemplate = Boolean(options.template);
    if (explicitTemplate || !isInteractive()) {
      throw new WorkflowCommandError(
        `${displayPath} has local edits. Re-run with --force to overwrite or --create-new to write ${displayPath}.new.`,
      );
    }
    const action = await confirmOverwriteInteractively();
    if (action === "skip") {
      console.log(chalk.gray("  ○ Skipped"));
      return;
    }
    if (action === "create-new") {
      assertReadyToWrite(target, template);
      assertWorkflowEntrySafe(target, filePath);
      const newPath = `${filePath}.new`;
      writeWorkflowContent(target, newPath, finalContent, {
        label: `${displayPath}.new`,
      });
      console.log(
        chalk.cyan(
          `  + Wrote ${path.relative(target.root, newPath)} (${displayPath} unchanged)`,
        ),
      );
      return;
    }
    // fall through to overwrite
  }

  assertReadyToWrite(target, template);
  if (!target.external) preflightHashes(target.root);
  assertReadyToWrite(target, template);
  const existed = classification.kind !== "missing";
  writeWorkflowContent(target, filePath, finalContent, {
    label: "workflow file",
    requireMissing: !existed,
    requireExisting: existed,
  });
  console.log(chalk.green(`  ✓ Replaced ${displayPath} with "${template.id}"`));
  applyHashContract(target, template, finalContent);
}

/**
 * Distinct error class so `cli/index.ts` can format these as user errors
 * without dumping stack traces.
 */
export class WorkflowCommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkflowCommandError";
  }
}

export async function runWorkflowCommand(
  options: WorkflowCommandOptions,
): Promise<void> {
  const cwd = process.cwd();
  const target = resolveWorkflowTarget(cwd);

  if (options.saveAs !== undefined) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(options.saveAs)) {
      throw new WorkflowCommandError(
        "--save-as requires a name using letters, digits, underscores, or hyphens (1–64 characters).",
      );
    }
    if (options.list || options.createNew) {
      throw new WorkflowCommandError(
        "--save-as cannot be combined with --list or --create-new.",
      );
    }
  }

  if (options.offline && !options.list) {
    throw new WorkflowCommandError("--offline requires --list.");
  }
  if (options.offline && options.marketplace?.startsWith("ext:")) {
    throw new WorkflowCommandError(
      "--offline selects bundled workflows and cannot be combined with an ext: registry source.",
    );
  }

  if (
    options.template !== undefined &&
    isExtensionWorkflowReference(options.template.trim()) &&
    options.marketplace !== undefined
  ) {
    throw new WorkflowCommandError(
      `Workflow extension reference "${options.template.trim()}" cannot be combined with --marketplace. Omit --marketplace to use the personal extension entry.`,
    );
  }

  // List mode — print and exit.
  if (options.list) {
    if (options.offline) {
      const { templates } = await listWorkflowTemplates();
      printListing(templates);
      return;
    }
    const { templates, errorMessage } = await listWorkflowTemplates({
      source: options.marketplace,
    });
    printListing(templates);
    if (errorMessage) {
      console.log(chalk.yellow(`⚠ ${errorMessage}`));
    }
    return;
  }

  // Resolve template id (non-interactive flag or interactive picker).
  let templateId = options.template;
  let interactiveTemplates: WorkflowTemplateListing[] | undefined;
  if (!templateId) {
    if (!isInteractive()) {
      if (options.marketplace?.startsWith("ext:")) {
        throw new WorkflowCommandError(
          "An offline extension registry requires --template <alias> when stdin is not a TTY.",
        );
      }
      throw new WorkflowCommandError(
        "No --template specified and stdin is not a TTY. Pass --template <id> or run interactively.",
      );
    }
    const { templates, errorMessage } = await listWorkflowTemplates({
      source: options.marketplace,
    });
    if (errorMessage) {
      console.log(chalk.yellow(`⚠ ${errorMessage}`));
    }
    let available = templates;
    if (!options.marketplace) {
      const personal = listExtensionWorkflowTemplates();
      for (const warning of personal.warnings) {
        console.log(chalk.yellow(`⚠ ${warning}`));
      }
      available = [...templates, ...personal.templates];
    }
    interactiveTemplates = available;
    const picked = await chooseTemplateInteractively(available);
    if (!picked) {
      throw new WorkflowCommandError("No workflow template available.");
    }
    templateId = picked;
  }

  // Resolve content.
  let template: ResolvedWorkflowTemplate;
  try {
    template = await resolveWorkflowTemplate(templateId, {
      source: options.marketplace,
    });
  } catch (err) {
    if (err instanceof WorkflowResolveError) {
      throw new WorkflowCommandError(err.message);
    }
    throw err;
  }

  try {
    assertWorkflowListingMatches(
      interactiveTemplates?.find((template) => template.id === templateId),
      template,
    );
  } catch (err) {
    if (err instanceof WorkflowResolveError) {
      throw new WorkflowCommandError(err.message);
    }
    throw err;
  }

  if (options.saveAs !== undefined) {
    await saveWorkflowDefinition(
      target,
      options.saveAs,
      template,
      Boolean(options.force),
    );
  } else {
    await writeWorkflow(target, template, options);
  }

  // Best-effort warning: if the resolved workflow references
  // `.heap/agents/<name>.md` files that don't exist on disk, point the user
  // at `heap update` so `heap channel spawn --agent <name>` doesn't fail
  // mid-session. Non-blocking; never errors a successful write.
  if (!target.external) {
    warnAboutMissingAgents(target.root, template.content);
  }
}

async function saveWorkflowDefinition(
  target: WorkflowTarget,
  name: string,
  template: ResolvedWorkflowTemplate,
  force: boolean,
): Promise<void> {
  const trustedRoot = workflowsTrustedRoot(target);
  const directory = workflowsDirectory(target);
  const destination = path.join(directory, `${name}.md`);
  await createSafeTemplateDirectory(trustedRoot, directory);
  await assertSafeTemplateFile(trustedRoot, destination);
  const safe = containedWorkflowFile(
    target,
    destination,
    "workflow definition",
  );
  if (!force && lstatOrNull(safe.actualPath)) {
    throw new WorkflowCommandError(
      `Workflow definition already exists: ${path.relative(
        target.root,
        destination,
      )}. Use --force to replace it.`,
    );
  }
  assertReadyToWrite(target, template);
  try {
    writeFileAtomic(
      safe.actualPath,
      replacePythonCommandLiterals(template.content),
      { requireMissing: !force },
    );
  } catch (error) {
    throw new WorkflowCommandError(
      error instanceof Error
        ? `${error.message} (${safe.lexicalPath})`
        : String(error),
    );
  }
  console.log(
    chalk.green(
      `  ✓ Saved reusable workflow ${path.relative(target.root, destination)}`,
    ),
  );
}

function warnAboutMissingAgents(cwd: string, workflowContent: string): void {
  const missing = collectMissingAgents(cwd, workflowContent);
  if (missing.length === 0) return;
  process.stderr.write(
    chalk.yellow(
      `\n⚠ The selected workflow references .heap/agents/{${missing.join(",")}}.md, but those files are not on disk.\n`,
    ) +
      chalk.yellow(
        `  Run \`heap update\` to backfill the bundled agent definitions, or create them under ${PATHS.AGENTS}/.\n`,
      ),
  );
}
