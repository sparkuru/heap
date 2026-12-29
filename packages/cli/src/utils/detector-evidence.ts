import {
  listExtensionDetectors,
  type ExtensionDetector,
  type ExtensionDetectorCondition,
} from "../extensions/registry.js";
import {
  createProjectEvidenceReader,
  type ProjectEvidenceReader,
} from "./project-evidence.js";

const MAX_DETECTORS = 128;
const MAX_TOTAL_CONDITIONS = 512;
const MAX_WARNINGS = 24;

interface DetectorMatch {
  reference: string;
  fingerprint: string;
  evidence: Set<string>;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === null || prototype === Object.prototype;
}

function compareConditions(
  left: ExtensionDetectorCondition,
  right: ExtensionDetectorCondition,
): number {
  const byFile = compareText(left.file, right.file);
  if (byFile !== 0) return byFile;
  const byKey = compareText(
    left.key?.join(".") ?? "",
    right.key?.join(".") ?? "",
  );
  if (byKey !== 0) return byKey;
  return compareText(JSON.stringify(left.equals), JSON.stringify(right.equals));
}

function conditionMatches(
  condition: ExtensionDetectorCondition,
  reader: ProjectEvidenceReader,
): boolean {
  if (condition.key === undefined) return reader.exists(condition.file);
  const object = reader.readObject(condition.file);
  if (object === null) return false;

  let value: unknown = object;
  for (const part of condition.key) {
    if (!isRecord(value) || !Object.hasOwn(value, part)) return false;
    value = value[part];
  }
  return condition.equals === undefined || value === condition.equals;
}

function conditionEvidence(
  detector: ExtensionDetector,
  condition: ExtensionDetectorCondition,
): string {
  const key = condition.key === undefined ? "" : `#${condition.key.join(".")}`;
  return `${detector.reference}: ${condition.file}${key}`;
}

function sortedWarnings(values: Iterable<string>): string[] {
  const unique = [...new Set(values)].sort(compareText);
  if (unique.length <= MAX_WARNINGS) return unique;
  return [
    ...unique.slice(0, MAX_WARNINGS - 1),
    "Additional detector warnings omitted.",
  ];
}

/** Evaluate registered detector rules against bounded local project evidence. */
export function detectExtensionSpecs(cwd: string): {
  matches: { reference: string; fingerprint: string; evidence: string[] }[];
  warnings: string[];
} {
  let listed: ReturnType<typeof listExtensionDetectors>;
  try {
    listed = listExtensionDetectors();
  } catch {
    return { matches: [], warnings: ["Could not list extension detectors."] };
  }

  const warnings = new Set(listed.warnings.slice(0, MAX_WARNINGS));
  const detectorLimitReached = listed.detectors.length > MAX_DETECTORS;
  const allDetectors = listed.detectors
    .slice(0, MAX_DETECTORS)
    .sort((left, right) => compareText(left.reference, right.reference));
  if (listed.warnings.length > MAX_WARNINGS) {
    warnings.add("Additional extension registry warnings were omitted.");
  }
  if (detectorLimitReached) {
    warnings.add("Additional extension detectors were omitted at the limit.");
  }

  const reader = createProjectEvidenceReader(cwd);
  const matches = new Map<string, DetectorMatch>();
  let totalConditions = 0;
  for (const detector of allDetectors.slice(0, MAX_DETECTORS)) {
    if (
      detector.all.length === 0 ||
      detector.all.length > MAX_TOTAL_CONDITIONS ||
      totalConditions + detector.all.length > MAX_TOTAL_CONDITIONS
    ) {
      warnings.add(
        "Additional extension detector rules were omitted at the limit.",
      );
      break;
    }
    totalConditions += detector.all.length;
    const conditions = [...detector.all].sort(compareConditions);
    const matched = conditions.every((condition) =>
      conditionMatches(condition, reader),
    );
    if (!matched) continue;

    const matchKey = JSON.stringify([
      detector.specReference,
      detector.fingerprint,
    ]);
    let match = matches.get(matchKey);
    if (match === undefined) {
      match = {
        reference: detector.specReference,
        fingerprint: detector.fingerprint,
        evidence: new Set<string>(),
      };
      matches.set(matchKey, match);
    }
    for (const condition of conditions) {
      match.evidence.add(conditionEvidence(detector, condition));
    }
  }

  for (const warning of reader.getWarnings()) warnings.add(warning);
  return {
    matches: [...matches.values()]
      .map((match) => ({
        reference: match.reference,
        fingerprint: match.fingerprint,
        evidence: [...match.evidence].sort(compareText),
      }))
      .sort(
        (left, right) =>
          compareText(left.reference, right.reference) ||
          compareText(left.fingerprint, right.fingerprint),
      ),
    warnings: sortedWarnings(warnings),
  };
}
