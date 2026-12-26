import type { Command } from "commander";
import { report, showHome } from "./environment-report.js";
import { setup } from "./environment-setup.js";

export { showHome };

export function registerEnvironment(program: Command): void {
  for (const [name, description] of [
    ["status", "Show project, user settings and runtime"],
    ["doctor", "Check dependencies and suggest repairs"],
  ] as const) {
    program
      .command(name)
      .description(description)
      .option("--json", "Output JSON")
      .action(({ json }: { json?: boolean }) => report(name, Boolean(json)));
  }
  program
    .command("setup")
    .description("Configure user integrations and shell support")
    .option(
      "--integrations <hosts>",
      "Replace the entire host selection (codex,claude,opencode / auto / none)",
    )
    .option(
      "--shell <shell>",
      "Replace the entire shell selection (bash / zsh / none)",
    )
    .option("-y, --yes", "Apply explicit choices without prompting")
    .option("--json", "Output JSON (requires --yes and explicit choices)")
    .action(setup);
}
