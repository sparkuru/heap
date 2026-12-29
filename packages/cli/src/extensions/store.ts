import * as path from "node:path";
import {
  assertSafeExtensionId,
  cloneExtensionManifest,
  extensionDocumentPaths,
  isSafeExtensionId,
  parseExtensionManifestYaml,
  serializeExtensionManifest,
  SUPPORTED_EXTENSION_KINDS,
  type ExtensionEntry,
  type ExtensionEntryKind,
  type ExtensionManifest,
} from "./manifest.js";
import {
  assertDistinctDocumentPaths,
  normalizeExtensionAgent,
  parseExtensionContextDescriptor,
  parseSpecDescriptor,
  specDocumentBundlePath,
  validateSpecDocument,
  type ExtensionAgentProvider,
  type ExtensionAgentRead,
  type ExtensionSpecRead,
} from "./content.js";
import type { ExtensionContextRead } from "./context.js";
import {
  MAX_PLATFORM_DESCRIPTOR_BYTES,
  parsePlatformDescriptor,
  type ExtensionPlatformRead,
} from "./platform.js";
import {
  MAX_DETECTOR_DESCRIPTOR_BYTES,
  MAX_DETECTORS_PER_EXTENSION,
  parseDetectorDescriptor,
} from "./detector.js";
import {
  MAX_WORKSPACE_DESCRIPTOR_BYTES,
  MAX_WORKSPACES_PER_EXTENSION,
  parseExtensionWorkspaceDescriptor,
} from "./workspace.js";
import {
  MAX_EXTENSION_REGISTRY_BYTES,
  parseExtensionRegistryDescriptor,
  validateExtensionRegistryTargets,
} from "./registry-index.js";
import {
  createManagedBundleStore,
  type ManagedBundleAdapter,
} from "./managed-store.js";
import { assertKnownPackCapabilities } from "../packs/registry.js";
import {
  parsePackManifestYaml,
  type PackContent,
  type PackManifest,
} from "../packs/store.js";

export type { ExtensionAgentProvider, ExtensionAgentRead, ExtensionSpecRead };
export type { ExtensionContextRead } from "./context.js";

const MAX_POINTER_BYTES = 8 * 1024;
const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_SPEC_TOTAL_BYTES = 16 * 1024 * 1024;
const MAX_PLATFORM_ENTRIES = 64;
// eslint-disable-next-line no-control-regex -- intentional terminal control-char sanitization
const CONTROL_CHARS = /[\u0000-\u001f\u007f\u0080-\u009f]/g;

function sanitizeDiagnostic(value: string): string {
  return value.replace(CONTROL_CHARS, "?");
}

function withSanitizedErrors<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const clean = sanitizeDiagnostic(message);
    if (error instanceof Error && clean === message) throw error;
    throw new Error(clean);
  }
}

function packDocumentLabel(entryId: string, extensionId: string): string {
  return `pack entry '${entryId}' in extension '${extensionId}'`;
}

function parseExtensionPackManifest(
  entry: ExtensionEntry,
  extensionId: string,
  content: string,
): PackManifest {
  return parsePackManifestYaml(
    content,
    `${packDocumentLabel(entry.id, extensionId)} descriptor`,
  );
}

function packBundleDocumentPath(entryPath: string, packFile: string): string {
  const directory = path.posix.dirname(entryPath);
  return directory === "." ? packFile : `${directory}/${packFile}`;
}

function packBundleDocumentPaths(
  entry: ExtensionEntry,
  extensionId: string,
  documents: Record<string, string>,
): string[] {
  const content = documents[entry.path];
  if (content === undefined) return [];
  const packManifest = parseExtensionPackManifest(entry, extensionId, content);
  return [packManifest.workflow, ...packManifest.files].map((packFile) =>
    packBundleDocumentPath(entry.path, packFile),
  );
}

interface ValidationContext {
  entry: ExtensionEntry;
  manifest: ExtensionManifest;
  content: string;
  documents: Record<string, string>;
  documentPaths: string[];
}

// Every supported kind must supply its own validator before it can register.
const validateByKind: Record<
  ExtensionEntryKind,
  (value: ValidationContext) => void
