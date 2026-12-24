import type { Command } from "commander";
import { unattended, type Options } from "../utils/unattended.js";

export function registerUnattended(program: Command): void {
  const group = program
    .command("unattended")
    // Allow group options on either side of the batch subcommand.
    .enablePositionalOptions(false)
    .option("--brief", "Show JSON summary without the full task list")
    .description(
      "Inspect and checkpoint an approved local batch. Never executes actions. Use only non-secret references.",
    );
  function run(
    operation: string,
    o: Options,
    dir?: string,
    action?: string,
  ): void {
    try {
      const report = unattended(process.cwd(), operation, o, dir, action);
      if (!group.opts().brief) {
        console.log(JSON.stringify(report, null, 2));
        return;
      }
      const { tasks, ...approval } = report.state;
      const claims = tasks
        .filter((task) => task.claim)
        .map(({ dir, claim }) => ({ dir, claim }));
      console.log(JSON.stringify({ ...report, state: { ...approval, claims } }));
    } catch (error) {
      group.error(error instanceof Error ? error.message : "Checkpoint failed");
    }
  }
  const collect = (value: string, previous: string[] = []): string[] => [
    ...previous,
    value,
  ];
  group
    .command("init")
    .description("Start one approved batch in this project on this host")
    .requiredOption(
      "--task <dir>",
      "exact task directory, repeat in priority order",
      collect,
    )
    .requiredOption(
      "--allow <actions>",
      "comma-separated subset of plan,implement,verify,commit,archive. Commit/archive require verify",
    )
    .requiredOption("--source <reference>", "original approval reference")
    .requiredOption(
      "--scope <text>",
      "boundaries, exclusions, stop conditions and specs",
    )
    .option(
      "--evidence <text>",
      "required after revoking outstanding claims. Confirm reconciled effects and exclude completed actions",
    )
    .option(
      "--environment <text>",
      "target alias and conventions for agent to check",
    )
    .option(
      "--depends <task:prerequisite>",
      "repeat for each dependency",
      collect,
    )
    .option("--expires <timestamp>", "ISO 8601 with timezone")
    .option("--retries <count>", "per step, 0-10", "1")
    .action((o: Options) => run("init", o));
  group
    .command("next")
    .description("Read only. Check blockers and reconcile claims before acting")
    .action(() => run("next", {}));
  group
    .command("begin <dir> <action>")
    .description("Claim the recommended step exclusively")
    .action((dir: string, a: string) => run("begin", {}, dir, a));
  group
    .command("finish <dir> <action>")
    .description(
      "Confirm checked effects. Verify requires a fresh task.py testing record. Archive requires the moved task.",
    )
    .requiredOption("--evidence <text>", "actual result and scope")
    .action((dir: string, a: string, o: Options) => run("finish", o, dir, a));
  group
    .command("fail <dir> <action>")
    .description(
      "Charge one confirmed failure and pause. Never retry uncertain effects.",
    )
    .requiredOption("--reason <text>", "recovery condition")
    .requiredOption(
      "--evidence <text>",
      "failure and confirmation of no outstanding effects",
    )
    .action((dir: string, a: string, o: Options) => run("fail", o, dir, a));
  group
    .command("block <dir>")
    .description(
      "Isolate a stopped task without spending retries. Retain any claim for reconciliation.",
    )
    .requiredOption("--reason <text>", "blocker and recovery condition")
    .action((dir: string, o: Options) => run("block", o, dir));
  group
    .command("resume <dir>")
    .description(
      "Clear resolved blocker without resetting retries or repeating claimed work",
    )
    .requiredOption("--evidence <text>", "resolution")
    .action((dir: string, o: Options) => run("resume", o, dir));
  group
    .command("revoke")
    .description("Close batch. Check outstanding effects before new approval.")
    .requiredOption("--reason <text>", "stop reason")
    .action((o: Options) => run("revoke", o));
}
