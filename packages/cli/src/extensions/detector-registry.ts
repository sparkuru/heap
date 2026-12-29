import {
  MAX_DETECTORS_PER_EXTENSION,
  parseDetectorDescriptor,
  type ExtensionDetectorCondition,
} from "./detector.js";
import { listExtensionSnapshots, readExtensionEntry } from "./store.js";

export interface ExtensionDetector {
  reference: string;
  specReference: string;
  fingerprint: string;
  all: ExtensionDetectorCondition[];
}

export interface ExtensionDetectorListing {
  detectors: ExtensionDetector[];
  warnings: string[];
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** List validated detector entries from registered extension snapshots. */
export function listExtensionDetectors(): ExtensionDetectorListing {
  let listed: ReturnType<typeof listExtensionSnapshots>;
  try {
    listed = listExtensionSnapshots();
  } catch {
    return { detectors: [], warnings: ["Could not list extension detectors."] };
  }

  const warnings = [...listed.warnings];
  const detectors: ExtensionDetector[] = [];
  const snapshots = [...listed.extensions].sort((left, right) =>
    compareText(left.id, right.id),
  );
  for (const snapshot of snapshots) {
    const entries = snapshot.entries
      .filter((entry) => entry.kind === "detector")
      .sort((left, right) => compareText(left.id, right.id));
    if (entries.length > MAX_DETECTORS_PER_EXTENSION) {
      warnings.push(
        `Skipped detector entries in extension '${snapshot.id}': detector limit exceeded.`,
      );
      continue;
    }
    const firstEntry = entries[0];
    if (firstEntry === undefined) continue;
    const firstReference = `ext:${snapshot.id}/${firstEntry.id}`;
    try {
      const read = readExtensionEntry("detector", firstReference);
      if (read.fingerprint !== snapshot.fingerprint) {
        warnings.push(`Skipped changed detector extension '${snapshot.id}'.`);
        continue;
      }
      for (const entry of entries) {
        const reference = `ext:${snapshot.id}/${entry.id}`;
        const content = read.files[entry.path];
        if (content === undefined) {
          warnings.push(`Skipped invalid extension detector '${reference}'.`);
          continue;
        }
        try {
          const detector = parseDetectorDescriptor(content);
          if (
            !read.manifest.entries.some(
              (candidate) =>
                candidate.kind === "spec" && candidate.id === detector.spec,
            )
          ) {
            throw new Error("Missing same-extension spec");
          }
          detectors.push({
            reference,
            specReference: `ext:${snapshot.id}/${detector.spec}`,
            fingerprint: read.fingerprint,
            all: detector.all,
          });
        } catch {
          warnings.push(`Skipped invalid extension detector '${reference}'.`);
        }
      }
    } catch {
      warnings.push(`Skipped invalid detector extension '${snapshot.id}'.`);
    }
  }

  detectors.sort((left, right) => compareText(left.reference, right.reference));
  return {
    detectors,
    warnings: [...new Set(warnings)].sort(compareText),
  };
}
