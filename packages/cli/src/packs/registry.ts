import { capabilityIds } from "./capabilities.js";
import {
  assertSafePackId,
  parsePackManifestYaml,
  serializePackManifest,
  type PackContent,
  type PackManifest,
} from "./store.js";
import {
  createManagedBundleStore,
  type ManagedBundleAdapter,
} from "../extensions/managed-store.js";

const MAX_POINTER_BYTES = 8 * 1024;
const MAX_MANIFEST_BYTES = 256 * 1024;

export function assertKnownPackCapabilities(manifest: PackManifest): void {
  const known = new Set(capabilityIds);
  const unknown = manifest.capabilities.filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new Error(
      `Pack declares unknown capability id(s): ${unknown.join(", ")}. Known audited capabilities: ${capabilityIds.join(", ")}`,
    );
  }
}

function clonePackManifest(manifest: PackManifest): PackManifest {
  return {
    schema: 1,
    id: manifest.id,
    version: manifest.version,
    description: manifest.description,
    workflow: manifest.workflow,
    capabilities: [...manifest.capabilities],
    files: [...manifest.files],
  };
}

const packAdapter: ManagedBundleAdapter<PackManifest> = {
  label: "pack",
  homeSegments: ["extensions", "packs"],
  manifestFileName: "pack.yaml",
  maxManifestBytes: MAX_MANIFEST_BYTES,
  maxPointerBytes: MAX_POINTER_BYTES,
  parseManifest: parsePackManifestYaml,
  serializeManifest: serializePackManifest,
  documentPaths: (manifest) => [manifest.workflow, ...manifest.files],
  assertSafeId: assertSafePackId,
  validateManifest: assertKnownPackCapabilities,
  cloneManifest: clonePackManifest,
};

const packStore = createManagedBundleStore(packAdapter);

export function registerPack(
  sourceDir: string,
  replace: boolean,
): PackManifest {
  return packStore.register(sourceDir, replace);
}

export function unregisterPack(id: string): void {
  packStore.unregister(id);
}

export function personalPacks(): {
  packs: PackManifest[];
  warnings: string[];
} {
  const listed = packStore.list();
  return { packs: listed.manifests, warnings: listed.warnings };
}

export function readPersonalPack(id: string): PackContent {
  const content = packStore.read(id);
  return {
    manifest: content.manifest,
    documents: content.documents,
  };
}

export function personalPackDir(id: string): string {
  return packStore.dir(id);
}
