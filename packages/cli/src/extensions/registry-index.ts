import { isMap, isScalar, parseDocument } from "yaml";
import { assertSafeExtensionId, type ExtensionEntry } from "./manifest.js";

export type ExtensionRegistryResourceKind = "workflow" | "spec";

export interface ExtensionRegistryResource {
  kind: ExtensionRegistryResourceKind;
  alias: string;
  entry: string;
  name: string;
}

export interface ExtensionRegistryDescriptor {
  schema: 1;
  resources: ExtensionRegistryResource[];
}

export const MAX_EXTENSION_REGISTRY_BYTES = 16 * 1024;

const REGISTRY_FIELDS = new Set(["schema", "resources"]);
const RESOURCE_FIELDS = new Set(["kind", "alias", "entry", "name"]);

const UNSAFE_NAME =
  // eslint-disable-next-line no-control-regex -- names are rendered in terminal menus
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;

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

function parseResource(
  value: unknown,
  index: number,
): ExtensionRegistryResource {
  const label = `registry resources[${index}]`;
  if (!isRecord(value)) {
    throw new Error(`Invalid ${label}: expected an object`);
  }
  assertOnlyFields(value, RESOURCE_FIELDS, label);

  const kind = value["kind"];
  if (kind !== "workflow" && kind !== "spec") {
    throw new Error(`Invalid ${label}: kind must be 'workflow' or 'spec'`);
  }

  let alias: string;
  let entry: string;
  try {
    alias = assertSafeExtensionId(
      typeof value["alias"] === "string" ? value["alias"] : "",
    );
    entry = assertSafeExtensionId(
      typeof value["entry"] === "string" ? value["entry"] : "",
    );
  } catch {
    throw new Error(
      `Invalid ${label}: alias and entry must be safe identifiers`,
    );
  }

  const name = value["name"];
  if (
    typeof name !== "string" ||
    name.length === 0 ||
    name.length > 100 ||
    Buffer.byteLength(name, "utf8") > 256 ||
    name.trim() !== name ||
    UNSAFE_NAME.test(name)
  ) {
    throw new Error(`Invalid ${label}: name must be safe display text`);
  }

  return { kind, alias, entry, name };
}

/** Parse a bounded JSON index, rejecting duplicate keys and unsupported fields. */
export function parseExtensionRegistryDescriptor(
  text: string,
): ExtensionRegistryDescriptor {
  if (Buffer.byteLength(text, "utf8") > MAX_EXTENSION_REGISTRY_BYTES) {
    throw new Error(
      `Registry descriptor exceeds the ${MAX_EXTENSION_REGISTRY_BYTES}-byte limit`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error("Invalid JSON in registry descriptor");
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
    throw new Error("Invalid JSON in registry descriptor");
  }
  if (document.errors.length > 0 || document.warnings.length > 0) {
    throw new Error(
      "Invalid JSON in registry descriptor: duplicate or invalid key",
    );
  }

  if (!isRecord(parsed)) {
    throw new Error("Invalid registry descriptor: expected an object");
  }
  assertOnlyFields(parsed, REGISTRY_FIELDS, "registry descriptor");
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
    throw new Error("Invalid registry descriptor: schema must be 1");
  }

  const rawResources = parsed["resources"];
  if (!Array.isArray(rawResources)) {
    throw new Error("Invalid registry descriptor: resources must be an array");
  }
  const resources = rawResources.map(parseResource);
  const aliases = new Set<string>();
  for (const resource of resources) {
    const normalized = resource.alias.normalize("NFC").toLowerCase();
    if (aliases.has(normalized)) {
      throw new Error(
        `Invalid registry descriptor: duplicate alias '${resource.alias}'`,
      );
    }
    aliases.add(normalized);
  }

  return { schema: 1, resources };
}

/** Ensure every index item resolves to a same-bundle entry of its declared kind. */
export function validateExtensionRegistryTargets(
  descriptor: ExtensionRegistryDescriptor,
  entries: readonly ExtensionEntry[],
): void {
  for (const resource of descriptor.resources) {
    const target = entries.find(
      (candidate) =>
        candidate.kind === resource.kind && candidate.id === resource.entry,
    );
    if (!target) {
      throw new Error(
        `Registry ${resource.kind} target '${resource.entry}' is missing from this extension`,
      );
    }
  }
}
