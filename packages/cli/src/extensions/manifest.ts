import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

export interface ExtensionEntry {
  kind: ExtensionEntryKind;
  id: string;
  path: string;
}

export interface ExtensionManifest {
  schema: 1;
  id: string;
  version: string;
  description: string;
  entries: ExtensionEntry[];
}

export const SUPPORTED_EXTENSION_KINDS = [
  "workflow",
  "spec",
  "agent",
  "context",
  "pack",
  "platform",
  "detector",
  "workspace",
  "registry",
] as const;

export type ExtensionEntryKind = (typeof SUPPORTED_EXTENSION_KINDS)[number];

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// eslint-disable-next-line no-control-regex -- intentional terminal control-char validation
const CONTROL_CHARS = /[\u0000-\u001f\u007f\u0080-\u009f]/;
const RESERVED_SEGMENTS = new Set([".git", ".heap"]);
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
const ALLOWED_MANIFEST_FIELDS = new Set([
  "schema",
  "id",
  "version",
  "description",
  "entries",
]);
const ALLOWED_ENTRY_FIELDS = new Set(["kind", "id", "path"]);

function sanitizeControlChars(value: string): string {
  // eslint-disable-next-line no-control-regex -- intentional terminal control-char sanitization
  return value.replace(/[\u0000-\u001f\u007f\u0080-\u009f]/g, "?");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertNoControlChars(value: string, field: string): string {
  if (CONTROL_CHARS.test(value)) {
    throw new Error(`Invalid ${field}: control characters are not allowed`);
  }
  return value;
}

function assertString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Invalid ${field}: expected non-empty string`);
  }
  assertNoControlChars(value, field);
  return value;
}

function assertSafeIdentifier(
  value: unknown,
  field: string,
  label: string,
): string {
  const id = assertString(value, field);
  if (!SAFE_ID.test(id) || id === "." || id === ".." || id.includes("..")) {
    throw new Error(`Invalid ${label}: ${sanitizeControlChars(id)}`);
  }
  if (RESERVED_SEGMENTS.has(id.toLowerCase())) {
    throw new Error(
      `Invalid ${label}: reserved name '${sanitizeControlChars(id)}'`,
    );
  }
  return id;
}

export function assertSafeExtensionId(id: string): string {
  return assertSafeIdentifier(id, "id", "extension id");
}

export function isSafeExtensionId(id: string): boolean {
  try {
    assertSafeExtensionId(id);
    return true;
  } catch {
    return false;
  }
}

function assertSafeEntryPath(
  value: string,
  kind: ExtensionEntryKind,
  field: string,
): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Invalid ${field}: expected non-empty string`);
  }
  assertNoControlChars(value, field);
  if (
    value.includes("\0") ||
    value.includes("\\") ||
    value.includes(":") ||
    Buffer.byteLength(value, "utf8") > 3072
  ) {
    throw new Error(`Invalid ${field}: unsafe path`);
  }
  if (
    path.isAbsolute(value) ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value)
  ) {
    throw new Error(`Invalid ${field}: absolute path is not allowed`);
  }
  const normalized = path.posix.normalize(value);
  if (
    normalized !== value ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.includes("/../")
  ) {
    throw new Error(`Invalid ${field}: path traversal is not allowed`);
  }
  const segments = normalized.split("/");
  if (segments.length > 128) {
    throw new Error(`Invalid ${field}: path is too deep`);
  }
  if (
    segments.some(
      (segment) =>
        segment === "" ||
        segment === "." ||
        segment === ".." ||
        segment.endsWith(" ") ||
        segment.endsWith(".") ||
        segment.trim() !== segment ||
        Buffer.byteLength(segment, "utf8") > 255 ||
        WINDOWS_RESERVED.test(segment) ||
        /[<>"|?*]/.test(segment),
    )
  ) {
    throw new Error(`Invalid ${field}: invalid path segment`);
  }
  if (
    segments.some(
      (segment) =>
        segment.startsWith(".") || RESERVED_SEGMENTS.has(segment.toLowerCase()),
    )
  ) {
    throw new Error(`Invalid ${field}: reserved or hidden path segment`);
  }
  const lower = normalized.toLowerCase();
  if (lower === "manifest.yaml" || lower.startsWith("manifest.yaml/")) {
    throw new Error(`Invalid ${field}: reserved manifest path`);
  }
  switch (kind) {
    case "spec":
      if (!lower.endsWith(".yaml") && !lower.endsWith(".yml")) {
        throw new Error(
          `Invalid ${field}: spec entries must point to a YAML descriptor`,
        );
      }
      break;
    case "context":
    case "platform":
    case "workspace":
    case "registry":
      if (!lower.endsWith(".json")) {
        throw new Error(
          `Invalid ${field}: ${kind} entries must point to a JSON descriptor`,
        );
      }
      break;
    case "detector":
      if (!lower.endsWith(".json")) {
        throw new Error(
          `Invalid ${field}: detector entries must point to a JSON descriptor`,
        );
      }
      break;
    case "pack":
      if (path.posix.basename(lower) !== "pack.yaml") {
        throw new Error(
          `Invalid ${field}: pack entries must point to a pack.yaml descriptor`,
        );
      }
      break;
    case "workflow":
    case "agent":
      if (!lower.endsWith(".md")) {
        throw new Error(`Invalid ${field}: only markdown files are allowed`);
      }
      break;
    default: {
      const unsupported: never = kind;
      throw new Error(`Unsupported extension entry kind '${unsupported}'`);
    }
  }
  return normalized;
}

