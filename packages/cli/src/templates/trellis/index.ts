/**
 * Heap workflow templates
 *
 * These are GENERIC templates for user projects.
 * Do NOT use the Heap source project's own .trellis/ directory (which may be customized).
 *
 * Directory structure:
 *   trellis/
 *   ├── scripts/
 *   │   ├── __init__.py
 *   │   ├── common/           # Shared utilities (Python)
 *   │   └── *.py              # Main scripts (Python)
 *   ├── agents/                # Channel runtime agent definitions
 *   │   └── *.md               # Loaded by `heap channel spawn --agent <name>`
 *   ├── scripts-shell-archive/ # Archived shell scripts (for reference)
 *   ├── workflow.md           # Workflow guide
 *   ├── config.yaml            # Heap configuration
 *   ├── gitignore.txt         # .gitignore content
 *   └── gitattributes.txt     # project-root .gitattributes content
 */

import { createHash } from "node:crypto";
import { VERSION } from "../../constants/version.js";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function readTemplate(relativePath: string): string {
  return readFileSync(join(__dirname, relativePath), "utf-8");
}

// Python scripts - package init
export const scriptsInit = readTemplate("scripts/__init__.py");

// Python scripts - common
export const commonInit = readTemplate("scripts/common/__init__.py");
export const commonPaths = readTemplate("scripts/common/paths.py");
export const commonDeveloper = readTemplate("scripts/common/developer.py");
export const commonGitContext = readTemplate("scripts/common/git_context.py");
export const commonTaskQueue = readTemplate("scripts/common/task_queue.py");
export const commonTaskUtils = readTemplate("scripts/common/task_utils.py");
export const commonActiveTask = readTemplate("scripts/common/active_task.py");
export const commonCliAdapter = readTemplate("scripts/common/cli_adapter.py");
export const commonConfig = readTemplate("scripts/common/config.py");
export const commonIo = readTemplate("scripts/common/io.py");
export const commonLog = readTemplate("scripts/common/log.py");
export const commonGit = readTemplate("scripts/common/git.py");
export const commonTypes = readTemplate("scripts/common/types.py");
export const commonTasks = readTemplate("scripts/common/tasks.py");
export const commonTaskContext = readTemplate("scripts/common/task_context.py");
export const commonTaskStore = readTemplate("scripts/common/task_store.py");
export const commonSessionContext = readTemplate(
  "scripts/common/session_context.py",
);
export const commonPackagesContext = readTemplate(
  "scripts/common/packages_context.py",
);
export const commonWorkflowPhase = readTemplate(
  "scripts/common/workflow_phase.py",
);
export const commonTaskWorkflow = readTemplate(
  "scripts/common/task_workflow.py",
);
export const commonTrellisConfig = readTemplate(
  "scripts/common/trellis_config.py",
);
export const commonSafeCommit = readTemplate("scripts/common/safe_commit.py");

// Python scripts - main
export const getDeveloperScript = readTemplate("scripts/get_developer.py");
export const initDeveloperScript = readTemplate("scripts/init_developer.py");
export const taskScript = readTemplate("scripts/task.py");
export const getContextScript = readTemplate("scripts/get_context.py");
export const addSessionScript = readTemplate("scripts/add_session.py");

// Configuration files
export const workflowMdTemplate = readTemplate("workflow.md");
export const tddWorkflowTemplate = readTemplate("workflows/tdd.md");
export const channelDrivenSubagentDispatchWorkflowTemplate = readTemplate(
  "workflows/channel-driven-subagent-dispatch.md",
);
export const configYamlTemplate = readTemplate("config.yaml");
export const gitignoreTemplate = readTemplate("gitignore.txt");
export const gitattributesTemplate = readTemplate("gitattributes.txt");

// Channel runtime agent definitions (loaded by
// `packages/cli/src/commands/channel/agent-loader.ts` from `.heap/agents/`).
// These are platform-agnostic Heap runtime files dispatched at `heap init`
// and refreshed by `heap update`.
export const implementAgentTemplate = readTemplate("agents/implement.md");
export const checkAgentTemplate = readTemplate("agents/check.md");

/**
 * Get all script templates as a map of relative path to content
 */
export function getAllScripts(): Map<string, string> {
  const scripts = new Map<string, string>();

  function collect(prefix: string): void {
    const entries = readdirSync(join(__dirname, "scripts", prefix), {
      withFileTypes: true,
    });
    for (const entry of entries) {
      const name = prefix + entry.name;
      if (entry.isDirectory() && entry.name !== "__pycache__")
        collect(name + "/");
      if (entry.isFile() && name.endsWith(".py"))
        scripts.set(name, readTemplate("scripts/" + name));
    }
  }
  collect("");
  return new Map([...scripts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/**
 * Get all channel runtime agent definitions as a map of relative path
 * (under `.heap/agents/`) to content.
 *
 * Consumed by `heap init` (to dispatch on first install) and by
 * `heap update` (to backfill missing files and surface conflicts on edited
 * ones via the standard hash machinery).
 */
export function getAllAgents(): Map<string, string> {
  const agents = new Map<string, string>();
  agents.set("implement.md", implementAgentTemplate);
  agents.set("check.md", checkAgentTemplate);
  return agents;
}

// Keep checkout bytes stable even when collaborators use core.autocrlf.
export const runtimeAttributes = [
  "/bin/heap text eol=lf",
  "/bin/heap.cmd text eol=lf",
  "/scripts/**/*.py text eol=lf",
  "/scripts/runtime.json text eol=lf",
  "",
].join("\n");

export function preserveRuntimeAttributes(content: string): boolean {
  if (content.replaceAll("\r\n", "\n") === runtimeAttributes) return false;
  console.warn(
    "Preserved custom .heap/.gitattributes. Check LF checkout rules for bin/heap and scripts/**/*.py before sharing.",
  );
  return true;
}

// Hash the rendered package bytes, never a project's customized copies.
export function runtimeTemplates(
  render: (source: string) => string,
): Map<string, string> {
  const templates = new Map<string, string>();
  const files: Record<string, string> = {};
  for (const [name, source] of getAllScripts()) {
    let content = render(source).replaceAll("\r\n", "\n");
    if (name === "heap.py") {
      const assignment = /^VERSION = "[^"\n]*"$/gm;
      if (content.match(assignment)?.length !== 1)
        throw new Error("Expected one VERSION assignment in heap.py");
      content = content.replace(
        assignment,
        () => `VERSION = ${JSON.stringify(VERSION)}`,
      );
    }
    templates.set("scripts/" + name, content);
    files[name] = createHash("sha256").update(content).digest("hex");
  }
  templates.set(
    "scripts/runtime.json",
    JSON.stringify({ schema: 1, version: VERSION, files }, null, 2) + "\n",
  );
  for (const name of ["bin/heap", "bin/heap.cmd"])
    templates.set(name, readTemplate(name).replaceAll("\r\n", "\n"));
  templates.set(".gitattributes", runtimeAttributes);
  return templates;
}
