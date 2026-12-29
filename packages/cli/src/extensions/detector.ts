import * as path from "node:path";
import { parseDocument } from "yaml";
import { assertSafeExtensionId } from "./manifest.js";

export interface ExtensionDetectorCondition {
  file: string;
  key?: string[];
  equals?: string | number | boolean;
}

export interface ExtensionDetectorDescriptor {
  schema: 1;
  spec: string;
  all: ExtensionDetectorCondition[];
}

export const MAX_DETECTOR_DESCRIPTOR_BYTES = 16 * 1024;
export const MAX_DETECTORS_PER_EXTENSION = 32;
export const MAX_DETECTOR_CONDITIONS = 8;
export const MAX_DETECTOR_KEY_DEPTH = 8;

const DESCRIPTOR_FIELDS = new Set(["schema", "spec", "all"]);
const CONDITION_FIELDS = new Set(["file", "key", "equals"]);
const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
// eslint-disable-next-line no-control-regex -- descriptor strings must be safe to display and use as paths
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === null || prototype === Object.prototype;
}

function assertOnlyFields(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  label: string,
): void {
  if (Object.keys(value).some((key) => !allowed.has(key))) {
    throw new Error(`Invalid ${label}: unknown field`);
  }
}

function validateDetectorFilePath(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    Buffer.byteLength(value, "utf8") > 256 ||
    CONTROL_CHARS.test(value) ||
    value.includes("\\") ||
    value.includes(":") ||
    path.posix.isAbsolute(value) ||
    path.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value)
  ) {
    throw new Error("Invalid detector file path");
  }
  const normalized = path.posix.normalize(value);
  const segments = normalized.split("/");
  if (
    normalized !== value ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    segments.length > 16 ||
    segments.some(
      (segment) =>
        segment.length === 0 ||
        segment === "." ||
        segment === ".." ||
        segment.startsWith(".") ||
        segment.endsWith(" ") ||
        segment.endsWith(".") ||
        segment.trim() !== segment ||
        Buffer.byteLength(segment, "utf8") > 255 ||
        WINDOWS_RESERVED.test(segment) ||
        /[<>"|?*]/.test(segment),
    )
  ) {
    throw new Error("Invalid detector file path");
  }
  return normalized;
}

function parseCondition(
  value: unknown,
  index: number,
): ExtensionDetectorCondition {
  const label = `detector condition ${index}`;
  if (!isRecord(value)) {
    throw new Error(`Invalid ${label}: expected an object`);
  }
  assertOnlyFields(value, CONDITION_FIELDS, label);

  const file = validateDetectorFilePath(value["file"]);
  const hasKey = Object.hasOwn(value, "key");
  const hasEquals = Object.hasOwn(value, "equals");
  let key: string[] | undefined;
  if (hasKey) {
    const rawKey = value["key"];
    if (
      !Array.isArray(rawKey) ||
      rawKey.length === 0 ||
      rawKey.length > MAX_DETECTOR_KEY_DEPTH ||
      rawKey.some(
        (part) =>
          typeof part !== "string" ||
          part.length === 0 ||
          Buffer.byteLength(part, "utf8") > 128 ||
          CONTROL_CHARS.test(part) ||
          FORBIDDEN_KEYS.has(part),
      )
    ) {
      throw new Error(
        `Invalid ${label}: key must contain 1-${MAX_DETECTOR_KEY_DEPTH} safe path segments`,
      );
    }
    key = [...rawKey] as string[];
    if (!/\.(?:json|ya?ml)$/i.test(file)) {
      throw new Error(
        `Invalid ${label}: keyed files must use JSON, YAML or YML`,
      );
    }
  }

  if (hasEquals) {
    const equals = value["equals"];
    if (
      !hasKey ||
      key === undefined ||
      equals === null ||
      (typeof equals !== "string" &&
        typeof equals !== "number" &&
        typeof equals !== "boolean") ||
      (typeof equals === "number" && !Number.isFinite(equals))
    ) {
      throw new Error(
        `Invalid ${label}: equals requires a JSON scalar key value`,
      );
    }
    return { file, key, equals };
  }
  return key === undefined ? { file } : { file, key };
}

/** Parse the bounded schema-1 JSON detector descriptor. */
export function parseDetectorDescriptor(
  text: string,
  label = "detector descriptor",
): ExtensionDetectorDescriptor {
  if (Buffer.byteLength(text, "utf8") > MAX_DETECTOR_DESCRIPTOR_BYTES) {
    throw new Error(
      `Detector descriptor exceeds the ${MAX_DETECTOR_DESCRIPTOR_BYTES}-byte limit`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Invalid JSON in ${label}`);
  }

  const document = parseDocument(text, {
    schema: "json",
    uniqueKeys: true,
    strict: true,
    merge: false,
    prettyErrors: false,
  });
  if (document.errors.length > 0 || document.warnings.length > 0) {
    throw new Error(`Invalid JSON in ${label}: duplicate or invalid key`);
  }
  if (!isRecord(parsed)) {
    throw new Error(`Invalid ${label}: expected an object`);
  }
  assertOnlyFields(parsed, DESCRIPTOR_FIELDS, label);
  if (parsed["schema"] !== 1) {
    throw new Error(`Invalid ${label}: schema must be 1`);
  }

  let spec: string;
  try {
    const rawSpec = parsed["spec"];
    if (typeof rawSpec !== "string") throw new Error("Invalid spec");
    spec = assertSafeExtensionId(rawSpec);
  } catch {
    throw new Error(
      `Invalid ${label}: spec must be a safe same-bundle spec id`,
    );
  }

  const rawAll = parsed["all"];
  if (
    !Array.isArray(rawAll) ||
    rawAll.length === 0 ||
    rawAll.length > MAX_DETECTOR_CONDITIONS
  ) {
    throw new Error(
      `Invalid ${label}: all must contain 1-${MAX_DETECTOR_CONDITIONS} conditions`,
    );
  }
  const all = rawAll.map((condition, index) =>
    parseCondition(condition, index + 1),
  );
  return { schema: 1, spec, all };
}
