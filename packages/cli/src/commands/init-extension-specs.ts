import fs from "node:fs";
import path from "node:path";
import {
  listExtensionSnapshots,
  readExtensionRegistry,
  readExtensionSpec,
} from "../extensions/registry.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { validateInitSpecFiles } from "./init-packages.js";

export type ExtensionReference = `ext:${string}`;

export function isExtensionReference(
  value: string | undefined,
): value is ExtensionReference {
  return typeof value === "string" && value.startsWith("ext:");
}

export interface ExtensionSpecTemplate {
  reference: ExtensionReference;
  bundleId: string;
  bundleVersion: string;
  entryId: string;
  description: string;
  fingerprint: string;
}

export interface ResolvedExtensionSpec {
  reference: ExtensionReference;
  fingerprint: string;
  files: Record<string, string>;
}

export type OfflineRegistryResourceKind = "workflow" | "spec";

export interface ResolvedOfflineRegistryResource {
  kind: OfflineRegistryResourceKind;
  alias: string;
  entry: string;
  name: string;
  reference: ExtensionReference;
  registryReference: ExtensionReference;
  fingerprint: string;
}

export interface OfflineRegistryResourceListing {
  fingerprint: string;
  resources: Omit<ResolvedOfflineRegistryResource, "registryReference">[];
}

/** Read only one explicit local registry and filter it to the requested kind. */
export function listOfflineRegistryResources(
  registryReference: string,
  kind: OfflineRegistryResourceKind,
): OfflineRegistryResourceListing {
  const registry = readExtensionRegistry(registryReference);
  return {
    fingerprint: registry.fingerprint,
    resources: registry.resources
      .filter((resource) => resource.kind === kind)
      .map((resource) => ({ ...resource, fingerprint: registry.fingerprint })),
  };
}

/** Resolve an exact alias from one captured listing, refusing a changed index. */
export function resolveOfflineRegistryResource(
  registryReference: string,
  kind: OfflineRegistryResourceKind,
  alias: string,
  expectedFingerprint?: string,
): ResolvedOfflineRegistryResource {
  const registry = readExtensionRegistry(registryReference);
  const label = kind === "workflow" ? "Workflow" : "Spec";
  if (
    expectedFingerprint !== undefined &&
    registry.fingerprint !== expectedFingerprint
  ) {
    throw new Error(
      `${label} registry "${registryReference}" changed after it was listed. Rerun the selection.`,
    );
  }
  const resources = registry.resources.filter(
    (resource) => resource.kind === kind,
  );
  const matching = resources.filter((resource) => resource.alias === alias);
  const resource = matching.at(0);
  if (matching.length !== 1 || !resource) {
    const available = resources.map((resource) => resource.alias);
    const hint =
      available.length > 0
        ? ` Available ${label.toLowerCase()} aliases: ${available.join(", ")}.`
        : "";
    throw new Error(
      `${label} alias "${alias}" was not found in offline registry "${registryReference}".${hint}`,
    );
  }
  return {
    ...resource,
    registryReference: registryReference as ExtensionReference,
    fingerprint: registry.fingerprint,
  };
}

