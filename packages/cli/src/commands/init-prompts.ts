import fs from "node:fs";
import path from "node:path";
import inquirer from "inquirer";
import type { InitOptions } from "./init.js";
import { resolveCliFlag } from "../configurators/index.js";
import { AI_TOOLS, type AITool } from "../types/ai-tools.js";
import { findExecutable } from "../installer/hosts.js";
import { displayValue } from "../installer/display.js";
import {
  parseRegistrySource,
  type RegistrySource,
} from "../utils/template-fetcher.js";
import type { DetectedPackage } from "../utils/project-detector.js";
import { detectExtensionSpecs } from "../utils/detector-evidence.js";
import {
  assertWorkflowListingMatches,
  isExtensionWorkflowReference,
  listExtensionWorkflowTemplates,
  listWorkflowTemplates,
  resolveWorkflowTemplate,
  NATIVE_WORKFLOW_ID,
  type ResolvedWorkflowTemplate,
  type WorkflowTemplateListing,
} from "../utils/workflow-resolver.js";
import {
  isExtensionReference,
  listOfflineRegistryResources,
  listExtensionSpecTemplates,
  resolveOfflineRegistryResource,
  resolveListedExtensionSpec,
  type ExtensionReference,
  type ExtensionSpecTemplate,
  type ResolvedOfflineRegistryResource,
  type ResolvedExtensionSpec,
} from "./init-extension-specs.js";

const CUSTOM_SOURCE = "custom";

const WORKFLOW_DESCRIPTIONS: Record<string, string> = {
  [NATIVE_WORKFLOW_ID]: "Native — plan, implement, verify and wrap up",
  tdd: "TDD — one failing behavior at a time",
  "channel-driven-subagent-dispatch":
    "Channel — coordinate workers through Heap Channel",
};

function invalidChoice(): never {
  throw new Error("Initialization cancelled.");
}

function workflowLabel(template: WorkflowTemplateListing): string {
  const builtinDescription =
    template.source === "bundled"
      ? WORKFLOW_DESCRIPTIONS[template.id]
      : undefined;
  if (template.source === "extension") {
    return template.description
      ? `${template.id} — ${template.description}`
      : template.id;
  }
  return (
    builtinDescription ??
    (template.description
      ? `${template.name} — ${template.description}`
      : template.name)
  );
}

interface WorkflowPromptChoice {
  name?: string;
  value?: string;
  type?: "separator";
  line?: string;
}

function workflowChoices(
  templates: WorkflowTemplateListing[],
): WorkflowPromptChoice[] {
  const choices: WorkflowPromptChoice[] = [];
  const bundled = templates.filter((t) => t.source === "bundled");
  const extensions = templates.filter((t) => t.source === "extension");
  const marketplace = templates.filter((t) => t.source === "marketplace");
  for (const template of bundled) {
    choices.push({ name: workflowLabel(template), value: template.id });
  }
  let currentExtension: string | undefined;
  for (const template of extensions) {
    const group = `${template.extensionId ?? "extension"}@${template.extensionVersion ?? "?"}`;
    if (group !== currentExtension) {
      choices.push({
        type: "separator",
        line: `Personal extension: ${group}`,
      });
      currentExtension = group;
    }
    choices.push({ name: workflowLabel(template), value: template.id });
  }
  if (marketplace.length) {
    if (extensions.length || bundled.length) {
      choices.push({ type: "separator", line: "Marketplace registry" });
    }
    for (const template of marketplace) {
      choices.push({ name: workflowLabel(template), value: template.id });
    }
  }
  return choices;
}

