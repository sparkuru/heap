import {
  skippedPaths,
  checkSparseOutputs,
  skipRootAttributes,
} from "../utils/sparse-checkout.js";
import {
  initializeRuntime,
  probePrivateInit,
  resolvePackTarget,
  type PrivateInitPlan,
} from "../cli/runtime.js";
import { isPrivateProject } from "../utils/private-init.js";
import {
  initPlatformFiles,
  protectPrivateOutputs,
} from "../configurators/private.js";
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { Chalk } from "chalk";
import figlet from "figlet";
import inquirer from "inquirer";
import {
  checkedRegistrySource,
  choosePackageSpecChoice,
  chooseMonorepo,
  chooseSpecChoice,
  chooseWorkflow,
  chooseOfflineRegistrySpec,
  getSpecDetectorMatches,
  detectedToolLabel,
} from "./init-prompts.js";
import {
  chooseInitWorkspace,
  selectExplicitWorkspace,
} from "./init-workspace.js";
import { validateInitPackages } from "./init-packages.js";
import {
  applyInitPlatforms,
  availableInitPlatforms,
  initPlatformLabel,
  prepareInitPlatforms,
  verifyInitPlatforms,
  type AvailableInitPlatform,
  type InitPlatformPlan,
} from "./init-platforms.js";
import { listConfiguredProjectPlatforms } from "../platforms/project.js";
import {
  assertExtensionSpecFresh,
  assertOfflineRegistryResourceFresh,
  extensionSpecPlanPaths,
  isExtensionReference,
  resolveOfflineRegistryResource,
  planExtensionSpecWrites,
  resolveExplicitExtensionSpec,
  writeExtensionSpecFiles,
  type ExtensionSpecTarget,
  type ExtensionSpecWritePlan,
  type ResolvedOfflineRegistryResource,
  type ResolvedExtensionSpec,
} from "./init-extension-specs.js";
import { command, wrap } from "../installer/display.js";
import {
  buildMonorepoConfigAppend,
  createWorkflowStructure,
  workflowOutputs,
  specTemplates as localSpecTemplates,
} from "../configurators/workflow.js";
import {
  getInitToolChoices,
  resolveCliFlag,
  configurePlatform,
  getConfiguredPlatforms,
  getPlatformsWithPythonHooks,
} from "../configurators/index.js";
import {
  getPythonCommandForPlatform,
  setResolvedPythonCommand,
} from "../configurators/shared.js";
import { codexAgentReceiptOverrides } from "../configurators/codex.js";
import { AI_TOOLS, type CliFlag } from "../types/ai-tools.js";
import { DIR_NAMES, FILE_NAMES, PATHS } from "../constants/paths.js";
import { prepareFrontendGuide } from "./frontend-tools.js";
import { prepareInitPack } from "./pack.js";
import { preparePrivateInit } from "./private-init.js";
import { assertPrivateAssetsFresh } from "./private-assets.js";
import { inspectProject } from "./project-stage.js";
import { VERSION } from "../constants/version.js";
import { findHeapBlock } from "../utils/managed-paths.js";
import { agentsMdContent } from "../templates/markdown/index.js";
import { configYamlTemplate } from "../templates/trellis/index.js";
import {
  setWriteMode,
  startRecordingWrites,
  stopRecordingWrites,
  writeFile,
  type WriteMode,
} from "../utils/file-writer.js";
import { emptyTaskJson, type TaskJson } from "../utils/task-json.js";
import {
  detectProjectType,
  detectMonorepo,
  sanitizePkgName,
  type ProjectType,
  type DetectedPackage,
} from "../utils/project-detector.js";
import {
  initializeHashes,
  preflightHashes,
  preflightInitialHashes,
  removeHash,
  isValidPackageSpecRoot,
  isPackageSpecPath,
} from "../utils/template-hash.js";
import {
  NATIVE_WORKFLOW_ID,
  assertWorkflowTemplateFresh,
  resolveWorkflowTemplate,
  type ResolvedWorkflowTemplate,
} from "../utils/workflow-resolver.js";
import {
  isCwdHomedir,
  homedirGuardMessage,
  assertHeapProjectRoot,
  homedirBypassEnabled,
} from "../utils/cwd-guard.js";
import {
  loadSpecRegistryConfig,
  writeSpecRegistryConfig,
  type SpecRegistryConfig,
} from "../utils/registry-config.js";
import {
  probeRegistryIndex,
  downloadTemplateById,
  downloadRegistryDirect,
  parseRegistrySource,
  TIMEOUTS,
  type SpecTemplate,
  type TemplateStrategy,
  type RegistrySource,
  type RegistryBackend,
} from "../utils/template-fetcher.js";
import { setupProxy, maskProxyUrl } from "../utils/proxy.js";
import { toPosix } from "../utils/posix.js";
import { updateHashes } from "../utils/template-hash.js";
import { preflightFileAtomic, writeFileAtomic } from "../utils/atomic-write.js";

// Keep NO_COLOR local to init without changing Chalk's shared instance.
const chalk = new Chalk(
  process.env.NO_COLOR === undefined ? undefined : { level: 0 },
);

const MIN_PYTHON_MAJOR = 3;
const MIN_PYTHON_MINOR = 9;
const PYTHON_VERSION_RE = /Python (\d+)\.(\d+)/;
const EMPTY_SPEC_VALUE = "__empty_spec__";

interface CustomRegistrySelection {
  registry: RegistrySource;
  registrySource: string;
  backend?: RegistryBackend;
  direct: boolean;
  template?: SpecTemplate;
}

/**
 * Select a custom Spec source and template without writing project files.
 * Downloads happen only after every interactive decision has completed.
 */
async function selectCustomRegistrySpec(): Promise<CustomRegistrySelection> {
  const { source } = await inquirer.prompt<{ source?: string }>([
    {
      type: "input",
      name: "source",
      message: "Registry source to fetch (e.g. gh:org/repo):",
    },
  ]);
  const registrySource = source?.trim();
  if (!registrySource) throw new Error("Registry source is required.");
  let registry: RegistrySource;
  try {
    registry = checkedRegistrySource(registrySource);
  } catch (error) {
    throw error instanceof Error ? error : new Error("Invalid registry source");
  }
  const probe = await probeRegistryIndex(
    `${registry.rawBaseUrl}/index.json`,
    registry,
  );
  if (probe.error) throw probe.error;
  if (probe.isNotFound) {
    return { registry, registrySource, backend: probe.backend, direct: true };
  }
  const templates = probe.templates.filter((t) => t.type === "spec");
  if (!templates.length)
    throw new Error("No spec templates available in that registry.");
  const { choice } = await inquirer.prompt<{ choice?: string }>([
    {
      type: "list",
      name: "choice",
      message: "Which guidelines should Heap download?",
      choices: templates.map((t) => ({ name: t.name, value: t.id })),
    },
  ]);
  const template = templates.find((t) => t.id === choice);
  if (!template) throw new Error("Initialization cancelled.");
  return {
    registry,
    registrySource,
    backend: probe.backend,
    direct: false,
    template,
  };
}

interface PackageDownloadTask {
  pkg: DetectedPackage;
  destDir: string;
  root: string;
  kind: "template" | "direct";
  registry: RegistrySource;
  backend?: RegistryBackend;
  templateId?: string;
  template?: SpecTemplate;
}

function showSharedReady(mode: "Shared" | "Private" = "Shared"): void {
  console.log(chalk.green(`✓ ${mode} project ready`));
  console.log(
    wrap(`Explore project documents with ${command("heap context list")}`, 0),
  );
}

export function isSupportedPythonVersion(versionOutput: string): boolean {
  const match = versionOutput.match(PYTHON_VERSION_RE);
  if (!match) return false;

  const major = Number(match[1]);
  const minor = Number(match[2]);
  return (
    major > MIN_PYTHON_MAJOR ||
    (major === MIN_PYTHON_MAJOR && minor >= MIN_PYTHON_MINOR)
  );
}

// Sentinel returned when child_process spawn is blocked by a sandbox / kernel
// policy (e.g. seccomp inside Codex's Linux sandbox). EPERM/EACCES here mean
// "the kernel refused the spawn" — NOT "python3 isn't installed". The host
// usually has python3 on PATH; we just can't probe it from this Node process.
type PythonProbe = string | null | "sandbox-restricted";

function detectPythonVersion(command: string): PythonProbe {
  try {
    return execSync(`${command} --version`, {
      encoding: "utf-8",
      stdio: "pipe",
    }).trim();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "EPERM" || code === "EACCES") {
      return "sandbox-restricted";
    }
    return null;
  }
}

export function requireSupportedPython(command: string): string {
  // Final escape hatch — set when the user knows python3 is on PATH but
  // the probe keeps failing for environment-specific reasons.
  if (process.env.TRELLIS_SKIP_PYTHON_CHECK === "1") {
    return `version check skipped (TRELLIS_SKIP_PYTHON_CHECK=1)`;
  }

  const versionOutput = detectPythonVersion(command);

  if (versionOutput === "sandbox-restricted") {
    console.warn(
      chalk.yellow(
        `⚠ Python version check skipped — sandboxed environment blocked ` +
          `child_process spawn (EPERM/EACCES). Assuming "${command}" is on ` +
          `PATH. Verify Python ≥ 3.9 on the host with \`${command} --version\`. To skip the probe, set ` +
          `TRELLIS_SKIP_PYTHON_CHECK=1.`,
      ),
    );
    return `version unknown (sandbox-restricted)`;
  }

  if (!versionOutput) {
    throw new Error(
      `Python command "${command}" not found. heap init requires Python ≥ 3.9.`,
    );
  }

  if (!isSupportedPythonVersion(versionOutput)) {
    throw new Error(
      `${versionOutput} detected via "${command}", but heap init requires Python ≥ 3.9.`,
    );
  }

  return versionOutput;
}

/**
 * Candidate Python command list per platform.
 *
 * Windows: `python` is the usual python.org installer choice, but Microsoft
 * Store ships `python3`, and the `py` launcher is `py -3`. We try all three
 * before giving up — fixes #236 where users with only `python3` (not
 * `python`) had `heap init` fail outright.
 *
 * Non-Windows: `python3` is canonical; `python` is a fallback for systems
 * where Python 3 is the only Python and is named `python` (some Arch
 * configs, conda envs).
 */
const PYTHON_CANDIDATES: Record<"win32" | "other", readonly string[]> = {
  win32: ["python", "python3", "py -3"],
  other: ["python3", "python"],
};

/**
 * Detect a working Python ≥ 3.9 command on the host platform.
 *
 * Honors `TRELLIS_PYTHON_CMD` (explicit override, no probe) and
 * `TRELLIS_SKIP_PYTHON_CHECK=1` (skip probe, trust platform default).
 *
 * Otherwise tries each candidate in `PYTHON_CANDIDATES` in order and returns
 * the first whose `--version` matches `Python ≥ 3.9`. Caches the result via
 * `setResolvedPythonCommand` so all downstream template / configurator
 * writes pick up the resolved value.
 *
 * Throws a helpful, Windows-aware error if no candidate works.
 */
