import { isPrivateProject } from "../utils/private-init.js";
import fs from "node:fs";
import path from "node:path";

import { DIR_NAMES, PATHS } from "../constants/paths.js";

// Import heap templates (generic, not project-specific)
import {
  workflowMdTemplate,
  configYamlTemplate,
  gitignoreTemplate,
  gitattributesTemplate,
  getAllAgents,
  runtimeTemplates,
  preserveRuntimeAttributes,
} from "../templates/trellis/index.js";

// Import markdown templates
import {
  agentProgressIndexContent,
  // Backend structure (multi-doc)
  backendIndexContent,
  backendDirectoryStructureContent,
  backendDatabaseGuidelinesContent,
  backendLoggingGuidelinesContent,
  backendQualityGuidelinesContent,
  backendErrorHandlingContent,
  // Frontend structure (multi-doc)
  frontendIndexContent,
  frontendDirectoryStructureContent,
  frontendTypeSafetyContent,
  frontendHookGuidelinesContent,
  frontendComponentGuidelinesContent,
  frontendQualityGuidelinesContent,
  frontendStateManagementContent,
  // Guides structure
  guidesIndexContent,
  guidesCrossLayerThinkingGuideContent,
  guidesCodeReuseThinkingGuideContent,
} from "../templates/markdown/index.js";

import { writeFile, ensureDir, recordWrite } from "../utils/file-writer.js";
import {
  assertSafeTemplateDirectory,
  assertSafeTemplateFile,
  createSafeTemplateDirectory,
} from "../utils/remote-template-installer.js";
import {
  localHookChoiceWarning,
  localHookGitChoice,
  withoutLocalHookIgnore,
} from "../utils/local-hook-ignore.js";
import { replacePythonCommandLiterals } from "./shared.js";
import {
  sanitizePkgName,
  type ProjectType,
  type DetectedPackage,
} from "../utils/project-detector.js";

interface DocDefinition {
  name: string;
  content: string;
}

/**
 * Options for creating workflow structure
 */
export interface WorkflowOptions {
  skipRootAttributes?: boolean;
  /** Detected or specified project type */
  projectType: ProjectType;
  /** Skip creating local spec templates (when using remote template) — single-repo mode */
  skipSpecTemplates?: boolean;
  /** Keep a skipped remote spec tree untouched, including in monorepos. */
  skipAllSpecTemplates?: boolean;
  /** Check generated spec directories after a remote spec operation. */
  protectSpecPaths?: boolean;
  /** Detected monorepo packages (enables monorepo spec creation) */
  packages?: DetectedPackage[];
  /** Package names that use remote templates (skip blank spec for these) */
  remoteSpecPackages?: Set<string>;
  /** Package names selected for an empty spec in per-package setup */
  emptySpecPackages?: Set<string>;
  /**
   * Optional override for `.heap/workflow.md` content. When omitted the
   * bundled native template is written. Set by `init --workflow` (or
   * `--workflow-source`) after the resolver has fetched marketplace content.
   * Caller is still responsible for removing the `.heap/workflow.md` hash
   * entry for non-native workflows so update.ts treats them as user-managed.
   */
  workflowMdOverride?: string;
  /**
   * Append detected monorepo packages while first creating `config.yaml`.
   * Fresh initialization must not create the config and then replace it, which
   * would require the metadata-preserving replacement contract on platforms
   * where only new-file creation is available.
   */
  configIncludesMonorepo?: boolean;
}

/**
 * Build the project-specific monorepo section appended to `config.yaml`.
 * The leading blank line keeps the section separated from the template body.
 */
export function buildMonorepoConfigAppend(
  packages: readonly DetectedPackage[],
): string {
  const lines = ["", "# Auto-detected monorepo packages", "packages:"];
  for (const pkg of packages) {
    lines.push(`  ${sanitizePkgName(pkg.name)}:`);
    lines.push(`    path: ${pkg.path}`);
    if (pkg.isSubmodule) {
      lines.push("    type: submodule");
    } else if (pkg.isGitRepo) {
      lines.push("    git: true");
    }
  }

  // Use first non-submodule package as default, fallback to first package.
  // Config keys use sanitized names, so default_package must match them.
  const defaultPkg =
    packages.find((p) => !p.isSubmodule)?.name ?? packages[0]?.name;
  if (defaultPkg) {
    lines.push(`default_package: ${sanitizePkgName(defaultPkg)}`);
  }
  return lines.join("\n");
}

/**
 * Regex used to detect an existing `journal-*.md merge=union` gitattributes
 * rule (any whitespace variant), so `ensureGitattributes` never appends a
 * duplicate entry to a project's pre-existing `.gitattributes`.
 */
const JOURNAL_MERGE_UNION_PATTERN = /journal-\*\.md\s+merge=union/;

