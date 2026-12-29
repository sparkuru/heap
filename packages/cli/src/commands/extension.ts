import path from "node:path";
import { Chalk } from "chalk";
import type { Command } from "commander";
import {
  listExtensions,
  registerExtension,
  unregisterExtension,
} from "../extensions/registry.js";

const chalk = new Chalk(
  process.env.NO_COLOR === undefined ? undefined : { level: 0 },
);

function err(message: string): never {
  throw new Error(message);
}

function sanitizeTerminal(value: string): string {
  // Strip C0/C1 controls; terminal output should not contain raw control chars.
  // eslint-disable-next-line no-control-regex -- intentional terminal control-char stripping
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");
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
  console.log(
    `Next: use ext:${id}/<entry> with heap init --workflow or heap workflow --template`,
  );
}

function runExtensionList(): void {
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
  console.error(chalk.red("Error:"), sanitizeTerminal(message));
  if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
    console.error(
      error instanceof Error && error.stack
        ? sanitizeTerminal(error.stack)
        : error,
    );
  }
  process.exitCode = 1;
}

export function registerExtensionCommands(program: Command): void {
  const extension = program
    .command("extension")
    .description(
      "Register, list, and unregister personal content extensions in Heap home (works outside a project)",
    );

  extension
    .command("register")
    .description(
      "Validate and snapshot a local extension directory into your personal extension registry (offline; does not apply it)",
    )
    .argument(
      "<path>",
      "Explicit local extension directory path (for example ./my-extension)",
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
    .action(() => {
      try {
        runExtensionList();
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
}
