/**
 * Workflow template resolver.
 *
 * Centralizes how `heap init --workflow` and `heap workflow` discover and
 * fetch workflow.md content. Reuses `template-fetcher` helpers for registry
 * parsing, index probing, and git/http transport. The `native` workflow is a
 * virtual entry resolved directly from the bundled `workflowMdTemplate` to
 * avoid a duplicate file on disk that could drift out of sync.
 *
 * Boundary: command-layer callers (init.ts, commands/workflow.ts) should NOT
 * touch raw marketplace structures. They go through `resolveWorkflowTemplate`
 * and `listWorkflowTemplates` only.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { assertSourcePath } from "./remote-template-installer.js";
import {
  listExtensionSnapshots,
  readExtensionRegistry,
  readExtensionEntry,
} from "../extensions/registry.js";
import {
  channelDrivenSubagentDispatchWorkflowTemplate,
  tddWorkflowTemplate,
  workflowMdTemplate,
} from "../templates/trellis/index.js";
import {
  TIMEOUTS,
  RegistryBackendError,
  parseRegistrySource,
  probeRegistryIndex,
  runRegistryGit,
  type RegistryBackend,
  type RegistrySource,
  type SpecTemplate,
} from "./template-fetcher.js";

/**
 * The id used to refer to the bundled native workflow.
 *
 * Treated as heap-managed for hash-tracking: when this id is selected by
 * `init --workflow` or `heap workflow`, `.heap/workflow.md` stays in
 * `.template-hashes.json`. Any other id is user-managed local workflow and
 * must be removed from the hash file (the durable-state contract in
 * design.md "Durable-state contract").
 */
export const NATIVE_WORKFLOW_ID = "native";

/**
 * Resolved workflow template entry.
 *
 * `content` is the workflow.md body bytes (LF-normalized in storage).
 * `path` is the marketplace-relative path for remote entries, or
 *   `bundled:trellis/workflow.md` for the native virtual entry.
 */
export type WorkflowTemplateSource = "bundled" | "marketplace" | "extension";

export interface ResolvedWorkflowTemplate {
  id: string;
  type: "workflow";
  name: string;
  description?: string;
  path: string;
  content: string;
  /** Where the content came from (for error messages). */
  source: WorkflowTemplateSource;
  /** Verified snapshot fingerprint for personal extension entries. */
  fingerprint?: string;
  extensionId?: string;
  extensionVersion?: string;
  /** Offline registry metadata used to resolve an alias without remote lookup. */
  registryReference?: string;
  registryFingerprint?: string;
  registryAlias?: string;
  extensionReference?: string;
}

/**
 * Workflow template listing (metadata only, no content).
 */
export interface WorkflowTemplateListing {
  id: string;
  type: "workflow";
  name: string;
  description?: string;
  path: string;
  source: WorkflowTemplateSource;
  extensionId?: string;
  extensionVersion?: string;
  /** Snapshot fingerprint recorded when the entry was listed for selection. */
  extensionFingerprint?: string;
  /** Offline registry metadata used to recheck a listed alias. */
  registryReference?: string;
  registryFingerprint?: string;
  registryAlias?: string;
  extensionReference?: string;
}

export interface WorkflowResolveOptions {
  /**
   * Optional marketplace source (giget-style or HTTPS URL).
   * Omitted = resolve from bundled workflows only (no network).
   */
  source?: string;
}

export class WorkflowResolveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkflowResolveError";
  }
}

/** Whether a workflow id is an explicitly qualified personal extension reference. */
export function isExtensionWorkflowReference(id: string): boolean {
  return id.startsWith("ext:");
}

/**
 * Enumerate personal workflow entries with their listed snapshot version and
 * fingerprint. Broken entries are reported as warnings and do not hide healthy ones.
 */
export function listExtensionWorkflowTemplates(): {
  templates: WorkflowTemplateListing[];
  warnings: string[];
} {
  try {
    const { extensions, warnings } = listExtensionSnapshots();
    const templates: WorkflowTemplateListing[] = [];
    for (const manifest of extensions) {
      for (const entry of manifest.entries) {
        if (entry.kind !== "workflow") continue;
        templates.push({
          id: `ext:${manifest.id}/${entry.id}`,
          type: "workflow",
          name: `${manifest.id}/${entry.id}`,
          description: manifest.description,
          path: entry.path,
          source: "extension",
          extensionId: manifest.id,
          extensionVersion: manifest.version,
          extensionFingerprint: manifest.fingerprint,
        });
      }
    }
    return { templates, warnings };
  } catch (error) {
    return {
      templates: [],
      warnings: [
        `Personal extension workflows could not be read: ${
          error instanceof Error ? error.message : String(error)
        }`,
      ],
    };
  }
}

