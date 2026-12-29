import { recordOnExit, runDebug } from "./debug.js";
import {
  isRuntimeCommand,
  registerRuntimeCommands,
  runRuntime,
} from "./runtime.js";
import { registerEnvironment, showHome } from "./environment.js";
import { uninstallGlobal } from "./environment-setup.js";
import { handleRootHelp, isHelpFlag, scopeLabel } from "./help.js";
import fs from "node:fs";
import path from "node:path";
import chalk from "chalk";
import { Command } from "commander";
import { migrate } from "../commands/migrate.js";
import { frontendToolsHelp } from "../commands/frontend-tools.js";
import { init } from "../commands/init.js";
import { registerPackCommands } from "../commands/pack.js";
import { registerExtensionCommands } from "../commands/extension.js";
import { update } from "../commands/update.js";
import { upgrade } from "../commands/upgrade.js";
import { uninstall } from "../commands/uninstall.js";
import { ablate, restore } from "../commands/ablate.js";
import { runMem } from "../commands/mem.js";
import {
  runWorkflowCommand,
  WorkflowCommandError,
} from "../commands/workflow.js";
import { registerChannelCommand } from "../commands/channel/index.js";
import { DIR_NAMES } from "../constants/paths.js";
import { PACKAGE_NAME, VERSION } from "../constants/version.js";
import { compareVersions } from "../utils/compare-versions.js";
import { getConfiguredPlatforms } from "../configurators/index.js";
import { AI_TOOLS } from "../types/ai-tools.js";

// Re-export for backwards compatibility (consumers should prefer constants/version.js)
export { VERSION, PACKAGE_NAME };

/**
 * Check if a heap update is available (compare project version with CLI version)
 */
function checkForUpdates(cwd: string): void {
  const versionFile = path.join(cwd, DIR_NAMES.WORKFLOW, ".version");

  if (!fs.existsSync(versionFile)) return;

  const projectVersion = fs.readFileSync(versionFile, "utf-8").trim();
  const cliVersion = VERSION;
  const comparison = compareVersions(cliVersion, projectVersion);

  if (comparison > 0) {
    // CLI is newer than project - update available
    console.log(
      chalk.yellow(
        `\n⚠️  heap update available: ${projectVersion} → ${cliVersion}`,
      ),
    );
    console.log(chalk.gray(`   Run: heap update\n`));
  } else if (comparison < 0) {
    // CLI is older than project - CLI needs updating
    console.log(
      chalk.yellow(
        `\n⚠️  Your CLI (${cliVersion}) is older than project (${projectVersion})`,
      ),
    );
    console.log(
      chalk.gray(
        `   Update your CLI manually to match or exceed the project version.\n`,
      ),
    );
  }
}

// Route "heap help <group>" to the same help as "heap <group> --help".
const argv = process.argv.slice(2);
recordOnExit(argv);
if (argv[0] === "help" && (isRuntimeCommand(argv[1]) || argv[1] === "mem")) {
  argv.shift();
  argv.push("--help");
}

const cwd = process.cwd();
const program = new Command();

program
  .name("heap")
  // Leave options after the command name to that command (e.g. fork init --version).
  .enablePositionalOptions()
  .description("AI-assisted development workflow framework for coding agents")
  .version(VERSION, "-v, --version", "output the version number");