function checkedPath(value: string): string {
  if (
    /\p{Cc}/u.test(value) ||
    /[\\:%?#]/u.test(value) ||
    value
      .split("/")
      .some(
        (part) =>
          !part ||
          part === "." ||
          part === ".." ||
          part.toLowerCase() === ".git" ||
          part.trim() !== part ||
          part.endsWith("."),
      )
  )
    throw new Error(`Unsafe private template path: ${value}`);
  return value;
}

/** Validate a registry source with the same rules used by Private assets. */
export function checkedRegistrySource(source: string): RegistrySource {
  const registry = parseRegistrySource(source);
  checkedPath(registry.repo);
  if (registry.subdir) checkedPath(registry.subdir);
  checkedPath(registry.ref);
  if (registry.ref.startsWith("-")) throw new Error("Invalid registry ref");
  return registry;
}

async function promptWorkflowChoice(
  message: string,
  templates: WorkflowTemplateListing[],
): Promise<string> {
  const choices = templates.map((template) => ({
    name: workflowLabel(template),
    value: template.id,
  }));
  if (!choices.length) return invalidChoice();
  const { choice } = await inquirer.prompt<{ choice: string }>([
    { type: "list", name: "choice", message, choices },
  ]);
  if (!choice || !choices.some((item) => item.value === choice))
    return invalidChoice();
  return choice;
}

export async function chooseWorkflow(options: InitOptions): Promise<{
  workflow?: string;
  workflowSource?: string;
  workflowTemplate?: ResolvedWorkflowTemplate;
}> {
  const explicit = options.workflow?.trim();
  if (explicit) {
    if (
      isExtensionWorkflowReference(explicit) &&
      options.workflowSource !== undefined
    ) {
      throw new Error(
        `Workflow extension reference "${explicit}" cannot be combined with --workflow-source. Omit --workflow-source to use the personal extension entry.`,
      );
    }
    return {
      workflow: explicit,
      ...(options.workflowSource
        ? { workflowSource: options.workflowSource }
        : {}),
    };
  }

  const explicitSource = options.workflowSource?.trim();
  if (explicitSource?.startsWith("ext:")) {
    const listing = await listWorkflowTemplates({ source: explicitSource });
    const templates = listing.templates.filter(
      (template) => template.source === "extension",
    );
    if (!templates.length) {
      throw new Error(
        `No workflow resources available in offline registry "${explicitSource}".`,
      );
    }
    const choice = await promptWorkflowChoice(
      "Which workflow should Heap use from this offline registry?",
      templates,
    );
    const selectedListing = templates.find(
      (template) => template.id === choice,
    );
    if (!selectedListing) return invalidChoice();
    const workflowTemplate = await resolveWorkflowTemplate(choice, {
      source: explicitSource,
    });
    assertWorkflowListingMatches(selectedListing, workflowTemplate);
    return {
      workflow: workflowTemplate.extensionReference ?? workflowTemplate.id,
      workflowTemplate,
    };
  }

  const bundled = await listWorkflowTemplates();
  const personal = listExtensionWorkflowTemplates();
  for (const warning of personal.warnings) {
    console.log(`Warning: ${warning}`);
  }
  const allTemplates = [...bundled.templates, ...personal.templates];
  const { choice } = await inquirer.prompt<{ choice: string }>([
    {
      type: "list",
      name: "choice",
      message: "How should Heap guide each task (Workflow)?",
      choices: [
        ...workflowChoices(allTemplates),
        {
          name: "Fetch from your own registry (online)",
          value: CUSTOM_SOURCE,
        },
      ],
    },
  ]);
  const selectedListing = allTemplates.find(
    (template) => template.id === choice,
  );
  if (!choice || (choice !== CUSTOM_SOURCE && !selectedListing))
    return invalidChoice();
  if (choice !== CUSTOM_SOURCE) {
    if (selectedListing?.source === "extension") {
      let locked: ResolvedWorkflowTemplate;
      try {
        locked = await resolveWorkflowTemplate(choice);
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : String(error));
      }
      assertWorkflowListingMatches(selectedListing, locked);
      return { workflow: choice, workflowTemplate: locked };
    }
    return { workflow: choice };
  }

  let source = options.workflowSource?.trim();
  if (!source) {
    const answer = await inquirer.prompt<{ source: string }>([
      {
        type: "input",
        name: "source",
        message: "Registry source to fetch (e.g. gh:org/repo):",
      },
    ]);
    source = answer.source?.trim();
  }
  if (!source) throw new Error("Registry source is required.");
  checkedRegistrySource(source);
  const listing = await listWorkflowTemplates({ source });
  if (listing.errorMessage) throw new Error(listing.errorMessage);
  const marketplace = listing.templates.filter(
    (template) => template.source === "marketplace",
  );
  if (!marketplace.length)
    throw new Error("No workflow templates available in that registry.");
  const workflow = await promptWorkflowChoice(
    "Which workflow should Heap download?",
    marketplace,
  );
  return { workflow, workflowSource: source };
}

