import {
  parseExtensionEntryReference,
  resolveExtensionProjectTarget,
  sanitizeExtensionText,
  type ExtensionProjectTarget,
  type ParsedExtensionReference,
} from "./extension-apply-common.js";
import { applyExtensionSpec } from "./extension-apply-spec.js";
import { applyExtensionAgent } from "./extension-apply-agent.js";
import { applyExtensionContext } from "./extension-apply-context.js";
import { applyExtensionPlatform } from "./extension-apply-platform.js";

export interface ExtensionApplyOptions {
  package?: string;
  cwd?: string;
}

interface ExtensionApplyContext {
  target: ExtensionProjectTarget;
  reference: string;
  parsed: ParsedExtensionReference;
  options: ExtensionApplyOptions;
}

type ExtensionApplyHandler = (context: ExtensionApplyContext) => void;

// Keep kind dispatch table-driven so future content kinds can reuse the same
// project resolution, reference validation, preview, and rollback contracts.
const EXTENSION_APPLY_HANDLERS: Record<string, ExtensionApplyHandler> = {
  spec: ({ target, reference, options }) => {
    applyExtensionSpec(target, reference, { package: options.package });
  },
  agent: ({ target, reference }) => {
    applyExtensionAgent(target, reference);
  },
  context: ({ target, reference }) => {
    applyExtensionContext(target, reference);
  },
  platform: ({ target, reference, options }) => {
    if (options.package !== undefined) {
      throw new Error("--package is only supported for spec entries.");
    }
    applyExtensionPlatform(target, reference);
  },
};

export function extensionApplyKinds(): string[] {
  return Object.keys(EXTENSION_APPLY_HANDLERS);
}

export function runExtensionApply(
  kind: string,
  reference: string,
  options: ExtensionApplyOptions = {},
): void {
  const normalizedKind = kind.trim();
  const handler = Object.prototype.hasOwnProperty.call(
    EXTENSION_APPLY_HANDLERS,
    normalizedKind,
  )
    ? EXTENSION_APPLY_HANDLERS[normalizedKind]
    : undefined;
  if (!handler) {
    throw new Error(
      `Unsupported extension entry kind '${sanitizeExtensionText(normalizedKind)}'; apply supports: ${extensionApplyKinds().join(", ")}.`,
    );
  }
  if (!reference.trim()) {
    throw new Error(
      "Extension reference is required (expected ext:<id>/<entry>).",
    );
  }
  const parsed = parseExtensionEntryReference(reference);
  const cwd = options.cwd ?? process.cwd();
  const target = resolveExtensionProjectTarget(cwd);
  handler({ target, reference: reference.trim(), parsed, options });
}