export function resolveSupportedPython(): {
  command: string;
  version: string;
} {
  // Explicit override — user knows their environment.
  const override = process.env.TRELLIS_PYTHON_CMD?.trim();
  if (override) {
    setResolvedPythonCommand(override);
    return { command: override, version: "set via TRELLIS_PYTHON_CMD" };
  }

  // Skip probe entirely.
  if (process.env.TRELLIS_SKIP_PYTHON_CHECK === "1") {
    const fallback = getPythonCommandForPlatform();
    setResolvedPythonCommand(fallback);
    return {
      command: fallback,
      version: "version check skipped (TRELLIS_SKIP_PYTHON_CHECK=1)",
    };
  }

  const candidates =
    process.platform === "win32"
      ? PYTHON_CANDIDATES.win32
      : PYTHON_CANDIDATES.other;

  const probeFailures: string[] = [];
  for (const candidate of candidates) {
    const probe = detectPythonVersion(candidate);
    if (probe === "sandbox-restricted") {
      console.warn(
        chalk.yellow(
          `⚠ Python version check skipped — sandboxed environment blocked ` +
            `child_process spawn (EPERM/EACCES). Assuming "${candidate}" is ` +
            `on PATH. Verify Python ≥ 3.9 on the host with \`${candidate} --version\`. To skip the probe, set ` +
            `TRELLIS_SKIP_PYTHON_CHECK=1.`,
        ),
      );
      setResolvedPythonCommand(candidate);
      return {
        command: candidate,
        version: "version unknown (sandbox-restricted)",
      };
    }
    if (!probe) {
      probeFailures.push(`${candidate}: not found`);
      continue;
    }
    if (!isSupportedPythonVersion(probe)) {
      probeFailures.push(`${candidate}: ${probe} (< 3.9)`);
      continue;
    }
    setResolvedPythonCommand(candidate);
    return { command: candidate, version: probe };
  }

  const isWindows = process.platform === "win32";
  const installHint = isWindows
    ? `Install Python ≥ 3.9 from https://www.python.org/downloads/windows/ — make sure ` +
      `"Add Python to PATH" is checked in the installer. Or, if Python is ` +
      `installed under a different name, set TRELLIS_PYTHON_CMD=<your-cmd> ` +
      `before re-running init (e.g. \`set TRELLIS_PYTHON_CMD=py -3\`).`
    : `Install Python ≥ 3.9 from https://www.python.org/downloads/ or via your ` +
      `package manager. Or set TRELLIS_PYTHON_CMD=<your-cmd> before re-running.`;

  throw new Error(
    `No supported Python command found. Tried: ${candidates.join(", ")}.\n` +
      `Probe results:\n  ${probeFailures.join("\n  ")}\n\n` +
      `heap init requires Python ≥ 3.9. ${installHint}\n` +
      `Last-resort escape hatch: set TRELLIS_SKIP_PYTHON_CHECK=1 to skip the probe entirely.`,
  );
}

function getOsDisplayName(
  platform: NodeJS.Platform = process.platform,
): string {
  switch (platform) {
    case "win32":
      return "Windows";
    case "darwin":
      return "macOS";
    case "linux":
      return "Linux";
    default:
      return platform;
  }
}

function logPythonAdaptationNotice(command: string): void {
  const osName = getOsDisplayName();
  console.log(
    chalk.blue(
      `📌 ${osName} detected: heap rendered Python commands as "${command}" in generated hooks, settings, and help text`,
    ),
  );
}

// =============================================================================
// Bootstrap Task Creation
// =============================================================================

const BOOTSTRAP_TASK_NAME = "00-bootstrap-guidelines";

/**
 * Slugify a developer name for safe use in task directory names.
 *
 * Unlike `sanitizePkgName` (which only strips npm @scope/ prefixes), this
 * handles arbitrary developer input: spaces, Unicode letters, punctuation,
 * path separators. Returns "user" fallback when input slugifies to empty.
 *
 * Exported for unit testing; not part of the public API.
 */
export function slugifyDeveloperName(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{Letter}\p{Number}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "user";
}

/**
 * Write a task skeleton (task.json + prd.md).
 *
 * Idempotent: if the task dir already exists, returns true without touching
 * anything. Shared by both creator bootstrap and joiner onboarding flows.
 */
function writeTaskSkeleton(
  cwd: string,
  taskName: string,
  taskJson: TaskJson,
  prdContent: string,
): boolean {
  const taskDir = path.join(cwd, PATHS.TASKS, taskName);
  if (fs.existsSync(taskDir)) return true; // idempotent

  try {
    fs.mkdirSync(taskDir, { recursive: true });
    fs.writeFileSync(
      path.join(taskDir, FILE_NAMES.TASK_JSON),
      JSON.stringify(taskJson, null, 2),
      "utf-8",
    );
    fs.writeFileSync(path.join(taskDir, FILE_NAMES.PRD), prdContent, "utf-8");
    return true;
  } catch {
    return false;
  }
}

function recordProjectStage(
  cwd: string,
  project: ReturnType<typeof inspectProject>,
  developer: string | undefined,
): void {
  const mainline = path.join(cwd, PATHS.WORKFLOW, "mainline.md");
  if (project.mainline && !fs.lstatSync(mainline, { throwIfNoEntry: false })) {
    writeFileAtomic(mainline, project.mainline, { requireMissing: true });
  }
  const bootstrap = projectReview(project, developer);
  if (
    bootstrap &&
    !writeTaskSkeleton(cwd, BOOTSTRAP_TASK_NAME, bootstrap.task, bootstrap.prd)
  ) {
    console.warn(
      chalk.yellow("Could not save optional review"),
      ...project.issues,
    );
  }
}

function projectReview(
  project: ReturnType<typeof inspectProject>,
  developer: string | undefined,
): { task: TaskJson; prd: string } | undefined {
  if (!project.issues.length) return;

  const task = emptyTaskJson({
    id: BOOTSTRAP_TASK_NAME,
    name: BOOTSTRAP_TASK_NAME,
    title: "Review conflicting project evidence",
    description: "Optional setup review. Other work can continue.",
    status: "planning",
    dev_type: "docs",
    priority: "P3",
    creator: developer ?? "",
    createdAt: new Date().toISOString().split("T")[0],
    relatedFiles: project.relatedFiles,
  });
  const prd = [
    "# Optional project review",
    "",
    task.description,
    ...project.issues.map((issue) => `- [ ] ${issue}`),
    "",
  ].join("\n");
  return { task, prd };
}

function getJoinerTaskJson(developer: string, taskName: string): TaskJson {
  const today = new Date().toISOString().split("T")[0];
  return emptyTaskJson({
    id: taskName,
    name: taskName,
    title: `Joining: Onboard to this heap project (${developer})`,
    description:
      "Onboard a new developer to an existing heap project: learn the workflow, conventions, and find assigned work",
    status: "in_progress",
    dev_type: "docs",
    priority: "P1",
    creator: developer,
    assignee: developer,
    createdAt: today,
    notes:
      "Generated by heap init for a new developer joining an existing heap project",
  });
}

/**
 * PRD content for joiner onboarding. Kept concise (~80 lines) — deeper
 * guidance lives in skills and docs.
 */
function getJoinerPrdContent(developer: string, pythonCmd: string): string {
  const slug = slugifyDeveloperName(developer);
  return `# Joiner Onboarding Task

**You (the AI) are running this task. The developer does not read this file.**

\`${developer}\` just ran \`heap init\` on a fresh clone, saw "Developer
initialized", and will now start asking you questions in chat. This joiner task
exists under \`.heap/tasks/\`; when they want to work on it, they should
start it from a session that provides heap session identity.

Your job is to orient them to heap. Don't dump all of this at them — open
with a short greeting, ask where they want to start, and fill in the rest as
they engage.

---

## Topics to cover (adapt order to their questions)

### 1. What heap is + the workflow

heap is a workflow layer for coding agents that keeps AI
agents consistent with project-specific conventions instead of writing generic
code every session.

- **Three phases**: Plan (brainstorm → \`prd.md\`) → Execute (code + check) →
  Finish (capture + wrap). Full reference: \`.heap/workflow.md\`.
- **Task lifecycle**: planning → in_progress → done → archive, under
  \`.heap/tasks/\`.
- **Core slash commands**:
  - \`/heap:continue\` — resume the current session's active task
  - \`/heap:finish-work\` — wrap up a finished task
  - \`/heap:start\` — session boot from scratch (not needed here; the
    SessionStart hook does its job automatically)

### 2. Runtime mechanics (explain when they ask "how does it know what to do")

- **SessionStart hook** runs \`get_context.py\` and injects identity, git
  status, session active task, active tasks, and workflow phase into the AI
  conversation at every session start.
- **\`<workflow-state>\` tag** is auto-injected with every user message,
  carrying the current task + phase hint.
- **\`/heap:continue\`** loads the Phase Index, reads \`prd.md\` + recent
  activity, and routes to the right skill (\`heap-brainstorm\` for planning,
  \`heap-implement\` for coding, \`heap-check\` for verification).
- **\`heap-implement\` sub-agent** is spawned when code needs to be written.
  The platform hook reads \`{TASK_DIR}/implement.jsonl\` and auto-injects those
  spec files + \`prd.md\` into the sub-agent's prompt so it codes per project
  conventions.
- **\`heap-check\` sub-agent** follows the same pattern with \`check.jsonl\`
  — reviews changes against specs, auto-fixes issues, runs lint/typecheck.

File layout (mention when they ask "where does what live"):
- \`.heap/.runtime/sessions/<session>.json\` — session active-task state, gitignored
- \`.heap/tasks/<task>/{implement,check}.jsonl\` — per-task context manifests
- \`.heap/spec/\` — project-wide conventions (source of truth)
- \`.heap/workspace/${developer}/journal-*.md\` — their session log,
  rotated at ~2000 lines

### 3. This project's actual conventions

- Summarize \`.heap/spec/\` for them — what coding conventions this
  specific team enforces.
- Point at the last 5 entries in \`.heap/tasks/archive/\` as a rhythm
  example of how people actually work here. **If archive is empty** (the
  project just started), skip this — don't invent examples.
- Not your job in this onboarding to teach them the business code itself —
  the README and their teammates handle that.

### 4. Their assigned work

- Check if \`.heap/workspace/${developer}/\` already exists — if yes, it's
  their journal from another machine and worth mentioning.
- Run \`${pythonCmd} ./.heap/scripts/task.py list --assignee ${developer}\` to
  show tasks assigned to them. (Quote the name if it contains spaces.)
- Remind them that the "My Tasks" section appears in the SessionStart context
  on every new session.

---

## Optional: walk through a small task end-to-end

If they want to practice before touching real work, offer to pick a tiny
P3 task or a typo fix and run the full cycle together: \`/heap:continue\`
→ you implement via sub-agents → \`/heap:finish-work\`.

---

## Completion

When they feel oriented (or after you've covered the four topics with
reasonable back-and-forth), guide them to run:

\`\`\`bash
${pythonCmd} ./.heap/scripts/task.py finish
${pythonCmd} ./.heap/scripts/task.py archive 00-join-${slug}
\`\`\`

---

## Suggested opening line

"Welcome! Your \`heap init\` set me up to onboard you to this project. I
can walk you through the workflow, show you the runtime mechanics under the
hood, summarize the team's spec, or jump to what you're already curious about
— which would you prefer?"
`;
}

/**
 * Create joiner onboarding task for a new developer on an existing heap
 * project. Task name is slugified to be filesystem-safe for arbitrary
 * developer names (spaces, Unicode, punctuation).
 */
function createJoinerOnboardingTask(
  cwd: string,
  developer: string,
  pythonCmd: string,
): boolean {
  const slug = slugifyDeveloperName(developer);
  const taskName = `00-join-${slug}`;
  const taskJson = getJoinerTaskJson(developer, taskName);
  const prdContent = getJoinerPrdContent(developer, pythonCmd);
  return writeTaskSkeleton(cwd, taskName, taskJson, prdContent);
}

/**
 * Handle re-init when .heap/ already exists.
 * Returns pending project platform plans, or null for a full re-init.
 */
