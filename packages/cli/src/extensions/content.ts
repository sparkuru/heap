import * as path from "node:path";
import { isAlias, isMap, isScalar, isSeq, parseDocument } from "yaml";

export {
  assertSafeContextName,
  MAX_CONTEXT_DESCRIPTOR_BYTES,
  MAX_CONTEXT_PATH_LENGTH,
  MAX_CONTEXT_PATHS,
  parseContextDescriptor,
  parseExtensionContextDescriptor,
} from "./context.js";
export type {
  ExtensionContextDescriptor,
  ExtensionContextRead,
  ParsedExtensionContextDescriptor,
} from "./context.js";

export type ExtensionAgentProvider = "codex" | "claude";

export interface ParsedSpecDescriptor {
  schema: 1;
  files: string[];
}

export interface ParsedExtensionAgent {
  name: string;
  description?: string;
  provider?: ExtensionAgentProvider;
  model?: string;
  labels?: string[];
  body: string;
}

export interface ExtensionSpecRead {
  files: Record<string, string>;
  fingerprint: string;
}

export interface ExtensionAgentRead {
  name: string;
  content: string;
  provider?: ExtensionAgentProvider;
  fingerprint: string;
}

const MAX_DESCRIPTOR_BYTES = 256 * 1024;
const MAX_AGENT_BYTES = 256 * 1024;
const MAX_SPEC_FILES = 256;
const MAX_SPEC_PATH_BYTES = 3072;
const MAX_SPEC_SEGMENTS = 128;
const MAX_SPEC_PATH_SEGMENT = 255;

// eslint-disable-next-line no-control-regex -- intentional terminal control-char validation
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const ALLOWED_SPEC_FIELDS = new Set(["schema", "files"]);
const ALLOWED_AGENT_FIELDS = new Set([
  "name",
  "description",
  "provider",
  "model",
  "labels",
]);
const SAFE_MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/+@-]{0,127}$/;
const FRONTMATTER_FENCE =
  /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/;

function sanitizeDiagnostic(value: string): string {
  return value.replace(CONTROL_CHARS, "?");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === null || prototype === Object.prototype;
}

function assertNoControlChars(value: string, label: string): void {
  if (CONTROL_CHARS.test(value)) {
    throw new Error(`Invalid ${label}: control characters are not allowed`);
  }
}

function assertYamlNodeSafe(node: unknown, label: string): void {
  if (isAlias(node)) {
    throw new Error(
      `Invalid YAML in ${label}: anchors and aliases are not allowed`,
    );
  }
  if (isScalar(node)) {
    if (node.tag !== undefined || node.anchor !== undefined) {
      throw new Error(
        `Invalid YAML in ${label}: anchors and tags are not allowed`,
      );
    }
    return;
  }
  if (isMap(node)) {
    if (node.tag !== undefined || node.anchor !== undefined) {
      throw new Error(
        `Invalid YAML in ${label}: anchors and tags are not allowed`,
      );
    }
    for (const pair of node.items) {
      if (!isScalar(pair.key) || typeof pair.key.value !== "string") {
        throw new Error(
          `Invalid YAML in ${label}: mapping keys must be strings`,
        );
      }
      assertYamlNodeSafe(pair.key, label);
      const key = pair.key.value;
      if (key === "<<" || FORBIDDEN_KEYS.has(key)) {
        throw new Error(
          `Invalid YAML in ${label}: unsupported mapping key '${sanitizeDiagnostic(key)}'`,
        );
      }
      assertYamlNodeSafe(pair.value, label);
    }
    return;
  }
  if (isSeq(node)) {
    if (node.tag !== undefined || node.anchor !== undefined) {
      throw new Error(
        `Invalid YAML in ${label}: anchors and tags are not allowed`,
      );
    }
    for (const item of node.items) {
      assertYamlNodeSafe(item, label);
    }
    return;
  }
  throw new Error(`Invalid YAML in ${label}: unsupported YAML node`);
}