/**
 * Ensure the project-root `.gitattributes` carries the journal `merge=union`
 * rule, without ever overwriting a user's existing file wholesale.
 *
 * - No `.gitattributes` yet: write the bundled template directly.
 * - Existing file that already has a `journal-*.md merge=union` rule (user's
 *   own or from a previous `heap init`/`update`): no-op, avoids duplicates.
 * - Existing file without that rule: append the bundled template content.
 *
 * Intentionally does NOT go through the standard `writeFile` conflict-prompt
 * flow — this file is additive-only and never a candidate for whole-file
 * overwrite.
 */
export function ensureGitattributes(
  cwd: string,
  beforeCreate?: () => void,
): void {
  const targetPath = path.join(cwd, ".gitattributes");

  const stat = fs.lstatSync(targetPath, { throwIfNoEntry: false });
  if (!stat) {
    beforeCreate?.();
    fs.writeFileSync(targetPath, gitattributesTemplate, { flag: "wx" });
    recordWrite(targetPath);
    return;
  }

  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error("Cannot safely append to .gitattributes");
  }
  const existing = fs.readFileSync(targetPath, "utf-8");
  if (JOURNAL_MERGE_UNION_PATTERN.test(existing)) {
    return;
  }

  const separator = existing.endsWith("\n") ? "\n" : "\n\n";
  fs.appendFileSync(targetPath, separator + gitattributesTemplate);
}

/**
 * Create workflow structure based on project type
 *
 * This function creates the .heap/ directory structure by:
 * 1. Installing the bundled Python runtime
 * 2. Copying workflow.md and .gitignore (dogfooding)
 * 3. Creating workspace/ with index.md
 * 4. Creating tasks/ directory
 * 5. Creating spec/ with templates (not dogfooded - generic templates)
 *
 * @param cwd - Current working directory
 * @param options - Workflow options including project type
 */
export async function createWorkflowStructure(
  cwd: string,
  options?: WorkflowOptions,
): Promise<void> {
  const projectType = options?.projectType ?? "fullstack";
  const skipSpecTemplates = options?.skipSpecTemplates ?? false;
  const packages = options?.packages;
  const remoteSpecPackages = options?.remoteSpecPackages;
  const emptySpecPackages = options?.emptySpecPackages;
  const workflowMd = options?.workflowMdOverride ?? workflowMdTemplate;

  // Create base .heap directory
  ensureDir(path.join(cwd, DIR_NAMES.WORKFLOW));

  const root = path.join(cwd, DIR_NAMES.WORKFLOW);
  const runtime = runtimeTemplates(replacePythonCommandLiterals);
  for (const name of runtime.keys()) {
    await assertSafeTemplateFile(root, path.join(root, name));
  }
  for (const [name, content] of runtime) {
    const file = path.join(root, name);
    if (
      name === ".gitattributes" &&
      fs.existsSync(file) &&
      preserveRuntimeAttributes(fs.readFileSync(file, "utf8"))
    )
      continue;
    await createSafeTemplateDirectory(root, path.dirname(file));
    await writeFile(file, content, {
      executable: name.endsWith(".py") || name === "bin/heap",
    });
  }

  // Copy workflow.md (native bundled template or selected marketplace variant)
  await writeFile(
    path.join(cwd, PATHS.WORKFLOW_GUIDE_FILE),
    replacePythonCommandLiterals(workflowMd),
  );

  // A deeper ignore file would override an effective parent negation.
  const ignorePath = path.join(cwd, DIR_NAMES.WORKFLOW, ".gitignore");
  const hookChoice = localHookGitChoice(cwd);
  const preserveChoice =
    hookChoice === "negated" ||
    hookChoice === "tracked" ||
    hookChoice === "unavailable";
  if (preserveChoice) console.warn(`  ⚠ ${localHookChoiceWarning(hookChoice)}`);
  if (!preserveChoice || !fs.existsSync(ignorePath)) {
    await writeFile(
      ignorePath,
      preserveChoice
        ? withoutLocalHookIgnore(gitignoreTemplate)
        : gitignoreTemplate,
    );
  }

  // Copy config.yaml from templates. Fresh monorepo init includes packages in
  // the initial write so it never has to replace the just-created file.
  const configContent =
    options?.configIncludesMonorepo && packages && packages.length > 0
      ? `${configYamlTemplate.trimEnd()}\n${buildMonorepoConfigAppend(packages)}\n`
      : configYamlTemplate;
  await writeFile(
    path.join(cwd, DIR_NAMES.WORKFLOW, "config.yaml"),
    configContent,
  );

  // Ensure project-root .gitattributes carries the journal merge=union rule
  // (additive-only — never overwrites a user's existing file wholesale).
  if (!options?.skipRootAttributes && !isPrivateProject(cwd))
    ensureGitattributes(cwd);

  // Dispatch channel runtime agent definitions. These are platform-agnostic
  // heap runtime files consumed by `heap channel spawn --agent <name>`
  // through `packages/cli/src/commands/channel/agent-loader.ts`. They are
  // dispatched on every init regardless of selected workflow because the user
  // can switch to a channel-driven workflow at any time via `heap workflow
  // --template`.
  ensureDir(path.join(cwd, PATHS.AGENTS));
  for (const [agentFile, content] of getAllAgents()) {
    await writeFile(path.join(cwd, PATHS.AGENTS, agentFile), content);
  }

  // Create workspace/ with index.md
  ensureDir(path.join(cwd, PATHS.WORKSPACE));
  await writeFile(
    path.join(cwd, PATHS.WORKSPACE, "index.md"),
    replacePythonCommandLiterals(agentProgressIndexContent),
  );

  // Create tasks/ directory
  ensureDir(path.join(cwd, PATHS.TASKS));

  // Create spec templates based on project type
  // These are NOT dogfooded - they are generic templates for new projects
  if (!options?.skipAllSpecTemplates && packages && packages.length > 0) {
    // Monorepo mode: create per-package spec directories
    await createSpecTemplates(
      cwd,
      projectType,
      packages,
      remoteSpecPackages,
      emptySpecPackages,
      options?.protectSpecPaths,
    );
  } else if (!options?.skipAllSpecTemplates && !skipSpecTemplates) {
    // Single-repo mode: create global spec (skip if using remote template)
    await createSpecTemplates(cwd, projectType);
  }
}