program
  .command("init")
  .description("Initialize heap in the current project")
  .option("--claude", "Include Claude Code commands")
  .option("--opencode", "Include OpenCode commands")
  .option("--codex", "Include Codex skills")
  .option("--copilot", "Include GitHub Copilot hooks")
  .option("--dsh", "Include DeepSeek Harness (dsh) skills")
  .option("--omp", "Include Oh My Pi extension assets")
  .option(
    "--frontend-tools <names>",
    frontendToolsHelp,
    (value: string, previous?: string) =>
      previous === undefined ? value : `${previous},${value}`,
  )
  .option(
    "--pack <source>",
    "Apply an optional pack (official id, user:<id> personal pack, ext:<id>/<entry> extension pack entry, or local directory path like ./my-pack)",
  )
  .option(
    "--install-deps",
    "With --pack, explicitly authorize installing declared isolated pack dependencies (non-interactive). Does not authorize host/global config changes.",
  )
  .option(
    "--private",
    "Store knowledge and Git history under ~/.heap (no host changes by default)",
  )
  .option(
    "--install-integrations",
    "With External Private, install user-level integrations for explicit --codex, --claude or --opencode flags. Host approval is separate. Undo with heap integration uninstall <host>",
  )
  .option("--core-only", "Initialize without a host platform")
  .option(
    "--with-statusline",
    "Install the heap statusLine for Claude Code (off by default)",
  )
  .option("-y, --yes", "Skip prompts and use defaults")
  .option(
    "-u, --user <name>",
    "Initialize developer identity with specified name",
  )
  .option("-f, --force", "Overwrite existing files without asking")
  .option("-s, --skip-existing", "Skip existing files without asking")
  .option("--monorepo", "Force monorepo mode")
  .option("--no-monorepo", "Skip monorepo detection")
  .option(
    "-t, --template <name>",
    "Use a remote spec template (requires --registry or a configured registry) or a personal extension spec entry ext:<id>/<entry> (local source, offline)",
  )
  .option("--empty-spec", "Initialize without generic spec files")
  .option(
    "--overwrite",
    "Overwrite existing spec directory when using template",
  )
  .option("--append", "Only add missing files when using template")
  .option(
    "-r, --registry <source>",
    "Use a custom template registry (e.g., gh:myorg/myrepo/specs)",
  )
  .option(
    "--workflow <id>",
    "Workflow template id for .heap/workflow.md (default: native; e.g., tdd, or personal extension ext:<id>/<entry>)",
  )
  .option(
    "--workflow-source <source>",
    "Custom marketplace source for the --workflow lookup (e.g., gh:myorg/myrepo/marketplace; mutually exclusive with ext: entries)",
  )
  .action(async (options: Record<string, unknown>) => {
    try {
      await init(options);
    } catch (error) {
      console.error(
        chalk.red("Error:"),
        error instanceof Error ? error.message : error,
      );
      if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
        console.error(error instanceof Error ? error.stack : error);
      }
      process.exit(1);
    }
  });

program
  .command("update")
  .description(
    "Show project changes and ask before applying (default No). Scripts must pass --yes or a conflict option.",
  )
  .option(
    "-y, --yes",
    "Apply without prompting. Keep modified files and skip modified migrations unless overridden by a conflict option.",
  )
  .option(
    "-f, --force",
    "Apply without prompting and overwrite modified files, including migrations",
  )
  .option(
    "-s, --skip-all",
    "Apply without prompting and skip modified files and migrations",
  )
  .option(
    "-n, --create-new",
    "Apply with .new copies for modified files. Add --yes to skip modified migration prompts.",
  )
  .option("--allow-downgrade", "Allow downgrading to an older version")
  .option("--migrate", "Apply pending file migrations (renames/deletions)")
  .action(async (options: Record<string, unknown>) => {
    try {
      await update({
        yes: options.yes as boolean,
        force: options.force as boolean,
        skipAll: options.skipAll as boolean,
        createNew: options.createNew as boolean,
        allowDowngrade: options.allowDowngrade as boolean,
        migrate: options.migrate as boolean,
      });
    } catch (error) {
      console.error(
        chalk.red("Error:"),
        error instanceof Error ? error.message : error,
      );
      if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
        console.error(error instanceof Error ? error.stack : error);
      }
      process.exit(1);
    }
  });

program
  .command("upgrade")
  .description("CLI self-upgrade is temporarily unavailable")
  .option("--tag <tag>", "Unavailable while self-upgrade is paused")
  .action(() => {
    try {
      upgrade();
    } catch (error) {
      console.error(
        chalk.red("Error:"),
        error instanceof Error ? error.message : error,
      );
      if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
        console.error(error instanceof Error ? error.stack : error);
      }
      process.exit(1);
    }
  });

