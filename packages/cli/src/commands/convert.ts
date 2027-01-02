import { collectCodexTemplates } from "../configurators/codex.js";
import { collectOpenCodeTemplates } from "../configurators/opencode.js";
import { replacePythonCommandLiterals as render } from "../configurators/shared.js";
import { agentsMdContent } from "../templates/markdown/index.js";
import {
  configYamlTemplate,
  getAllAgents,
  gitattributesTemplate,
  gitignoreTemplate,
  runtimeTemplates,
  workflowMdTemplate,
} from "../templates/trellis/index.js";
import { historicalIntegrations } from "./conversion-history.js";

// Conversion must never generate its runtime from the checkout's scripts.
export function conversionTemplates(): string {
  const core = runtimeTemplates(render);
  core.set("config.yaml", configYamlTemplate);
  core.set("workflow.md", render(workflowMdTemplate));
  core.set(".gitignore", gitignoreTemplate);
  for (const [name, body] of getAllAgents()) core.set("agents/" + name, body);

  const integrations = collectCodexTemplates();
  for (const [name, body] of collectOpenCodeTemplates()) {
    const existing = integrations.get(name);
    if (existing !== undefined && existing !== body)
      throw new Error(`Conflicting conversion templates: ${name}`);
    integrations.set(name, body);
  }
  integrations.set("AGENTS.md", agentsMdContent);
  integrations.set(".gitattributes", gitattributesTemplate);
  return JSON.stringify({
    core: Object.fromEntries(core),
    integrations: Object.fromEntries(
      Array.from(integrations, ([name, body]) => [name, render(body)]),
    ),
    historical: historicalIntegrations,
  });
}