> = {
  workflow: ({ content, entry }) => {
    if (content.includes("\u0000")) {
      throw new Error(
        `Extension workflow document '${entry.path}' contains a NUL character`,
      );
    }
    if (content.trim().length === 0) {
      throw new Error(
        `Extension workflow document '${entry.path}' must not be empty or whitespace-only`,
      );
    }
  },
  spec: ({ content, entry, manifest, documents, documentPaths }) => {
    const descriptor = parseSpecDescriptor(
      content,
      `spec entry '${entry.id}' in extension '${manifest.id}'`,
    );
    let totalBytes = 0;
    for (const specFile of descriptor.files) {
      const bundlePath = specDocumentBundlePath(entry.path, specFile);
      documentPaths.push(bundlePath);
      const body = documents[bundlePath];
      if (body === undefined) {
        throw new Error(
          `Missing spec document '${bundlePath}' for spec entry '${entry.id}' in extension '${manifest.id}'`,
        );
      }
      validateSpecDocument(
        body,
        `'${bundlePath}' in extension '${manifest.id}'`,
      );
      totalBytes += Buffer.byteLength(body, "utf8");
      if (totalBytes > MAX_SPEC_TOTAL_BYTES) {
        throw new Error(
          `Spec entry '${entry.id}' in extension '${manifest.id}' exceeds the ${MAX_SPEC_TOTAL_BYTES}-byte total limit`,
        );
      }
    }
  },
  agent: ({ content, entry, manifest }) => {
    normalizeExtensionAgent(
      content,
      entry.id,
      `agent entry '${entry.id}' in extension '${manifest.id}'`,
    );
  },
  context: ({ content, entry, manifest }) => {
    parseExtensionContextDescriptor(
      content,
      entry.id,
      `context entry '${entry.id}' in extension '${manifest.id}'`,
    );
  },
  pack: ({ content, entry, manifest, documents, documentPaths }) => {
    const label = packDocumentLabel(entry.id, manifest.id);
    const packManifest = parseExtensionPackManifest(
      entry,
      manifest.id,
      content,
    );
    if (packManifest.id !== entry.id) {
      throw new Error(
        `Invalid ${label}: pack id '${packManifest.id}' must match entry id '${entry.id}'`,
      );
    }
    assertKnownPackCapabilities(packManifest);
    for (const bundlePath of packBundleDocumentPaths(
      entry,
      manifest.id,
      documents,
    )) {
      if (documents[bundlePath] === undefined) {
        throw new Error(`Missing pack document '${bundlePath}' for ${label}`);
      }
      documentPaths.push(bundlePath);
    }
  },
  platform: ({ content, entry, manifest }) => {
    try {
      parsePlatformDescriptor(content);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Invalid platform entry '${entry.id}' in extension '${manifest.id}': ${message}`,
      );
    }
  },
  detector: ({ content, entry, manifest }) => {
    let descriptor;
    try {
      descriptor = parseDetectorDescriptor(content);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Invalid detector entry '${entry.id}' in extension '${manifest.id}': ${message}`,
      );
    }
    if (
      !manifest.entries.some(
        (candidate) =>
          candidate.kind === "spec" && candidate.id === descriptor.spec,
      )
    ) {
      throw new Error(
        `Invalid detector entry '${entry.id}' in extension '${manifest.id}': referenced spec is missing from this extension`,
      );
    }
  },
  workspace: ({ content, entry, manifest }) => {
    try {
      parseExtensionWorkspaceDescriptor(content);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Invalid workspace entry '${entry.id}' in extension '${manifest.id}': ${message}`,
      );
    }
  },
  registry: ({ content, entry, manifest }) => {
    try {
      const descriptor = parseExtensionRegistryDescriptor(content);
      validateExtensionRegistryTargets(descriptor, manifest.entries);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Invalid registry entry '${entry.id}' in extension '${manifest.id}': ${message}`,
      );
    }
  },
};

