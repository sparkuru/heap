import path from "node:path";
import { Chalk } from "chalk";
import type { Command } from "commander";
import {
  listExtensions,
  readExtensionRegistry,
  registerExtension,
  unregisterExtension,
} from "../extensions/registry.js";
import { runExtensionApply } from "./extension-apply.js";

const chalk = new Chalk(
  process.env.NO_COLOR === undefined ? undefined : { level: 0 },
);

function err(message: string): never {
  throw new Error(message);
}

function sanitizeTerminal(value: string, keepNewlines = false): string {
  // Strip C0/C1 controls; terminal output should not contain raw control chars.
  // Structured command errors may keep self-generated line separators while
  // still sanitizing control characters inside untrusted fields.
  const controlChars = keepNewlines
    ? // eslint-disable-next-line no-control-regex -- intentional terminal control-char stripping
      /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g
    : // eslint-disable-next-line no-control-regex -- intentional terminal control-char stripping
      /[\u0000-\u001f\u007f-\u009f]/g;
  return value.replace(controlChars, "?");
}

function isPathLikeSource(source: string): boolean {
  return (
    source === "." ||
    source === ".." ||
    source.startsWith(`.${path.sep}`) ||
    source.startsWith(`..${path.sep}`) ||
    source.startsWith("./") ||
    source.startsWith("../") ||
    path.isAbsolute(source) ||
    source.includes("/") ||
    source.includes(path.sep)
  );
}

function runExtensionRegister(
  source: string,
  options: { replace?: boolean },
  cwd = process.cwd(),
): void {
  const trimmed = source.trim();
  if (!trimmed) err("Extension source is required.");
  if (!isPathLikeSource(trimmed)) {
    err(
      "Extension register requires an explicit local directory path (for example ./my-extension).",
    );
  }
  const sourceDir = path.resolve(cwd, trimmed);
  const manifest = registerExtension(sourceDir, Boolean(options.replace));
  const id = sanitizeTerminal(manifest.id);
  const version = sanitizeTerminal(manifest.version);
  console.log(chalk.green(`Registered personal extension ${id}@${version}.`));
  const nextLines: string[] = [];
  const seenKinds = new Set<string>();
  for (const entry of manifest.entries) {
    if (seenKinds.has(entry.kind)) continue;
    seenKinds.add(entry.kind);
    const reference = `ext:${id}/${sanitizeTerminal(entry.id)}`;
    if (entry.kind === "workflow") {
      nextLines.push(
        `  - heap workflow --template ${reference} (or heap init --workflow ${reference})`,
      );
    } else if (entry.kind === "spec") {
      nextLines.push(`  - heap extension apply spec ${reference}`);
    } else if (entry.kind === "agent") {
      nextLines.push(`  - heap extension apply agent ${reference}`);
    } else if (entry.kind === "context") {
      nextLines.push(`  - heap extension apply context ${reference}`);
    } else if (entry.kind === "platform") {
      nextLines.push(
        `  - heap extension apply platform ${reference} (Shared projects only)`,
      );
    } else if (entry.kind === "pack") {
      nextLines.push(`  - heap pack add ${reference} (in a Heap project)`);
    } else if (entry.kind === "workspace") {
      nextLines.push(`  - heap init --workspace ${reference}`);
    } else if (entry.kind === "registry") {
      nextLines.push(`  - heap extension list --registry ${reference}`);
    } else if (entry.kind === "detector") {
      nextLines.push(
        "  - a detector can suggest its linked spec during the first interactive Spec choice in `heap init`",
      );
    } else {
      nextLines.push("  - heap extension list");
    }
  }
  if (nextLines.length === 0) {
    console.log("Next: inspect entries with `heap extension list`.");
  } else {
    console.log("Next:");
    for (const line of nextLines) console.log(line);
  }
}

function runExtensionRegistryList(reference: string): void {
  if (!reference.startsWith("ext:")) {
    err("Extension registry list requires an ext:<bundle>/<entry> reference.");
  }
  const registry = readExtensionRegistry(reference);
  console.log(
    chalk.bold(`Heap extension registry ${sanitizeTerminal(reference)}`),
  );

  const kinds = [
    { kind: "workflow", label: "Workflows" },
    { kind: "spec", label: "Specs" },
  ] as const;
  for (const { kind, label } of kinds) {
    const resources = registry.resources.filter(
      (resource) => resource.kind === kind,
    );
    if (resources.length === 0) continue;
    console.log(`  ${label}:`);
    for (const resource of resources) {
      console.log(
        `    - ${sanitizeTerminal(resource.alias)} — ${sanitizeTerminal(resource.name)} (${sanitizeTerminal(resource.reference)})`,
      );
    }
  }
  if (registry.resources.length === 0) {
    console.log("  No workflow or spec resources are registered.");
  }
}

