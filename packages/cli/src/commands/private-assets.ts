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
  choosePackageSpecChoice,
  chooseSpecChoice,
  chooseOfflineRegistrySpec,
  chooseWorkflow,
  getSpecDetectorMatches,
  type PackageSpecChoice,
  type SpecDetectorMatch,
  type SpecChoice,
} from "./init-prompts.js";
import {
  chooseInitWorkspace,
  selectExplicitWorkspace,
} from "./init-workspace.js";
import {
  assertOfflineRegistryResourceFresh,
  assertExtensionSpecFresh,
  isExtensionReference,
  resolveOfflineRegistryResource,
  resolveExplicitExtensionSpec,
  type ResolvedOfflineRegistryResource,
  type ResolvedExtensionSpec,
} from "./init-extension-specs.js";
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
  if (!id && (!source || source.startsWith("ext:"))) {
    if (!interactive) {
      if (source?.startsWith("ext:")) {
        throw new Error(
          `Offline Workflow registry "${source}" requires --workflow <alias> in non-interactive init.`,
        );
      }
      return { label: "Native" };
    }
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
  if (source && !source.startsWith("ext:")) checkedRegistrySource(source);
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
): Promise<
  { validated: ValidatedPrivatePackages; verify?: () => void } | undefined
> {
  if (!first) {
    if (options.workspace !== undefined) {
      throw new Error(
        "Existing private workspace configuration is preserved. Omit --workspace.",
      );
    }
    return undefined;
  }
  if (options.workspace !== undefined) {
    const selected = selectExplicitWorkspace(cwd, options.workspace);
    return {
      validated: validatePrivatePackages(selected.packages),
      verify: selected.verify,
    };
  }
  if (options.monorepo === false) return undefined;
  if (!interactive && options.monorepo !== true) return undefined;
  const detected = detectMonorepo(cwd);
  if (options.monorepo === true) {
    if (!detected?.length)
      throw new Error("--monorepo requires a multi-package layout");
    return { validated: validatePrivatePackages(detected) };
  }
  if (!interactive) return undefined;
  const selected = await chooseInitWorkspace(cwd, detected);
  return selected
    ? {
        validated: validatePrivatePackages(selected.packages),
        verify: selected.verify,
      }
    : undefined;
}

function projectTypeFor(cwd: string): ProjectType {
  const detected = detectProjectType(cwd);
  return detected === "unknown" ? "fullstack" : detected;
}