function parseStrictYamlMapping(
  text: string,
  label: string,
): Record<string, unknown> {
  let document;
  try {
    document = parseDocument(text, {
      schema: "core",
      uniqueKeys: true,
      strict: true,
      merge: false,
      prettyErrors: false,
    });
  } catch (error) {
    throw new Error(
      `Invalid YAML in ${label}: ${sanitizeDiagnostic(errorMessage(error))}`,
    );
  }
  if (document.errors.length > 0) {
    const first = document.errors[0];
    throw new Error(
      `Invalid YAML in ${label}: ${sanitizeDiagnostic(errorMessage(first))}`,
    );
  }
  if (document.warnings.length > 0) {
    const first = document.warnings[0];
    throw new Error(
      `Invalid YAML in ${label}: ${sanitizeDiagnostic(errorMessage(first))}`,
    );
  }
  assertYamlNodeSafe(document.contents, label);
  const parsed: unknown = document.toJS();
  if (!isRecord(parsed)) {
    throw new Error(`Invalid YAML in ${label}: expected a mapping`);
  }
  return parsed;
}

function invalidSpecPart(part: string): boolean {
  return (
    !part ||
    part === "." ||
    part === ".." ||
    part.startsWith(".") ||
    part.endsWith(" ") ||
    part.endsWith(".") ||
    part.trim() !== part ||
    Buffer.byteLength(part, "utf8") > MAX_SPEC_PATH_SEGMENT ||
    WINDOWS_RESERVED.test(part) ||
    /[<>"|?*:]/.test(part) ||
    CONTROL_CHARS.test(part)
  );
}

function assertSafeSpecRelativePath(value: string, field: string): string {
  if (
    !value ||
    Buffer.byteLength(value, "utf8") > MAX_SPEC_PATH_BYTES ||
    value.includes("\0") ||
    CONTROL_CHARS.test(value) ||
    value.includes("\\") ||
    path.isAbsolute(value) ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value) ||
    value.endsWith("/")
  ) {
    throw new Error(`Invalid ${field}: unsafe path`);
  }
  if (path.posix.normalize(value) !== value) {
    throw new Error(`Invalid ${field}: path traversal is not allowed`);
  }
  const segments = value.split("/");
  if (segments.length > MAX_SPEC_SEGMENTS) {
    throw new Error(`Invalid ${field}: path is too deep`);
  }
  if (segments.some((segment) => invalidSpecPart(segment))) {
    throw new Error(`Invalid ${field}: invalid path segment`);
  }
  if (!value.toLowerCase().endsWith(".md")) {
    throw new Error(`Invalid ${field}: only markdown files are allowed`);
  }
  if (segments.length < 2) {
    throw new Error(
      `Invalid ${field}: path must include a layer directory and Markdown file`,
    );
  }
  return value;
}

export function assertDistinctDocumentPaths(
  paths: readonly string[],
  label: string,
): void {
  const seen = new Map<string, string>();
  const parents = new Set<string>();
  for (const raw of paths) {
    if (!raw || raw.includes("\0") || CONTROL_CHARS.test(raw)) {
      throw new Error(`Invalid document path in ${label}`);
    }
    const key = raw.normalize("NFC").toLowerCase();
    if (key === "manifest.yaml" || key.startsWith("manifest.yaml/")) {
      throw new Error(
        `Invalid document path '${sanitizeDiagnostic(raw)}' in ${label}: reserved manifest path`,
      );
    }
    if (seen.has(key)) {
      throw new Error(
        `Duplicate or case-colliding document path '${sanitizeDiagnostic(raw)}' in ${label}`,
      );
    }
    seen.set(key, raw);
    const parts = key.split("/");
    for (let index = 1; index < parts.length; index += 1) {
      parents.add(parts.slice(0, index).join("/"));
    }
  }
  for (const parent of parents) {
    const conflicting = seen.get(parent);
    if (conflicting !== undefined) {
      throw new Error(
        `Conflicting document path '${sanitizeDiagnostic(conflicting)}' in ${label}`,
      );
    }
  }
}