function runExtensionList(registryReference?: string): void {
  if (registryReference !== undefined) {
    runExtensionRegistryList(registryReference);
    return;
  }
  const catalog = listExtensions();
  console.log(chalk.bold("Heap extensions"));

  if (catalog.extensions.length === 0) {
    console.log(
      "  Personal: none (register with `heap extension register ./<path>`)",
    );
  } else {
    console.log("  Personal:");
    for (const manifest of catalog.extensions) {
      console.log(
        `    - ${sanitizeTerminal(manifest.id)}@${sanitizeTerminal(manifest.version)} — ${sanitizeTerminal(manifest.description)}`,
      );
      for (const entry of manifest.entries) {
        console.log(
          `        ext:${sanitizeTerminal(manifest.id)}/${sanitizeTerminal(entry.id)} [${sanitizeTerminal(entry.kind)}]`,
        );
      }
    }
  }

  if (catalog.warnings.length > 0) {
    console.log(chalk.yellow("  Warnings:"));
    for (const warning of catalog.warnings) {
      console.log(`    - ${sanitizeTerminal(warning)}`);
    }
  }
}

function runExtensionUnregister(reference: string): void {
  const id = reference.trim();
  if (!id) err("Personal extension id is required.");
  unregisterExtension(id);
  console.log(
    chalk.green(`Unregistered personal extension ${sanitizeTerminal(id)}.`),
  );
  console.log(
    "  Project copies, saved definitions, and task snapshots are unchanged.",
  );
}

function reportExtensionError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error(chalk.red("Error:"), sanitizeTerminal(message, true));
  if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
    console.error(
      error instanceof Error && error.stack
        ? sanitizeTerminal(error.stack, true)
        : error,
    );
  }
  process.exitCode = 1;
}

export function registerExtensionCommands(program: Command): void {
  const extension = program
    .command("extension")
    .description(
      "Register, list, unregister, and apply personal content extension bundles",
    );

  extension
    .command("register")
    .description(
      "Validate and snapshot a local extension bundle into your personal extension registry (offline; does not apply it)",
    )
    .argument(
      "<path>",
      "Explicit local extension bundle directory path (for example ./heap-rust)",
    )
    .option(
      "--replace",
      "Switch to a different version of a registered extension (same version with changed content is refused; project copies are unchanged)",
    )
    .action((source: string, options: { replace?: boolean }) => {
      try {
        runExtensionRegister(source, options);
      } catch (error) {
        reportExtensionError(error);
      }
    });

  extension
    .command("list")
    .description(
      "List registered personal extensions and their entries without requiring a Heap project",
    )
    .option(
      "--registry <reference>",
      "List resources from one personal offline registry entry (ext:<bundle>/<entry>)",
    )
    .action((options: { registry?: string }) => {
      try {
        runExtensionList(options.registry);
      } catch (error) {
        reportExtensionError(error);
      }
    });

  extension
    .command("unregister")
    .description(
      "Remove a personal extension registration and its unmodified managed snapshot",
    )
    .argument("<id>", "Personal extension id (for example heap-rust)")
    .action((reference: string) => {
      try {
        runExtensionUnregister(reference);
      } catch (error) {
        reportExtensionError(error);
      }
    });

  extension
    .command("apply")
    .description(
      "Apply one registered personal extension entry (spec, agent, context, or project platform) to the current Heap project. Pack entries use heap pack add ext:<id>/<entry>.",
    )
    .argument(
      "<kind>",
      "Entry kind to apply (spec, agent, context, or platform); apply Pack entries with heap pack add ext:<id>/<entry>",
    )
    .argument(
      "<reference>",
      "Qualified personal extension reference ext:<id>/<entry>",
    )
    .option(
      "--package <name>",
      "Configured package name for a spec entry in a monorepo (default: default_package)",
    )
    .action(
      (kind: string, reference: string, options: { package?: string }) => {
        try {
          runExtensionApply(kind, reference, { package: options.package });
        } catch (error) {
          reportExtensionError(error);
        }
      },
    );
}
