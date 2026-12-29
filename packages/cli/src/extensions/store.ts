import {
  assertSafeExtensionId,
  cloneExtensionManifest,
  extensionDocumentPaths,
  isSafeExtensionId,
  parseExtensionManifestYaml,
  serializeExtensionManifest,
  SUPPORTED_EXTENSION_KINDS,
  type ExtensionEntry,
  type ExtensionManifest,
} from "./manifest.js";
import {
  createManagedBundleStore,
  type ManagedBundleAdapter,
} from "./managed-store.js";

const MAX_POINTER_BYTES = 8 * 1024;
const MAX_MANIFEST_BYTES = 256 * 1024;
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

function validateExtensionDocuments(
  manifest: ExtensionManifest,
  documents: Record<string, string>,
): void {
  for (const entry of manifest.entries) {
    if (entry.kind !== "workflow") continue;
    const content = documents[entry.path];
    if (content === undefined) {
      throw new Error(
        `Missing workflow document '${entry.path}' in extension '${manifest.id}'`,
      );
    }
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
  }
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
  assertSafeId: (id) => assertSafeExtensionId(id),
  strictUtf8: true,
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
