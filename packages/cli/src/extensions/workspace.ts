import * as path from "node:path";
import { isMap, isScalar, parseDocument } from "yaml";

export interface ExtensionWorkspaceDescriptor {
  schema: 1;
  file: string;
  format: "xml";
  path: string[];
}

export const MAX_WORKSPACE_DESCRIPTOR_BYTES = 16 * 1024;
export const MAX_WORKSPACES_PER_EXTENSION = 32;

const DESCRIPTOR_FIELDS = new Set(["schema", "file", "format", "path"]);
const MAX_WORKSPACE_FILE_BYTES = 256;
const MAX_WORKSPACE_PATH_DEPTH = 16;
const MAX_WORKSPACE_PATH_SEGMENT_BYTES = 128;
const XML_NAME = /^[A-Za-z_][A-Za-z0-9._-]*$/;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
// eslint-disable-next-line no-control-regex -- descriptor text becomes path and XML-name input
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === null || prototype === Object.prototype;
}

function assertOnlyFields(value: Record<string, unknown>): void {
  if (Object.keys(value).some((key) => !DESCRIPTOR_FIELDS.has(key))) {
    throw new Error("Invalid workspace descriptor: unknown field");
  }
}

function validateWorkspaceFile(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    Buffer.byteLength(value, "utf8") > MAX_WORKSPACE_FILE_BYTES ||
    CONTROL_CHARS.test(value) ||
    value.includes("\\") ||
    value.includes(":") ||
    path.posix.isAbsolute(value) ||
    path.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value)
  ) {
    throw new Error("Invalid workspace descriptor: unsafe file path");
  }

  const normalized = path.posix.normalize(value);
  const segments = normalized.split("/");
  if (
    normalized !== value ||
    segments.length > MAX_WORKSPACE_PATH_DEPTH ||
    segments.some(
      (segment) =>
        segment.length === 0 ||
        segment === "." ||
        segment === ".." ||
        segment.startsWith(".") ||
        segment.endsWith(" ") ||
        segment.endsWith(".") ||
        segment.trim() !== segment ||
        Buffer.byteLength(segment, "utf8") > MAX_WORKSPACE_FILE_BYTES ||
        WINDOWS_RESERVED.test(segment) ||
        /[<>"|?*]/.test(segment),
    )
  ) {
    throw new Error("Invalid workspace descriptor: unsafe file path");
  }
  return normalized;
}

function validateWorkspaceElement(value: unknown, index: number): string {
  if (
    typeof value !== "string" ||
    Buffer.byteLength(value, "utf8") > MAX_WORKSPACE_PATH_SEGMENT_BYTES ||
    CONTROL_CHARS.test(value) ||
    !XML_NAME.test(value)
  ) {
    throw new Error(
      `Invalid workspace descriptor: path[${index}] must be a simple XML element name`,
    );
  }
  return value;
}

/** Parse a bounded workspace descriptor and reject duplicate or extra fields. */
export function parseExtensionWorkspaceDescriptor(
  text: string,
): ExtensionWorkspaceDescriptor {
  if (Buffer.byteLength(text, "utf8") > MAX_WORKSPACE_DESCRIPTOR_BYTES) {
    throw new Error(
      `Workspace descriptor exceeds the ${MAX_WORKSPACE_DESCRIPTOR_BYTES}-byte limit`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error("Invalid JSON in workspace descriptor");
  }

  let document;
  try {
    document = parseDocument(text, {
      schema: "json",
      uniqueKeys: true,
      strict: true,
      merge: false,
      prettyErrors: false,
    });
  } catch {
    throw new Error("Invalid JSON in workspace descriptor");
  }
  if (document.errors.length > 0 || document.warnings.length > 0) {
    throw new Error(
      "Invalid JSON in workspace descriptor: duplicate or invalid key",
    );
  }

  if (!isRecord(parsed)) {
    throw new Error("Invalid workspace descriptor: expected an object");
  }
  assertOnlyFields(parsed);
  const schemaNode = isMap(document.contents)
    ? document.contents.items.find(
        (pair) => isScalar(pair.key) && pair.key.value === "schema",
      )?.value
    : undefined;
  if (
    parsed["schema"] !== 1 ||
    !Object.hasOwn(parsed, "schema") ||
    !isScalar(schemaNode) ||
    schemaNode.source !== "1"
  ) {
    throw new Error("Invalid workspace descriptor: schema must be 1");
  }

  const file = validateWorkspaceFile(parsed["file"]);
  if (parsed["format"] !== "xml") {
    throw new Error("Invalid workspace descriptor: format must be 'xml'");
  }
  const rawPath = parsed["path"];
  if (
    !Array.isArray(rawPath) ||
    rawPath.length === 0 ||
    rawPath.length > MAX_WORKSPACE_PATH_DEPTH
  ) {
    throw new Error(
      `Invalid workspace descriptor: path must contain 1-${MAX_WORKSPACE_PATH_DEPTH} XML element names`,
    );
  }
  const elementPath = rawPath.map((value, index) =>
    validateWorkspaceElement(value, index),
  );

  return { schema: 1, file, format: "xml", path: elementPath };
}