function assertSupportedKind(
  value: unknown,
  field: string,
): ExtensionEntryKind {
  const kind = assertString(value, field);
  if (!(SUPPORTED_EXTENSION_KINDS as readonly string[]).includes(kind)) {
    throw new Error(
      `Unsupported extension entry kind '${sanitizeControlChars(kind)}'; this Heap build supports: ${SUPPORTED_EXTENSION_KINDS.join(", ")}. A newer Heap build may be required`,
    );
  }
  return kind as ExtensionEntryKind;
}

function parseEntry(raw: unknown, index: number): ExtensionEntry {
  const field = `entries[${index}]`;
  if (!isRecord(raw)) {
    throw new Error(`Invalid ${field}: expected mapping`);
  }
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_ENTRY_FIELDS.has(key)) {
      throw new Error(
        `Invalid ${field}: unknown field '${sanitizeControlChars(key)}'`,
      );
    }
  }
  const kind = assertSupportedKind(raw["kind"], `${field}.kind`);
  const id = assertSafeIdentifier(
    raw["id"],
    `${field}.id`,
    "extension entry id",
  );
  const entryPath = assertSafeEntryPath(
    assertString(raw["path"], `${field}.path`),
    kind,
    `${field}.path`,
  );
  return { kind, id, path: entryPath };
}

function parseManifest(raw: unknown): ExtensionManifest {
  if (!isRecord(raw)) {
    throw new Error("Invalid extension manifest: expected mapping");
  }
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_MANIFEST_FIELDS.has(key)) {
      throw new Error(
        `Invalid extension manifest: unknown field '${sanitizeControlChars(key)}'`,
      );
    }
  }
  if (raw["schema"] !== 1) {
    throw new Error("Invalid extension manifest: schema must be 1");
  }
  const id = assertSafeExtensionId(assertString(raw["id"], "id"));
  const version = assertString(raw["version"], "version");
  const description = assertString(raw["description"], "description");
  const entriesRaw = raw["entries"];
  if (!Array.isArray(entriesRaw)) {
    throw new Error("Invalid extension manifest: entries must be an array");
  }
  const entries = entriesRaw.map((entry, index) => parseEntry(entry, index));
  const seenKeys = new Set<string>();
  const seenPaths = new Map<string, string>();
  const parentPaths = new Set<string>();
  for (const entry of entries) {
    const key = `${entry.kind}\u0000${entry.id.normalize("NFC").toLowerCase()}`;
    if (seenKeys.has(key)) {
      throw new Error(
        `Invalid extension manifest: duplicate entry '${sanitizeControlChars(entry.kind)}:${sanitizeControlChars(entry.id)}'`,
      );
    }
    seenKeys.add(key);
    const pathKey = entry.path.normalize("NFC").toLowerCase();
    if (seenPaths.has(pathKey)) {
      throw new Error(
        `Invalid extension manifest: duplicate entry path '${sanitizeControlChars(entry.path)}'`,
      );
    }
    seenPaths.set(pathKey, entry.path);
    const parts = pathKey.split("/");
    for (let index = 1; index < parts.length; index += 1) {
      parentPaths.add(parts.slice(0, index).join("/"));
    }
  }
  for (const parent of parentPaths) {
    const conflicting = seenPaths.get(parent);
    if (conflicting !== undefined) {
      throw new Error(
        `Invalid extension manifest: conflicting entry path '${sanitizeControlChars(conflicting)}'`,
      );
    }
  }
  return {
    schema: 1,
    id,
    version,
    description,
    entries,
  };
}

export function parseExtensionManifestYaml(
  text: string,
  label = "extension manifest",
): ExtensionManifest {
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Invalid YAML in ${sanitizeControlChars(label)}: ${sanitizeControlChars(message)}`,
    );
  }
  return parseManifest(parsed);
}

export function serializeExtensionManifest(
  manifest: ExtensionManifest,
): string {
  return stringifyYaml({
    schema: manifest.schema,
    id: manifest.id,
    version: manifest.version,
    description: manifest.description,
    entries: manifest.entries.map((entry) => ({
      kind: entry.kind,
      id: entry.id,
      path: entry.path,
    })),
  });
}

export function extensionDocumentPaths(
  manifest: ExtensionManifest,
): readonly string[] {
  return manifest.entries.map((entry) => entry.path);
}

export function cloneExtensionManifest(
  manifest: ExtensionManifest,
): ExtensionManifest {
  return {
    schema: 1,
    id: manifest.id,
    version: manifest.version,
    description: manifest.description,
    entries: manifest.entries.map((entry) => ({ ...entry })),
  };
}