function validateExtensionDocuments(
  manifest: ExtensionManifest,
  documents: Record<string, string>,
): void {
  const documentPaths: string[] = manifest.entries.map((entry) => entry.path);
  for (const entry of manifest.entries) {
    const content = documents[entry.path];
    if (content === undefined) {
      throw new Error(
        `Missing ${entry.kind} document '${entry.path}' in extension '${manifest.id}'`,
      );
    }
    validateByKind[entry.kind]({
      entry,
      manifest,
      content,
      documents,
      documentPaths,
    });
  }
  assertDistinctDocumentPaths(documentPaths, `extension '${manifest.id}'`);
}

const MAX_KIND_DOCUMENT_BYTES: Record<ExtensionEntryKind, number | undefined> =
  {
    workflow: undefined,
    spec: undefined,
    agent: undefined,
    context: undefined,
    pack: undefined,
    platform: MAX_PLATFORM_DESCRIPTOR_BYTES,
    detector: MAX_DETECTOR_DESCRIPTOR_BYTES,
    workspace: MAX_WORKSPACE_DESCRIPTOR_BYTES,
    registry: MAX_EXTENSION_REGISTRY_BYTES,
  };
const documentLimits = new WeakMap<ExtensionManifest, Map<string, number>>();

function extensionDocumentLimit(
  manifest: ExtensionManifest,
  documentPath: string,
): number | undefined {
  let limits = documentLimits.get(manifest);
  if (!limits) {
    limits = new Map();
    for (const entry of manifest.entries) {
      const limit = MAX_KIND_DOCUMENT_BYTES[entry.kind];
      if (limit !== undefined) {
        limits.set(entry.path, limit);
      }
    }
    documentLimits.set(manifest, limits);
  }
  return limits.get(documentPath);
}

const extensionAdapter: ManagedBundleAdapter<ExtensionManifest> = {
  label: "extension",
  homeSegments: ["extensions", "bundles"],
  manifestFileName: "manifest.yaml",
  maxManifestBytes: MAX_MANIFEST_BYTES,
  maxPointerBytes: MAX_POINTER_BYTES,
  parseManifest: parseExtensionManifestYaml,
  serializeManifest: serializeExtensionManifest,
  documentPaths: extensionDocumentPaths,
  maxDocumentBytes: extensionDocumentLimit,
  additionalDocumentPaths: (manifest, documents) => {
    const paths: string[] = [];
    for (const entry of manifest.entries) {
      if (entry.kind === "spec") {
        const descriptorText = documents[entry.path];
        if (descriptorText === undefined) continue;
        const descriptor = parseSpecDescriptor(
          descriptorText,
          `spec entry '${entry.id}' in extension '${manifest.id}'`,
        );
        for (const specFile of descriptor.files) {
          paths.push(specDocumentBundlePath(entry.path, specFile));
        }
      } else if (entry.kind === "pack") {
        paths.push(...packBundleDocumentPaths(entry, manifest.id, documents));
      }
    }
    return paths;
  },
  assertSafeId: (id) => assertSafeExtensionId(id),
  strictUtf8: true,
  validateManifest: (manifest) => {
    if (
      manifest.entries.filter((entry) => entry.kind === "platform").length >
      MAX_PLATFORM_ENTRIES
    ) {
      throw new Error(
        `Extension '${manifest.id}' exceeds the ${MAX_PLATFORM_ENTRIES}-platform limit`,
      );
    }
    if (
      manifest.entries.filter((entry) => entry.kind === "detector").length >
      MAX_DETECTORS_PER_EXTENSION
    ) {
      throw new Error(
        `Extension '${manifest.id}' exceeds the ${MAX_DETECTORS_PER_EXTENSION}-detector limit`,
      );
    }
    if (
      manifest.entries.filter((entry) => entry.kind === "workspace").length >
      MAX_WORKSPACES_PER_EXTENSION
    ) {
      throw new Error(
        `Extension '${manifest.id}' exceeds the ${MAX_WORKSPACES_PER_EXTENSION}-workspace limit`,
      );
    }
  },
  validateDocuments: validateExtensionDocuments,
  cloneManifest: cloneExtensionManifest,
};

const extensionStore = createManagedBundleStore(extensionAdapter);

export function registerExtension(
  absoluteDir: string,
  replace: boolean,
): ExtensionManifest {
  return extensionStore.register(absoluteDir, replace);
}

