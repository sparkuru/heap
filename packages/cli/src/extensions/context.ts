import { isMap, isScalar, parseDocument } from "yaml";

export interface ParsedExtensionContextDescriptor {
  schema: 1;
  name: string;
  paths: string[];
}

export type ExtensionContextDescriptor = ParsedExtensionContextDescriptor;

export interface ExtensionContextRead {
  name: string;
  content: string;
  fingerprint: string;
}

export const MAX_CONTEXT_DESCRIPTOR_BYTES = 16 * 1024;
export const MAX_CONTEXT_PATHS = 16;
export const MAX_CONTEXT_PATH_LENGTH = 256;

const ALLOWED_CONTEXT_FIELDS = new Set(["schema", "name", "paths"]);
const CONTEXT_NAME = /^[a-z][a-z0-9-]{0,47}$/;
const CONTEXT_PATH_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
const RESERVED_WINDOWS_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
// eslint-disable-next-line no-control-regex -- intentional terminal control-char validation
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;

// Keep in sync with common/context_files.py CONTEXT_TYPES. Names are compared
// case-insensitively because context kinds are case-insensitive at runtime.
const CONTEXT_TYPES = [
  "project",
  "workspace",
  "agents",
  "design",
  "architecture",
  "requirements",
  "spec",
  "plan",
  "tasks",
  "security",
  "testing",
  "contributing",
  "decisions",
  "memory",
  "glossary",
  "roadmap",
];

const RESERVED_CONTEXT_NAMES = new Set([
  ...CONTEXT_TYPES,
  "derived",
  "repository",
  "shared",
  "private",
  "docs",
  "doc",
  "source",
  "sources",
  "extension",
  "extensions",
  "context",
  "contexts",
  "context-types",
  "list",
  "show",
  "doctor",
  "add",
  "edit",
  "remember",
  "all",
  "none",
  "builtin",
  "builtins",
  "common",
  "default",
  "claude",
  "gemini",
  "copilot",
  "codex",
  "opencode",
  "qoder",
  "readme",
  "workflow",
  "mainline",
  "instructions",
  "copilot-instructions",
]);

const RESERVED_CONTEXT_FILES = new Set([
  ...CONTEXT_TYPES.map((name) => `${name}.md`),
  "agents.local.md",
  "claude.md",
  "claude.local.md",
  "gemini.md",
  "codex.md",
  "copilot.md",
  "copilot-instructions.md",
  "opencode.md",
  "cursor.md",
  "windsurf.md",
  "roo.md",
  "cline.md",
  "kiro.md",
  "qoder.md",
  "context.md",
  "codebuddy.md",
  "droid.md",
  "trae.md",
  "zcode.md",
  "snow.md",
  "reasonix.md",
  "readme.md",
  "mainline.md",
  "workflow.md",
]);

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

/**
 * JSON.parse enforces the strict JSON grammar. YAML's parser is used only on
 * that already-valid JSON text to reject duplicate object keys, including keys
 * that become identical after decoding escapes such as "\u006eame".
 */
function assertNoDuplicateJsonKeys(
  text: string,
  label: string,
): string | undefined {
  let document;
  try {
    document = parseDocument(text, {
      uniqueKeys: true,
      strict: true,
      merge: false,
      prettyErrors: false,
    });
  } catch (error) {
    throw new Error(
      `Invalid JSON in ${sanitizeDiagnostic(label)}: ${sanitizeDiagnostic(errorMessage(error))}`,
    );
  }
  const firstError = document.errors[0];
  if (firstError !== undefined) {
    const message = sanitizeDiagnostic(errorMessage(firstError));
    const detail = /unique/i.test(message)
      ? `duplicate key (${message})`
      : message;
    throw new Error(`Invalid JSON in ${sanitizeDiagnostic(label)}: ${detail}`);
  }
  if (!isMap(document.contents)) return undefined;
  for (const pair of document.contents.items) {
    if (
      isScalar(pair.key) &&
      pair.key.value === "schema" &&
      isScalar(pair.value)
    ) {
      return typeof pair.value.source === "string"
        ? pair.value.source
        : undefined;
    }
  }
  return undefined;
}

export function assertSafeContextName(name: string, label: string): string {
  if (!CONTEXT_NAME.test(name)) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: context name '${sanitizeDiagnostic(name)}' must match ^[a-z][a-z0-9-]{0,47}$`,
    );
  }
  const lower = name.toLowerCase();
  if (RESERVED_CONTEXT_NAMES.has(lower) || RESERVED_WINDOWS_NAME.test(lower)) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: context name '${sanitizeDiagnostic(name)}' is reserved`,
    );
  }
  return name;
}