function extensionTemplateFromRead(
  id: string,
  result: ReturnType<typeof readExtensionEntry>,
): ResolvedWorkflowTemplate {
  const { manifest, entry, files, fingerprint } = result;
  if (entry.kind !== "workflow") {
    throw new WorkflowResolveError(
      `Workflow extension reference "${id}" does not point to a workflow entry.`,
    );
  }
  validateWorkflowPath(entry.path);
  if (!entry.path.toLowerCase().endsWith(".md")) {
    throw new WorkflowResolveError(
      `Workflow extension reference "${id}" has invalid path "${entry.path}" — must point to a Markdown file.`,
    );
  }
  const content = files[entry.path];
  if (
    typeof content !== "string" ||
    !content.trim() ||
    content.includes("\0")
  ) {
    throw new WorkflowResolveError(
      `Workflow extension reference "${id}" has a missing, empty, or invalid body.`,
    );
  }
  return {
    id: `ext:${manifest.id}/${entry.id}`,
    type: "workflow",
    name: `${manifest.id}/${entry.id}`,
    description: manifest.description,
    path: entry.path,
    content,
    source: "extension",
    fingerprint,
    extensionId: manifest.id,
    extensionVersion: manifest.version,
  };
}

function resolveExtensionWorkflow(id: string): ResolvedWorkflowTemplate {
  let result: ReturnType<typeof readExtensionEntry>;
  try {
    result = readExtensionEntry("workflow", id);
  } catch (error) {
    throw new WorkflowResolveError(
      `Workflow extension reference "${id}" could not be resolved: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  return extensionTemplateFromRead(id, result);
}

/**
 * Verify that a resolved extension still matches the version/fingerprint shown
 * in the selection listing. Prevents a replacement during the menu prompt
 * from being silently accepted.
 */
export function assertWorkflowListingMatches(
  listing: WorkflowTemplateListing | undefined,
  template: ResolvedWorkflowTemplate,
): void {
  if (listing?.source !== "extension") return;
  if (listing.registryReference !== undefined) {
    if (
      template.source !== "extension" ||
      template.id !== listing.id ||
      template.registryReference !== listing.registryReference ||
      template.registryFingerprint !== listing.registryFingerprint ||
      template.registryAlias !== listing.registryAlias ||
      template.extensionReference !== listing.extensionReference
    ) {
      throw new WorkflowResolveError(
        `Workflow registry alias "${listing.id}" changed after it was listed. Aborting without applying changed content; rerun the selection.`,
      );
    }
    return;
  }
  if (
    template.source !== "extension" ||
    template.id !== listing.id ||
    !listing.extensionFingerprint ||
    template.fingerprint !== listing.extensionFingerprint ||
    template.extensionVersion !== listing.extensionVersion
  ) {
    throw new WorkflowResolveError(
      `Workflow extension "${listing.id}" changed after it was listed. Aborting without applying changed content; rerun the selection.`,
    );
  }
}

/**
 * Re-read a personal extension entry and refuse writes if it changed after
 * preview/resolution. Bundled and marketplace templates have no local
 * snapshot to re-verify.
 */
export function assertWorkflowTemplateFresh(
  template: ResolvedWorkflowTemplate,
): void {
  if (template.source !== "extension") return;
  const extensionReference = template.extensionReference ?? template.id;
  if (template.registryReference !== undefined) {
    try {
      const registry = readExtensionRegistry(template.registryReference);
      const resource = registry.resources.find(
        (item) =>
          item.kind === "workflow" &&
          item.alias === template.registryAlias &&
          item.reference === extensionReference,
      );
      if (registry.fingerprint !== template.registryFingerprint || !resource) {
        throw new Error("offline registry snapshot changed");
      }
    } catch (error) {
      throw new WorkflowResolveError(
        `Workflow registry alias "${template.registryAlias ?? template.id}" changed or is no longer available after preview: ${
          error instanceof Error ? error.message : String(error)
        }. Aborting without writing changed content.`,
      );
    }
  }
  let fresh: ReturnType<typeof readExtensionEntry>;
  try {
    fresh = readExtensionEntry("workflow", extensionReference);
  } catch (error) {
    throw new WorkflowResolveError(
      `Workflow extension "${template.id}" changed or is no longer available after preview: ${
        error instanceof Error ? error.message : String(error)
      }. Aborting without writing changed content.`,
    );
  }
  const freshContent = fresh.files[fresh.entry.path];
  if (
    !template.fingerprint ||
    fresh.fingerprint !== template.fingerprint ||
    (template.registryFingerprint !== undefined &&
      fresh.fingerprint !== template.registryFingerprint) ||
    freshContent !== template.content
  ) {
    throw new WorkflowResolveError(
      `Workflow extension "${template.id}" changed after preview. Aborting without writing changed content; rerun to preview the updated workflow.`,
    );
  }
}

interface BundledWorkflow {
  id: string;
  name: string;
  description: string;
  path: string;
  content: string;
}

const BUNDLED_WORKFLOWS: readonly BundledWorkflow[] = [
  {
    id: NATIVE_WORKFLOW_ID,
    name: "Native Heap Workflow",
    description:
      "Default Heap Plan / Execute / Finish workflow bundled with the CLI",
    path: "bundled:trellis/workflow.md",
    content: workflowMdTemplate,
  },
  {
    id: "tdd",
    name: "TDD Workflow",
    description:
      "Heap workflow variant that drives Phase 2 with one red / green / refactor behavior slice at a time",
    path: "bundled:workflows/tdd.md",
    content: tddWorkflowTemplate,
  },
  {
    id: "channel-driven-subagent-dispatch",
    name: "Channel-Driven Sub-Agent Dispatch",
    description:
      "Heap workflow variant where the main session coordinates implement/check workers through heap channel",
    path: "bundled:workflows/channel-driven-subagent-dispatch.md",
    content: channelDrivenSubagentDispatchWorkflowTemplate,
  },
];

function bundledListingEntries(): WorkflowTemplateListing[] {
  return BUNDLED_WORKFLOWS.map((workflow) => ({
    id: workflow.id,
    type: "workflow" as const,
    name: workflow.name,
    description: workflow.description,
    path: workflow.path,
    source: "bundled" as const,
  }));
}

function findBundledWorkflow(id: string): ResolvedWorkflowTemplate | undefined {
  const workflow = BUNDLED_WORKFLOWS.find((item) => item.id === id);
  if (!workflow) return undefined;
  return {
    id: workflow.id,
    type: "workflow",
    name: workflow.name,
    description: workflow.description,
    path: workflow.path,
    content: workflow.content,
    source: "bundled",
  };
}

/**
 * Bundled native workflow entry — virtual, resolved without network access.
 */
function nativeListingEntry(): WorkflowTemplateListing {
  return bundledListingEntries()[0];
}

function nativeResolvedEntry(): ResolvedWorkflowTemplate {
  const entry = findBundledWorkflow(NATIVE_WORKFLOW_ID);
  if (!entry) {
    throw new WorkflowResolveError("Bundled native workflow is missing.");
  }
  return entry;
}

function parseSourceOrThrow(source: string): RegistrySource {
  try {
    const registry = parseRegistrySource(source);
    validateWorkflowPath(registry.subdir);
    if (registry.ref.startsWith("-")) {
      throw new WorkflowResolveError("Invalid workflow registry ref.");
    }
    return registry;
  } catch (err) {
    throw new WorkflowResolveError(
      `Invalid workflow marketplace source "${source}": ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

async function fetchWorkflowEntries(
  registry: RegistrySource | undefined,
  indexUrl: string,
): Promise<{
  templates: SpecTemplate[];
  backend?: RegistryBackend;
  errorMessage?: string;
}> {
  const probe = await probeRegistryIndex(indexUrl, registry);
  if (probe.error) {
    return {
      templates: [],
      backend: probe.backend,
      errorMessage: probe.error.message,
    };
  }
  if (probe.isNotFound) {
    return {
      templates: [],
      backend: probe.backend,
      errorMessage:
        "No marketplace index.json found at the configured source. Workflow templates require an index.json.",
    };
  }
  return { templates: probe.templates, backend: probe.backend };
}

/**
 * List available workflow templates.
 *
 * No source: returns bundled workflows only (offline, no network).
 * Explicit source: probes that source's index and returns bundled native plus
 * workflow entries from the source.
 */
export async function listWorkflowTemplates(
  options: WorkflowResolveOptions = {},
): Promise<{
  templates: WorkflowTemplateListing[];
  errorMessage?: string;
}> {
  if (!options.source) {
    return { templates: bundledListingEntries() };
  }

  if (options.source.startsWith("ext:")) {
    let registry: ReturnType<typeof readExtensionRegistry>;
    try {
      registry = readExtensionRegistry(options.source);
    } catch (error) {
      throw new WorkflowResolveError(
        `Offline workflow registry "${options.source}" could not be read: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    return {
      templates: registry.resources
        .filter((resource) => resource.kind === "workflow")
        .map((resource) => ({
          id: resource.alias,
          type: "workflow" as const,
          name: resource.name,
          path: resource.reference,
          source: "extension" as const,
          registryReference: options.source,
          registryFingerprint: registry.fingerprint,
          registryAlias: resource.alias,
          extensionReference: resource.reference,
        })),
    };
  }

  const result: WorkflowTemplateListing[] = [nativeListingEntry()];
  const registry = parseSourceOrThrow(options.source);
  const indexUrl = `${registry.rawBaseUrl}/index.json`;

  const fetched = await fetchWorkflowEntries(registry, indexUrl);
  if (fetched.errorMessage) {
    return { templates: result, errorMessage: fetched.errorMessage };
  }

  for (const t of fetched.templates) {
    if (t.type !== "workflow") continue;
    if (t.id === NATIVE_WORKFLOW_ID) continue;
    result.push({
      id: t.id,
      type: "workflow",
      name: t.name,
      ...(t.description ? { description: t.description } : {}),
      path: t.path,
      source: "marketplace",
    });
  }

  return { templates: result };
}

/**
 * Resolve a workflow id to its content.
 *
 * No source: resolves from bundled workflows only (offline).
 * Explicit source: native is bundled; other ids are resolved from the source.
 */
export async function resolveWorkflowTemplate(
  id: string,
  options: WorkflowResolveOptions = {},
): Promise<ResolvedWorkflowTemplate> {
  if (isExtensionWorkflowReference(id)) {
    if (options.source) {
      throw new WorkflowResolveError(
        `Workflow extension reference "${id}" cannot be combined with an explicit marketplace source. Omit --workflow-source/--marketplace to use the personal extension entry.`,
      );
    }
    return resolveExtensionWorkflow(id);
  }
  if (options.source?.startsWith("ext:")) {
    let registry: ReturnType<typeof readExtensionRegistry>;
    try {
      registry = readExtensionRegistry(options.source);
    } catch (error) {
      throw new WorkflowResolveError(
        `Offline workflow registry "${options.source}" could not be read: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    const resource = registry.resources.find(
      (item) => item.kind === "workflow" && item.alias === id,
    );
    if (!resource) {
      const available = registry.resources
        .filter((item) => item.kind === "workflow")
        .map((item) => item.alias);
      const hint =
        available.length > 0
          ? ` Available workflow aliases: ${available.join(", ")}.`
          : "";
      throw new WorkflowResolveError(
        `Workflow alias "${id}" was not found in offline registry "${options.source}".${hint}`,
      );
    }
    const resolved = resolveExtensionWorkflow(resource.reference);
    if (resolved.fingerprint !== registry.fingerprint) {
      throw new WorkflowResolveError(
        `Offline workflow registry "${options.source}" changed while resolving alias "${id}". Rerun the selection.`,
      );
    }
    return {
      id: resource.alias,
      type: "workflow",
      name: resource.name,
      path: resolved.path,
      content: resolved.content,
      source: "extension",
      fingerprint: resolved.fingerprint,
      extensionId: resolved.extensionId,
      extensionVersion: resolved.extensionVersion,
      registryReference: options.source,
      registryFingerprint: registry.fingerprint,
      registryAlias: resource.alias,
      extensionReference: resource.reference,
    };
  }
  const bundled = findBundledWorkflow(id);
  if (!options.source) {
    if (bundled) return bundled;
    const available = BUNDLED_WORKFLOWS.map((workflow) => workflow.id).join(
      ", ",
    );
    throw new WorkflowResolveError(
      `Workflow template "${id}" was not found in bundled workflows. Available bundled workflows: ${available}. Use --workflow-source <source> to resolve a workflow from an explicit custom source.`,
    );
  }

  if (id === NATIVE_WORKFLOW_ID) {
    return nativeResolvedEntry();
  }

  const registry = parseSourceOrThrow(options.source);
  const indexUrl = `${registry.rawBaseUrl}/index.json`;

  const fetched = await fetchWorkflowEntries(registry, indexUrl);
  if (fetched.errorMessage) {
    throw new WorkflowResolveError(
      `Could not fetch workflow template index: ${fetched.errorMessage}`,
    );
  }

  const entry = fetched.templates.find(
    (t) => t.id === id && t.type === "workflow",
  );
  if (!entry) {
    const available = fetched.templates
      .filter((t) => t.type === "workflow")
      .map((t) => t.id);
    const hint =
      available.length > 0
        ? ` Available workflow templates: ${available.join(", ")}`
        : "";
    throw new WorkflowResolveError(
      `Workflow template "${id}" not found in marketplace index.${hint} Use --workflow-source <source> to point at a custom workflow source.`,
    );
  }
  if (!entry.path?.endsWith(".md")) {
    throw new WorkflowResolveError(
      `Workflow template "${id}" has invalid path "${entry.path}" — must point to a workflow.md file.`,
    );
  }

  const backend = fetched.backend;
  const content = await fetchWorkflowFile(entry.path, registry, backend);

  return {
    id: entry.id,
    type: "workflow",
    name: entry.name,
    ...(entry.description ? { description: entry.description } : {}),
    path: entry.path,
    content,
    source: "marketplace",
  };
}

async function fetchWorkflowFile(
  relativePath: string,
  registry: RegistrySource | undefined,
  backend: RegistryBackend | undefined,
): Promise<string> {
  validateWorkflowPath(relativePath);
  if (!registry) {
    throw new WorkflowResolveError(
      "Workflow template source is required for remote workflow download.",
    );
  }
  const useGit = registry.preferGit || backend === "git";
  if (useGit) {
    return fetchWorkflowFileGit(registry, relativePath);
  }
  return fetchWorkflowFileHttp(registry.rawBaseUrl, relativePath);
}

async function fetchWorkflowFileHttp(
  rawBaseUrl: string,
  relativePath: string,
): Promise<string> {
  const url = `${rawBaseUrl.replace(/\/$/, "")}/${relativePath}`;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUTS.DOWNLOAD_MS),
    });
    if (res.status === 404) {
      throw new WorkflowResolveError(
        `Workflow template file not found at ${url}.`,
      );
    }
    if (!res.ok) {
      throw new WorkflowResolveError(
        `Could not fetch workflow template (HTTP ${res.status}) from ${url}.`,
      );
    }
    return await res.text();
  } catch (err) {
    if (err instanceof WorkflowResolveError) throw err;
    throw new WorkflowResolveError(
      `Workflow template download failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

function validateWorkflowPath(relativePath: string): void {
  const normalized = relativePath.replace(/\\/g, "/");
  if (
    path.win32.isAbsolute(normalized) ||
    /^[A-Za-z]:/.test(normalized) ||
    normalized.split("/").some((part) => part === "..")
  ) {
    throw new WorkflowResolveError(
      `Workflow template path "${relativePath}" must stay inside the marketplace root.`,
    );
  }
}

async function fetchWorkflowFileGit(
  registry: RegistrySource,
  relativePath: string,
): Promise<string> {
  // Single shallow clone of the registry ref, then read one file. We don't
  // share clone state with template-fetcher's downloadGitRegistryPath because
  // workflow resolution is a single-file fetch (not a directory copy).
  const dir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "trellis-workflow-"),
  );

  try {
    try {
      await runRegistryGit(dir, [
        "clone",
        "--filter=blob:none",
        "--no-checkout",
        registry.gitUrl,
        dir,
      ]);
      await runRegistryGit(dir, [
        "fetch",
        "--depth",
        "1",
        "origin",
        registry.ref,
      ]);
      await runRegistryGit(dir, ["checkout", "--detach", "FETCH_HEAD"]);
    } catch (err) {
      throw new RegistryBackendError(
        "network",
        `Could not clone registry ${registry.gitUrl}#${registry.ref}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    // The index and file come from separate checkouts. Check the full
    // chain again here, including the registry subdirectory itself.
    const sourceRoot = path.resolve(dir, registry.subdir);
    await assertSourcePath(dir, sourceRoot);
    const candidatePath = path.resolve(sourceRoot, relativePath);
    const rel = path.relative(sourceRoot, candidatePath);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new WorkflowResolveError(
        `Workflow template path "${relativePath}" escapes the marketplace root.`,
      );
    }
    await assertSourcePath(dir, candidatePath);
    const stat = fs.lstatSync(candidatePath, { throwIfNoEntry: false });
    if (!stat) {
      throw new WorkflowResolveError(
        `Workflow template file "${relativePath}" not found in ${registry.gitUrl}#${registry.ref}.`,
      );
    }
    if (!stat.isFile() || stat.nlink !== 1) {
      throw new WorkflowResolveError(
        `Workflow template "${relativePath}" must be a single-link regular Markdown file.`,
      );
    }
    const bytes = await fs.promises.readFile(candidatePath);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch (err) {
    if (err instanceof WorkflowResolveError) throw err;
    if (err instanceof RegistryBackendError) {
      throw new WorkflowResolveError(err.message);
    }
    throw new WorkflowResolveError(
      `Workflow template download failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {
      // best-effort cleanup; the OS will reap tmp dirs eventually
    });
  }
}
