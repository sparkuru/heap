import { describe, expect, it } from "vitest";

import { resolveAllAsSkills } from "../../src/configurators/shared.js";
import {
  getCommandTemplates,
  getSkillTemplates,
  type CommonTemplate,
} from "../../src/templates/common/index.js";
import { getAllPrompts } from "../../src/templates/copilot/index.js";
import { AI_TOOLS } from "../../src/types/ai-tools.js";

function templateContent(templates: CommonTemplate[], name: string): string {
  const template = templates.find((entry) => entry.name === name);
  expect(template, `Expected generated ${name} guidance`).toBeDefined();
  return template?.content ?? "";
}

function expectOptionalSpecIndexes(content: string): void {
  expect(content).toContain(".trellis/spec/guides/index.md");
  expect(content).not.toMatch(
    /^\s*cat \.trellis\/spec\/guides\/index\.md(?:\s*#.*)?\s*$/m,
  );
  expect(content).toMatch(/(?:only (?:if|when)[^.\n]*(?:exist|present)|(?:if|when) present)/i);
  expect(content).toMatch(
    /(?:missing|absent|empty)[^.\n]*(?:valid|intentional|supported)|(?:valid|intentional|supported)[^.\n]*(?:missing|absent|empty)/i,
  );
  expect(content).toMatch(
    /do not[^.\n]*(?:recreate|regenerate|bootstrap|create[^.\n]*(?:spec|guideline))/i,
  );
}

function expectOptionalLayerIndexes(content: string): void {
  expect(content).toContain(".trellis/spec/<package>/<layer>/index.md");
  expect(content).not.toMatch(/^\s*cat \.trellis\/spec\/<package>\/<layer>\/index\.md\s*$/m);
  expect(content).toMatch(/if present/i);
  expect(content).toMatch(/missing or empty specs are valid/i);
  expect(content).toMatch(/do not recreate them automatically/i);
}

describe("empty spec startup guidance", () => {
  it.each([
    ["start", getCommandTemplates],
    ["before-dev", getSkillTemplates],
  ] as const)("common %s accepts absent spec indexes", (name, collect) => {
    expectOptionalSpecIndexes(templateContent(collect(), name));
  });

  it.each(["trellis-start", "trellis-before-dev"])(
    "Codex %s retains optional spec guidance in its skill format",
    (name) => {
      const skills = resolveAllAsSkills(AI_TOOLS.codex.templateContext);
      const content = templateContent(skills, name);

      expectOptionalSpecIndexes(content);
      expect(content).toMatch(/^---\n/);
      expect(content).toContain(`name: ${name}`);
      expect(content).not.toContain("/trellis:");
    },
  );

  it.each(["start", "before-dev", "parallel"])(
    "Copilot %s retains optional spec guidance in its prompt format",
    (name) => {
      const content = templateContent(getAllPrompts(), name);

      expectOptionalSpecIndexes(content);
      expect(content).toMatch(/^---\ndescription: "Trellis Copilot prompt:/);
    },
  );

  it("common check accepts missing layer indexes", () => {
    expectOptionalLayerIndexes(templateContent(getSkillTemplates(), "check"));
  });

  it("Codex check retains optional layer guidance", () => {
    expectOptionalLayerIndexes(templateContent(resolveAllAsSkills(AI_TOOLS.codex.templateContext), "trellis-check"));
  });

  it("Copilot check retains optional layer guidance", () => {
    expectOptionalLayerIndexes(templateContent(getAllPrompts(), "check"));
  });
});
