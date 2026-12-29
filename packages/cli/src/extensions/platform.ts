import { isMap, isScalar, parseDocument } from "yaml";
import { AI_TOOLS, getManagedPaths, type AITool } from "../types/ai-tools.js";
import { isRetiredPlatformPath } from "../utils/retired-platforms.js";

export interface ExtensionPlatform {
  displayName: string;
  configDir: string;
  instructions: string;
}

export interface ExtensionPlatformRead extends ExtensionPlatform {
  fingerprint: string;
}

export const MAX_PLATFORM_DESCRIPTOR_BYTES = 16 * 1024;

const FIELDS = new Set(["schema", "displayName", "configDir", "instructions"]);
const RESERVED_ROOTS = new Set([
  ".agents",
  ".aws",
  ".bzr",
  ".cache",
  ".config",
  ".devcontainer",
  ".docker",
  ".env",
  ".git",
  ".gitlab",
  ".heap",
  ".hg",
  ".husky",
  ".idea",
  ".local",
  ".npm",
  ".pnpm-store",
  ".ssh",
  ".svn",
  ".trellis",
  ".venv",
  ".vscode",
  ".yarn",
  ...Object.keys(AI_TOOLS).flatMap((id) =>
    getManagedPaths(id as AITool).map((item) =>
      item.split("/")[0].toLowerCase(),
    ),
  ),
]);
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
const UNSAFE_DISPLAY =
  // eslint-disable-next-line no-control-regex -- names must be safe in terminal output
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === null || prototype === Object.prototype;
}

/** Validate both an on-disk descriptor and the three fields in an ownership record. */
export function validatePlatformDescriptor(value: unknown): ExtensionPlatform {
  if (!isRecord(value)) {
    throw new Error("Invalid platform descriptor: expected an object");
  }
  if (Object.keys(value).some((key) => !FIELDS.has(key))) {
    throw new Error("Invalid platform descriptor: unknown field");
  }
  if (Object.hasOwn(value, "schema") && value["schema"] !== 1) {
    throw new Error("Invalid platform descriptor: schema must be 1");
  }

  const displayName = value["displayName"];
  if (
    typeof displayName !== "string" ||
    displayName.length === 0 ||
    displayName.length > 100 ||
    Buffer.byteLength(displayName, "utf8") > 256 ||
    displayName.trim() !== displayName ||
    UNSAFE_DISPLAY.test(displayName)
  ) {
    throw new Error("Invalid platform descriptor: unsafe displayName");
  }

  const configDir = value["configDir"];
  if (
    typeof configDir !== "string" ||
    configDir.length > 64 ||
    !/^\.[A-Za-z0-9][A-Za-z0-9._-]*$/.test(configDir) ||
    configDir.endsWith(".") ||
    configDir.includes("..")
  ) {
    throw new Error(
      "Invalid platform descriptor: configDir must be a safe, dedicated top-level directory",
    );
  }
  const lowerDir = configDir.toLowerCase();
  if (
    RESERVED_ROOTS.has(lowerDir) ||
    lowerDir.startsWith(".git") ||
    WINDOWS_RESERVED.test(configDir.slice(1)) ||
    isRetiredPlatformPath(lowerDir)
  ) {
    throw new Error(
      "Invalid platform descriptor: configDir is reserved or belongs to a built-in host",
    );
  }

  const instructions = value["instructions"];
  if (
    typeof instructions !== "string" ||
    instructions.length > 128 ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/i.test(instructions) ||
    instructions.includes("..") ||
    WINDOWS_RESERVED.test(instructions)
  ) {
    throw new Error(
      "Invalid platform descriptor: instructions must be a safe Markdown file name",
    );
  }
  return { displayName, configDir, instructions };
}

/** Parse a bounded JSON descriptor, rejecting duplicate and noncanonical schema keys. */
export function parsePlatformDescriptor(text: string): ExtensionPlatform {
  if (Buffer.byteLength(text, "utf8") > MAX_PLATFORM_DESCRIPTOR_BYTES) {
    throw new Error(
      `Platform descriptor exceeds the ${MAX_PLATFORM_DESCRIPTOR_BYTES}-byte limit`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error("Invalid JSON in platform descriptor");
  }
  const document = parseDocument(text, {
    uniqueKeys: true,
    strict: true,
    merge: false,
    prettyErrors: false,
  });
  if (document.errors.length > 0) {
    throw new Error(
      "Invalid JSON in platform descriptor: duplicate or invalid key",
    );
  }
  const schema = isMap(document.contents)
    ? document.contents.items.find(
        (pair) => isScalar(pair.key) && pair.key.value === "schema",
      )?.value
    : undefined;
  if (
    !isRecord(parsed) ||
    !Object.hasOwn(parsed, "schema") ||
    !isScalar(schema) ||
    schema.source !== "1"
  ) {
    throw new Error("Invalid platform descriptor: schema must be 1");
  }
  return validatePlatformDescriptor(parsed);
}
