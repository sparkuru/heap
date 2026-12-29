import { listExtensionSnapshots, readExtensionEntry } from "./store.js";
import {
  parseExtensionRegistryDescriptor,
  validateExtensionRegistryTargets,
  type ExtensionRegistryResourceKind,
} from "./registry-index.js";
import {
  MAX_WORKSPACES_PER_EXTENSION,
  parseExtensionWorkspaceDescriptor,
  type ExtensionWorkspaceDescriptor,
} from "./workspace.js";

export {
  listExtensions,
  listExtensionSnapshots,
  readExtensionAgent,
  readExtensionContext,
  readExtensionEntry,
  readExtensionPack,
  readExtensionPlatform,
  readExtensionSpec,
  registerExtension,
  unregisterExtension,
} from "./store.js";

export interface ExtensionWorkspaceRead extends Omit<
  ExtensionWorkspaceDescriptor,
  "schema"
> {
  fingerprint: string;
}

export interface ExtensionWorkspaceListing {
  workspaces: (ExtensionWorkspaceRead & { reference: string })[];
  warnings: string[];
}

export interface ExtensionRegistryResourceRead {
  kind: ExtensionRegistryResourceKind;
  alias: string;
  entry: string;
  name: string;
  reference: `ext:${string}`;
}

export interface ExtensionRegistryRead {
  fingerprint: string;
  resources: ExtensionRegistryResourceRead[];
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Read one explicitly selected workspace descriptor from its registered snapshot. */
export function readExtensionWorkspace(
  reference: string,
): ExtensionWorkspaceRead {
  const result = readExtensionEntry("workspace", reference);
  const content = result.files[result.entry.path];
  if (content === undefined) {
    throw new Error(
      `Extension '${result.manifest.id}' is missing workspace descriptor '${result.entry.path}'`,
    );
  }
  const descriptor = parseExtensionWorkspaceDescriptor(content);
  return {
    file: descriptor.file,
    format: descriptor.format,
    path: descriptor.path,
    fingerprint: result.fingerprint,
  };
}

/** Read one explicitly selected offline resource index from its snapshot. */
export function readExtensionRegistry(
  reference: string,
): ExtensionRegistryRead {
  const result = readExtensionEntry("registry", reference);
  const content = result.files[result.entry.path];
  if (content === undefined) {
    throw new Error(
      `Extension '${result.manifest.id}' is missing registry descriptor '${result.entry.path}'`,
    );
  }
  const descriptor = parseExtensionRegistryDescriptor(content);
  validateExtensionRegistryTargets(descriptor, result.manifest.entries);
  return {
    fingerprint: result.fingerprint,
    resources: descriptor.resources.map(
      (resource): ExtensionRegistryResourceRead => ({
        ...resource,
        reference: `ext:${result.manifest.id}/${resource.entry}`,
      }),
    ),
  };
}

/** List validated workspace descriptors, reading each registered bundle once. */
export function listExtensionWorkspaces(): ExtensionWorkspaceListing {
  let listed: ReturnType<typeof listExtensionSnapshots>;
  try {
    listed = listExtensionSnapshots();
  } catch {
    return {
      workspaces: [],
      warnings: ["Could not list extension workspaces."],
    };
  }

  const warnings = [...listed.warnings];
  const workspaces: ExtensionWorkspaceListing["workspaces"] = [];
  const snapshots = [...listed.extensions].sort((left, right) =>
    compareText(left.id, right.id),
  );
  for (const snapshot of snapshots) {
    const entries = snapshot.entries
      .filter((entry) => entry.kind === "workspace")
      .sort((left, right) => compareText(left.id, right.id));
    if (entries.length > MAX_WORKSPACES_PER_EXTENSION) {
      warnings.push(
        `Skipped workspace entries in extension '${snapshot.id}': workspace limit exceeded.`,
      );
      continue;
    }
    const firstEntry = entries[0];
    if (firstEntry === undefined) continue;

    try {
      const firstReference = `ext:${snapshot.id}/${firstEntry.id}`;
      const read = readExtensionEntry("workspace", firstReference);
      if (read.fingerprint !== snapshot.fingerprint) {
        warnings.push(`Skipped changed workspace extension '${snapshot.id}'.`);
        continue;
      }
      for (const entry of entries) {
        const reference = `ext:${snapshot.id}/${entry.id}`;
        const content = read.files[entry.path];
        if (content === undefined) {
          warnings.push(`Skipped invalid extension workspace '${reference}'.`);
          continue;
        }
        try {
          const descriptor = parseExtensionWorkspaceDescriptor(content);
          workspaces.push({
            reference,
            file: descriptor.file,
            format: descriptor.format,
            path: descriptor.path,
            fingerprint: read.fingerprint,
          });
        } catch {
          warnings.push(`Skipped invalid extension workspace '${reference}'.`);
        }
      }
    } catch {
      warnings.push(`Skipped invalid workspace extension '${snapshot.id}'.`);
    }
  }

  workspaces.sort((left, right) =>
    compareText(left.reference, right.reference),
  );
  return {
    workspaces,
    warnings: [...new Set(warnings)].sort(compareText),
  };
}

export { validatePlatformDescriptor } from "./platform.js";
export { listExtensionDetectors } from "./detector-registry.js";
export type {
  ExtensionDetector,
  ExtensionDetectorListing,
} from "./detector-registry.js";
export type {
  ExtensionDetectorCondition,
  ExtensionDetectorDescriptor,
} from "./detector.js";
export type {
  ExtensionEntry,
  ExtensionEntryKind,
  ExtensionManifest,
} from "./manifest.js";
export type { ExtensionPlatform, ExtensionPlatformRead } from "./platform.js";
export type {
  ExtensionAgentProvider,
  ExtensionAgentRead,
  ExtensionContextRead,
  ExtensionSpecRead,
} from "./store.js";
export type { ExtensionWorkspaceDescriptor } from "./workspace.js";
