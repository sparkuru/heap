import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { collectClaudeTemplates } from "../../src/configurators/claude.js";
import { collectCodexTemplates } from "../../src/configurators/codex.js";
import { collectCopilotTemplates } from "../../src/configurators/copilot.js";
import { collectDshTemplates } from "../../src/configurators/dsh.js";
import { collectOmpTemplates } from "../../src/configurators/omp.js";
import { collectOpenCodeTemplates } from "../../src/configurators/opencode.js";
import { workflowMdTemplate } from "../../src/templates/trellis/index.js";

describe("unattended guidance in installed templates", () => {
  it.each([
    ["claude", collectClaudeTemplates],
    ["codex", collectCodexTemplates],
    ["copilot", collectCopilotTemplates],
    ["dsh", collectDshTemplates],
    ["omp", collectOmpTemplates],
    ["opencode", collectOpenCodeTemplates],
  ] as const)(
    "%s keeps interactive approval and protects metadata writes",
    (_, collect) => {
      const files = [...collect()];
      for (const route of ["brainstorm", "finish-work"]) {
        const prompts = files.filter(([path]) =>
          new RegExp(`[/-]${route}(?:/SKILL|[.]prompt)?[.]md$`).test(path),
        );
        expect(prompts.length, route).toBeGreaterThan(0);
        for (const [path, body] of prompts) {
          expect(body, path).toContain("./.heap/bin/heap unattended next");
          if (route === "brainstorm") {
            expect(body).toContain("subsequent user message");
            expect(body).toContain("without waiting for a new reply");
            expect(body).not.toContain("For every non-trivial task");
          } else {
            expect(body).toContain("--no-commit");
            expect(body).toContain("private metadata");
            expect(body).toContain("task.py testing");
          }
        }
      }
      for (const [path, body] of files) {
        if (
          /session-start[.]py$|session-utils[.]js$|record-session[.]prompt[.]md$/.test(
            path,
          )
        ) {
          expect(body, path).toContain("heap unattended next");
          expect(body, path).not.toContain("until the user confirms start");
        }
      }
    },
  );

  it("keeps the native mirror and injected phase gates aligned", () => {
    const mirror = new URL(
      "../../../../marketplace/workflows/native/workflow.md",
      import.meta.url,
    );
    expect(workflowMdTemplate === readFileSync(mirror, "utf8")).toBe(true);
    for (const key of [
      "no_task",
      "planning",
      "planning-inline",
      "in_progress",
      "in_progress-inline",
      "in_progress-mode",
    ]) {
      const body = workflowMdTemplate
        .split(`\n[workflow-state:${key}]\n`)[1]
        ?.split(`[/workflow-state:${key}]`)[0];
      expect(body, key).toContain("./.heap/bin/heap unattended next");
    }
    for (const [step, guard] of [
      ["1.4", "without fresh confirmation"],
      ["3.4", "unrelated staged content"],
      ["3.5", "--no-commit"],
    ]) {
      const body = workflowMdTemplate
        .split(`#### ${step} `)[1]
        ?.split("\n#")[0];
      expect(body, step).toContain(guard);
    }
  });
});
