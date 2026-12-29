import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import inquirer from "inquirer";
import type { InitOptions } from "./init.js";
import { assertSourcePath } from "../utils/remote-template-installer.js";
import {
  downloadRegistryDirect,
  downloadTemplateById,
  getInstallPath,
  probeRegistryIndex,
  type RegistrySource,
  type SpecTemplate,
} from "../utils/template-fetcher.js";
import {
  assertWorkflowTemplateFresh,
  isExtensionWorkflowReference,
  listWorkflowTemplates,
  NATIVE_WORKFLOW_ID,
  resolveWorkflowTemplate,
  type ResolvedWorkflowTemplate,
} from "../utils/workflow-resolver.js";
import {
  detectMonorepo,
  detectProjectType,
  type ProjectType,
} from "../utils/project-detector.js";
import type { PrivateInitPlanPackage } from "../cli/runtime.js";
import {
  checkedRegistrySource,
  chooseMonorepo,
  choosePackageSpecMode,
  chooseSpecMode,
  chooseWorkflow,
} from "./init-prompts.js";
import {
  builtinSpecFiles,
  prefixPackageSpec,
  validatePrivatePackages,
  validateSpecMap,
  type ValidatedPrivatePackages,
} from "./private-packages.js";

export interface PrivateAssets {
  spec?: Record<string, string>;
  workflow?: string;
  packages?: PrivateInitPlanPackage[];
  defaultPackage?: string;
}

export interface PrivateAssetSummary {
  spec: string;
  workflow: string;
}

export interface PrivateAssetResolution {
  assets: PrivateAssets;
  summary: PrivateAssetSummary;
}

const assetFreshness = new WeakMap<PrivateAssets, () => void>();

/** Refuse writes if a selected personal extension changed after preview. */
export function assertPrivateAssetsFresh(assets: PrivateAssets): void {
  assetFreshness.get(assets)?.();
}