async function handleReinit(
  cwd: string,
  options: InitOptions,
  developerName: string | undefined,
  pythonCmd: string,
  skipped: string[],
): Promise<InitPlatformPlan[] | null> {
  const TOOLS = getInitToolChoices();
  const configuredPlatforms = getConfiguredPlatforms(cwd);
  const configuredNames = [...configuredPlatforms]
    .map((id) => AI_TOOLS[id].name)
    .join(", ");

  // Determine explicit platform flags
  const explicitTools = TOOLS.filter(
    (t) => options[t.key as keyof InitOptions],
  ).map((t) => t.key);

  let doAddPlatforms =
    explicitTools.length > 0 || options.platform !== undefined;
  let doAddDeveloper = !!options.user;
  let platformsToAdd: string[] =
    options.platform !== undefined ? [options.platform.trim()] : explicitTools;
  let available: AvailableInitPlatform[] = [];
  let projectPlatforms: InitPlatformPlan[] = [];

  // No explicit flags → show menu
  if (!doAddPlatforms && !doAddDeveloper) {
    if (options.yes || options.frontendTools) {
      protectInit(cwd, options, [], skipped);
      console.log(chalk.gray(`Already initialized with: ${configuredNames}`));
      console.log(
        chalk.gray(
          "Use platform flags (e.g., --codex) or -u <name> to add platforms/developer.",
        ),
      );
      return [];
    }

    console.log(
      chalk.gray(`\n   Already initialized with: ${configuredNames}\n`),
    );

    const { action } = await inquirer.prompt<{ action: string }>([
      {
        type: "list",
        name: "action",
        message: "heap is already initialized. What would you like to do?",
        choices: [
          { name: "Add AI platform(s)", value: "add-platform" },
          {
            name: "Set up developer identity on this device",
            value: "add-developer",
          },
          { name: "Full re-initialize", value: "full" },
        ],
      },
    ]);

    if (action === "full") {
      return null; // Fall through to full init
    }
    if (action === "add-platform") doAddPlatforms = true;
    if (action === "add-developer") doAddDeveloper = true;
  }

  if (options.private) validatePrivateDeveloper(developerName);
  if (doAddDeveloper && !developerName) {
    while (!developerName) developerName = await askInput("Your name: ");
  }
  const developerFiles = developerOutputs(
    cwd,
    doAddDeveloper ? developerName : undefined,
    true,
  );
  if (!doAddPlatforms) protectInit(cwd, options, [], skipped, developerFiles);

  // --- Add platforms ---
  if (doAddPlatforms) {
    if (platformsToAdd.length === 0) {
      // Interactive: show only unconfigured platforms
      const unconfigured = TOOLS.filter((t) => {
        const pid = resolveCliFlag(t.key);
        return pid && !configuredPlatforms.has(pid);
      });
      if (!options.private) {
        const configured = new Set(
          listConfiguredProjectPlatforms(cwd).map((platform) => platform.id),
        );
        available = availableInitPlatforms().filter(
          (platform) => !configured.has(platform.id),
        );
      }

      if (unconfigured.length === 0 && available.length === 0) {
        console.log(
          chalk.green("✓ All available platforms are already configured."),
        );
      } else {
        const answers = await inquirer.prompt<{ tools: string[] }>([
          {
            type: "checkbox",
            name: "tools",
            message: "Select platforms to add:",
            choices: [
              ...unconfigured.map((t) => ({
                name: detectedToolLabel(t.key, t.name),
                value: t.key,
              })),
              ...available.map((platform) => ({
                name: initPlatformLabel(platform),
                value: platform.id,
              })),
            ],
          },
        ]);
        platformsToAdd = answers.tools;
      }
    }

    const byId = new Map(available.map((platform) => [platform.id, platform]));
    const projectReferences = platformsToAdd.filter(
      (tool) => tool === options.platform?.trim() || byId.has(tool),
    );
    const builtinTools = platformsToAdd.filter(
      (tool) => !projectReferences.includes(tool),
    );
    for (const tool of builtinTools) {
      if (!resolveCliFlag(tool)) throw new Error(`Unknown platform: ${tool}`);
    }
    projectPlatforms = prepareInitPlatforms(
      cwd,
      projectReferences.map((reference) => ({
        reference,
        fingerprint: byId.get(reference)?.fingerprint,
      })),
    );
    const additions = builtinTools.filter((tool) => {
      const id = resolveCliFlag(tool);
      return id !== undefined && !configuredPlatforms.has(id);
    });
    await maybePromptStatuslineOptIn(options, additions);
    verifyInitPlatforms(cwd, projectPlatforms);
    if (additions.length) preflightHashes(cwd);
    protectInit(cwd, options, additions, skipped, developerFiles);

    const reinitWritten = startRecordingWrites(cwd);
    try {
      for (const tool of builtinTools) {
        const platformId = resolveCliFlag(tool as CliFlag);
        if (platformId) {
          if (configuredPlatforms.has(platformId)) {
            console.log(
              chalk.gray(
                `  ○ ${AI_TOOLS[platformId].name} already configured, skipping`,
              ),
            );
          } else {
            console.log(
              chalk.blue(`📝 Configuring ${AI_TOOLS[platformId].name}...`),
            );
            await configurePlatform(platformId, cwd, {
              withStatusline: options.withStatusline,
            });
            if (platformId === "claude-code" && options.withStatusline) {
              console.log(
                chalk.gray(
                  "   ↳ heap statusLine installed (--with-statusline)",
                ),
              );
            }
          }
        }
      }
    } finally {
      stopRecordingWrites();
    }

    // Update template hashes. Merge mode: preserve previously-tracked
    // platforms' hashes, layer in the newly-added platform's writes.
    const hashedCount =
      reinitWritten.size > 0
        ? initializeHashes(cwd, {
            trackedPaths: reinitWritten,
            merge: true,
            contentOverrides: codexAgentReceiptOverrides(cwd, reinitWritten),
          })
        : 0;
    if (hashedCount > 0) {
      console.log(
        chalk.gray(`📋 Tracking ${hashedCount} template files for updates`),
      );
    }
  }

  // --- Add developer ---
  if (doAddDeveloper && developerName) {
    const devName = developerName;

    // Capture pre-init state: if .developer did not exist before we ran
    // init_developer.py, this checkout had no identity → treat as a new
    // joiner onboarding onto an existing heap project.
    const hadDeveloperFileBefore = fs.existsSync(
      path.join(cwd, DIR_NAMES.WORKFLOW, FILE_NAMES.DEVELOPER),
    );

    try {
      const scriptPath = path.join(cwd, PATHS.SCRIPTS, "init_developer.py");
      if (options.private) {
        validatePrivateDeveloper(devName);
        execFileSync(pythonCmd, [scriptPath, devName], { cwd, stdio: "pipe" });
      } else
        execSync(`${pythonCmd} "${scriptPath}" "${devName}"`, {
          cwd,
          stdio: "pipe",
        });
      console.log(chalk.green(`✓ Developer "${devName}" initialized`));
    } catch {
      console.log(
        chalk.yellow("⚠ Could not initialize developer. Run manually:"),
      );
      console.log(
        chalk.gray(`  ${pythonCmd} .heap/scripts/init_developer.py ${devName}`),
      );
    }

    // Create joiner onboarding task for fresh checkouts (no prior .developer).
    // Runs outside the init_developer try/catch so failures surface as warnings.
    if (!hadDeveloperFileBefore) {
      try {
        if (!createJoinerOnboardingTask(cwd, devName, pythonCmd)) {
          console.warn(
            chalk.yellow("⚠ Failed to create joiner onboarding task"),
          );
        }
      } catch (err) {
        console.warn(
          chalk.yellow(
            `⚠ Joiner onboarding setup failed: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      }
    }
  }

  return projectPlatforms;
}

/**
 * Interactive opt-in for the Claude Code statusLine when `--with-statusline`
 * was not passed. Fires only when Claude Code is among the platforms about to
 * be configured and never in -y mode. Mutates `options.withStatusline` so the
 * configurePlatform call sites and the install hint read the same answer; the
 * `!== undefined` gate doubles as the asked-once-per-run guard.
 */
async function maybePromptStatuslineOptIn(
  options: InitOptions,
  toolKeys: string[],
): Promise<void> {
  if (options.yes || options.withStatusline !== undefined) return;
  if (!toolKeys.includes(AI_TOOLS["claude-code"].cliFlag)) return;

  const answer = await inquirer.prompt<{ withStatusline: boolean }>([
    {
      type: "confirm",
      name: "withStatusline",
      message:
        "Install heap statusLine for Claude Code? (status bar: model, context, branch, rate limits)",
      default: false,
    },
  ]);
  options.withStatusline = answer.withStatusline;
}

export interface InitOptions {
  installIntegrations?: boolean;
  frontendTools?: string;
  pack?: string;
  installDeps?: boolean;
  private?: boolean;
  platform?: string;
  claude?: boolean;
  opencode?: boolean;
  codex?: boolean;
  copilot?: boolean;
  dsh?: boolean;
  omp?: boolean;
  coreOnly?: boolean;
  yes?: boolean;
  user?: string;
  force?: boolean;
  skipExisting?: boolean;
  template?: string;
  emptySpec?: boolean;
  overwrite?: boolean;
  append?: boolean;
  registry?: string;
  monorepo?: boolean;
  workspace?: string;
  /** Claude Code only: install the opt-in heap statusLine (--with-statusline) */
  withStatusline?: boolean;
  workflow?: string;
  workflowSource?: string;
}

// Compile-time check: every CliFlag must be a key of InitOptions.
// If a new platform is added to CliFlag but not to InitOptions, this line errors.
// Uses [X] extends [Y] to prevent distributive conditional behavior.
type _AssertCliFlagsInOptions = [CliFlag] extends [keyof InitOptions]
  ? true
  : "ERROR: CliFlag has values not present in InitOptions";
const _cliFlagCheck: _AssertCliFlagsInOptions = true;

/**
 * Check an existing monorepo config before any project writes when its
 * augmentation is certain. Fresh init has no config parent yet.
 */
function preflightMonorepoConfig(cwd: string, mode: WriteMode): void {
  const configPath = path.join(cwd, DIR_NAMES.WORKFLOW, "config.yaml");
  let content: string;
  try {
    content = fs.readFileSync(configPath, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      preflightFileAtomic(configPath, { verifyFutureReplacement: true });
      return;
    }
    throw error;
  }
  // Skip mode leaves an existing config untouched, so it needs no preflight.
  // In ask mode the user can still choose to overwrite the template config
  // later; reject an unsafe link before any project write rather than after
  // the prompt has already allowed earlier files to be replaced.
  if (mode !== "skip" || !/^packages\s*:/m.test(content)) {
    preflightFileAtomic(configPath);
  }
}

/**
 * Write monorepo package configuration to config.yaml (non-destructive patch).
 * Appends packages: and default_package: without disturbing existing config.
 */
function writeMonorepoConfig(cwd: string, packages: DetectedPackage[]): void {
  const configPath = path.join(cwd, DIR_NAMES.WORKFLOW, "config.yaml");
  let content = "";

  try {
    content = fs.readFileSync(configPath, "utf-8");
  } catch {
    // Config not created yet; will be created by createWorkflowStructure
    return;
  }

  // Don't overwrite if packages: already exists (re-init case)
  if (/^packages\s*:/m.test(content)) {
    return;
  }

  const append = buildMonorepoConfigAppend(packages);
  writeFileAtomic(configPath, content.trimEnd() + "\n" + append + "\n");
}

interface InitAnswers {
  tools: string[];
  template?: string;
  existingDirAction?: TemplateStrategy;
}

async function selectTools(
  cwd: string,
  options: InitOptions,
): Promise<{
  tools: string[];
  platforms: ReturnType<typeof prepareInitPlatforms>;
}> {
  // Tool definitions derived from platform registry
  const TOOLS = getInitToolChoices();

  // Build tools from explicit flags
  const explicitTools = TOOLS.filter(
    (t) => options[t.key as keyof InitOptions],
  ).map((t) => t.key);

  let tools: string[];
  let available: AvailableInitPlatform[] = [];

  if (options.coreOnly) {
    tools = [];
  } else if (options.platform !== undefined) {
    return {
      tools: [],
      platforms: prepareInitPlatforms(cwd, [
        { reference: options.platform.trim() },
      ]),
    };
  } else if (explicitTools.length > 0) {
    // Explicit flags take precedence (works with or without -y)
    tools = explicitTools;
  } else if (options.yes) {
    // No explicit tools + -y: use the registry defaults.
    tools = TOOLS.filter((t) => t.defaultChecked).map((t) => t.key);
  } else {
    // Interactive mode
    if (!options.private) available = availableInitPlatforms();
    const answers = await inquirer.prompt<InitAnswers>([
      {
        type: "checkbox",
        name: "tools",
        message: "Select AI tools to configure:",
        choices: [
          ...TOOLS.map((t) => ({
            name: detectedToolLabel(t.key, t.name),
            value: t.key,
            checked: available.length === 0 && t.defaultChecked,
          })),
          ...available.map((platform) => ({
            name: initPlatformLabel(platform),
            value: platform.id,
            checked: false,
          })),
        ],
      },
    ]);
    tools = answers.tools;
  }

  const byId = new Map(available.map((platform) => [platform.id, platform]));
  const selectedPlatforms = tools.filter((tool) => byId.has(tool));
  const builtinTools = tools.filter((tool) => !byId.has(tool));
  for (const tool of builtinTools) {
    if (!resolveCliFlag(tool)) throw new Error(`Unknown platform: ${tool}`);
  }
  const platforms = prepareInitPlatforms(
    cwd,
    selectedPlatforms.map((reference) => ({
      reference,
      fingerprint: byId.get(reference)?.fingerprint,
    })),
  );
  await maybePromptStatuslineOptIn(options, builtinTools);
  return { tools: builtinTools, platforms };
}

function protectInit(
  cwd: string,
  options: InitOptions,
  tools: string[],
  skipped: string[] = [],
  extra: string[] = [],
): void {
  if (!options.private && !skipped.length) return;
  const outputs = tools.flatMap((tool) => {
    const id = resolveCliFlag(tool);
    if (!id) throw new Error(`Unknown platform: ${tool}`);
    if (options.private && id === "codex") {
      const skills = fs.lstatSync(path.join(cwd, ".codex", "skills"), {
        throwIfNoEntry: false,
      });
      if (skills && !skills.isDirectory()) {
        throw new Error("Expected a directory at .codex/skills");
      }
    }
    return initPlatformFiles(id, options.withStatusline);
  });
  if (options.private) {
    protectPrivateOutputs(cwd, [FILE_NAMES.AGENTS, ...outputs]);
    return;
  }
  if (options.frontendTools) outputs.push(".heap/frontend-tools.md");
  if (tools.length) outputs.push(".heap/.template-hashes.json");
  const directories: string[] = [PATHS.TASKS];
  if (tools.some((tool) => resolveCliFlag(tool) === "codex"))
    directories.push(".codex/skills");
  checkSparseOutputs(skipped, [...outputs, ...extra], directories);
}

function taskOutputs(name: string): string[] {
  return [FILE_NAMES.PRD, FILE_NAMES.TASK_JSON].map(
    (file) => `${PATHS.TASKS}/${name}/${file}`,
  );
}

function developerOutputs(
  cwd: string,
  name: string | undefined,
  joiner: boolean,
): string[] {
  if (!name || fs.existsSync(path.join(cwd, PATHS.DEVELOPER_FILE))) return [];
  return [
    PATHS.DEVELOPER_FILE,
    `${PATHS.WORKSPACE}/${name}/index.md`,
    `${PATHS.WORKSPACE}/${name}/journal-1.md`,
    ...(joiner ? taskOutputs(`00-join-${slugifyDeveloperName(name)}`) : []),
  ];
}

function validatePrivateDeveloper(name: string | undefined): void {
  if (name && (/[/\\:\p{Cc}]/u.test(name) || name === "." || name === "..")) {
    throw new Error("Private developer name must be a single directory name");
  }
}

export async function init(options: InitOptions): Promise<void> {
  const offlineRegistrySelections: ResolvedOfflineRegistryResource[] = [];
  const canPrompt = Boolean(
    !options.yes && process.stdin.isTTY && process.stdout.isTTY,
  );
  // Refuse to run in $HOME — running here would scoop platform runtime data
  // (Claude/Codex/OpenCode session histories etc.) into the heap hash
  // manifest, and a subsequent `heap uninstall` would wipe it.
  if (isCwdHomedir() && !homedirBypassEnabled()) {
    console.error(chalk.red(homedirGuardMessage("init")));
    process.exit(1);
  }

  if (
    options.emptySpec &&
    (options.template || options.overwrite || options.append)
  ) {
    throw new Error(
      "--empty-spec cannot be combined with --template, --overwrite, or --append.",
    );
  }
  if (options.workspace !== undefined && options.monorepo === false) {
    throw new Error("--workspace cannot be combined with --no-monorepo.");
  }
  if (options.workspace !== undefined && !options.workspace.trim()) {
    throw new Error("--workspace requires an ext:<bundle>/<entry> reference.");
  }
  if (!options.private) {
    const registrySource = options.registry?.trim();
    const templateAlias = options.template?.trim();
    if (registrySource?.startsWith("ext:")) {
      if (templateAlias && isExtensionReference(templateAlias)) {
        throw new Error(
          `Spec extension reference "${templateAlias}" cannot be combined with --registry; personal extension specs are local and offline.`,
        );
      }
      if (options.template !== undefined && !templateAlias) {
        throw new Error("--template requires a non-empty Spec alias.");
      }
      if (options.emptySpec) {
        throw new Error("--empty-spec cannot be combined with --registry.");
      }
      options = { ...options, registry: registrySource };
      if (templateAlias) {
        const selection = resolveOfflineRegistryResource(
          registrySource,
          "spec",
          templateAlias,
        );
        offlineRegistrySelections.push(selection);
        options = {
          ...options,
          registry: undefined,
          template: selection.reference,
        };
      } else if (!canPrompt) {
        throw new Error(
          `Offline Spec registry "${registrySource}" requires --template <alias> in non-interactive init.`,
        );
      }
    }

    const workflowSource = options.workflowSource?.trim();
    const workflowAlias = options.workflow?.trim();
    if (workflowSource?.startsWith("ext:")) {
      if (workflowAlias && isExtensionReference(workflowAlias)) {
        throw new Error(
          `Workflow extension reference "${workflowAlias}" cannot be combined with --workflow-source.`,
        );
      }
      if (options.workflow !== undefined && !workflowAlias) {
        throw new Error("--workflow requires a non-empty Workflow alias.");
      }
      options = { ...options, workflowSource };
      if (workflowAlias) {
        const selection = resolveOfflineRegistryResource(
          workflowSource,
          "workflow",
          workflowAlias,
        );
        offlineRegistrySelections.push(selection);
        options = {
          ...options,
          workflow: selection.reference,
          workflowSource: undefined,
        };
      } else if (!canPrompt || options.frontendTools) {
        throw new Error(
          options.frontendTools
            ? `Offline Workflow registry "${workflowSource}" cannot be combined with --frontend-tools.`
            : `Offline Workflow registry "${workflowSource}" requires --workflow <alias> in non-interactive init.`,
        );
      }
    }
  }
  if (options.platform !== undefined) {
    if (!options.platform.trim()) {
      throw new Error("--platform requires an ext:<bundle>/<entry> reference.");
    }
    if (options.private) {
      throw new Error(
        "Project platform extensions are unavailable in Private mode because they write project files.",
      );
    }
    if (
      options.coreOnly ||
      options.withStatusline ||
      getInitToolChoices().some((tool) => options[tool.key])
    ) {
      throw new Error(
        "--platform cannot be combined with --core-only, a built-in platform flag, or --with-statusline.",
      );
    }
  }
  if (
    options.coreOnly &&
    (options.withStatusline ||
      getInitToolChoices().some((tool) => options[tool.key]))
  ) {
    throw new Error(
      "--core-only cannot be combined with a platform flag or --with-statusline.",
    );
  }
  let extensionSpecTemplate =
    options.template !== undefined &&
    isExtensionReference(options.template.trim())
      ? options.template.trim()
      : undefined;
  if (extensionSpecTemplate !== undefined) {
    if (options.registry !== undefined) {
      throw new Error(
        `Spec extension reference "${extensionSpecTemplate}" cannot be combined with --registry; personal extension specs are local and offline.`,
      );
    }
    if (options.overwrite) {
      throw new Error(
        "--overwrite is not supported with a personal extension spec template; existing files are preserved.",
      );
    }
  }
  let emptySpec = options.emptySpec ?? false;

  const cwd = process.cwd();
  // Only external Private may coexist with a plain team directory.
  // Check both entries before probing .heap/.private through a possible link.
  const alongsideTeam =
    options.private &&
    fs
      .lstatSync(path.join(cwd, ".trellis"), { throwIfNoEntry: false })
      ?.isDirectory() &&
    !fs.lstatSync(path.join(cwd, ".heap"), { throwIfNoEntry: false });
  if (!alongsideTeam) assertHeapProjectRoot(cwd);
  const legacy = !alongsideTeam && isPrivateProject(cwd);
  if (
    options.platform !== undefined &&
    (legacy || resolvePackTarget(cwd).status === "private")
  ) {
    throw new Error(
      "Project platform extensions are unavailable in Private mode because they write project files.",
    );
  }
  if (options.private && !legacy) {
    const { first, root } = probePrivateInit(cwd);
    const { user, assets, finish } = await preparePrivateInit(options, first);
    const plan: PrivateInitPlan = { version: 1, user, ...assets };
    if (options.append) plan.append = true;
    if (first) {
      const project = inspectProject(root);
      plan.mainline = project.mainline;
      plan.bootstrap = projectReview(project, user ?? "local");
      console.log(`Project stage: ${project.stage}`);
      if (plan.bootstrap)
        console.warn(
          chalk.yellow("Optional project review:"),
          ...project.issues,
        );
    }
    const packInteractive = Boolean(
      process.stdin.isTTY && process.stdout.isTTY && !options.yes,
    );
    const publishPack =
      options.pack || (first && packInteractive && !options.frontendTools)
        ? await prepareInitPack(options, packInteractive)
        : undefined;
    assertPrivateAssetsFresh(assets);
    const output = initializeRuntime(cwd, true, user, plan);
    if (publishPack) {
      try {
        await publishPack();
      } catch (error) {
        throw new Error(
          `Private initialization succeeded. Pack setup failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    finish(cwd, root, output);
    return;
  }
  let explicitExtensionSpec: ResolvedExtensionSpec | undefined;
  if (extensionSpecTemplate !== undefined) {
    explicitExtensionSpec = resolveExplicitExtensionSpec(extensionSpecTemplate);
  }
  if (options.installIntegrations) {
    throw new Error(
      "--install-integrations requires External Private (--private).",
    );
  }
  const isFirstInit = !fs.existsSync(path.join(cwd, DIR_NAMES.WORKFLOW));
  if (options.workspace !== undefined && !isFirstInit) {
    throw new Error(
      "Existing workspace configuration is preserved. Omit --workspace.",
    );
  }
  const packInteractive = canPrompt;
  const firstInteractive = isFirstInit && packInteractive;
  let publishPack: (() => Promise<void>) | undefined;
  initializeRuntime(cwd, false);
  const saveFrontendGuide = prepareFrontendGuide(cwd, options.frontendTools);
  options = {
    ...options,
    private: legacy,
  };
  // Captured here (before createWorkflowStructure + init_developer run) so
  // the three-branch dispatch at the bottom can tell "fresh clone joiner"
  // (.heap/ exists, .developer missing) apart from "creator first init".
  const hadDeveloperFileAtStart = fs.existsSync(
    path.join(cwd, DIR_NAMES.WORKFLOW, FILE_NAMES.DEVELOPER),
  );

  // Generate ASCII art banner dynamically using FIGlet "Rebel" font
  const banner = figlet.textSync("heap", { font: "Rebel" });
  console.log(chalk.cyan(`\n${banner.trimEnd()}`));
  console.log(chalk.gray("\n   AI-assisted development workflow framework\n"));

  // Set up proxy before any network calls
  const proxyUrl = setupProxy();
  if (proxyUrl) {
    console.log(chalk.gray(`   Using proxy: ${maskProxyUrl(proxyUrl)}\n`));
  }

  // Set write mode based on options
  let writeMode: WriteMode = "ask";
  if (options.force) {
    writeMode = "force";
    console.log(chalk.gray("Mode: Force overwrite existing files\n"));
  } else if (options.skipExisting) {
    writeMode = "skip";
    console.log(chalk.gray("Mode: Skip existing files\n"));
  } else if (options.yes) {
    // -y implies non-interactive: never prompt on conflicts. Default to skip
    // (preserve user files) — explicit --force is required to overwrite.
    writeMode = "skip";
    console.log(chalk.gray("Mode: Non-interactive (skip existing files)\n"));
  }
  setWriteMode(writeMode);

  // Detect developer name from git config or options
  let developerName = options.user;
  if (!developerName) {
    // Only detect from git if current directory is a git repo
    const isGitRepo = fs.existsSync(path.join(cwd, ".git"));
    if (isGitRepo) {
      try {
        developerName = execSync("git config user.name", {
          cwd,
          encoding: "utf-8",
        }).trim();
      } catch {
        // Git not available or no user.name configured
      }
    }
  }

  if (developerName) {
    console.log(chalk.blue("👤 Developer:"), chalk.gray(developerName));
  }

  const { command: pythonCmd } = resolveSupportedPython();

  // ==========================================================================
  // Re-init fast path: skip full flow when .heap/ already exists
  // ==========================================================================

  // An empty tasks directory is normal. Recover a partial install (#204)
  // only without both task history and evidence of a completed installation.
  const tasksDir = path.join(cwd, PATHS.TASKS);
  const hasHistory =
    fs.existsSync(tasksDir) && fs.readdirSync(tasksDir).length > 0;
  const installed =
    fs.existsSync(path.join(cwd, PATHS.WORKFLOW_GUIDE_FILE)) &&
    fs.existsSync(path.join(cwd, PATHS.WORKFLOW, ".template-hashes.json"));
  const skipped = options.private ? [] : skippedPaths(cwd);
  const creatorSetup = !hasHistory && !installed;
  const project = creatorSetup ? inspectProject(cwd) : undefined;
  if (
    options.private &&
    options.monorepo &&
    options.workspace === undefined &&
    !detectMonorepo(cwd)
  ) {
    throw new Error("--monorepo requires a multi-package layout");
  }
  const hasTemplateRequest =
    !!options.template ||
    !!options.registry ||
    !!options.workflow ||
    isExtensionReference(options.workflowSource) ||
    emptySpec ||
    options.workspace !== undefined;

  if (
    !isFirstInit &&
    !options.force &&
    !options.skipExisting &&
    !creatorSetup &&
    !hasTemplateRequest
  ) {
    if (options.pack) {
      publishPack = await prepareInitPack(options, packInteractive);
    }
    const reinitPlatforms = await handleReinit(
      cwd,
      options,
      developerName,
      pythonCmd,
      skipped,
    );
    if (reinitPlatforms !== null) {
      // Git checkouts can omit the empty tasks directory.
      fs.mkdirSync(tasksDir, { recursive: true });
      saveFrontendGuide?.();
      if (publishPack) {
        try {
          await publishPack();
        } catch (error) {
          throw new Error(
            `Project initialization succeeded. Pack setup failed: ${error instanceof Error ? error.message : String(error)}${reinitPlatforms.length ? ". Project platforms were not applied." : ""}`,
          );
        }
      }
      applyInitPlatforms(cwd, reinitPlatforms);
      showSharedReady(options.private ? "Private" : "Shared");
      return;
    }
    // A null result means the user chose full re-initialization.
  }

  // Full reinitialization always refreshes the receipt. Check it before any
  // registry download, template overwrite, or version-file mutation.
  if (isFirstInit) preflightInitialHashes(cwd);
  else preflightHashes(cwd);

  if (!developerName && !options.yes) {
    // Ask for developer name if not detected and not in yes mode
    console.log(
      chalk.gray(
        "\nheap supports team collaboration - each developer has their own\n" +
          `workspace directory (${PATHS.WORKSPACE}/{name}/) to track AI sessions.\n` +
          "Tip: Usually this is your git username (git config user.name).\n",
      ),
    );
    developerName = await askInput("Your name: ");
    while (!developerName) {
      console.log(chalk.yellow("Name is required"));
      developerName = await askInput("Your name: ");
    }
    console.log(chalk.blue("👤 Developer:"), chalk.gray(developerName));
  }

  if (firstInteractive && !options.private) {
    console.log(chalk.bold("\nHeap · Shared · Project files in .heap/\n"));
  }

  // Detect project type (silent - no output)
  const detectedType = detectProjectType(cwd);

  // Parse custom registry source early (needed by both monorepo + single-repo flows)
  let registry: RegistrySource | undefined;
  let registrySourceForConfig: string | undefined;
  if (
    options.registry &&
    !emptySpec &&
    !isExtensionReference(options.registry)
  ) {
    try {
      registry = parseRegistrySource(options.registry);
      registrySourceForConfig = options.registry;
    } catch (error) {
      if (options.private) throw error;
      console.log(
        chalk.red(
          error instanceof Error ? error.message : "Invalid registry source",
        ),
      );
      return;
    }
  }

  const remoteSpecTemplateRequest =
    options.template !== undefined && extensionSpecTemplate === undefined;
  if (
    options.private &&
    !emptySpec &&
    (registry || remoteSpecTemplateRequest)
  ) {
    throw new Error(
      "Private init cannot preflight remote spec writes. Use local specs or --empty-spec.",
    );
  }

  // Determine template strategy from flags (needed before monorepo template downloads)
  let templateStrategy: TemplateStrategy = "skip";
  if (options.overwrite) {
    templateStrategy = "overwrite";
  } else if (options.append) {
    templateStrategy = "append";
  }

  const projectType: ProjectType =
    detectedType === "unknown" ? "fullstack" : detectedType;
  const { tools, platforms: projectPlatforms } = await selectTools(
    cwd,
    options,
  );
  if (skipped.length) {
    protectInit(cwd, options, tools, skipped, [
      FILE_NAMES.AGENTS,
      ".heap/.version",
      ".heap/.template-hashes.json",
      ...workflowOutputs(),
      ...developerOutputs(cwd, developerName, !creatorSetup),
      ...(project?.mainline ? [".heap/mainline.md"] : []),
      ...(project?.issues.length ? taskOutputs(BOOTSTRAP_TASK_NAME) : []),
    ]);
  }

  // Registry downloads bypass writeFile's recorder; use the installer's
  // exact written paths instead of inferring ownership from directory scans.
  let globalSpecFiles: string[] = [];
  const packageSpecFiles = new Map<string, string>();
  const packageSpecRoots = new Set<string>();
  let clearPackageSpecRoots = false;
  const packageSpecRoot = (destDir: string): string => {
    const root = toPosix(path.relative(cwd, destDir));
    if (!isValidPackageSpecRoot(root))
      throw new Error(`Invalid package spec path: ${root}`);
    return root;
  };
  const guardPackageAppend = (destDir: string): void => {
    if (templateStrategy !== "append") return;
    try {
      if (fs.lstatSync(destDir).isSymbolicLink()) {
        throw new Error(
          `Cannot append into a symlinked package spec directory: ${destDir}`,
        );
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  };
  const recordPackageDownload = (
    destDir: string,
    root: string,
    existed: boolean,
    result: { success: boolean; skipped?: boolean; writtenFiles?: string[] },
  ): void => {
    if (!result.success || result.skipped) return;
    if (templateStrategy === "overwrite") {
      const overwrittenRoot = new Set([root]);
      const realRoot = fs.existsSync(destDir) ? fs.realpathSync(destDir) : null;
      for (const file of packageSpecFiles.keys()) {
        if (!isPackageSpecPath(file, overwrittenRoot)) continue;
        const filePath = path.join(cwd, file);
        if (!fs.existsSync(filePath) || !realRoot) {
          packageSpecFiles.delete(file);
          continue;
        }
        const relative = path.relative(realRoot, fs.realpathSync(filePath));
        if (
          relative !== ".." &&
          !relative.startsWith(`..${path.sep}`) &&
          !path.isAbsolute(relative)
        ) {
          packageSpecFiles.delete(file);
        }
      }
    }
    let written = false;
    for (const file of result.writtenFiles ?? []) {
      const relativePath = toPosix(path.relative(cwd, file));
      packageSpecFiles.set(
        relativePath,
        fs.readFileSync(path.join(cwd, relativePath), "utf-8"),
      );
      written = true;
    }
    if (written || !existed || templateStrategy === "overwrite")
      packageSpecRoots.add(root);
  };

  // ==========================================================================
  // First-time interactive order: hosts -> Workflow -> Spec -> Pack
  // ==========================================================================

  let workflowIdInput = options.workflow?.trim();
  let workflowSourceInput = options.workflowSource;
  let selectedWorkflowTemplate: ResolvedWorkflowTemplate | undefined;
  if (
    !workflowIdInput &&
    !saveFrontendGuide &&
    ((firstInteractive && !workflowSourceInput) ||
      (packInteractive && isExtensionReference(workflowSourceInput)))
  ) {
    const selected = await chooseWorkflow(options);
    if (selected.workflow !== undefined)
      workflowIdInput = selected.workflow.trim();
    if (selected.workflowSource !== undefined)
      workflowSourceInput = selected.workflowSource;
    else if (isExtensionReference(workflowSourceInput))
      workflowSourceInput = undefined;
    selectedWorkflowTemplate = selected.workflowTemplate;
  }

  // Lock the selected workflow snapshot before any Spec/Pack prompt or
  // external download can run. Explicit selections are locked here too.
  const workflowId =
    workflowIdInput && workflowIdInput.length > 0
      ? workflowIdInput
      : NATIVE_WORKFLOW_ID;
  if (
    !selectedWorkflowTemplate &&
    (workflowId !== NATIVE_WORKFLOW_ID || workflowSourceInput)
  ) {
    selectedWorkflowTemplate = await resolveWorkflowTemplate(workflowId, {
      source: workflowSourceInput,
    });
  }
  let workflowMdOverride: string | undefined;
  if (selectedWorkflowTemplate) {
    if (
      selectedWorkflowTemplate.id !== NATIVE_WORKFLOW_ID ||
      selectedWorkflowTemplate.source !== "bundled"
    ) {
      workflowMdOverride = selectedWorkflowTemplate.content;
      console.log(
        chalk.blue(
          `🧭 Using workflow template: ${chalk.cyan(selectedWorkflowTemplate.id)}`,
        ),
      );
    }
  }
  const assertSelectedWorkflowFresh = (): void => {
    if (selectedWorkflowTemplate) {
      assertWorkflowTemplateFresh(selectedWorkflowTemplate);
    }
    for (const selection of offlineRegistrySelections) {
      if (selection.kind === "workflow")
        assertOfflineRegistryResourceFresh(selection);
    }
  };

  let monorepoPackages: DetectedPackage[] | undefined;
  let verifyWorkspace: (() => void) | undefined;
  let remoteSpecPackages: Set<string> | undefined;
  let emptySpecPackages: Set<string> | undefined;
  let protectSpecPaths = false;
  let selectedTemplate: string | null = null;
  let fetchedTemplates: SpecTemplate[] = [];
  let registryBackend: RegistryBackend | undefined;
  let registryIndexIsMissing = false;
  let specSelectionHandled = false;
  const packageTasks: PackageDownloadTask[] = [];
  let singleExtensionSpec: ResolvedExtensionSpec | undefined;
  const extensionSpecTargets: ExtensionSpecTarget[] = [];
  const addSingleExtensionSpec = (spec: ResolvedExtensionSpec): void => {
    singleExtensionSpec = spec;
    extensionSpecTargets.push({ root: PATHS.SPEC, spec });
  };

  if (options.workspace !== undefined) {
    const selected = selectExplicitWorkspace(cwd, options.workspace);
    monorepoPackages = selected.packages;
    verifyWorkspace = selected.verify;
  } else if (options.monorepo !== false) {
    // options.monorepo: true = --monorepo, false = --no-monorepo, undefined = auto
    const detected = detectMonorepo(cwd);

    if (options.monorepo === true && !detected) {
      console.log(
        chalk.red(
          "Error: --monorepo specified but no multi-package layout detected.",
        ),
      );
      console.log("");
      console.log(chalk.gray("Checked:"));
      console.log(chalk.gray("  ✗ pnpm-workspace.yaml"));
      console.log(chalk.gray("  ✗ package.json workspaces"));
      console.log(chalk.gray("  ✗ Cargo.toml [workspace]"));
      console.log(chalk.gray("  ✗ go.work"));
      console.log(chalk.gray("  ✗ pyproject.toml [tool.uv.workspace]"));
      console.log(chalk.gray("  ✗ .gitmodules"));
      console.log(chalk.gray("  ✗ sibling .git directories (need ≥ 2)"));
      console.log("");
      console.log("To configure manually, add to .heap/config.yaml:");
      console.log("");
      console.log(chalk.cyan("  packages:"));
      console.log(chalk.cyan("    frontend:"));
      console.log(chalk.cyan("      path: ./frontend"));
      console.log(chalk.cyan("      git: true       # if it has its own .git"));
      console.log(chalk.cyan("    backend:"));
      console.log(chalk.cyan("      path: ./backend"));
      console.log(chalk.cyan("      git: true"));
      return;
    }

    if (options.monorepo === true || options.yes) {
      if (detected?.length) monorepoPackages = validateInitPackages(detected);
    } else if (firstInteractive) {
      const selected = await chooseInitWorkspace(cwd, detected);
      monorepoPackages = selected?.packages;
      verifyWorkspace = selected?.verify;
    } else if (detected?.length && (await chooseMonorepo(detected))) {
      monorepoPackages = validateInitPackages(detected);
    }
  }

  if (monorepoPackages) {
    remoteSpecPackages = new Set<string>();
    emptySpecPackages = new Set<string>();
    for (const pkg of monorepoPackages) {
      packageSpecRoot(path.join(cwd, PATHS.SPEC, sanitizePkgName(pkg.name)));
    }
    if (!isFirstInit) preflightMonorepoConfig(cwd, writeMode);
  }

  if (isExtensionReference(options.registry)) {
    const registryReference = options.registry;
    if (options.template !== undefined) {
      throw new Error(
        "An offline Spec registry source cannot be combined with a direct template after resolution.",
      );
    }
    if (!packInteractive) {
      throw new Error(
        `Offline Spec registry "${registryReference}" requires --template <alias> in non-interactive init.`,
      );
    }
    const selection = await chooseOfflineRegistrySpec(registryReference);
    offlineRegistrySelections.push(selection);
    extensionSpecTemplate = selection.reference;
    explicitExtensionSpec = resolveExplicitExtensionSpec(selection.reference);
    options = {
      ...options,
      registry: undefined,
      template: selection.reference,
    };
  }

  const packageDest = (pkg: DetectedPackage): string =>
    path.join(cwd, PATHS.SPEC, sanitizePkgName(pkg.name));
  const queuePackageSelection = (
    pkg: DetectedPackage,
    selection: CustomRegistrySelection,
  ): void => {
    protectSpecPaths = true;
    remoteSpecPackages?.add(sanitizePkgName(pkg.name));
    const destDir = packageDest(pkg);
    const root = packageSpecRoot(destDir);
    packageTasks.push(
      selection.direct
        ? {
            pkg,
            destDir,
            root,
            kind: "direct",
            registry: selection.registry,
            backend: selection.backend,
          }
        : {
            pkg,
            destDir,
            root,
            kind: "template",
            registry: selection.registry,
            backend: selection.backend,
            templateId: selection.template?.id,
            template: selection.template,
          },
    );
  };

  const addPackageExtensionSpec = (
    pkg: DetectedPackage,
    spec: ResolvedExtensionSpec,
  ): void => {
    protectSpecPaths = true;
    const name = sanitizePkgName(pkg.name);
    remoteSpecPackages?.add(name);
    extensionSpecTargets.push({
      root: `${PATHS.SPEC}/${name}`,
      spec,
    });
  };

  const hasExplicitSpec =
    options.emptySpec !== undefined ||
    options.template !== undefined ||
    options.registry !== undefined ||
    Boolean(options.append) ||
    Boolean(options.overwrite);
  const configuredRegistry = loadSpecRegistryConfig(cwd);
  const useNewSpecFlow =
    firstInteractive &&
    !hasExplicitSpec &&
    !configuredRegistry &&
    !saveFrontendGuide;

  if (useNewSpecFlow) {
    specSelectionHandled = true;
    const detectorMatches = getSpecDetectorMatches(cwd);
    if (monorepoPackages) {
      const specChoice = await chooseSpecChoice(true, detectorMatches);
      if (specChoice.mode === "empty") {
        emptySpec = true;
      } else if (specChoice.mode === "custom") {
        const selection = await selectCustomRegistrySpec();
        for (const pkg of monorepoPackages) {
          queuePackageSelection(pkg, selection);
        }
      } else if (specChoice.mode === "packages") {
        const choices = new Map<string, string>();
        for (const pkg of monorepoPackages) {
          const choice = await choosePackageSpecChoice(pkg.name, pkg.path);
          choices.set(pkg.name, choice.mode);
          const name = sanitizePkgName(pkg.name);
          if (choice.mode === "empty") {
            emptySpecPackages?.add(name);
          } else if (choice.mode === "custom") {
            const selection = await selectCustomRegistrySpec();
            remoteSpecPackages?.add(name);
            queuePackageSelection(pkg, selection);
          } else if (choice.mode === "extension") {
            addPackageExtensionSpec(pkg, choice.spec);
          }
        }
        if ([...choices.values()].every((choice) => choice === "empty")) {
          emptySpec = true;
        }
      } else if (specChoice.mode === "extension") {
        protectSpecPaths = true;
        for (const pkg of monorepoPackages) {
          addPackageExtensionSpec(pkg, specChoice.spec);
        }
      }
    } else {
      const specChoice = await chooseSpecChoice(false, detectorMatches);
      if (specChoice.mode === "packages")
        throw new Error("Packages require monorepo mode.");
      if (specChoice.mode === "empty") {
        emptySpec = true;
      } else if (specChoice.mode === "custom") {
        const selection = await selectCustomRegistrySpec();
        registry = selection.registry;
        registrySourceForConfig = selection.registrySource;
        registryBackend = selection.backend;
        if (selection.direct) {
          registryIndexIsMissing = true;
        } else if (selection.template) {
          selectedTemplate = selection.template.id;
          fetchedTemplates = [selection.template];
        }
      } else if (specChoice.mode === "extension") {
        addSingleExtensionSpec(specChoice.spec);
      }
    }
  }

  if (monorepoPackages && !useNewSpecFlow) {
    if (!emptySpec && !options.yes && !options.template && !saveFrontendGuide) {
      const { specMode } = await inquirer.prompt<{ specMode: string }>([
        {
          type: "list",
          name: "specMode",
          message: "Spec setup for this monorepo:",
          choices: [
            { name: "Choose a source for each package", value: "packages" },
            {
              name: "Empty spec (skip all spec scaffolding)",
              value: EMPTY_SPEC_VALUE,
            },
          ],
          default: "packages",
        },
      ]);
      emptySpec = specMode === EMPTY_SPEC_VALUE;
    }

    // Old per-package template selection (preserved for explicit flags and
    // successful re-initialization flows). Downloads are queued until all
    // remaining choices have completed.
    if (!emptySpec && !options.yes && !options.template && !saveFrontendGuide) {
      for (const pkg of monorepoPackages) {
        const { specSource } = await inquirer.prompt<{
          specSource: string;
        }>([
          {
            type: "list",
            name: "specSource",
            message: `Spec source for ${pkg.name} (${pkg.path}):`,
            choices: [
              { name: "From scratch (heap default)", value: "blank" },
              { name: "Download remote template", value: "remote" },
            ],
            default: "blank",
          },
        ]);

        if (specSource === "remote") {
          if (options.private)
            throw new Error(
              "Private init cannot preflight remote package spec writes. Choose local specs.",
            );
          protectSpecPaths = true;
          const destDir = packageDest(pkg);
          const root = packageSpecRoot(destDir);
          console.log(chalk.blue(`📦 Select template for ${pkg.name}...`));
          let pkgRegistry = registry;
          if (!pkgRegistry) {
            const { registrySource: customSource } = await inquirer.prompt<{
              registrySource: string;
            }>([
              {
                type: "input",
                name: "registrySource",
                message:
                  "Enter registry source (e.g., gh:myorg/myrepo/specs), or press Enter to skip:",
              },
            ]);
            const source = customSource?.trim();
            if (!source) {
              console.log(
                chalk.gray("   Skipping spec generation for this package."),
              );
              continue;
            }
            try {
              pkgRegistry = parseRegistrySource(source);
            } catch (error) {
              console.log(
                chalk.red(
                  error instanceof Error
                    ? error.message
                    : "Invalid registry source",
                ),
              );
              console.log(
                chalk.gray("   Skipping spec generation for this package."),
              );
              continue;
            }
          }
          const probeResult = await probeRegistryIndex(
            `${pkgRegistry.rawBaseUrl}/index.json`,
            pkgRegistry,
          );
          if (probeResult.error) {
            console.log(chalk.yellow(`   ${probeResult.error.message}`));
            console.log(
              chalk.gray("   Skipping spec generation for this package."),
            );
            continue;
          }
          if (probeResult.isNotFound) {
            packageTasks.push({
              pkg,
              destDir,
              root,
              kind: "direct",
              registry: pkgRegistry,
              backend: probeResult.backend,
            });
            remoteSpecPackages?.add(sanitizePkgName(pkg.name));
            continue;
          }
          const templates = probeResult.templates;
          const specTemplates = templates
            .filter((t) => t.type === "spec")
            .map((t) => ({
              name: `${t.id} (${t.name})`,
              value: t.id,
            }));

          if (specTemplates.length > 0) {
            const { templateId } = await inquirer.prompt<{
              templateId: string;
            }>([
              {
                type: "list",
                name: "templateId",
                message: `Select template for ${pkg.name}:`,
                choices: specTemplates,
              },
            ]);

            packageTasks.push({
              pkg,
              destDir,
              root,
              kind: "template",
              registry: pkgRegistry,
              backend: probeResult.backend,
              templateId,
              template: templates.find((t) => t.id === templateId),
            });
            remoteSpecPackages?.add(sanitizePkgName(pkg.name));
          } else {
            console.log(
              chalk.gray(
                "   No spec templates available in that registry. Skipping.",
              ),
            );
          }
        }
      }
    } else if (!emptySpec && options.template) {
      if (extensionSpecTemplate !== undefined) {
        if (!explicitExtensionSpec) {
          throw new Error(
            `Spec extension reference "${extensionSpecTemplate}" could not be resolved.`,
          );
        }
        protectSpecPaths = true;
        for (const pkg of monorepoPackages) {
          addPackageExtensionSpec(pkg, explicitExtensionSpec);
        }
      } else {
        if (!registry) {
          throw new Error(
            `Template "${options.template}" requires an explicit registry source. Use --registry <source> --template ${options.template} to download it.`,
          );
        }
        protectSpecPaths = true;
        // --template as default for all packages
        for (const pkg of monorepoPackages) {
          const destDir = packageDest(pkg);
          packageTasks.push({
            pkg,
            destDir,
            root: packageSpecRoot(destDir),
            kind: "template",
            registry,
            templateId: options.template,
          });
          remoteSpecPackages?.add(sanitizePkgName(pkg.name));
        }
      }
    }
  }

  if (monorepoPackages && skipped.length && !emptySpec) {
    // Registry contents are unknown until installation. Reserve only package
    // destinations that may receive a downloaded tree.
    const remote = !!options.template || (!options.yes && !saveFrontendGuide);
    checkSparseOutputs(skipped, [
      ...localSpecTemplates(
        projectType,
        monorepoPackages,
        undefined,
        emptySpecPackages,
      ).map((doc) => doc.name),
      ...(remote
        ? monorepoPackages.map(
            (pkg) => `${PATHS.SPEC}/${sanitizePkgName(pkg.name)}`,
          )
        : []),
    ]);
  }

  // ==========================================================================
  // Template Selection (single-repo only; monorepo handles templates above)
  // ==========================================================================

  if (emptySpec || monorepoPackages) {
    // Monorepo: template selection already handled above
  } else if (options.template) {
    if (extensionSpecTemplate !== undefined) {
      if (!explicitExtensionSpec) {
        throw new Error(
          `Spec extension reference "${extensionSpecTemplate}" could not be resolved.`,
        );
      }
      addSingleExtensionSpec(explicitExtensionSpec);
    } else {
      // Template specified via --template flag
      selectedTemplate = options.template;
      if (registry) {
        const probeResult = await probeRegistryIndex(
          `${registry.rawBaseUrl}/index.json`,
          registry,
        );
        registryBackend = probeResult.backend;
        if (probeResult.error) {
          console.log(chalk.red(`Error: ${probeResult.error.message}`));
          return;
        }
        if (probeResult.isNotFound) {
          console.log(
            chalk.red(
              "Error: Registry has no index.json. Remove --template to use direct download mode.",
            ),
          );
          return;
        }
        fetchedTemplates = probeResult.templates;
      }
    }
  } else if (!options.yes && !saveFrontendGuide && !specSelectionHandled) {
    // Interactive mode: show template selection
    let templates: SpecTemplate[] = [];
    let registryProbeNotFound = false;
    let registryProbeError: Error | undefined;
    if (registry) {
      const timeoutSec = TIMEOUTS.INDEX_FETCH_MS / 1000;
      const sourceLabel = registry.gigetSource;
      console.log(
        chalk.gray(`   Fetching available templates from ${sourceLabel}`),
      );
      let elapsed = 0;
      const ticker = setInterval(() => {
        elapsed++;
        process.stdout.write(
          `\r${chalk.gray(`   Loading... ${elapsed}s/${timeoutSec}s`)}`,
        );
      }, 1000);
      process.stdout.write(chalk.gray(`   Loading... 0s/${timeoutSec}s`));
      const probeResult = await probeRegistryIndex(
        `${registry.rawBaseUrl}/index.json`,
        registry,
      );
      templates = probeResult.templates;
      registryProbeNotFound = probeResult.isNotFound;
      registryProbeError = probeResult.error;
      registryBackend = probeResult.backend;
      clearInterval(ticker);
      process.stdout.write("\r\x1b[2K");
    }
    fetchedTemplates = templates;

    if (templates.length === 0 && registry && registryProbeNotFound) {
      const { registryChoice } = await inquirer.prompt<{
        registryChoice: string;
      }>([
        {
          type: "list",
          name: "registryChoice",
          message: "This registry has no template index:",
          choices: [
            { name: "Download the registry directly", value: "direct" },
            {
              name: "Empty spec (skip all spec scaffolding)",
              value: EMPTY_SPEC_VALUE,
            },
          ],
          default: "direct",
        },
      ]);
      emptySpec = registryChoice === EMPTY_SPEC_VALUE;
      if (!emptySpec) registryIndexIsMissing = true;
      console.log(
        chalk.gray(
          emptySpec
            ? "   Continuing with empty spec."
            : "   No index.json found at registry. Will download as direct spec template.",
        ),
      );
    } else if (templates.length === 0 && registry) {
      console.log(
        chalk.yellow(
          `   ${registryProbeError?.message ?? "Could not reach registry."}`,
        ),
      );
      const { registryChoice } = await inquirer.prompt<{
        registryChoice: string;
      }>([
        {
          type: "list",
          name: "registryChoice",
          message: "How would you like to continue?",
          choices: [
            { name: "Abort initialization", value: "abort" },
            {
              name: "Empty spec (skip all spec scaffolding)",
              value: EMPTY_SPEC_VALUE,
            },
          ],
          default: "abort",
        },
      ]);
      if (registryChoice !== EMPTY_SPEC_VALUE) return;
      emptySpec = true;
    }

    if (templates.length > 0 || !registry) {
      // Build template choices
      const specTemplates = templates
        .filter((t) => t.type === "spec")
        .map((t) => ({
          name: `${t.id} (${t.name})`,
          value: t.id,
        }));

      const templateChoices = registry
        ? [
            ...specTemplates,
            {
              name: "Empty spec (skip all spec scaffolding)",
              value: EMPTY_SPEC_VALUE,
            },
          ]
        : [
            {
              name: "from scratch (default)",
              value: "blank",
            },
            ...specTemplates,
            {
              name: "custom (enter a registry source)",
              value: "__custom__",
            },
            {
              name: "Empty spec (skip all spec scaffolding)",
              value: EMPTY_SPEC_VALUE,
            },
          ];

      // Loop to allow returning from custom source input back to the picker
      let templatePicked = false;
      while (templateChoices.length > 0 && !templatePicked) {
        const templateAnswer = await inquirer.prompt<{ template: string }>([
          {
            type: "list",
            name: "template",
            message: "Select a spec template:",
            choices: templateChoices,
            default: registry
              ? (specTemplates[0]?.value ?? EMPTY_SPEC_VALUE)
              : "blank",
          },
        ]);

        if (templateAnswer.template === "__custom__") {
          // Prompt for custom registry source (empty → back to picker)
          const customSource = await askInput(
            "Enter registry source (e.g., gh:myorg/myrepo/specs), or press Enter to go back: ",
          );
          if (!customSource) {
            continue; // Back to picker
          }
          try {
            registry = parseRegistrySource(customSource);
            registrySourceForConfig = customSource;
            fetchedTemplates = []; // Reset so direct-download guard works correctly
            // Probe index.json to detect marketplace vs direct download
            const customIndexUrl = `${registry.rawBaseUrl}/index.json`;
            console.log(
              chalk.gray(
                `   Checking for templates at ${registry.gigetSource}...`,
              ),
            );
            const customProbe = await probeRegistryIndex(
              customIndexUrl,
              registry,
            );
            const customTemplates = customProbe.templates;
            registryBackend = customProbe.backend;
            if (customTemplates.length > 0) {
              // Marketplace mode: show picker with custom templates
              fetchedTemplates = customTemplates;
              const customChoices = [
                ...customTemplates
                  .filter((t) => t.type === "spec")
                  .map((t) => ({ name: `${t.id} (${t.name})`, value: t.id })),
                {
                  name: "Empty spec (skip all spec scaffolding)",
                  value: EMPTY_SPEC_VALUE,
                },
              ];
              {
                const customAnswer = await inquirer.prompt<{
                  template: string;
                }>([
                  {
                    type: "list",
                    name: "template",
                    message: "Select a spec template:",
                    choices: customChoices,
                  },
                ]);
                if (customAnswer.template === EMPTY_SPEC_VALUE) {
                  emptySpec = true;
                } else {
                  selectedTemplate = customAnswer.template;

                  // Check if spec directory already exists and ask what to do
                  const specDir = path.join(cwd, PATHS.SPEC);
                  if (
                    fs.existsSync(specDir) &&
                    !options.overwrite &&
                    !options.append
                  ) {
                    const actionAnswer = await inquirer.prompt<{
                      action: TemplateStrategy;
                    }>([
                      {
                        type: "list",
                        name: "action",
                        message: `Directory ${PATHS.SPEC} already exists. What do you want to do?`,
                        choices: [
                          { name: "Skip (keep existing)", value: "skip" },
                          {
                            name: "Overwrite (replace all)",
                            value: "overwrite",
                          },
                          {
                            name: "Append (add missing files only)",
                            value: "append",
                          },
                        ],
                        default: "skip",
                      },
                    ]);
                    templateStrategy = actionAnswer.action;
                  }
                }
              }
              templatePicked = true;
            } else if (customProbe.isNotFound) {
              const { registryChoice } = await inquirer.prompt<{
                registryChoice: string;
              }>([
                {
                  type: "list",
                  name: "registryChoice",
                  message: "This registry has no template index:",
                  choices: [
                    { name: "Download the registry directly", value: "direct" },
                    {
                      name: "Empty spec (skip all spec scaffolding)",
                      value: EMPTY_SPEC_VALUE,
                    },
                  ],
                  default: "direct",
                },
              ]);
              emptySpec = registryChoice === EMPTY_SPEC_VALUE;
              if (!emptySpec) registryIndexIsMissing = true;
              templatePicked = true;
            } else {
              // Transient error (not 404) — loop back, don't misclassify
              console.log(
                chalk.yellow(
                  `   ${customProbe.error?.message ?? "Could not reach registry. Try again or enter a different source."}`,
                ),
              );
              registry = undefined; // Reset so we don't fall through to direct download
              registrySourceForConfig = undefined;
            }
          } catch (error) {
            console.log(
              chalk.red(
                error instanceof Error
                  ? error.message
                  : "Invalid registry source",
              ),
            );
            // Loop back to picker
          }
        } else {
          templatePicked = true;
          if (templateAnswer.template === EMPTY_SPEC_VALUE) {
            emptySpec = true;
          } else if (
            templateAnswer.template &&
            templateAnswer.template !== "blank"
          ) {
            selectedTemplate = templateAnswer.template;

            // Check if spec directory already exists and ask what to do
            const specDir = path.join(cwd, PATHS.SPEC);
            if (
              fs.existsSync(specDir) &&
              !options.overwrite &&
              !options.append
            ) {
              const actionAnswer = await inquirer.prompt<{
                action: TemplateStrategy;
              }>([
                {
                  type: "list",
                  name: "action",
                  message: `Directory ${PATHS.SPEC} already exists. What do you want to do?`,
                  choices: [
                    { name: "Skip (keep existing)", value: "skip" },
                    { name: "Overwrite (replace all)", value: "overwrite" },
                    {
                      name: "Append (add missing files only)",
                      value: "append",
                    },
                  ],
                  default: "skip",
                },
              ]);
              templateStrategy = actionAnswer.action;
            }
          }
        }
      }
    }
  }
  if (emptySpec && (options.overwrite || options.append)) {
    throw new Error(
      "Empty spec cannot be combined with --overwrite or --append.",
    );
  }
  // -y mode with --registry (no --template): probe index.json to detect mode.
  // Also covers monorepo cases where per-package selection was handled but no top-level template was chosen.
  if (
    !emptySpec &&
    registry &&
    !selectedTemplate &&
    !options.template &&
    fetchedTemplates.length === 0 &&
    !registryIndexIsMissing &&
    (options.yes || Boolean(monorepoPackages))
  ) {
    const probeResult = await probeRegistryIndex(
      `${registry.rawBaseUrl}/index.json`,
      registry,
    );
    registryBackend = probeResult.backend;
    if (probeResult.templates.length > 0) {
      if (options.yes) {
        // Marketplace mode requires interactive selection — can't auto-select
        console.log(
          chalk.red(
            "Error: Registry is a marketplace with multiple templates. " +
              "Use --template <id> to specify which one, or remove -y for interactive selection.",
          ),
        );
        return;
      }
      // Interactive/monorepo: index exists; template selection happens elsewhere.
    } else if (probeResult.isNotFound) {
      // No index.json → proceed with direct download (fetchedTemplates stays empty)
      registryIndexIsMissing = true;
    } else {
      // Transient error (not 404) — abort, don't misclassify as direct-download
      console.log(
        chalk.red(
          `Error: ${probeResult.error?.message ?? "Could not reach registry. Check your connection and try again."}`,
        ),
      );
      return;
    }
  }

  if (
    !emptySpec &&
    !selectedTemplate &&
    registry &&
    registryIndexIsMissing &&
    fetchedTemplates.length === 0 &&
    !options.yes &&
    !options.overwrite &&
    !options.append &&
    fs.existsSync(path.join(cwd, PATHS.SPEC))
  ) {
    const actionAnswer = await inquirer.prompt<{
      action: TemplateStrategy;
    }>([
      {
        type: "list",
        name: "action",
        message: `Directory ${PATHS.SPEC} already exists. What do you want to do?`,
        choices: [
          { name: "Skip (keep existing)", value: "skip" },
          { name: "Overwrite (replace all)", value: "overwrite" },
          { name: "Append (add missing files only)", value: "append" },
        ],
        default: "skip",
      },
    ]);
    templateStrategy = actionAnswer.action;
  }

  if (
    saveFrontendGuide &&
    ((!emptySpec &&
      (options.template ||
        options.registry ||
        selectedTemplate ||
        registry ||
        Boolean(remoteSpecPackages?.size))) ||
      (workflowIdInput && workflowIdInput !== NATIVE_WORKFLOW_ID))
  ) {
    throw new Error(
      "--frontend-tools requires local specs and the native workflow.",
    );
  }

  // Pack is the final first-time decision, after hosts, Workflow and Spec.
  if (
    !publishPack &&
    (options.pack || (isFirstInit && packInteractive && !options.frontendTools))
  ) {
    publishPack = await prepareInitPack(options, packInteractive);
  }

  assertSelectedWorkflowFresh();
  verifyInitPlatforms(cwd, projectPlatforms);
  const assertSelectedSpecsFresh = (): void => {
    verifyWorkspace?.();
    for (const target of extensionSpecTargets) {
      assertExtensionSpecFresh(target.spec);
    }
    for (const selection of offlineRegistrySelections) {
      if (selection.kind === "spec")
        assertOfflineRegistryResourceFresh(selection);
    }
  };
  assertSelectedSpecsFresh();
  let extensionWritePlan: ExtensionSpecWritePlan | undefined;
  if (extensionSpecTargets.length) {
    extensionWritePlan = planExtensionSpecWrites(cwd, extensionSpecTargets);
    if (skipped.length) {
      checkSparseOutputs(skipped, extensionSpecPlanPaths(extensionWritePlan));
    }
  }

  // ==========================================================================
  // Download Remote Templates (after all interactive choices)
  // ==========================================================================

  if (options.private && !emptySpec && (selectedTemplate || registry)) {
    throw new Error(
      "Private init cannot preflight remote spec writes. Choose local specs.",
    );
  }
  if (
    skipped.length &&
    !emptySpec &&
    !monorepoPackages &&
    !singleExtensionSpec
  ) {
    checkSparseOutputs(
      skipped,
      selectedTemplate || registry
        ? [PATHS.SPEC]
        : localSpecTemplates(projectType).map((doc) => doc.name),
    );
  }
  let useRemoteTemplate = false;
  let skipAllSpecTemplates = false;
  let registrySpecConfigToPersist: SpecRegistryConfig | null = null;

  for (const task of packageTasks) {
    const existed = fs.existsSync(task.destDir);
    guardPackageAppend(task.destDir);
    const result =
      task.kind === "direct"
        ? await downloadRegistryDirect(
            cwd,
            task.registry,
            templateStrategy,
            task.destDir,
            task.backend,
          )
        : await downloadTemplateById(
            cwd,
            task.templateId ?? "",
            templateStrategy,
            task.template,
            task.registry,
            task.destDir,
            task.backend,
          );
    if (result.unsafe) throw new Error(result.message);
    recordPackageDownload(task.destDir, task.root, existed, result);
    if (result.success) {
      console.log(chalk.green(`   ${result.message}`));
    } else {
      console.log(chalk.yellow(`   ${result.message}`));
      console.log(chalk.gray("   Skipping spec generation for this package."));
    }
  }

  if (!emptySpec && selectedTemplate) {
    protectSpecPaths = true;
    // Marketplace mode: download specific template by ID
    console.log(chalk.blue(`📦 Downloading template "${selectedTemplate}"...`));
    console.log(chalk.gray("   This may take a moment on slow connections."));

    // Find pre-fetched SpecTemplate to avoid double-fetch
    const prefetched = fetchedTemplates.find((t) => t.id === selectedTemplate);

    const specDirExisted = fs.existsSync(path.join(cwd, PATHS.SPEC));
    const result = await downloadTemplateById(
      cwd,
      selectedTemplate,
      templateStrategy,
      prefetched,
      registry,
      undefined,
      registryBackend,
    );

    if (result.unsafe) throw new Error(result.message);
    if (result.success) {
      if (result.skipped) {
        console.log(chalk.gray(`   ${result.message}`));
        skipAllSpecTemplates = true;
      } else {
        console.log(chalk.green(`   ${result.message}`));
        useRemoteTemplate = true;
        globalSpecFiles = result.writtenFiles ?? [];
        if (templateStrategy === "overwrite" || !specDirExisted) {
          packageSpecFiles.clear();
          packageSpecRoots.clear();
          clearPackageSpecRoots = true;
        }
        if (registry) {
          registrySpecConfigToPersist = {
            source: registrySourceForConfig ?? registry.gigetSource,
            template: selectedTemplate,
          };
        }
      }
    } else {
      console.log(chalk.yellow(`   ${result.message}`));
      console.log(chalk.gray("   Skipping spec generation."));
      skipAllSpecTemplates = true;
      const retryCmd = registry
        ? `heap init --registry ${registry.gigetSource} --template ${selectedTemplate}`
        : `heap init --template ${selectedTemplate}`;
      console.log(chalk.gray(`   You can retry later: ${retryCmd}`));
    }
  } else if (
    !emptySpec &&
    registry &&
    registryIndexIsMissing &&
    fetchedTemplates.length === 0
  ) {
    protectSpecPaths = true;
    // Direct download mode: registry has no index.json, download directory directly
    console.log(
      chalk.blue(`📦 Downloading spec from ${registry.gigetSource}...`),
    );
    console.log(chalk.gray("   This may take a moment on slow connections."));

    const specDirExisted = fs.existsSync(path.join(cwd, PATHS.SPEC));
    const result = await downloadRegistryDirect(
      cwd,
      registry,
      templateStrategy,
      undefined,
      registryBackend,
    );

    if (result.unsafe) throw new Error(result.message);
    if (result.success) {
      if (result.skipped) {
        console.log(chalk.gray(`   ${result.message}`));
        skipAllSpecTemplates = true;
      } else {
        console.log(chalk.green(`   ${result.message}`));
        useRemoteTemplate = true;
        globalSpecFiles = result.writtenFiles ?? [];
        if (templateStrategy === "overwrite" || !specDirExisted) {
          packageSpecFiles.clear();
          packageSpecRoots.clear();
          clearPackageSpecRoots = true;
        }
        registrySpecConfigToPersist = {
          source: registrySourceForConfig ?? registry.gigetSource,
        };
      }
    } else {
      console.log(chalk.yellow(`   ${result.message}`));
      console.log(chalk.gray("   Skipping spec generation."));
      skipAllSpecTemplates = true;
      console.log(
        chalk.gray(
          `   You can retry later: heap init --registry ${registry.gigetSource}`,
        ),
      );
    }
  }

  // ==========================================================================
  // Create Workflow Structure
  // ==========================================================================

  assertSelectedWorkflowFresh();
  assertSelectedSpecsFresh();
  verifyInitPlatforms(cwd, projectPlatforms);
  const previousRegistry = emptySpec ? loadSpecRegistryConfig(cwd) : null;
  if (options.private) {
    validatePrivateDeveloper(developerName);
    protectInit(cwd, options, tools);
  }
  // Record every successful write from here through createRootFiles. The
  // captured set is the source of truth for `.template-hashes.json`'s
  // platform/root entries — replacing the previous "walk every managed dir"
  // approach that swept user-owned runtime files into the manifest
  // (.codex/sessions/, .claude/projects/, pre-existing AGENTS.md).
  const writtenPaths = startRecordingWrites(cwd);
  try {
    // Create workflow structure with project type
    console.log(chalk.blue("📁 Creating workflow structure..."));
    await createWorkflowStructure(cwd, {
      projectType,
      skipRootAttributes: skipRootAttributes(skipped),
      skipSpecTemplates: useRemoteTemplate || Boolean(singleExtensionSpec),
      skipAllSpecTemplates: skipAllSpecTemplates || emptySpec,
      protectSpecPaths,
      packages: monorepoPackages,
      remoteSpecPackages,
      emptySpecPackages,
      workflowMdOverride,
      configIncludesMonorepo: isFirstInit && !!monorepoPackages?.length,
    });

    if (extensionWritePlan) {
      for (const item of extensionWritePlan.preserved) {
        console.log(
          chalk.gray(
            `  ○ Preserved existing spec (conflict): ${item.relative}`,
          ),
        );
      }
      writeExtensionSpecFiles(cwd, extensionWritePlan);
    }

    // Write version file for update tracking
    const versionPath = path.join(cwd, DIR_NAMES.WORKFLOW, ".version");
    fs.writeFileSync(versionPath, VERSION);

    // Configure selected tools by copying entire directories (dogfooding)
    for (const tool of tools) {
      const platformId = resolveCliFlag(tool);
      if (platformId) {
        console.log(
          chalk.blue(`📝 Configuring ${AI_TOOLS[platformId].name}...`),
        );
        await configurePlatform(platformId, cwd, {
          withStatusline: options.withStatusline,
        });
        if (platformId === "claude-code" && options.withStatusline) {
          console.log(
            chalk.gray("   ↳ heap statusLine installed (--with-statusline)"),
          );
        }
      }
    }
    const pythonPlatforms = getPlatformsWithPythonHooks();
    const hasSelectedPythonPlatform = pythonPlatforms.some((id) =>
      tools.includes(AI_TOOLS[id].cliFlag),
    );
    if (hasSelectedPythonPlatform) {
      logPythonAdaptationNotice(pythonCmd);
    }

    // Create root files (skip if exists)
    await createRootFiles(cwd);
  } finally {
    stopRecordingWrites();
  }

  // Stage evidence is user data. Save it outside the recorder before the
  // receipt makes subsequent init calls take the installed-project path.
  if (project) recordProjectStage(cwd, project, developerName);

  // Initialize template hashes for modification tracking
  const contentOverrides = codexAgentReceiptOverrides(cwd, writtenPaths);
  if (isFirstInit && monorepoPackages?.length) {
    contentOverrides.set(
      toPosix(path.join(DIR_NAMES.WORKFLOW, "config.yaml")),
      configYamlTemplate,
    );
  }
  const hashedCount = initializeHashes(cwd, {
    trackedPaths: writtenPaths,
    // Even fresh installs must exclude unrecorded mainline and private state.
    merge: true,
    contentOverrides,
  });

  // Project-specific config is not part of the template baseline. Apply it
  // after hashing so an update never treats these settings as pristine bytes.
  if (monorepoPackages) {
    writeMonorepoConfig(cwd, monorepoPackages);
    console.log(chalk.blue("📦 Monorepo packages written to config.yaml"));
  }
  if (registrySpecConfigToPersist) {
    writeSpecRegistryConfig(cwd, registrySpecConfigToPersist);
  } else if (previousRegistry) {
    const currentRegistry = loadSpecRegistryConfig(cwd);
    if (
      currentRegistry?.source !== previousRegistry.source ||
      currentRegistry.template !== previousRegistry.template
    ) {
      writeSpecRegistryConfig(cwd, previousRegistry);
    }
  }

  const specFilesToHash = new Map(packageSpecFiles);
  if (useRemoteTemplate) {
    for (const file of globalSpecFiles) {
      const relativePath = toPosix(path.relative(cwd, file));
      if (packageSpecFiles.has(relativePath)) continue;
      const content = fs.readFileSync(path.join(cwd, relativePath), "utf-8");
      specFilesToHash.set(relativePath, content);
    }
  }
  if (
    specFilesToHash.size > 0 ||
    packageSpecRoots.size > 0 ||
    clearPackageSpecRoots
  ) {
    updateHashes(cwd, specFilesToHash, {
      packageSpecRoots,
      clearPackageSpecRoots,
    });
  }
  if (hashedCount > 0) {
    console.log(
      chalk.gray(`📋 Tracking ${hashedCount} template files for updates`),
    );
  }

  // Non-native workflow is user-managed local content. Drop the
  // `.heap/workflow.md` hash entry so `heap update` classifies it as
  // modified and does not silently restore native bytes. See design.md
  // "Durable-state contract".
  if (workflowMdOverride !== undefined && workflowId !== NATIVE_WORKFLOW_ID) {
    removeHash(cwd, PATHS.WORKFLOW_GUIDE_FILE);
  }

  // Initialize developer identity (silent - no output)
  if (developerName) {
    try {
      const scriptPath = path.join(cwd, PATHS.SCRIPTS, "init_developer.py");
      if (options.private) {
        validatePrivateDeveloper(developerName);
        execFileSync(pythonCmd, [scriptPath, developerName], {
          cwd,
          stdio: "pipe",
        });
      } else
        execSync(`${pythonCmd} "${scriptPath}" "${developerName}"`, {
          cwd,
          stdio: "pipe", // Silent
        });
    } catch {
      // Silent failure - user can run init_developer.py manually
    }

    if (!creatorSetup && !hadDeveloperFileAtStart) {
      try {
        if (!createJoinerOnboardingTask(cwd, developerName, pythonCmd)) {
          console.warn(
            chalk.yellow("⚠ Failed to create joiner onboarding task"),
          );
        }
      } catch (err) {
        console.warn(
          chalk.yellow(
            `⚠ Joiner onboarding setup failed: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      }
    }
  }
  saveFrontendGuide?.();
  if (publishPack) {
    try {
      await publishPack();
    } catch (error) {
      throw new Error(
        `Shared project initialized. Pack setup failed: ${error instanceof Error ? error.message : String(error)}${projectPlatforms.length ? ". Project platforms were not applied." : ""}`,
      );
    }
  }
  applyInitPlatforms(cwd, projectPlatforms);
  showSharedReady(options.private ? "Private" : "Shared");
}

/**
 * Simple readline-based input (no flickering like inquirer)
 */
function askInput(prompt: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function createRootFiles(cwd: string): Promise<void> {
  const agentsPath = path.join(cwd, FILE_NAMES.AGENTS);

  // Whole-file overwrite and append are unsafe for existing managed or
  // ambiguous blocks. Leave ownership checks and block upgrades to update.
  const stat = fs.lstatSync(agentsPath, { throwIfNoEntry: false });
  if (stat) {
    if (!stat.isFile()) throw new Error("Cannot safely initialize AGENTS.md");
    const existing = fs.readFileSync(agentsPath);
    if (findHeapBlock(existing) !== undefined) {
      if (!existing.equals(Buffer.from(agentsMdContent))) {
        console.warn(
          chalk.yellow(
            "Preserved existing AGENTS.md markers. Review the blocks and run heap update.",
          ),
        );
      }
      return;
    }
  }

  const agentsWritten = await writeFile(agentsPath, agentsMdContent);
  if (agentsWritten) {
    console.log(chalk.blue("📄 Created AGENTS.md"));
  }
}