async function resolveMonorepoSpec(
  selection: SpecChoice,
  options: InitOptions,
  interactive: boolean,
  cwd: string,
  validated: ValidatedPrivatePackages,
): Promise<{
  spec: Record<string, string>;
  summary: string;
  verify?: () => void;
}> {
  const mode = selection.mode;
  if (mode === "empty") return { spec: {}, summary: "empty folder" };
  const projectType = projectTypeFor(cwd);
  if (mode === "builtin") {
    return {
      spec: builtinSpecFiles(projectType, validated.detections),
      summary: "built-in package guidelines",
    };
  }
  if (mode === "extension") {
    const extension = selection.spec;
    const remote = new Set(validated.packages.map((pkg) => pkg.name));
    const spec = builtinSpecFiles(projectType, validated.detections, remote);
    for (const pkg of validated.packages) {
      Object.assign(spec, prefixPackageSpec(pkg.name, extension.files));
    }
    validateSpecMap(spec);
    return {
      spec,
      summary: `personal extension spec (${extension.reference})`,
      verify: () => assertExtensionSpecFresh(extension),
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

  const perPackage = new Map<
    string,
    "builtin" | "empty" | "custom" | "extension"
  >();
  const customFiles = new Map<string, Record<string, string>>();
  const extensionFiles = new Map<string, ResolvedExtensionSpec>();
  const verifies: (() => void)[] = [];
  for (const pkg of validated.packages) {
    const choice: PackageSpecChoice = await choosePackageSpecChoice(
      pkg.name,
      pkg.path,
    );
    perPackage.set(pkg.name, choice.mode);
    if (choice.mode === "custom") {
      customFiles.set(
        pkg.name,
        await fetchCustomSpec({
          registry: options.registry,
          template: options.template,
          interactive: true,
        }),
      );
    } else if (choice.mode === "extension") {
      extensionFiles.set(pkg.name, choice.spec);
      verifies.push(() => assertExtensionSpecFresh(choice.spec));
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
    const extension = extensionFiles.get(pkg.name);
    if (extension) {
      Object.assign(spec, prefixPackageSpec(pkg.name, extension.files));
    }
  }
  validateSpecMap(spec);
  return {
    spec,
    summary: "per-package guidelines",
    ...(verifies.length
      ? {
          verify: () => {
            for (const verify of verifies) verify();
          },
        }
      : {}),
  };
}

async function resolveSingleSpec(
  options: InitOptions,
  interactive: boolean,
  explicitExtension?: ResolvedExtensionSpec,
  detectorMatches: readonly SpecDetectorMatch[] = [],
): Promise<{
  spec?: Record<string, string>;
  summary: string;
  verify?: () => void;
}> {
  let choice: SpecChoice;
  if (options.emptySpec) {
    choice = { mode: "empty" };
  } else if (explicitExtension) {
    choice = { mode: "extension", spec: explicitExtension };
  } else if (options.registry !== undefined || options.template !== undefined) {
    choice = { mode: "custom" };
  } else if (options.append) {
    if (!interactive)
      throw new Error("--append requires --template or --registry.");
    choice = { mode: "custom" };
  } else if (interactive) {
    choice = await chooseSpecChoice(false, detectorMatches);
    if (choice.mode === "packages")
      throw new Error("Packages require monorepo mode.");
  } else {
    choice = { mode: "builtin" };
  }

  if (choice.mode === "builtin") {
    return { summary: "built-in templates to fill in" };
  }
  if (choice.mode === "empty") return { spec: {}, summary: "empty folder" };
  if (choice.mode === "packages") {
    throw new Error("Packages require monorepo mode.");
  }
  if (choice.mode === "extension") {
    const extension = choice.spec;
    validateSpecMap(extension.files);
    return {
      spec: { ...extension.files },
      summary: `personal extension spec (${extension.reference})`,
      verify: () => assertExtensionSpecFresh(extension),
    };
  }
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
  const offlineRegistrySelections: ResolvedOfflineRegistryResource[] = [];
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
  const registryReference = options.registry?.trim();
  const templateAlias = options.template?.trim();
  if (registryReference?.startsWith("ext:")) {
    options = { ...options, registry: registryReference };
    if (templateAlias && isExtensionReference(templateAlias)) {
      throw new Error(
        `Spec extension reference "${templateAlias}" cannot be combined with --registry; personal extension specs are local and offline.`,
      );
    }
    if (templateAlias) {
      const selection = resolveOfflineRegistryResource(
        registryReference,
        "spec",
        templateAlias,
      );
      offlineRegistrySelections.push(selection);
      options = {
        ...options,
        registry: undefined,
        template: selection.reference,
      };
    } else if (!interactive) {
      throw new Error(
        `Offline Spec registry "${registryReference}" requires --template <alias> in non-interactive init.`,
      );
    }
  }

  const workflowSource = options.workflowSource?.trim();
  const workflowAlias = options.workflow?.trim();
  if (workflowSource?.startsWith("ext:")) {
    options = { ...options, workflowSource };
    if (workflowAlias && isExtensionWorkflowReference(workflowAlias)) {
      throw new Error(
        `Workflow extension reference "${workflowAlias}" cannot be combined with --workflow-source.`,
      );
    }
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
    } else if (!interactive) {
      throw new Error(
        `Offline Workflow registry "${workflowSource}" requires --workflow <alias> in non-interactive init.`,
      );
    }
  }
  if (
    options.workflowSource &&
    isExtensionWorkflowReference(options.workflow?.trim() ?? "")
  )
    throw new Error(
      "--workflow-source cannot be combined with a personal extension workflow reference.",
    );
  if (
    options.workflowSource &&
    !options.workflowSource.startsWith("ext:") &&
    (options.workflow?.trim() === NATIVE_WORKFLOW_ID ||
      (!interactive && !options.workflow))
  )
    throw new Error("--workflow-source requires a non-native --workflow.");

  const extensionTemplate =
    options.template !== undefined &&
    isExtensionReference(options.template.trim());
  if (extensionTemplate && options.registry !== undefined) {
    throw new Error(
      `Spec extension reference "${options.template?.trim() ?? ""}" cannot be combined with --registry; personal extension specs are local and offline.`,
    );
  }
  let explicitExtension: ResolvedExtensionSpec | undefined;
  if (extensionTemplate && options.template !== undefined) {
    explicitExtension = resolveExplicitExtensionSpec(options.template.trim());
  }

  const first = context.first ?? true;
  const cwd = context.cwd ?? process.cwd();

  const workflow = await resolvePrivateWorkflow(options, interactive);
  const workflowField =
    workflow.workflow !== undefined ? { workflow: workflow.workflow } : {};
  const workspace = await detectPrivatePackages(
    options,
    interactive,
    first,
    cwd,
  );
  const validated = workspace?.validated;

  if (isExtensionReference(options.registry)) {
    const selection = await chooseOfflineRegistrySpec(options.registry);
    offlineRegistrySelections.push(selection);
    explicitExtension = resolveExplicitExtensionSpec(selection.reference);
    options = {
      ...options,
      registry: undefined,
      template: selection.reference,
    };
  }

  if (validated) {
    let selection: SpecChoice;
    if (options.emptySpec) selection = { mode: "empty" };
    else if (explicitExtension)
      selection = { mode: "extension", spec: explicitExtension };
    else if (options.registry !== undefined || options.template !== undefined)
      selection = { mode: "custom" };
    else if (interactive) {
      const detectorMatches =
        first && !options.append ? getSpecDetectorMatches(cwd) : [];
      selection = await chooseSpecChoice(true, detectorMatches);
    } else {
      if (options.append)
        throw new Error("--append requires --template or --registry.");
      selection = { mode: "builtin" };
    }
    const selected = await resolveMonorepoSpec(
      selection,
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
    const verifies = [
      workflow.verify,
      workspace?.verify,
      selected.verify,
      ...offlineRegistrySelections.map(
        (selection) => () => assertOfflineRegistryResourceFresh(selection),
      ),
    ].filter((verify): verify is () => void => verify !== undefined);
    if (verifies.length) {
      assetFreshness.set(assets, () => {
        for (const verify of verifies) verify();
      });
    }
    return {
      assets,
      summary: { spec: selected.summary, workflow: workflow.label },
    };
  }

  const detectorMatches =
    interactive &&
    first &&
    !options.emptySpec &&
    explicitExtension === undefined &&
    options.registry === undefined &&
    options.template === undefined &&
    !options.append
      ? getSpecDetectorMatches(cwd)
      : [];
  const selected = await resolveSingleSpec(
    options,
    interactive,
    explicitExtension,
    detectorMatches,
  );
  const assets: PrivateAssets = {
    ...workflowField,
    ...(selected.spec !== undefined ? { spec: selected.spec } : {}),
  };
  const verifies = [
    workflow.verify,
    selected.verify,
    ...offlineRegistrySelections.map(
      (selection) => () => assertOfflineRegistryResourceFresh(selection),
    ),
  ].filter((verify): verify is () => void => verify !== undefined);
  if (verifies.length) {
    assetFreshness.set(assets, () => {
      for (const verify of verifies) verify();
    });
  }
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