export function unregisterExtension(id: string): void {
  extensionStore.unregister(id);
}

export function listExtensions(): {
  extensions: ExtensionManifest[];
  warnings: string[];
} {
  const listed = extensionStore.list();
  return { extensions: listed.manifests, warnings: listed.warnings };
}

export function listExtensionSnapshots(): {
  extensions: (ExtensionManifest & { fingerprint: string })[];
  warnings: string[];
} {
  const listed = extensionStore.listSnapshots();
  return {
    extensions: listed.snapshots.map((snapshot) => ({
      ...snapshot.manifest,
      fingerprint: snapshot.fingerprint,
    })),
    warnings: listed.warnings,
  };
}

export interface ExtensionEntryRead {
  manifest: ExtensionManifest;
  entry: ExtensionEntry;
  files: Record<string, string>;
  fingerprint: string;
}

function parseEntryReference(reference: string): {
  bundleId: string;
  entryId: string;
} {
  const raw = String(reference);
  if (!raw.startsWith("ext:")) {
    throw new Error(
      `Invalid extension reference '${sanitizeDiagnostic(raw)}': expected ext:<id>/<entry>`,
    );
  }
  const rest = raw.slice("ext:".length);
  const slash = rest.indexOf("/");
  if (slash <= 0 || slash === rest.length - 1) {
    throw new Error(
      `Invalid extension reference '${sanitizeDiagnostic(raw)}': expected ext:<id>/<entry>`,
    );
  }
  if (rest.indexOf("/", slash + 1) !== -1) {
    throw new Error(
      `Invalid extension reference '${sanitizeDiagnostic(raw)}': expected ext:<id>/<entry>`,
    );
  }
  const bundleId = rest.slice(0, slash);
  const entryId = rest.slice(slash + 1);
  if (!isSafeExtensionId(bundleId) || !isSafeExtensionId(entryId)) {
    throw new Error(
      `Invalid extension reference '${sanitizeDiagnostic(raw)}': expected ext:<id>/<entry>`,
    );
  }
  return { bundleId, entryId };
}

export function readExtensionEntry(
  kind: string,
  reference: string,
): ExtensionEntryRead {
  return withSanitizedErrors(() => {
    const rawKind = String(kind);
    if (!(SUPPORTED_EXTENSION_KINDS as readonly string[]).includes(rawKind)) {
      throw new Error(
        `Unsupported extension entry kind '${sanitizeDiagnostic(rawKind)}'; this Heap build supports: ${SUPPORTED_EXTENSION_KINDS.join(", ")}. A newer Heap build may be required`,
      );
    }
    const { bundleId, entryId } = parseEntryReference(reference);
    const content = extensionStore.read(bundleId);
    const entry = content.manifest.entries.find(
      (candidate) => candidate.kind === rawKind && candidate.id === entryId,
    );
    if (!entry) {
      throw new Error(
        `Extension '${sanitizeDiagnostic(bundleId)}' has no ${sanitizeDiagnostic(rawKind)} entry '${sanitizeDiagnostic(entryId)}'`,
      );
    }
    if (content.documents[entry.path] === undefined) {
      throw new Error(
        `Extension '${sanitizeDiagnostic(bundleId)}' is missing content for '${sanitizeDiagnostic(entry.path)}'`,
      );
    }
    return {
      manifest: cloneExtensionManifest(content.manifest),
      entry: { ...entry },
      files: { ...content.documents },
      fingerprint: content.fingerprint,
    };
  });
}

export function readExtensionSpec(reference: string): ExtensionSpecRead {
  return withSanitizedErrors(() => {
    const result = readExtensionEntry("spec", reference);
    const descriptorText = result.files[result.entry.path];
    if (descriptorText === undefined) {
      throw new Error(
        `Extension '${sanitizeDiagnostic(result.manifest.id)}' is missing descriptor for spec entry '${sanitizeDiagnostic(result.entry.id)}'`,
      );
    }
    const descriptor = parseSpecDescriptor(
      descriptorText,
      `spec entry '${result.entry.id}' in extension '${result.manifest.id}'`,
    );
    const files: Record<string, string> = {};
    for (const specFile of descriptor.files) {
      const bundlePath = specDocumentBundlePath(result.entry.path, specFile);
      const body = result.files[bundlePath];
      if (body === undefined) {
        throw new Error(
          `Extension '${sanitizeDiagnostic(result.manifest.id)}' is missing spec document '${sanitizeDiagnostic(bundlePath)}'`,
        );
      }
      files[specFile] = body;
    }
    return { files, fingerprint: result.fingerprint };
  });
}