export function parseSpecDescriptor(
  text: string,
  label: string,
): ParsedSpecDescriptor {
  if (Buffer.byteLength(text, "utf8") > MAX_DESCRIPTOR_BYTES) {
    throw new Error(
      `Spec descriptor ${sanitizeDiagnostic(label)} exceeds the ${MAX_DESCRIPTOR_BYTES}-byte limit`,
    );
  }
  const parsed = parseStrictYamlMapping(text, label);
  for (const key of Object.keys(parsed)) {
    if (!ALLOWED_SPEC_FIELDS.has(key)) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: unknown field '${sanitizeDiagnostic(key)}'`,
      );
    }
  }
  if (parsed["schema"] !== 1) {
    throw new Error(`Invalid ${sanitizeDiagnostic(label)}: schema must be 1`);
  }
  const rawFiles = parsed["files"];
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: files must be a non-empty list`,
    );
  }
  if (rawFiles.length > MAX_SPEC_FILES) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: too many spec files (limit ${MAX_SPEC_FILES})`,
    );
  }
  const files: string[] = [];
  const seen = new Set<string>();
  const parents = new Set<string>();
  for (let index = 0; index < rawFiles.length; index += 1) {
    const raw = rawFiles[index];
    if (typeof raw !== "string") {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: files[${index}] must be a string`,
      );
    }
    const file = assertSafeSpecRelativePath(
      raw,
      `${sanitizeDiagnostic(label)}.files[${index}]`,
    );
    const key = file.normalize("NFC").toLowerCase();
    if (seen.has(key)) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: duplicate or case-colliding spec file '${sanitizeDiagnostic(file)}'`,
      );
    }
    seen.add(key);
    const parts = key.split("/");
    for (let part = 1; part < parts.length; part += 1) {
      parents.add(parts.slice(0, part).join("/"));
    }
    files.push(file);
  }
  for (const parent of parents) {
    if (seen.has(parent)) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: conflicting spec path '${sanitizeDiagnostic(parent)}'`,
      );
    }
  }
  return { schema: 1, files };
}

export function specDocumentBundlePath(
  descriptorPath: string,
  specFile: string,
): string {
  const directory = path.posix.dirname(descriptorPath);
  return directory === "." ? specFile : `${directory}/${specFile}`;
}

export function validateSpecDocument(content: string, label: string): void {
  if (content.includes("\0")) {
    throw new Error(
      `Spec document ${sanitizeDiagnostic(label)} contains a NUL character`,
    );
  }
  if (content.trim().length === 0) {
    throw new Error(
      `Spec document ${sanitizeDiagnostic(label)} must not be empty or whitespace-only`,
    );
  }
}

function assertAgentMetaString(
  value: unknown,
  field: string,
  label: string,
  maxBytes: number,
): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: ${field} must be a non-empty string`,
    );
  }
  assertNoControlChars(value, `${sanitizeDiagnostic(label)} ${field}`);
  if (Buffer.byteLength(value, "utf8") > maxBytes) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: ${field} exceeds the ${maxBytes}-byte limit`,
    );
  }
  return value;
}