/** Recheck that the selected alias still points at the same local entry. */
export function assertOfflineRegistryResourceFresh(
  selection: ResolvedOfflineRegistryResource,
): void {
  const fresh = resolveOfflineRegistryResource(
    selection.registryReference,
    selection.kind,
    selection.alias,
    selection.fingerprint,
  );
  if (fresh.reference !== selection.reference) {
    throw new Error(
      `${selection.kind === "workflow" ? "Workflow" : "Spec"} registry alias "${selection.alias}" changed after preview. Aborting without writing changed content.`,
    );
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * List personal extension entries of kind "spec" with the manifest fingerprint
 * captured for the selection menu. Broken catalogs warn without hiding others.
 */
export function listExtensionSpecTemplates(): {
  templates: ExtensionSpecTemplate[];
  warnings: string[];
} {
  try {
    const { extensions, warnings } = listExtensionSnapshots();
    const templates: ExtensionSpecTemplate[] = [];
    for (const manifest of extensions) {
      for (const entry of manifest.entries) {
        if (entry.kind !== "spec") continue;
        templates.push({
          reference: `ext:${manifest.id}/${entry.id}`,
          bundleId: manifest.id,
          bundleVersion: manifest.version,
          entryId: entry.id,
          description: manifest.description,
          fingerprint: manifest.fingerprint,
        });
      }
    }
    return { templates, warnings };
  } catch (error) {
    return {
      templates: [],
      warnings: [
        `Personal extension specs could not be read: ${errorMessage(error)}`,
      ],
    };
  }
}

function copyValidatedFiles(
  reference: string,
  raw: unknown,
): Record<string, string> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error(`Spec extension "${reference}" has invalid file content.`);
  }
  const files: Record<string, string> = {};
  for (const [file, body] of Object.entries(raw)) {
    if (typeof body !== "string") {
      throw new Error(
        `Spec extension "${reference}" has a non-text file: ${file}`,
      );
    }
    files[file] = body;
  }
  if (Object.keys(files).length === 0) {
    throw new Error(`Spec extension "${reference}" has no Markdown files.`);
  }
  try {
    validateInitSpecFiles(files);
  } catch (error) {
    throw new Error(
      `Invalid spec extension "${reference}": ${errorMessage(error)}`,
    );
  }
  return files;
}

export function resolveExplicitExtensionSpec(
  reference: string,
): ResolvedExtensionSpec {
  const trimmed = reference.trim();
  if (!isExtensionReference(trimmed)) {
    throw new Error(
      `Invalid spec extension reference "${reference}": expected ext:<bundle>/<entry>`,
    );
  }
  let result: { files: Record<string, string>; fingerprint: string };
  try {
    result = readExtensionSpec(trimmed);
  } catch (error) {
    throw new Error(
      `Spec extension reference "${trimmed}" could not be resolved: ${errorMessage(error)}`,
    );
  }
  if (
    typeof result !== "object" ||
    result === null ||
    typeof result.fingerprint !== "string" ||
    !result.fingerprint
  ) {
    throw new Error(
      `Spec extension reference "${trimmed}" has an invalid snapshot fingerprint.`,
    );
  }
  const files = copyValidatedFiles(trimmed, result.files);
  return { reference: trimmed, fingerprint: result.fingerprint, files };
}

/** Verify that a menu selection still matches the snapshot that was listed. */
export function resolveListedExtensionSpec(
  template: ExtensionSpecTemplate,
): ResolvedExtensionSpec {
  const spec = resolveExplicitExtensionSpec(template.reference);
  if (spec.fingerprint !== template.fingerprint) {
    throw new Error(
      `Spec extension "${template.reference}" changed after it was listed. Aborting without applying changed content; rerun the selection.`,
    );
  }
  return spec;
}

function sameFiles(
  left: Record<string, string>,
  right: Record<string, string>,
): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  for (const key of leftKeys) {
    if (!Object.hasOwn(right, key) || left[key] !== right[key]) return false;
  }
  return true;
}

/** Re-read a locked personal extension and refuse writes if it drifted. */
export function assertExtensionSpecFresh(spec: ResolvedExtensionSpec): void {
  let fresh: ResolvedExtensionSpec;
  try {
    fresh = resolveExplicitExtensionSpec(spec.reference);
  } catch (error) {
    throw new Error(
      `Spec extension "${spec.reference}" changed or is no longer available after preview: ${errorMessage(error)}. Aborting without writing changed content.`,
    );
  }
  if (
    fresh.fingerprint !== spec.fingerprint ||
    !sameFiles(fresh.files, spec.files)
  ) {
    throw new Error(
      `Spec extension "${spec.reference}" changed after preview. Aborting without writing changed content; rerun to preview the updated spec.`,
    );
  }
}