program
  .command("uninstall")
  .allowExcessArguments(false)
  .description(
    `By default, detect the mode at the project root. External Private detaches only this copy and keeps knowledge, history, state and other copies. Shared and legacy Private remove ${DIR_NAMES.WORKFLOW}/ and managed guidance blocks. Keep platform files, integrations and the CLI. Unmanaged directories need no changes.`,
  )
  .option(
    "--global",
    "Remove the running managed CLI and its managed integrations. Keep projects and user data.",
  )
  .option("--json", "Output JSON (requires --global and --yes)")
  .option(
    "-y, --yes",
    "Apply the displayed changes without prompting (default No, required for scripts)",
  )
  .action(
    async (options: { global?: boolean; yes?: boolean; json?: boolean }) => {
      try {
        if (options.global) return uninstallGlobal(options);
        if (options.json) throw new Error("--json requires --global.");
        await uninstall({ yes: options.yes });
      } catch (error) {
        if (options.json) {
          process.exitCode = 1;
          console.log(
            JSON.stringify({
              success: false,
              error: error instanceof Error ? error.message : String(error),
            }),
          );
          return;
        }
        console.error(
          chalk.red("Error:"),
          error instanceof Error ? error.message : error,
        );
        if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
          console.error(error instanceof Error ? error.stack : error);
        }
        process.exit(1);
      }
    },
  );

program
  .command("migrate")
  .description(
    "Migrate a Trellis 0.6.17 project to .heap with a private backup",
  )
  .option(
    "--rollback",
    "Restore the previous layout after migration or interruption",
  )
  .action((options: { rollback?: boolean }) => {
    try {
      migrate(options);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  });

program
  .command("ablate")
  .description(
    "Temporarily remove all project heap surfaces with an external recovery transaction",
  )
  .option(
    "-y, --yes",
    "Apply the displayed changes without prompting (default No, required for scripts)",
  )
  .action(async (options: Record<string, unknown>) => {
    try {
      await ablate({
        yes: options.yes as boolean,
      });
    } catch (error) {
      console.error(
        chalk.red("Error:"),
        error instanceof Error ? error.message : error,
      );
      if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
        console.error(error instanceof Error ? error.stack : error);
      }
      process.exit(1);
    }
  });

program
  .command("restore")
  .description("Restore the exact project state saved by `heap ablate`")
  .option(
    "-y, --yes",
    "Apply the displayed changes without prompting (default No, required for scripts)",
  )
  .action(async (options: Record<string, unknown>) => {
    try {
      await restore({
        yes: options.yes as boolean,
      });
    } catch (error) {
      console.error(
        chalk.red("Error:"),
        error instanceof Error ? error.message : error,
      );
      if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
        console.error(error instanceof Error ? error.stack : error);
      }
      process.exit(1);
    }
  });

program
  .command("mem")
  .description(
    "Search/recall AI conversation history across Claude Code, Codex, OpenCode (run 'heap mem help' for subcommands and flags)",
  )
  .allowUnknownOption(true)
  .helpOption(false)
  .argument(
    "[args...]",
    "subcommand and arguments (list|search|context|extract|projects|help)",
  )
  .action((args: string[] = []) => {
    try {
      runMem(args);
      if (args.length === 1 && (isHelpFlag(args[0]) || args[0] === "help")) {
        console.log(scopeLabel("mem"));
      }
    } catch (error) {
      console.error(
        chalk.red("Error:"),
        error instanceof Error ? error.message : error,
      );
      if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
        console.error(error instanceof Error ? error.stack : error);
      }
      process.exit(1);
    }
  });