/** Select one Spec alias from only the explicitly requested offline registry. */
export async function chooseOfflineRegistrySpec(
  registryReference: string,
): Promise<ResolvedOfflineRegistryResource> {
  const listing = listOfflineRegistryResources(registryReference, "spec");
  if (!listing.resources.length) {
    throw new Error(
      `No Spec resources available in offline registry "${registryReference}".`,
    );
  }
  const choices = listing.resources.map((resource) => ({
    name: `${resource.name} (${resource.alias})`,
    value: resource.alias,
  }));
  const { choice } = await inquirer.prompt<{ choice: string }>([
    {
      type: "list",
      name: "choice",
      message: "Which Spec should Heap use from this offline registry?",
      choices,
    },
  ]);
  if (!choice || !choices.some((item) => item.value === choice))
    return invalidChoice();
  return resolveOfflineRegistryResource(
    registryReference,
    "spec",
    choice,
    listing.fingerprint,
  );
}

export type SpecModeName = "builtin" | "empty" | "custom" | "packages";
export type SpecChoice =
  | { mode: SpecModeName }
  | { mode: "extension"; spec: ResolvedExtensionSpec };
export type PackageSpecChoice =
  | { mode: "builtin" | "empty" | "custom" }
  | { mode: "extension"; spec: ResolvedExtensionSpec };
export type SpecModeResult = SpecModeName | ExtensionReference;
export type SpecDetectorMatch = ReturnType<
  typeof detectExtensionSpecs
>["matches"][number];

interface SpecPromptChoice {
  name?: string;
  value?: string;
  type?: "separator";
  line?: string;
}

function extensionSpecChoices(
  templates: ExtensionSpecTemplate[],
  detectorMatches: readonly SpecDetectorMatch[] = [],
): SpecPromptChoice[] {
  const choices: SpecPromptChoice[] = [];
  let current: string | undefined;
  for (const template of templates) {
    const group = `${template.bundleId}@${template.bundleVersion}`;
    if (group !== current) {
      choices.push({
        type: "separator",
        line: `Personal extension: ${group}`,
      });
      current = group;
    }
    const evidence = [
      ...new Set(
        detectorMatches
          .filter(
            (match) =>
              match.reference === template.reference &&
              match.fingerprint === template.fingerprint,
          )
          .flatMap((match) => match.evidence),
      ),
    ];
    const label = template.description
      ? `${template.reference} — ${template.description}`
      : template.reference;
    choices.push({
      name: evidence.length
        ? `${label} — suggested: ${evidence.join("; ")}`
        : label,
      value: template.reference,
    });
  }
  return choices;
}

function listedExtensionSpecs(
  detectorMatches: readonly SpecDetectorMatch[] = [],
): {
  templates: ExtensionSpecTemplate[];
  choices: SpecPromptChoice[];
} {
  const listing = listExtensionSpecTemplates();
  for (const warning of listing.warnings) {
    console.log(`Warning: ${warning}`);
  }
  return {
    templates: listing.templates,
    choices: extensionSpecChoices(listing.templates, detectorMatches),
  };
}

/** Evaluate local detector evidence only when the caller reaches the first Spec menu. */
export function getSpecDetectorMatches(cwd: string): SpecDetectorMatch[] {
  try {
    const result = detectExtensionSpecs(cwd);
    for (const warning of result.warnings) {
      console.log(`Warning: ${warning}`);
    }
    return result.matches;
  } catch {
    console.log("Warning: Project Spec suggestions could not be evaluated.");
    return [];
  }
}

function resolveChosenSpec(
  value: string,
  templates: ExtensionSpecTemplate[],
): SpecChoice | PackageSpecChoice {
  if (value === "builtin" || value === "empty" || value === "custom") {
    return { mode: value };
  }
  if (value === "packages") return { mode: value };
  if (isExtensionReference(value)) {
    const template = templates.find(
      (candidate) => candidate.reference === value,
    );
    if (!template) return invalidChoice();
    return { mode: "extension", spec: resolveListedExtensionSpec(template) };
  }
  return invalidChoice();
}

export async function chooseSpecChoice(
  monorepo: boolean,
  detectorMatches: readonly SpecDetectorMatch[] = [],
): Promise<SpecChoice> {
  const listed = listedExtensionSpecs(detectorMatches);
  const choices: SpecPromptChoice[] = [
    {
      name: "Built-in guidelines — templates to fill in (offline)",
      value: "builtin",
    },
    {
      name: "Skip guidelines (offline)",
      value: "empty",
    },
    ...(monorepo
      ? [
          {
            name: "Choose a source for each package",
            value: "packages",
          },
        ]
      : []),
    ...listed.choices,
    { name: "Fetch from your own registry (online)", value: "custom" },
  ];
  const { choice } = await inquirer.prompt<{ choice: string }>([
    {
      type: "list",
      name: "choice",
      message: "How should your project guidelines (Spec) start?",
      choices,
      default: "builtin",
    },
  ]);
  if (!choice || !choices.some((item) => item.value === choice))
    return invalidChoice();
  return resolveChosenSpec(choice, listed.templates) as SpecChoice;
}

