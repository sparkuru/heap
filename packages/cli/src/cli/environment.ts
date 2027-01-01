import type { Command } from "commander";
import { report, showHome } from "./environment-report.js";
import { runStorageDoctor } from "./environment-storage.js";
import { setup } from "./environment-setup.js";

export { showHome };

export function registerEnvironment(program: Command): void {
  program
    .command("status")
    .description("Show project, user settings and runtime")
    .option("--json", "Output JSON")
    .action(({ json }: { json?: boolean }) => report("status", Boolean(json)));
  program
    .command("doctor")
    .description("Check dependencies and suggest repairs")
    .option("--json", "Output JSON")
    .action(({ json }: { json?: boolean }) => report("doctor", Boolean(json)))
    .command("storage [directory]")
    .description("Inspect Heap storage boundaries and Git tracking")
    .option("--recursive", "Inspect real descendants of the selected directory")
    .option("--json", "Output the structured report as JSON")
    .action(
      async (
        directory: string | undefined,
        options: { recursive?: boolean; json?: boolean },
      ) => {
        process.exitCode = await runStorageDoctor(directory, options);
      },
    );
  program
    .command("setup")
    .description("Configure host integrations")
    .option(
      "--integrations <hosts>",
      "Replace the entire host selection (codex,claude,opencode / auto / none)",
    )
    .option("-y, --yes", "Apply explicit choices without prompting")
    .option("--json", "Output JSON (requires --yes and explicit choices)")
    .action(setup);
}
