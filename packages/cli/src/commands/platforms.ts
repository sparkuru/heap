import chalk from "chalk";
import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { resolvePackTarget } from "../cli/runtime.js";
import {
  getConfiguredPlatforms,
  PLATFORM_IDS,
} from "../configurators/index.js";
import { integrations } from "../installer/storage.js";
import {
  listAvailableProjectPlatforms,
  listConfiguredProjectPlatforms,
} from "../platforms/project.js";
import { AI_TOOLS } from "../types/ai-tools.js";
import { sanitizeExtensionText } from "./extension-apply-common.js";

type PlatformMode = "shared" | "private" | "unknown";

function availablePlatformMode(cwd: string): {
  mode: PlatformMode;
  warning?: string;
} {
  try {
    return {
      mode: resolvePackTarget(cwd).status === "private" ? "private" : "shared",
    };
  } catch {
    return {
      mode: "unknown",
      warning:
        "Project identity could not be verified; project-only platforms are hidden.",
    };
  }
}

function configuredProjectPlatforms(
  cwd: string,
): ReturnType<typeof listConfiguredProjectPlatforms> {
  // A project platform requires its ownership receipt. Existing projects
  // without one retain their original report without needing a Python probe.
  if (!fs.existsSync(path.join(cwd, ".heap"))) return [];
  if (
    !fs.lstatSync(path.join(cwd, ".heap", "project-platforms.json"), {
      throwIfNoEntry: false,
    })
  )
    return [];
  try {
    return listConfiguredProjectPlatforms(cwd);
  } catch (error) {
    // Project-instruction platforms are unavailable in Private copies. The
    // existing report remains usable there and from nested directories.
    try {
      const target = resolvePackTarget(cwd);
      if (
        target.status === "private" ||
        (target.status === "shared" &&
          fs.realpathSync(target.businessRoot) !== fs.realpathSync(cwd))
      ) {
        return [];
      }
    } catch {
      // Preserve the original error when identity cannot be established.
    }
    throw error;
  }
}

export function registerPlatformsCommand(program: Command): void {
  program
    .command("platforms")
    .description("Show configured platforms or available project integrations")
    .option("--available", "List available built-in and personal platforms")
    .option("--json", "Output machine-readable JSON")
    .action((options: { available?: boolean; json?: boolean }) => {
      try {
        if (options.available) {
          const available = listAvailableProjectPlatforms();
          const { mode, warning } = availablePlatformMode(process.cwd());
          const builtins = PLATFORM_IDS.filter(
            (id) =>
              mode === "shared" || integrations.includes(AI_TOOLS[id].cliFlag),
          ).map((id) => ({
            id,
            displayName: AI_TOOLS[id].name,
            configDir: AI_TOOLS[id].configDir,
          }));
          const extensions = (mode === "shared" ? available.platforms : []).map(
            ({ id, version, description }) => ({
              id,
              version,
              description,
            }),
          );
          const warnings = warning
            ? [...available.warnings, warning]
            : available.warnings;
          if (options.json) {
            console.log(
              JSON.stringify(
                {
                  platforms: [...builtins, ...extensions],
                  warnings,
                },
                null,
                2,
              ),
            );
            return;
          }
          console.log(chalk.bold("Available built-in platforms:"));
          for (const platform of builtins) {
            console.log(
              `  ${platform.displayName} (${platform.id}) — ${platform.configDir}`,
            );
          }
          if (extensions.length > 0) {
            console.log(
              chalk.bold("Available project-instructions platforms:"),
            );
            for (const platform of extensions) {
              console.log(
                `  ${sanitizeExtensionText(platform.id)}@${sanitizeExtensionText(platform.version)} — ${sanitizeExtensionText(platform.description)}`,
              );
            }
          }
          for (const item of warnings) {
            console.error(
              chalk.yellow(`Warning: ${sanitizeExtensionText(item)}`),
            );
          }
          return;
        }

        const cwd = process.cwd();
        const builtins = [...getConfiguredPlatforms(cwd)].map((id) => ({
          id,
          displayName: AI_TOOLS[id].name,
          configDir: AI_TOOLS[id].configDir,
        }));
        const extensions = configuredProjectPlatforms(cwd).map(
          ({ id, displayName, configDir }) => ({ id, displayName, configDir }),
        );
        const platforms = [...builtins, ...extensions];
        if (options.json) {
          console.log(JSON.stringify({ platforms }, null, 2));
          return;
        }
        if (platforms.length === 0) {
          console.log(chalk.gray("No platforms configured in this project."));
          return;
        }
        console.log(chalk.bold("Configured platforms:"));
        for (const platform of platforms) {
          console.log(
            `  ${sanitizeExtensionText(platform.displayName)} (${sanitizeExtensionText(platform.id)}) — ${sanitizeExtensionText(platform.configDir)}`,
          );
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(chalk.red("Error:"), sanitizeExtensionText(message));
        if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
          const detail = error instanceof Error ? error.stack : String(error);
          if (detail) console.error(sanitizeExtensionText(detail));
        }
        process.exitCode = 1;
      }
    });
}
