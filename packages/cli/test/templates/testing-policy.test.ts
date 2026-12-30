import { describe, expect, it } from "vitest";
import { collectClaudeTemplates } from "../../src/configurators/claude.js";
import { collectCodexTemplates } from "../../src/configurators/codex.js";
import { collectCopilotTemplates } from "../../src/configurators/copilot.js";
import { collectDshTemplates } from "../../src/configurators/dsh.js";
import { collectOmpTemplates } from "../../src/configurators/omp.js";
import { collectOpenCodeTemplates } from "../../src/configurators/opencode.js";
import { workflowMdTemplate } from "../../src/templates/trellis/index.js";

describe("testing guidance in installed templates", () => {
  it.each([
    ["claude", collectClaudeTemplates],
    ["codex", collectCodexTemplates],
    ["copilot", collectCopilotTemplates],
    ["dsh", collectDshTemplates],
    ["omp", collectOmpTemplates],
    ["opencode", collectOpenCodeTemplates],
  ] as const)(
    "%s carries policy through implementation, review and finish",
    (host, collect) => {
      const files = [...collect()];
      const routes = ["before-dev", "check", "finish-work"];
      if (host !== "dsh") routes.push("implement");
      for (const route of routes) {
        const prompts = files.filter(([path]) =>
          new RegExp(
            `[/-]${route}(?:/SKILL|[.](?:prompt|agent))?[.](?:md|toml)$`,
          ).test(path),
        );
        expect(prompts.length, route).toBeGreaterThan(
          route === "check" && host !== "dsh" ? 1 : 0,
        );
        for (const [path, prompt] of prompts) {
          if (route === "check") {
            expect(prompt, path).toMatch(/explicit edit authority/i);
            expect(prompt, path).toMatch(/read-only.*side effects/i);
          }
          if (route === "finish-work") {
            expect(prompt, path).toContain("task.py mode --task");
            expect(prompt, path).toContain("MODE.md");
            expect(prompt, path).toMatch(/skip.*optional.*mandatory/i);
            expect(prompt, path).toMatch(/post-commit.*pending.*archive.*requir/i);
          }
          expect(prompt, path).toContain(".heap/scripts/task.py testing");
          expect(prompt, path).toContain("--task");
          expect(prompt, path).toMatch(/--record .*skipped --reason/);
          expect(prompt, path).toMatch(/reuse .*passed evidence/i);
          expect(prompt, path).toContain("external CI");
          expect(prompt, path).not.toMatch(
            /and test commands|and focused tests|Tests pass\?|unit test added/,
          );
        }
      }
    },
  );

  it("keeps both execution breadcrumbs and phase details aligned", () => {
    for (const key of ["in_progress", "in_progress-inline"]) {
      const block = workflowMdTemplate
        .split(`\n[workflow-state:${key}]\n`)[1]
        ?.split(`[/workflow-state:${key}]`)[0];
      expect(block).toContain("task.py testing");
      expect(block).toContain("Phase 3.4");
    }
    for (const step of ["2.1", "2.2", "3.4"]) {
      const body = workflowMdTemplate
        .split(`#### ${step} `)[1]
        ?.split("\n#### ")[0];
      expect(body).toContain("heap task testing --task");
    }
  });
});
