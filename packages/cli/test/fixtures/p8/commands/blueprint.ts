import type { Command } from "commander";
import {
  makeDraft,
  exportPlan,
  importPlan,
  status,
} from "../utils/blueprint.js";

export function registerBlueprint(program: Command): void {
  const group = program
    .command("blueprint")
    .description("Reuse reviewed local plans as data only")
    .addHelpText(
      "after",
      [
        "",
        "Draft reads short lists under Workflow, Milestones, Acceptance, Architecture and Rationale in prd.md, design.md and implement.md.",
        "Private projects require the Blueprint prefix on headings, e.g. ## Blueprint Workflow.",
        "Check proposed sequential dependencies, fill sources[].evidence and edit plan before export. Share only the exported bundle.",
        "Import creates .heap/blueprints/<name>/plan.json. Edit workflow, architecture, milestones, dependsOn and acceptance there. Changes reset progress.",
      ].join("\n"),
    );
  function run(action: (root: string) => unknown): void {
    try {
      const result = action(process.cwd());
      if (result) console.log(JSON.stringify(result, null, 2));
    } catch (error) {
      group.error(
        error instanceof Error && !("code" in error)
          ? error.message
          : "Blueprint file operation failed. Check paths and permissions.",
      );
    }
  }
  group
    .command("draft")
    .description(
      "Create a private draft. Review ordering, fill blanks and add delivery evidence for every source",
    )
    .addHelpText(
      "after",
      "\nUnder Acceptance, use '- [Exact milestone text] Criterion' for a unique milestone in this task. Move sources[].unassignedAcceptance entries to the matching milestones and clear the list. Sequential dependencies are suggestions.",
    )
    .requiredOption(
      "--task <name>",
      "Archived task short name only, e.g. --task 12-24-last-time. Repeat in proposed order",
      (task: string, previous: string[] = []) => [...previous, task],
    )
    .requiredOption("--out <file>", "New local draft JSON")
    .action((o: { task: string[]; out: string }) =>
      run((root) => makeDraft(root, o.task, o.out)),
    );
  group
    .command("export <draft>")
    .description("Export only reviewed workflow, architecture and milestones")
    .requiredOption("--out <file>", "New bundle JSON")
    .requiredOption(
      "--reviewed",
      "Confirm delivery and review all plan fields for private information",
    )
    .action((input: string, o: { out: string; reviewed: boolean }) =>
      run((root) => exportPlan(root, input, o.out, o.reviewed)),
    );
  group
    .command("import <bundle>")
    .description(
      "Edit .heap/blueprints/<name>/plan.json for your business before starting. Changes reset progress",
    )
    .requiredOption("--name <name>", "New local plan name")
    .action((input: string, o: { name: string }) =>
      run((root) => importPlan(root, input, o.name)),
    );
  group
    .command("status <name>")
    .description("Show local progress and available milestones")
    .action((name: string) => run((root) => status(root, name)));
  group
    .command("done <name> <id>")
    .description("Record local completion after checking acceptance criteria")
    .requiredOption(
      "--evidence <text>",
      "Short non-secret verification evidence",
    )
    .action((name: string, id: string, o: { evidence: string }) =>
      run((root) => status(root, name, { id, evidence: o.evidence })),
    );
}