export interface ExtensionSpecTarget {
  /** Destination Spec root relative to the project, e.g. `.heap/spec/api`. */
  root: string;
  spec: ResolvedExtensionSpec;
}

export interface ExtensionSpecWrite {
  relative: string;
  absolute: string;
  content: string;
}

export interface ExtensionSpecPreserved {
  relative: string;
}

export interface ExtensionSpecWritePlan {
  writes: ExtensionSpecWrite[];
  preserved: ExtensionSpecPreserved[];
}

function lstatOrNull(file: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function checkedTargetRoot(root: string): string {
  if (!root || /[\p{Cc}\\:]/u.test(root) || path.posix.isAbsolute(root)) {
    throw new Error(
      `Unsafe spec extension destination: ${JSON.stringify(root)}`,
    );
  }
  const normalized = path.posix.normalize(root);
  if (
    normalized !== root ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new Error(
      `Unsafe spec extension destination: ${JSON.stringify(root)}`,
    );
  }
  return normalized;
}

interface DestinationCheck {
  absolute: string;
  ancestorMissing: boolean;
}

/**
 * Walk destination ancestors without following links below an explicitly
 * selected `.heap` root. Existing links or non-directories are reported with
 * the specific conflicting relative path.
 */
function inspectDestination(cwd: string, relative: string): DestinationCheck {
  const segments = relative.split("/");
  let current = cwd;
  let ancestorMissing = false;
  for (let index = 0; index < segments.length - 1; index++) {
    const segment = segments[index] ?? "";
    const next = path.join(current, segment);
    const shown = segments.slice(0, index + 1).join("/");
    if (ancestorMissing) {
      current = next;
      continue;
    }
    const stat = lstatOrNull(next);
    if (!stat) {
      ancestorMissing = true;
      current = next;
      continue;
    }
    if (stat.isSymbolicLink()) {
      if (index === 0 && segment === ".heap") {
        let resolved: string;
        try {
          resolved = fs.realpathSync(next);
        } catch (error) {
          throw new Error(
            `Spec extension destination contains an unusable symlinked directory: ${shown} (${errorMessage(error)})`,
          );
        }
        if (!fs.statSync(resolved).isDirectory()) {
          throw new Error(
            `Spec extension destination conflicts with a non-directory path: ${shown}`,
          );
        }
        current = resolved;
        continue;
      }
      throw new Error(
        `Spec extension destination contains a symlinked directory: ${shown}`,
      );
    }
    if (!stat.isDirectory()) {
      throw new Error(
        `Spec extension destination conflicts with a non-directory path: ${shown}`,
      );
    }
    current = next;
  }
  const leaf = segments[segments.length - 1] ?? "";
  return {
    absolute: path.join(current, leaf),
    ancestorMissing,
  };
}

/**
 * Plan all extension Spec writes before publishing any of them. Existing
 * regular files are preserved (report only); unsafe leaf types fail early.
 */
export function planExtensionSpecWrites(
  cwd: string,
  targets: readonly ExtensionSpecTarget[],
): ExtensionSpecWritePlan {
  const writes: ExtensionSpecWrite[] = [];
  const preserved: ExtensionSpecPreserved[] = [];
  const seen = new Set<string>();
  for (const target of targets) {
    const root = checkedTargetRoot(target.root);
    validateInitSpecFiles(target.spec.files);
    for (const [file, content] of Object.entries(target.spec.files)) {
      const relative = `${root}/${file}`;
      const key = relative.normalize("NFC").toLowerCase();
      if (seen.has(key)) {
        throw new Error(`Conflicting spec extension destination: ${relative}`);
      }
      seen.add(key);
      const destination = inspectDestination(cwd, relative);
      if (!destination.ancestorMissing) {
        const stat = lstatOrNull(destination.absolute);
        if (stat) {
          if (stat.isSymbolicLink()) {
            throw new Error(
              `Spec extension destination is a symlink: ${relative}`,
            );
          }
          if (stat.isDirectory()) {
            throw new Error(
              `Spec extension path conflicts with an existing directory: ${relative}`,
            );
          }
          if (!stat.isFile()) {
            throw new Error(
              `Spec extension destination is not a regular file: ${relative}`,
            );
          }
          preserved.push({ relative });
          continue;
        }
      }
      writes.push({
        relative,
        absolute: path.join(cwd, relative),
        content,
      });
    }
  }
  return { writes, preserved };
}

export function extensionSpecPlanPaths(plan: ExtensionSpecWritePlan): string[] {
  return [
    ...plan.writes.map((item) => item.relative),
    ...plan.preserved.map((item) => item.relative),
  ];
}

function ensureParentDirectories(
  cwd: string,
  relative: string,
  createdDirs: string[],
): string {
  const segments = relative.split("/");
  let current = cwd;
  for (let index = 0; index < segments.length - 1; index++) {
    const segment = segments[index] ?? "";
    const next = path.join(current, segment);
    const shown = segments.slice(0, index + 1).join("/");
    let stat = lstatOrNull(next);
    if (!stat) {
      fs.mkdirSync(next);
      createdDirs.push(next);
      stat = lstatOrNull(next);
    }
    if (!stat) {
      throw new Error(`Could not create spec extension directory: ${shown}`);
    }
    if (stat.isSymbolicLink()) {
      if (index === 0 && segment === ".heap") {
        let resolved: string;
        try {
          resolved = fs.realpathSync(next);
        } catch (error) {
          throw new Error(
            `Spec extension destination contains an unusable symlinked directory: ${shown} (${errorMessage(error)})`,
          );
        }
        if (!fs.statSync(resolved).isDirectory()) {
          throw new Error(
            `Spec extension destination conflicts with a non-directory path: ${shown}`,
          );
        }
        current = resolved;
        continue;
      }
      throw new Error(
        `Spec extension destination contains a symlinked directory: ${shown}`,
      );
    }
    if (!stat.isDirectory()) {
      throw new Error(
        `Spec extension destination conflicts with a non-directory path: ${shown}`,
      );
    }
    current = next;
  }
  return path.join(current, segments[segments.length - 1] ?? "");
}

/**
 * Publish only planned new files. On failure, unlink only files created by
 * this call whose identity is unchanged, and remove directories we created.
 */
export function writeExtensionSpecFiles(
  cwd: string,
  plan: ExtensionSpecWritePlan,
): void {
  const created: { path: string; dev: bigint; ino: bigint }[] = [];
  const createdDirs: string[] = [];
  try {
    for (const item of plan.writes) {
      const absolute = ensureParentDirectories(cwd, item.relative, createdDirs);
      const existing = lstatOrNull(absolute);
      if (existing) {
        if (existing.isSymbolicLink()) {
          throw new Error(
            `Spec extension destination is a symlink: ${item.relative}`,
          );
        }
        if (existing.isDirectory()) {
          throw new Error(
            `Spec extension path conflicts with an existing directory: ${item.relative}`,
          );
        }
        throw new Error(
          `Spec extension destination already exists: ${item.relative}`,
        );
      }
      writeFileAtomic(absolute, item.content, { requireMissing: true });
      const stat = fs.lstatSync(absolute, { bigint: true });
      created.push({ path: absolute, dev: stat.dev, ino: stat.ino });
    }
  } catch (error) {
    for (const item of created.slice().reverse()) {
      try {
        const current = fs.lstatSync(item.path, { bigint: true });
        if (
          current.isFile() &&
          current.dev === item.dev &&
          current.ino === item.ino
        ) {
          fs.unlinkSync(item.path);
        }
      } catch {
        // Best-effort rollback must not hide the original failure.
      }
    }
    for (const dir of createdDirs.slice().reverse()) {
      try {
        fs.rmdirSync(dir);
      } catch {
        // Leave non-empty or concurrently changed directories in place.
      }
    }
    throw error;
  }
}