function parseAgentLabels(value: unknown, label: string): string[] | undefined {
  let rawItems: string[];
  if (typeof value === "string") {
    assertNoControlChars(value, `${sanitizeDiagnostic(label)} labels`);
    rawItems = value
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  } else if (Array.isArray(value)) {
    rawItems = value.map((item, index) =>
      assertAgentMetaString(item, `labels[${index}]`, label, 64).trim(),
    );
    if (rawItems.some((item) => item.length === 0)) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: labels must not be empty`,
      );
    }
  } else {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: labels must be a list of strings`,
    );
  }
  if (rawItems.length > 32) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: too many labels (limit 32)`,
    );
  }
  return rawItems.length > 0 ? rawItems : undefined;
}

export function parseExtensionAgent(
  text: string,
  expectedName: string,
  label: string,
): ParsedExtensionAgent {
  if (Buffer.byteLength(text, "utf8") > MAX_AGENT_BYTES) {
    throw new Error(
      `Agent definition ${sanitizeDiagnostic(label)} exceeds the ${MAX_AGENT_BYTES}-byte limit`,
    );
  }
  const match = FRONTMATTER_FENCE.exec(text);
  if (!match) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: missing YAML frontmatter (expected --- ... --- block at top)`,
    );
  }
  const parsed = parseStrictYamlMapping(match[1] ?? "", label);
  for (const key of Object.keys(parsed)) {
    if (!ALLOWED_AGENT_FIELDS.has(key)) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: unknown field '${sanitizeDiagnostic(key)}'`,
      );
    }
  }
  if (!Object.prototype.hasOwnProperty.call(parsed, "name")) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: missing required name`,
    );
  }
  const name = assertAgentMetaString(parsed["name"], "name", label, 128);
  if (name !== expectedName) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: agent name '${sanitizeDiagnostic(name)}' must match entry id '${sanitizeDiagnostic(expectedName)}'`,
    );
  }

  let description: string | undefined;
  if (Object.prototype.hasOwnProperty.call(parsed, "description")) {
    const raw = assertAgentMetaString(
      parsed["description"],
      "description",
      label,
      2048,
    );
    if (raw.trim().length === 0) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: description must not be empty`,
      );
    }
    description = raw;
  }

  let provider: ExtensionAgentProvider | undefined;
  if (Object.prototype.hasOwnProperty.call(parsed, "provider")) {
    const raw = parsed["provider"];
    if (typeof raw !== "string") {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: unsupported agent provider`,
      );
    }
    if (raw !== "claude" && raw !== "codex") {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: unsupported agent provider '${sanitizeDiagnostic(raw)}'; expected codex or claude`,
      );
    }
    provider = raw;
  }

  let model: string | undefined;
  if (Object.prototype.hasOwnProperty.call(parsed, "model")) {
    const raw = parsed["model"];
    if (typeof raw !== "string" || raw.length === 0) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: model must be a non-empty string`,
      );
    }
    if (raw.startsWith("-")) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: model must not be a CLI option`,
      );
    }
    if (CONTROL_CHARS.test(raw) || !SAFE_MODEL.test(raw)) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: unsafe or invalid model '${sanitizeDiagnostic(raw)}'`,
      );
    }
    model = raw;
  }

  let labels: string[] | undefined;
  if (Object.prototype.hasOwnProperty.call(parsed, "labels")) {
    labels = parseAgentLabels(parsed["labels"], label);
  }

  const body = (match[2] ?? "").trim();
  if (body.length === 0) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: agent body must not be empty or whitespace-only`,
    );
  }
  if (body.includes("\0") || text.includes("\0")) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: agent definition contains a NUL character`,
    );
  }

  return {
    name,
    ...(description !== undefined ? { description } : {}),
    ...(provider !== undefined ? { provider } : {}),
    ...(model !== undefined ? { model } : {}),
    ...(labels !== undefined ? { labels } : {}),
    body,
  };
}

function parseLineFrontmatter(
  frontmatter: string,
): Record<string, string> | null {
  const values: Record<string, string> = {};
  for (const line of frontmatter.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) return null;
    const key = match[1] ?? "";
    const inline = match[2] ?? "";
    if (inline === "|" || inline === ">") return null;
    values[key] = inline.trim();
  }
  return values;
}

function parseLineLabels(value: string): string[] {
  return value
    .replace(/[[\]]/g, "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function agentMetadataMatches(
  parsed: ParsedExtensionAgent,
  lineValues: Record<string, string>,
): boolean {
  const stringFields = ["name", "description", "provider", "model"] as const;
  for (const field of stringFields) {
    const expected = parsed[field];
    const actual = lineValues[field];
    if (expected === undefined) {
      if (actual !== undefined) return false;
    } else if (actual !== expected) {
      return false;
    }
  }
  const expectedLabels = parsed.labels ?? [];
  const actualLabels =
    lineValues["labels"] !== undefined
      ? parseLineLabels(lineValues["labels"] ?? "")
      : [];
  if (
    expectedLabels.length !== actualLabels.length ||
    expectedLabels.some((label, index) => label !== actualLabels[index])
  ) {
    return false;
  }
  const allowed = new Set(ALLOWED_AGENT_FIELDS);
  for (const key of Object.keys(lineValues)) {
    if (!allowed.has(key)) return false;
    if (
      key === "labels" &&
      expectedLabels.length === 0 &&
      lineValues[key] !== undefined
    ) {
      continue;
    }
    if (parsed[key as keyof ParsedExtensionAgent] === undefined) return false;
  }
  return true;
}

function canonicalAgentContent(
  parsed: ParsedExtensionAgent,
  bodyRaw: string,
): string {
  const lines = ["---", `name: ${parsed.name}`];
  if (parsed.description !== undefined) {
    lines.push(`description: ${parsed.description}`);
  }
  if (parsed.provider !== undefined) {
    lines.push(`provider: ${parsed.provider}`);
  }
  if (parsed.model !== undefined) {
    lines.push(`model: ${parsed.model}`);
  }
  if (parsed.labels !== undefined && parsed.labels.length > 0) {
    lines.push(`labels: [${parsed.labels.join(", ")}]`);
  }
  lines.push("---");
  const suffix = bodyRaw.length === 0 ? "\n" : `\n${bodyRaw}`;
  return `${lines.join("\n")}${suffix}`;
}

/**
 * Parse and verify an agent definition, returning content that the Channel
 * role loader can read with its flat, line-oriented frontmatter parser.
 * Standard simple frontmatter is preserved verbatim; quoted/commented YAML is
 * normalized to safe flat fields so accepted metadata cannot silently differ
 * from what Channel sees.
 */
export function normalizeExtensionAgent(
  text: string,
  expectedName: string,
  label: string,
): { parsed: ParsedExtensionAgent; content: string } {
  const parsed = parseExtensionAgent(text, expectedName, label);
  const match = FRONTMATTER_FENCE.exec(text);
  if (!match) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: missing YAML frontmatter (expected --- ... --- block at top)`,
    );
  }
  const frontmatter = match[1] ?? "";
  const lineValues = parseLineFrontmatter(frontmatter);
  if (lineValues && agentMetadataMatches(parsed, lineValues)) {
    return { parsed, content: text };
  }
  const content = canonicalAgentContent(parsed, match[2] ?? "");
  let reparsed: ParsedExtensionAgent;
  try {
    reparsed = parseExtensionAgent(content, expectedName, label);
  } catch (error) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: agent metadata cannot be represented safely in Channel flat frontmatter (${sanitizeDiagnostic(errorMessage(error))})`,
    );
  }
  if (
    reparsed.name !== parsed.name ||
    reparsed.description !== parsed.description ||
    reparsed.provider !== parsed.provider ||
    reparsed.model !== parsed.model ||
    (reparsed.labels ?? []).join("\u0000") !==
      (parsed.labels ?? []).join("\u0000") ||
    reparsed.body !== parsed.body
  ) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: agent metadata cannot be represented safely in Channel flat frontmatter`,
    );
  }
  const canonicalLines = parseLineFrontmatter(
    FRONTMATTER_FENCE.exec(content)?.[1] ?? "",
  );
  if (!canonicalLines || !agentMetadataMatches(parsed, canonicalLines)) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: agent metadata cannot be represented safely in Channel flat frontmatter`,
    );
  }
  return { parsed, content };
}
