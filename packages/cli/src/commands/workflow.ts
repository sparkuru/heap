import { assertHeapProjectRoot } from "../utils/cwd-guard.js";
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
 */

import fs from "node:fs";
import path from "node:path";
import chalk from "chalk";
import inquirer from "inquirer";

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

function workflowFilePath(cwd: string): string {
  return path.join(cwd, PATHS.WORKFLOW_GUIDE_FILE);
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
  cwd: string,
  newContent: string,
):
  | { kind: "missing" }
  | { kind: "identical" }
  | { kind: "pristine" }
  | { kind: "modified" } {
  const filePath = workflowFilePath(cwd);
  if (!fs.existsSync(filePath)) {
    return { kind: "missing" };
  }
  const current = fs.readFileSync(filePath, "utf-8");
  if (current === newContent) {
    return { kind: "identical" };
  }
  const hashes = loadHashes(cwd);
  const storedHash = hashes[PATHS.WORKFLOW_GUIDE_FILE];
  if (storedHash && storedHash === computeHash(current)) {
    return { kind: "pristine" };
  }
  return { kind: "modified" };
}

async function chooseTemplateInteractively(
  templates: WorkflowTemplateListing[],
): Promise<string | null> {
  if (templates.length === 0) return null;
  const { id } = await inquirer.prompt<{ id: string }>([
    {
      type: "list",
      name: "id",
      message: "Select a workflow template:",
      choices: templates.map((t) => ({
        name: `${t.id} — ${t.name}${t.source === "bundled" ? " (bundled)" : ""}`,
        value: t.id,
      })),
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

function applyHashContract(cwd: string, templateId: string): void {
  const relPath = PATHS.WORKFLOW_GUIDE_FILE;
  if (templateId === NATIVE_WORKFLOW_ID) {
    const filePath = workflowFilePath(cwd);
    const current = fs.readFileSync(filePath, "utf-8");
    const files = new Map<string, string>();
    files.set(relPath, current);
    updateHashes(cwd, files);
  } else {
    // Non-native workflow is user-managed local content. Drop the hash entry
    // so `heap update` treats it as modified and does not silently restore
    // native bytes.
    removeHash(cwd, relPath);
  }
}

async function writeWorkflow(
  cwd: string,
  template: ResolvedWorkflowTemplate,
  options: WorkflowCommandOptions,
): Promise<void> {
  const filePath = workflowFilePath(cwd);
  const dest = path.dirname(filePath);
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  const finalContent = replacePythonCommandLiterals(template.content);

  // `--create-new` always writes the `.new` sibling, regardless of disk state.
  if (options.createNew) {
    const newPath = `${filePath}.new`;
    fs.writeFileSync(newPath, finalContent, "utf-8");
    console.log(
      chalk.cyan(
        `  + Wrote ${path.relative(cwd, newPath)} (workflow.md unchanged)`,
      ),
    );
    return;
  }

  const classification = classifyExistingWorkflow(cwd, finalContent);

  if (classification.kind === "identical") {
    console.log(
      chalk.gray(
        `  ○ ${PATHS.WORKFLOW_GUIDE_FILE} already matches "${template.id}" — refreshing hash entry`,
      ),
    );
    applyHashContract(cwd, template.id);
    return;
  }

  if (classification.kind === "modified" && !options.force) {
    const explicitTemplate = Boolean(options.template);
    if (explicitTemplate || !isInteractive()) {
      throw new WorkflowCommandError(
        `${PATHS.WORKFLOW_GUIDE_FILE} has local edits. Re-run with --force to overwrite or --create-new to write ${PATHS.WORKFLOW_GUIDE_FILE}.new.`,
      );
    }
    const action = await confirmOverwriteInteractively();
    if (action === "skip") {
      console.log(chalk.gray("  ○ Skipped"));
      return;
    }
    if (action === "create-new") {
      const newPath = `${filePath}.new`;
      fs.writeFileSync(newPath, finalContent, "utf-8");
      console.log(
        chalk.cyan(
          `  + Wrote ${path.relative(cwd, newPath)} (workflow.md unchanged)`,
        ),
      );
      return;
    }
    // fall through to overwrite
  }

  preflightHashes(cwd);
  fs.writeFileSync(filePath, finalContent, "utf-8");
  console.log(
    chalk.green(
      `  ✓ Replaced ${PATHS.WORKFLOW_GUIDE_FILE} with "${template.id}"`,
    ),
  );
  applyHashContract(cwd, template.id);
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
  assertHeapProjectRoot(cwd);
  if (!fs.existsSync(path.join(cwd, DIR_NAMES.WORKFLOW))) {
    throw new WorkflowCommandError(
      "No .heap/ directory found. Run `heap init` first.",
    );
  }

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
  if (!templateId) {
    if (!isInteractive()) {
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
    const picked = await chooseTemplateInteractively(templates);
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

  if (options.saveAs !== undefined) {
    await saveWorkflowDefinition(
      cwd,
      options.saveAs,
      template,
      Boolean(options.force),
    );
  } else {
    await writeWorkflow(cwd, template, options);
  }

  // Best-effort warning: if the resolved workflow references
  // `.heap/agents/<name>.md` files that don't exist on disk, point the user
  // at `heap update` so `heap channel spawn --agent <name>` doesn't fail
  // mid-session. Non-blocking; never errors a successful write.
  warnAboutMissingAgents(cwd, template.content);
}

async function saveWorkflowDefinition(
  cwd: string,
  name: string,
  template: ResolvedWorkflowTemplate,
  force: boolean,
): Promise<void> {
  const trellisDir = path.join(cwd, DIR_NAMES.WORKFLOW);
  const directory = path.join(trellisDir, "workflows");
  const destination = path.join(directory, `${name}.md`);
  await createSafeTemplateDirectory(trellisDir, directory);
  await assertSafeTemplateFile(trellisDir, destination);
  if (!force && fs.existsSync(destination)) {
    throw new WorkflowCommandError(
      `Workflow definition already exists: ${path.relative(cwd, destination)}. Use --force to replace it.`,
    );
  }
  writeFileAtomic(destination, replacePythonCommandLiterals(template.content), {
    requireMissing: !force,
  });
  console.log(
    chalk.green(
      `  ✓ Saved reusable workflow ${path.relative(cwd, destination)}`,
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
