import { Chalk } from "chalk";
import { readExtensionAgent } from "../extensions/registry.js";
import {
  assertExtensionProjectTargetCurrent,
  assertPreflightHasNoConflicts,
  extensionDisplayPath,
  extensionTargetDisplay,
  parseExtensionEntryReference,
  preflightTargetFiles,
  printExtensionApplyPlan,
  publishPreparedFiles,
  sanitizeExtensionText,
  type ExtensionProjectTarget,
} from "./extension-apply-common.js";

const chalk = new Chalk(
  process.env.NO_COLOR === undefined ? undefined : { level: 0 },
);

const SAFE_AGENT_NAME = /^[A-Za-z0-9._-]+$/;
const SUPPORTED_PROVIDERS = new Set(["claude", "codex"]);

interface AgentSnapshot {
  name: string;
  content: string;
  provider?: "claude" | "codex";
  fingerprint: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateAgentSnapshot(
  reference: string,
  entryId: string,
): AgentSnapshot {
  // readExtensionAgent already validates and normalizes the Channel-format
  // definition from the verified snapshot; keep only boundary checks here.
  const snapshot = readExtensionAgent(reference);
  if (
    !isRecord(snapshot) ||
    typeof snapshot.name !== "string" ||
    typeof snapshot.content !== "string" ||
    typeof snapshot.fingerprint !== "string" ||
    !snapshot.fingerprint
  ) {
    throw new Error(
      `Extension agent '${sanitizeExtensionText(reference)}' returned an invalid snapshot.`,
    );
  }
  if (
    !SAFE_AGENT_NAME.test(snapshot.name) ||
    snapshot.name === "." ||
    snapshot.name === ".."
  ) {
    throw new Error(
      `Unsafe agent name '${sanitizeExtensionText(snapshot.name)}'.`,
    );
  }
  if (snapshot.name !== entryId) {
    throw new Error(
      `Agent name '${sanitizeExtensionText(snapshot.name)}' must match extension entry id '${sanitizeExtensionText(entryId)}'.`,
    );
  }
  if (snapshot.content.includes("\0") || snapshot.content.trim().length === 0) {
    throw new Error(
      `Agent '${sanitizeExtensionText(entryId)}' has an empty or invalid definition.`,
    );
  }
  const provider = snapshot.provider;
  if (
    provider !== undefined &&
    (typeof provider !== "string" || !SUPPORTED_PROVIDERS.has(provider))
  ) {
    throw new Error(
      `Unsupported agent provider '${sanitizeExtensionText(String(provider))}'. Supported providers: codex, claude.`,
    );
  }
  return {
    name: snapshot.name,
    content: snapshot.content,
    ...(provider !== undefined ? { provider } : {}),
    fingerprint: snapshot.fingerprint,
  };
}

function sameAgentSnapshots(
  left: AgentSnapshot,
  right: AgentSnapshot,
): boolean {
  return (
    left.fingerprint === right.fingerprint &&
    left.name === right.name &&
    left.content === right.content &&
    left.provider === right.provider
  );
}

export function applyExtensionAgent(
  target: ExtensionProjectTarget,
  reference: string,
): void {
  const { entryId } = parseExtensionEntryReference(reference);
  const initial = validateAgentSnapshot(reference, entryId);
  const relativePath = `agents/${initial.name}.md`;
  const initialPreflight = preflightTargetFiles(target, [
    { relativePath, content: initial.content },
  ]);

  console.log(chalk.bold("Extension apply (agent)"));
  console.log(`  Entry: ${sanitizeExtensionText(reference)}`);
  console.log(`  Agent: ${sanitizeExtensionText(initial.name)}`);
  console.log(
    `  Provider: ${
      initial.provider
        ? sanitizeExtensionText(initial.provider)
        : "(unspecified; select --provider when spawning)"
    }`,
  );
  printExtensionApplyPlan(
    initialPreflight,
    target,
    extensionTargetDisplay(target, "agents"),
  );
  assertPreflightHasNoConflicts(initialPreflight, "Agent");

  assertExtensionProjectTargetCurrent(target);
  const fresh = validateAgentSnapshot(reference, entryId);
  if (!sameAgentSnapshots(initial, fresh)) {
    throw new Error(
      `Extension agent '${sanitizeExtensionText(reference)}' changed after preview. Aborting without writing changed content; rerun to preview again.`,
    );
  }

  const finalPreflight = preflightTargetFiles(target, [
    { relativePath, content: fresh.content },
  ]);
  assertPreflightHasNoConflicts(finalPreflight, "Agent");

  const result = publishPreparedFiles(target, finalPreflight);
  const displayPath = extensionDisplayPath(target, relativePath);
  if (result.created === 0) {
    console.log(
      chalk.green(
        `  Applied agent '${sanitizeExtensionText(initial.name)}': already up to date at ${sanitizeExtensionText(displayPath)}.`,
      ),
    );
  } else {
    console.log(
      chalk.green(
        `  Applied agent '${sanitizeExtensionText(initial.name)}' to ${sanitizeExtensionText(displayPath)}.`,
      ),
    );
  }
  console.log(
    `  No agent was started and host configuration was not changed. Select it explicitly with --agent ${sanitizeExtensionText(initial.name)}.`,
  );
}