export function readExtensionAgent(reference: string): ExtensionAgentRead {
  return withSanitizedErrors(() => {
    const result = readExtensionEntry("agent", reference);
    const content = result.files[result.entry.path];
    if (content === undefined) {
      throw new Error(
        `Extension '${sanitizeDiagnostic(result.manifest.id)}' is missing content for agent entry '${sanitizeDiagnostic(result.entry.id)}'`,
      );
    }
    const normalized = normalizeExtensionAgent(
      content,
      result.entry.id,
      `agent entry '${result.entry.id}' in extension '${result.manifest.id}'`,
    );
    return {
      name: normalized.parsed.name,
      content: normalized.content,
      ...(normalized.parsed.provider !== undefined
        ? { provider: normalized.parsed.provider }
        : {}),
      fingerprint: result.fingerprint,
    };
  });
}

export function readExtensionContext(reference: string): ExtensionContextRead {
  return withSanitizedErrors(() => {
    const result = readExtensionEntry("context", reference);
    const content = result.files[result.entry.path];
    if (content === undefined) {
      throw new Error(
        `Extension '${sanitizeDiagnostic(result.manifest.id)}' is missing descriptor for context entry '${sanitizeDiagnostic(result.entry.id)}'`,
      );
    }
    const descriptor = parseExtensionContextDescriptor(
      content,
      result.entry.id,
      `context entry '${result.entry.id}' in extension '${result.manifest.id}'`,
    );
    return {
      name: descriptor.name,
      content,
      fingerprint: result.fingerprint,
    };
  });
}

export function readExtensionPlatform(
  reference: string,
): ExtensionPlatformRead {
  return withSanitizedErrors(() => {
    const result = readExtensionEntry("platform", reference);
    const content = result.files[result.entry.path];
    if (content === undefined) {
      throw new Error(
        `Extension '${sanitizeDiagnostic(result.manifest.id)}' is missing its platform descriptor`,
      );
    }
    return {
      ...parsePlatformDescriptor(content),
      fingerprint: result.fingerprint,
    };
  });
}

export function readExtensionPack(
  reference: string,
): PackContent & { fingerprint: string } {
  return withSanitizedErrors(() => {
    const result = readExtensionEntry("pack", reference);
    const content = result.files[result.entry.path];
    if (content === undefined) {
      throw new Error(
        `Extension '${sanitizeDiagnostic(result.manifest.id)}' is missing descriptor for pack entry '${sanitizeDiagnostic(result.entry.id)}'`,
      );
    }
    const label = packDocumentLabel(result.entry.id, result.manifest.id);
    const packManifest = parseExtensionPackManifest(
      result.entry,
      result.manifest.id,
      content,
    );
    if (packManifest.id !== result.entry.id) {
      throw new Error(
        `Invalid ${label}: pack id '${packManifest.id}' must match entry id '${result.entry.id}'`,
      );
    }
    assertKnownPackCapabilities(packManifest);
    const documents: Record<string, string> = {};
    for (const packFile of [packManifest.workflow, ...packManifest.files]) {
      const bundlePath = packBundleDocumentPath(result.entry.path, packFile);
      const body = result.files[bundlePath];
      if (body === undefined) {
        throw new Error(
          `Extension '${sanitizeDiagnostic(result.manifest.id)}' is missing pack document '${sanitizeDiagnostic(bundlePath)}' for pack entry '${sanitizeDiagnostic(result.entry.id)}'`,
        );
      }
      documents[packFile] = body;
    }
    return {
      manifest: packManifest,
      documents,
      fingerprint: result.fingerprint,
    };
  });
}