function assertSafeContextPath(
  value: unknown,
  index: number,
  label: string,
): string {
  const field = `${sanitizeDiagnostic(label)}.paths[${index}]`;
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Invalid ${field}: expected a non-empty string`);
  }
  if (value.length > MAX_CONTEXT_PATH_LENGTH) {
    throw new Error(
      `Invalid ${field}: path exceeds the ${MAX_CONTEXT_PATH_LENGTH}-character limit`,
    );
  }
  for (let charIndex = 0; charIndex < value.length; charIndex += 1) {
    if (value.charCodeAt(charIndex) > 0x7f) {
      throw new Error(`Invalid ${field}: path must be ASCII`);
    }
  }
  if (CONTROL_CHARS.test(value)) {
    throw new Error(`Invalid ${field}: control characters are not allowed`);
  }
  if (
    value.includes("\\") ||
    value.includes(":") ||
    value.startsWith("/") ||
    /^[A-Za-z]:/.test(value) ||
    value.endsWith("/")
  ) {
    throw new Error(`Invalid ${field}: unsafe relative path`);
  }
  if (value.includes("//")) {
    throw new Error(`Invalid ${field}: empty path segment`);
  }
  const segments = value.split("/");
  if (segments.some((segment) => segment === "")) {
    throw new Error(`Invalid ${field}: empty path segment`);
  }
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new Error(`Invalid ${field}: path traversal is not allowed`);
  }
  const wildcard = segments[segments.length - 1] === "*.md";
  if (value.includes("*") && !wildcard) {
    throw new Error(
      `Invalid ${field}: only a final '*.md' wildcard is allowed`,
    );
  }
  if (wildcard && segments.length < 2) {
    throw new Error(
      `Invalid ${field}: wildcard requires a fixed parent directory`,
    );
  }
  for (let partIndex = 0; partIndex < segments.length; partIndex += 1) {
    const segment = segments[partIndex] ?? "";
    if (wildcard && partIndex === segments.length - 1) continue;
    if (segment.startsWith(".")) {
      throw new Error(`Invalid ${field}: hidden path segment is not allowed`);
    }
    if (!CONTEXT_PATH_SEGMENT.test(segment)) {
      throw new Error(`Invalid ${field}: invalid path segment`);
    }
    if (segment.endsWith(".")) {
      throw new Error(`Invalid ${field}: trailing dot is not allowed`);
    }
    if (WINDOWS_RESERVED.test(segment)) {
      throw new Error(`Invalid ${field}: Windows device name is not allowed`);
    }
    const lower = segment.toLowerCase();
    if (lower === ".git" || lower === "node_modules") {
      throw new Error(
        `Invalid ${field}: reserved directory '${sanitizeDiagnostic(segment)}'`,
      );
    }
    if (RESERVED_CONTEXT_FILES.has(lower)) {
      throw new Error(
        `Invalid ${field}: reserved context or native instruction file '${sanitizeDiagnostic(segment)}'`,
      );
    }
  }
  if (!wildcard && !value.endsWith(".md")) {
    throw new Error(`Invalid ${field}: only lowercase .md files are allowed`);
  }
  return value;
}

export function parseExtensionContextDescriptor(
  text: string,
  expectedName: string,
  label: string,
): ParsedExtensionContextDescriptor {
  if (Buffer.byteLength(text, "utf8") > MAX_CONTEXT_DESCRIPTOR_BYTES) {
    throw new Error(
      `Context descriptor ${sanitizeDiagnostic(label)} exceeds the ${MAX_CONTEXT_DESCRIPTOR_BYTES}-byte limit`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(
      `Invalid JSON in ${sanitizeDiagnostic(label)}: ${sanitizeDiagnostic(errorMessage(error))}`,
    );
  }
  const schemaToken = assertNoDuplicateJsonKeys(text, label);
  if (!isRecord(parsed)) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: expected a JSON object`,
    );
  }
  for (const key of Object.keys(parsed)) {
    if (!ALLOWED_CONTEXT_FIELDS.has(key)) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: unknown field '${sanitizeDiagnostic(key)}'`,
      );
    }
  }
  for (const required of ["schema", "name", "paths"]) {
    if (!Object.prototype.hasOwnProperty.call(parsed, required)) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: missing required field '${required}'`,
      );
    }
  }
  if (parsed["schema"] !== 1 || schemaToken !== "1") {
    throw new Error(`Invalid ${sanitizeDiagnostic(label)}: schema must be 1`);
  }
  const rawName = parsed["name"];
  if (typeof rawName !== "string") {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: name must be a string`,
    );
  }
  const name = assertSafeContextName(
    rawName,
    `context descriptor ${sanitizeDiagnostic(label)}`,
  );
  if (name !== expectedName) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: context name '${sanitizeDiagnostic(name)}' must match entry id '${sanitizeDiagnostic(expectedName)}'`,
    );
  }
  const rawPaths = parsed["paths"];
  if (!Array.isArray(rawPaths)) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: paths must be a list of strings`,
    );
  }
  if (rawPaths.length === 0) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: paths must be a non-empty list`,
    );
  }
  if (rawPaths.length > MAX_CONTEXT_PATHS) {
    throw new Error(
      `Invalid ${sanitizeDiagnostic(label)}: too many paths (limit ${MAX_CONTEXT_PATHS})`,
    );
  }
  const paths: string[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < rawPaths.length; index += 1) {
    const path = assertSafeContextPath(rawPaths[index], index, label);
    const key = path.toLowerCase();
    if (seen.has(key)) {
      throw new Error(
        `Invalid ${sanitizeDiagnostic(label)}: duplicate or case-colliding path '${sanitizeDiagnostic(path)}'`,
      );
    }
    seen.add(key);
    paths.push(path);
  }
  return { schema: 1, name, paths };
}

export const parseContextDescriptor = parseExtensionContextDescriptor;