const backendDocs: DocDefinition[] = [
  { name: "index.md", content: backendIndexContent },
  {
    name: "directory-structure.md",
    content: backendDirectoryStructureContent,
  },
  {
    name: "database-guidelines.md",
    content: backendDatabaseGuidelinesContent,
  },
  { name: "logging-guidelines.md", content: backendLoggingGuidelinesContent },
  { name: "quality-guidelines.md", content: backendQualityGuidelinesContent },
  { name: "error-handling.md", content: backendErrorHandlingContent },
];

const frontendDocs: DocDefinition[] = [
  { name: "index.md", content: frontendIndexContent },
  {
    name: "directory-structure.md",
    content: frontendDirectoryStructureContent,
  },
  { name: "type-safety.md", content: frontendTypeSafetyContent },
  { name: "hook-guidelines.md", content: frontendHookGuidelinesContent },
  {
    name: "component-guidelines.md",
    content: frontendComponentGuidelinesContent,
  },
  {
    name: "quality-guidelines.md",
    content: frontendQualityGuidelinesContent,
  },
  { name: "state-management.md", content: frontendStateManagementContent },
];

const guidesDocs: DocDefinition[] = [
  { name: "index.md", content: guidesIndexContent },
  {
    name: "cross-layer-thinking-guide.md",
    content: guidesCrossLayerThinkingGuideContent,
  },
  {
    name: "code-reuse-thinking-guide.md",
    content: guidesCodeReuseThinkingGuideContent,
  },
];

export function workflowOutputs(): string[] {
  return [
    ...Array.from(
      runtimeTemplates(replacePythonCommandLiterals).keys(),
      (name) => `.heap/${name}`,
    ),
    ...Array.from(getAllAgents().keys(), (name) => `${PATHS.AGENTS}/${name}`),
    PATHS.WORKFLOW_GUIDE_FILE,
    ".heap/.gitignore",
    ".heap/config.yaml",
    ".heap/workspace/index.md",
  ];
}

/** Use the same ordered plan for preflight and installation. */
export function specTemplates(
  projectType: ProjectType,
  packages?: DetectedPackage[],
  remoteSpecPackages?: Set<string>,
  emptySpecPackages?: Set<string>,
): DocDefinition[] {
  const files: DocDefinition[] = [];
  const add = (dir: string, docs: DocDefinition[]): void => {
    for (const doc of docs)
      files.push({ name: `${dir}/${doc.name}`, content: doc.content });
  };
  const addProject = (base: string, type: ProjectType): void => {
    if (type !== "frontend") add(`${base}/backend`, backendDocs);
    if (type !== "backend") add(`${base}/frontend`, frontendDocs);
  };

  add(`${PATHS.SPEC}/guides`, guidesDocs);
  if (packages?.length) {
    for (const pkg of packages) {
      const name = sanitizePkgName(pkg.name);
      if (!remoteSpecPackages?.has(name) && !emptySpecPackages?.has(name))
        addProject(`${PATHS.SPEC}/${name}`, pkg.type);
    }
  } else addProject(PATHS.SPEC, projectType);
  return files;
}

async function createSpecTemplates(
  cwd: string,
  projectType: ProjectType,
  packages?: DetectedPackage[],
  remoteSpecPackages?: Set<string>,
  emptySpecPackages?: Set<string>,
  protectSpecPaths = false,
): Promise<void> {
  const files = specTemplates(
    projectType,
    packages,
    remoteSpecPackages,
    emptySpecPackages,
  );
  if (protectSpecPaths) {
    const workflowRoot = path.join(cwd, PATHS.WORKFLOW);
    const directories = new Set(
      files.map((doc) => path.dirname(path.join(cwd, doc.name))),
    );
    for (const dir of directories)
      await assertSafeTemplateDirectory(workflowRoot, dir);
  }
  for (const doc of files) {
    const target = path.join(cwd, doc.name);
    ensureDir(path.dirname(target));
    await writeFile(target, doc.content);
  }
}