program
  .command("workflow")
  .description(
    "List workflow templates, switch the project default, or save a reusable task workflow",
  )
  .option(
    "-t, --template <id>",
    "Workflow template id (e.g., native, tdd, or personal extension ext:<id>/<entry>)",
  )
  .option(
    "-m, --marketplace <source>",
    "Custom marketplace source (e.g., gh:myorg/myrepo/marketplace; mutually exclusive with ext: entries)",
  )
  .option("--list", "List available workflow templates and exit")
  .option(
    "--offline",
    "With --list, show only bundled workflows without contacting the marketplace",
  )
  .option(
    "--save-as <name>",
    "Save a reusable workflow for task creation without switching the project workflow",
  )
  .option(
    "-f, --force",
    "Overwrite a modified project workflow or existing saved definition",
  )
  .option(
    "-n, --create-new",
    "Write .heap/workflow.md.new instead of replacing the active workflow",
  )
  .action(async (options: Record<string, unknown>) => {
    try {
      // Keep the Shared template picker and all explicit operations intact.
      if (
        argv.length === 1 &&
        !fs.existsSync(path.join(cwd, DIR_NAMES.WORKFLOW))
      ) {
        process.exitCode = runRuntime("workflow", []);
        return;
      }
      await runWorkflowCommand({
        template: options.template as string | undefined,
        marketplace: options.marketplace as string | undefined,
        list: options.list as boolean | undefined,
        offline: options.offline as boolean | undefined,
        saveAs: options.saveAs as string | undefined,
        force: options.force as boolean | undefined,
        createNew: options.createNew as boolean | undefined,
      });
    } catch (error) {
      if (error instanceof WorkflowCommandError) {
        console.error(chalk.red("Error:"), error.message);
        process.exit(1);
      }
      console.error(
        chalk.red("Error:"),
        error instanceof Error ? error.message : error,
      );
      if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
        console.error(error instanceof Error ? error.stack : error);
      }
      process.exit(1);
    }
  });

program
  .command("platforms")
  .description(
    "Show which AI platforms are configured (active) in the current project",
  )
  .option("--json", "Output machine-readable JSON")
  .action((options: Record<string, unknown>) => {
    try {
      const configured = getConfiguredPlatforms(cwd);
      const platforms = [...configured].map((id) => ({
        id,
        displayName: AI_TOOLS[id].name,
        configDir: AI_TOOLS[id].configDir,
      }));

      if (options.json) {
        console.log(JSON.stringify({ platforms }, null, 2));
        return;
      }

      if (platforms.length === 0) {
        console.log(chalk.gray("No platforms configured in this project."));
        return;
      }

      console.log(chalk.bold("Configured platforms:"));
      for (const p of platforms) {
        console.log(`  ${p.displayName} (${p.id}) — ${p.configDir}`);
      }
    } catch (error) {
      console.error(
        chalk.red("Error:"),
        error instanceof Error ? error.message : error,
      );
      if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
        console.error(error instanceof Error ? error.stack : error);
      }
      process.exit(1);
    }
  });

program
  .command("debug")
  .description(
    "Print local diagnostics as JSON (HEAP_DEBUG=1 records recent commands)",
  )
  .option("--clear", "Delete recorded command events")
  .action(runDebug);

registerPackCommands(program);
registerExtensionCommands(program);
registerRuntimeCommands(program, argv);
registerChannelCommand(program);

registerEnvironment(program);

if (!argv.length) {
  await showHome();
} else if (!handleRootHelp(program, argv)) {
  // Do not read project metadata for environment, help or machine output.
  if (
    ![
      "status",
      "doctor",
      "setup",
      "debug",
      "migrate",
      "extension",
      "help",
      "-v",
      "--version",
    ].includes(argv[0]) &&
    !(argv[0] === "uninstall" && argv.includes("--global")) &&
    !isRuntimeCommand(argv[0]) &&
    !argv.some((arg) => isHelpFlag(arg) || arg === "help" || arg === "--json")
  ) {
    checkForUpdates(cwd);
  }
  await program.parseAsync(argv, { from: "user" });
}