export async function chooseSpecMode(
  monorepo: boolean,
): Promise<SpecModeResult> {
  const choice = await chooseSpecChoice(monorepo);
  return choice.mode === "extension"
    ? choice.spec.reference
    : (choice.mode as SpecModeName);
}

export async function choosePackageSpecChoice(
  pkg: string | { name: string; path: string },
  maybePath?: string,
): Promise<PackageSpecChoice> {
  const packageName = typeof pkg === "string" ? pkg : pkg.name;
  const packagePath = typeof pkg === "string" ? (maybePath ?? "") : pkg.path;
  const listed = listedExtensionSpecs();
  const choices: SpecPromptChoice[] = [
    {
      name: "Built-in guidelines for this package (offline)",
      value: "builtin",
    },
    {
      name: "Skip guidelines for this package (offline)",
      value: "empty",
    },
    ...listed.choices,
    {
      name: "Fetch from your own registry (online)",
      value: "custom",
    },
  ];
  const { choice } = await inquirer.prompt<{ choice: string }>([
    {
      type: "list",
      name: "choice",
      message: `Spec setup for ${packageName} (${packagePath}):`,
      choices,
      default: "builtin",
    },
  ]);
  if (!choice || !choices.some((item) => item.value === choice))
    return invalidChoice();
  const resolved = resolveChosenSpec(choice, listed.templates);
  if (resolved.mode === "packages") return invalidChoice();
  return resolved as PackageSpecChoice;
}

export async function choosePackageSpecMode(
  pkg: string | { name: string; path: string },
  maybePath?: string,
): Promise<"builtin" | "empty" | "custom" | ExtensionReference> {
  const choice = await choosePackageSpecChoice(pkg, maybePath);
  return choice.mode === "extension"
    ? choice.spec.reference
    : (choice.mode as "builtin" | "empty" | "custom");
}

export async function chooseMonorepo(
  packages: DetectedPackage[],
): Promise<boolean> {
  console.log(`\nDetected monorepo packages (${packages.length}):`);
  for (const pkg of packages) {
    const tags = pkg.isSubmodule
      ? " (submodule)"
      : pkg.isGitRepo
        ? " (git repo)"
        : "";
    console.log(
      `  - ${displayValue(pkg.name)} (${displayValue(pkg.path)}) [${displayValue(pkg.type)}]${tags}`,
    );
  }
  console.log("");
  const { useMonorepo } = await inquirer.prompt<{ useMonorepo: boolean }>([
    {
      type: "confirm",
      name: "useMonorepo",
      message: "Enable monorepo mode?",
      default: true,
    },
  ]);
  return Boolean(useMonorepo);
}

interface ToolDetection {
  executable: string;
  id: AITool;
}

function toolDetection(key: string): ToolDetection | undefined {
  const id =
    resolveCliFlag(key) ??
    (Object.hasOwn(AI_TOOLS, key) ? (key as AITool) : undefined);
  if (!id) return undefined;
  return { executable: AI_TOOLS[id].cliFlag, id };
}

function ordinaryMarker(cwd: string, marker: string): boolean {
  let current = cwd;
  const parts = marker.split("/");
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    try {
      const entry = fs.lstatSync(current, { throwIfNoEntry: false });
      if (!entry || entry.isSymbolicLink()) return false;
      if (index === parts.length - 1)
        return entry.isFile() || entry.isDirectory();
      if (!entry.isDirectory()) return false;
    } catch {
      return false;
    }
  }
  return false;
}

function hasProjectMarker(id: AITool): boolean {
  const config = AI_TOOLS[id];
  const cwd = process.cwd();
  const markers = [
    config.configDir,
    ...(config.extraManagedPaths ?? []),
  ].filter((marker) => marker !== ".agents/skills");
  return markers.some((marker) => ordinaryMarker(cwd, marker));
}

/**
 * Label a host option with a local detection hint. Detection never grants
 * installation permission and only considers PATH executables plus recognized
 * project integration markers.
 */
export function detectedToolLabel(key: string, label: string): string {
  if (label.includes("(detected)")) return label;
  const detection = toolDetection(key);
  const detected =
    detection !== undefined &&
    (findExecutable(detection.executable) !== null ||
      hasProjectMarker(detection.id));
  return detected ? `${label} (detected)` : label;
}
