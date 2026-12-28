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
  parseRegistrySource,
  probeRegistryIndex,
  type RegistrySource,
  type SpecTemplate,
} from "../utils/template-fetcher.js";
import {
  listWorkflowTemplates,
  NATIVE_WORKFLOW_ID,
  resolveWorkflowTemplate,
} from "../utils/workflow-resolver.js";

interface PrivateAssets {
  spec?: Record<string, string>;
  workflow?: string;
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

function registryFor(source: string): RegistrySource {
  const registry = parseRegistrySource(source);
  checkedPath(registry.repo);
  if (registry.subdir) checkedPath(registry.subdir);
  checkedPath(registry.ref);
  if (registry.ref.startsWith("-")) throw new Error("Invalid registry ref");
  return registry;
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

async function selectSpec(
  options: InitOptions,
  interactive: boolean,
): Promise<PrivateAssets> {
  if (options.emptySpec) return { spec: {} };
  let registry = options.registry ? registryFor(options.registry) : undefined;
  const id = options.template?.trim();
  if (id && !registry) {
    throw new Error(
      `Template "${id}" requires an explicit registry source. Use --registry <source> --template ${id} to download it.`,
    );
  }
  if (!registry && !id) {
    if (!interactive) {
      if (options.append)
        throw new Error("--append requires --template or --registry.");
      return {};
    }
    const mode = await choose(
      "How should your project guidelines (Spec) start?",
      [
        ...(options.append
          ? []
          : [
              {
                name: "Built-in templates to fill in (offline)",
                value: "builtin",
              },
              {
                name: "Empty folder for your own rules (offline)",
                value: "empty",
              },
            ]),
        { name: "Fetch from your own registry (online)", value: "custom" },
      ],
    );
    if (mode === "builtin") return {};
    if (mode === "empty") return { spec: {} };
    if (mode === "custom") registry = registryFor(await customSource());
  }

  if (!registry) {
    // No implicit upstream. Without an explicit source there is nothing to fetch.
    return {};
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
    return { spec: await stageSpec(registry) };
  }
  const templates = probe.templates.filter((t) => t.type === "spec");
  let selectedId = id;
  if (!selectedId) {
    if (!interactive)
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
  return {
    spec: await stageSpec(registry, template),
  };
}

async function selectWorkflow(
  options: InitOptions,
  interactive: boolean,
): Promise<PrivateAssets> {
  let id = options.workflow?.trim();
  let source = options.workflowSource;
  if (!id && !source) {
    if (!interactive) return {};
    const bundled = (await listWorkflowTemplates()).templates;
    const mode = await choose("How should Heap guide each task (Workflow)?", [
      ...bundled.map((t) => ({
        name:
          t.id === NATIVE_WORKFLOW_ID
            ? "Default (offline) — plan, implement, verify and wrap up"
            : `${t.name} (offline)`,
        value: t.id,
      })),
      { name: "Fetch from your own registry (online)", value: "custom" },
    ]);
    if (mode === "custom") {
      source = await customSource();
    } else {
      id = mode;
    }
  }
  if (id === NATIVE_WORKFLOW_ID) return {};
  if (source) registryFor(source);
  if (!id) {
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
  const workflow = await resolveWorkflowTemplate(
    id,
    source ? { source } : undefined,
  );
  if (workflow.source !== "bundled") {
    checkedPath(workflow.path);
  }
  if (!workflow.content.trim() || workflow.content.includes("\0"))
    throw new Error("Invalid or empty Workflow.");
  return { workflow: workflow.content };
}

export async function resolvePrivateAssets(
  options: InitOptions,
  interactive: boolean,
): Promise<PrivateAssets> {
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
    (options.workflow?.trim() === NATIVE_WORKFLOW_ID ||
      (!interactive && !options.workflow))
  )
    throw new Error("--workflow-source requires a non-native --workflow.");
  return {
    ...(await selectSpec(options, interactive)),
    ...(await selectWorkflow(options, interactive)),
  };
}