interface ResolveContext {
  first?: boolean;
  cwd?: string;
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

async function choose(
  message: string,
  choices: { name: string; value: string }[],
): Promise<string> {
  if (!choices.length) throw new Error(`No templates available. ${message}`);
  const { choice } = await inquirer.prompt<{ choice: string }>([
    { type: "list", name: "choice", message, choices },
  ]);
  if (!choice || !choices.some((item) => item.value === choice))
    throw new Error("Private initialization cancelled.");
  return choice;
}

async function customSource(): Promise<string> {
  const { source } = await inquirer.prompt<{ source: string }>([
    {
      type: "input",
      name: "source",
      message: "Registry source to fetch (e.g. gh:org/repo/specs):",
    },
  ]);
  if (!source?.trim()) throw new Error("Registry source is required.");
  return source.trim();
}

async function stageSpec(
  registry: RegistrySource,
  template?: SpecTemplate,
): Promise<Record<string, string>> {
  // The Git backend checks source links and avoids giget's persistent HOME cache.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "heap-private-spec-"));
  try {
    const dest = getInstallPath(root, "spec");
    const result = template
      ? await downloadTemplateById(
          root,
          template.id,
          "skip",
          template,
          registry,
          dest,
          "git",
        )
      : await downloadRegistryDirect(root, registry, "skip", dest, "git");
    if (!result.success || result.skipped) throw new Error(result.message);
    if (!result.writtenFiles.length)
      throw new Error("Downloaded Spec is empty.");
    const spec: Record<string, string> = {};
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    let remaining = 16 * 1024 * 1024;
    for (const file of result.writtenFiles) {
      const relative = checkedPath(
        path.relative(dest, file).split(path.sep).join("/"),
      );
      await assertSourcePath(root, file);
      const stat = await fs.lstat(file);
      if (!relative.endsWith(".md") || !stat.isFile() || stat.nlink !== 1)
        throw new Error(
          `Private Spec only accepts regular Markdown files: ${relative}`,
        );
      remaining -= stat.size;
      if (remaining < 0) throw new Error("Private Spec exceeds 16 MiB.");
      const body = decoder.decode(await fs.readFile(file));
      if (body.includes("\0")) throw new Error(`Invalid Markdown: ${relative}`);
      spec[relative] = body;
    }
    return spec;
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

interface FetchSpecOptions {
  registry?: string;
  template?: string;
  interactive: boolean;
}

async function fetchCustomSpec(
  options: FetchSpecOptions,
): Promise<Record<string, string>> {
  let registry = options.registry
    ? checkedRegistrySource(options.registry)
    : undefined;
  const id = options.template?.trim();
  if (id && !registry) {
    throw new Error(
      `Template "${id}" requires an explicit registry source. Use --registry <source> --template ${id} to download it.`,
    );
  }
  if (!registry) {
    if (!options.interactive) return {};
    registry = checkedRegistrySource(await customSource());
  }

  const probe = await probeRegistryIndex(
    `${registry.rawBaseUrl}/index.json`,
    registry,
  );
  if (probe.error) throw probe.error;
  if (probe.isNotFound) {
    if (id)
      throw new Error(
        "No index.json found for --template. Direct registry download requires --registry without --template.",
      );
    return stageSpec(registry);
  }
  const templates = probe.templates.filter((t) => t.type === "spec");
  let selectedId = id;
  if (!selectedId) {
    if (!options.interactive)
      throw new Error("Indexed registry requires --template <id>.");
    selectedId = await choose(
      "Which guidelines should Heap download?",
      templates.map((t) => ({ name: t.name, value: t.id })),
    );
  }
  const matching = templates.filter((t) => t.id === selectedId);
  if (matching.length !== 1)
    throw new Error(`Unknown or ambiguous Spec template: ${selectedId}`);
  const template = matching[0];
  checkedPath(template.path);
  return stageSpec(registry, template);
}

function bundledWorkflowLabel(id: string): string {
  if (id === NATIVE_WORKFLOW_ID) return "Native";
  if (id === "tdd") return "TDD";
  if (id === "channel-driven-subagent-dispatch") return "Channel";
  return id;
}

async function resolvePrivateWorkflow(
  options: InitOptions,
  interactive: boolean,
): Promise<{ workflow?: string; label: string; verify?: () => void }> {
  let id = options.workflow?.trim();
  let source = options.workflowSource;
  let lockedTemplate: ResolvedWorkflowTemplate | undefined;
  if (!id && !source) {
    if (!interactive) return { label: "Native" };
    const selected = await chooseWorkflow(options);
    id = selected.workflow?.trim();
    source = selected.workflowSource;
    lockedTemplate = selected.workflowTemplate;
  }
  if (id && isExtensionWorkflowReference(id) && source !== undefined) {
    throw new Error(
      `Workflow extension reference "${id}" cannot be combined with --workflow-source.`,
    );
  }
  if (source) checkedRegistrySource(source);
  if (id === NATIVE_WORKFLOW_ID && !source) return { label: "Native" };
  if (!id) {
    if (!interactive) throw new Error("Workflow template is required.");
    const listing = await listWorkflowTemplates({ source });
    if (listing.errorMessage) throw new Error(listing.errorMessage);
    id = await choose(
      "Which workflow should Heap download?",
      listing.templates
        .filter((t) => t.source === "marketplace")
        .map((t) => ({ name: t.name, value: t.id })),
    );
  }
  if (!id) throw new Error("Workflow template is required.");
  let workflow: ResolvedWorkflowTemplate;
  if (lockedTemplate) {
    workflow = lockedTemplate;
  } else {
    try {
      workflow = await resolveWorkflowTemplate(
        id,
        source ? { source } : undefined,
      );
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : String(error));
    }
  }
  if (workflow.source !== "bundled") {
    checkedPath(workflow.path);
  }
  if (!workflow.content.trim() || workflow.content.includes("\0"))
    throw new Error("Invalid or empty Workflow.");
  const label = source
    ? `custom (${id} from ${source})`
    : workflow.source === "extension"
      ? `personal (${workflow.id})`
      : bundledWorkflowLabel(id);
  return {
    workflow: workflow.content,
    label,
    ...(workflow.source === "extension"
      ? {
          verify: () => {
            try {
              assertWorkflowTemplateFresh(workflow);
            } catch (error) {
              throw new Error(
                error instanceof Error ? error.message : String(error),
              );
            }
          },
        }
      : {}),
  };
}

async function detectPrivatePackages(
  options: InitOptions,
  interactive: boolean,
  first: boolean,
  cwd: string,
): Promise<ValidatedPrivatePackages | undefined> {
  if (!first || options.monorepo === false) return undefined;
  if (!interactive && options.monorepo !== true) return undefined;
  const detected = detectMonorepo(cwd);
  if (options.monorepo === true) {
    if (!detected?.length)
      throw new Error("--monorepo requires a multi-package layout");
    return validatePrivatePackages(detected);
  }
  if (!detected?.length || !interactive) return undefined;
  const enabled = await chooseMonorepo(detected);
  if (!enabled) return undefined;
  return validatePrivatePackages(detected);
}

function projectTypeFor(cwd: string): ProjectType {
  const detected = detectProjectType(cwd);
  return detected === "unknown" ? "fullstack" : detected;
}

async function resolveMonorepoSpec(
  mode: "builtin" | "empty" | "custom" | "packages",
  options: InitOptions,
  interactive: boolean,
  cwd: string,
  validated: ValidatedPrivatePackages,
): Promise<{ spec: Record<string, string>; summary: string }> {
  if (mode === "empty") return { spec: {}, summary: "empty folder" };
  const projectType = projectTypeFor(cwd);
  if (mode === "builtin") {
    return {
      spec: builtinSpecFiles(projectType, validated.detections),
      summary: "built-in package guidelines",
    };
  }
  if (mode === "custom") {
    const files = await fetchCustomSpec({
      registry: options.registry,
      template: options.template,
      interactive,
    });
    const remote = new Set(validated.packages.map((pkg) => pkg.name));
    const spec = builtinSpecFiles(projectType, validated.detections, remote);
    for (const pkg of validated.packages) {
      Object.assign(spec, prefixPackageSpec(pkg.name, files));
    }
    validateSpecMap(spec);
    return { spec, summary: "downloaded package guidelines" };
  }

  const perPackage = new Map<string, "builtin" | "empty" | "custom">();
  const customFiles = new Map<string, Record<string, string>>();
  for (const pkg of validated.packages) {
    const choice = await choosePackageSpecMode(pkg.name, pkg.path);
    perPackage.set(pkg.name, choice);
    if (choice === "custom") {
      customFiles.set(
        pkg.name,
        await fetchCustomSpec({
          registry: options.registry,
          template: options.template,
          interactive: true,
        }),
      );
    }
  }
  if ([...perPackage.values()].every((choice) => choice === "empty"))
    return { spec: {}, summary: "empty folder" };
  const remote = new Set(
    [...perPackage.entries()]
      .filter(([, choice]) => choice !== "builtin")
      .map(([name]) => name),
  );
  const spec = builtinSpecFiles(projectType, validated.detections, remote);
  for (const pkg of validated.packages) {
    const files = customFiles.get(pkg.name);
    if (files) Object.assign(spec, prefixPackageSpec(pkg.name, files));
  }
  validateSpecMap(spec);
  return { spec, summary: "per-package guidelines" };
}

async function resolveSingleSpec(
  options: InitOptions,
  interactive: boolean,
): Promise<{ spec?: Record<string, string>; summary: string }> {
  let mode: "builtin" | "empty" | "custom";
  if (options.emptySpec) {
    mode = "empty";
  } else if (options.registry !== undefined || options.template !== undefined) {
    mode = "custom";
  } else if (options.append) {
    if (!interactive)
      throw new Error("--append requires --template or --registry.");
    mode = "custom";
  } else if (interactive) {
    const selected = await chooseSpecMode(false);
    if (selected === "packages")
      throw new Error("Packages require monorepo mode.");
    mode = selected;
  } else {
    mode = "builtin";
  }

  if (mode === "builtin") return { summary: "built-in templates to fill in" };
  if (mode === "empty") return { spec: {}, summary: "empty folder" };
  const files = await fetchCustomSpec({
    registry: options.registry,
    template: options.template,
    interactive,
  });
  validateSpecMap(files);
  return { spec: files, summary: "downloaded guidelines" };
}

export async function resolvePrivateAssetsWithSummary(
  options: InitOptions,
  interactive: boolean,
  context: ResolveContext = {},
): Promise<PrivateAssetResolution> {
  if (options.overwrite)
    throw new Error("--overwrite is unsupported for private knowledge.");
  for (const [flag, value] of Object.entries({
    "--template": options.template,
    "--registry": options.registry,
    "--workflow": options.workflow,
    "--workflow-source": options.workflowSource,
  })) {
    if (value !== undefined && !String(value).trim())
      throw new Error(`${flag} requires a non-empty value.`);
  }
  if (
    options.emptySpec &&
    (options.template || options.registry || options.append)
  )
    throw new Error(
      "--empty-spec conflicts with --template, --registry and --append.",
    );
  if (
    options.workflowSource &&
    isExtensionWorkflowReference(options.workflow?.trim() ?? "")
  )
    throw new Error(
      "--workflow-source cannot be combined with a personal extension workflow reference.",
    );
  if (
    options.workflowSource &&
    (options.workflow?.trim() === NATIVE_WORKFLOW_ID ||
      (!interactive && !options.workflow))
  )
    throw new Error("--workflow-source requires a non-native --workflow.");

  const first = context.first ?? true;
  const cwd = context.cwd ?? process.cwd();

  const workflow = await resolvePrivateWorkflow(options, interactive);
  const workflowField =
    workflow.workflow !== undefined ? { workflow: workflow.workflow } : {};
  const validated = await detectPrivatePackages(
    options,
    interactive,
    first,
    cwd,
  );

  if (validated) {
    let mode: "builtin" | "empty" | "custom" | "packages";
    if (options.emptySpec) mode = "empty";
    else if (options.registry !== undefined || options.template !== undefined)
      mode = "custom";
    else if (interactive) mode = await chooseSpecMode(true);
    else {
      if (options.append)
        throw new Error("--append requires --template or --registry.");
      mode = "builtin";
    }
    const selected = await resolveMonorepoSpec(
      mode,
      options,
      interactive,
      cwd,
      validated,
    );
    const assets: PrivateAssets = {
      ...workflowField,
      spec: selected.spec,
      packages: validated.packages,
      defaultPackage: validated.defaultPackage,
    };
    if (workflow.verify) assetFreshness.set(assets, workflow.verify);
    return {
      assets,
      summary: { spec: selected.summary, workflow: workflow.label },
    };
  }

  const selected = await resolveSingleSpec(options, interactive);
  const assets: PrivateAssets = {
    ...workflowField,
    ...(selected.spec !== undefined ? { spec: selected.spec } : {}),
  };
  if (workflow.verify) assetFreshness.set(assets, workflow.verify);
  return {
    assets,
    summary: { spec: selected.summary, workflow: workflow.label },
  };
}

export async function resolvePrivateAssets(
  options: InitOptions,
  interactive: boolean,
  context: ResolveContext = {},
): Promise<PrivateAssets> {
  return (await resolvePrivateAssetsWithSummary(options, interactive, context))
    .assets;
}
