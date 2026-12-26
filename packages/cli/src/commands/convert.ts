import { collectCodexTemplates } from "../configurators/codex.js";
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

// Conversion must never generate its runtime from the checkout's scripts.
export function conversionTemplates(): string {
  const core = runtimeTemplates(render);
  core.set("config.yaml", configYamlTemplate);
  core.set("workflow.md", render(workflowMdTemplate));
  core.set(".gitignore", gitignoreTemplate);
  for (const [name, body] of getAllAgents()) core.set("agents/" + name, body);

  const integrations = collectCodexTemplates();
  integrations.set("AGENTS.md", agentsMdContent);
  integrations.set(".gitattributes", gitattributesTemplate);
  return JSON.stringify({
    core: Object.fromEntries(core),
    integrations: Object.fromEntries(
      Array.from(integrations, ([name, body]) => [name, render(body)]),
    ),
  });
}
