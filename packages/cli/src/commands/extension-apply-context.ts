import fs from "node:fs";
import path from "node:path";
import {
  MAX_CONTEXT_DESCRIPTOR_BYTES,
  parseExtensionContextDescriptor,
} from "../extensions/content.js";
import { readExtensionContext } from "../extensions/registry.js";
import {
  assertExtensionProjectTargetCurrent,
  assertPreflightHasNoConflicts,
  extensionTargetDisplay,
  parseExtensionEntryReference,
  preflightTargetFiles,
  printExtensionApplyPlan,
  publishPreparedFiles,
  resolveKnowledgeRoot,
  sanitizeExtensionText,
  type ExtensionProjectTarget,
} from "./extension-apply-common.js";

const MAX_ENUMERATED_CONTEXT_RULES = 32;

function isErrorCode(error: unknown, code: string): boolean {
  return (
    error instanceof Error && (error as NodeJS.ErrnoException).code === code
  );
}

function readRegularDescriptorText(
  filePath: string,
  expected: fs.Stats,
): string | null {
  const noFollow = fs.constants.O_NOFOLLOW ?? 0;
  let fd: number | undefined;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | noFollow);
    const opened = fs.fstatSync(fd);
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      opened.dev !== expected.dev ||
      opened.ino !== expected.ino ||
      opened.size > MAX_CONTEXT_DESCRIPTOR_BYTES
    ) {
      return null;
    }
    const data = fs.readFileSync(fd);
    if (data.length > MAX_CONTEXT_DESCRIPTOR_BYTES) return null;
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      data,
    );
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function countExistingContextRules(target: ExtensionProjectTarget): number {
  const { root } = resolveKnowledgeRoot(target);
  const directory = path.join(root, "context-types");
  let directoryStat: fs.Stats;
  try {
    directoryStat = fs.lstatSync(directory);
  } catch (error) {
    if (isErrorCode(error, "ENOENT") || isErrorCode(error, "ENOTDIR")) {
      return 0;
    }
    throw error;
  }
  if (directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) {
    return 0;
  }
  let names: string[];
  try {
    names = fs.readdirSync(directory).sort();
  } catch (error) {
    throw new Error(
      `Cannot enumerate context-types descriptors: ${sanitizeExtensionText(
        error instanceof Error ? error.message : String(error),
      )}`,
    );
  }
  let total = 0;
  for (const filename of names) {
    if (!filename.endsWith(".json")) continue;
    const stem = filename.slice(0, -".json".length);
    const filePath = path.join(directory, filename);
    let info: fs.Stats;
    try {
      info = fs.lstatSync(filePath);
    } catch {
      continue;
    }
    if (
      info.isSymbolicLink() ||
      !info.isFile() ||
      info.nlink !== 1 ||
      info.size > MAX_CONTEXT_DESCRIPTOR_BYTES
    ) {
      continue;
    }
    const text = readRegularDescriptorText(filePath, info);
    if (text === null) continue;
    try {
      const descriptor = parseExtensionContextDescriptor(
        text,
        stem,
        `context descriptor context-types/${filename}`,
      );
      total += descriptor.paths.length;
    } catch {
      continue;
    }
    if (total >= MAX_ENUMERATED_CONTEXT_RULES) {
      return MAX_ENUMERATED_CONTEXT_RULES;
    }
  }
  return total;
}

function assertContextRuleCapacity(
  target: ExtensionProjectTarget,
  name: string,
  addedRules: number,
): void {
  const existing = countExistingContextRules(target);
  if (existing + addedRules <= MAX_ENUMERATED_CONTEXT_RULES) return;
  throw new Error(
    `Context rule limit exceeded (${MAX_ENUMERATED_CONTEXT_RULES} rules): adding context type '${sanitizeExtensionText(name)}' would require ${existing + addedRules} rules. No files were written.`,
  );
}

interface ContextSnapshot {
  name: string;
  content: string;
  paths: string[];
  fingerprint: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === null || prototype === Object.prototype;
}

function validateContextSnapshot(
  reference: string,
  entryId: string,
): ContextSnapshot {
  const snapshot: unknown = readExtensionContext(reference);
  if (
    !isRecord(snapshot) ||
    typeof snapshot.name !== "string" ||
    typeof snapshot.content !== "string" ||
    typeof snapshot.fingerprint !== "string" ||
    snapshot.fingerprint.length === 0
  ) {
    throw new Error(
      `Extension context '${sanitizeExtensionText(reference)}' returned an invalid snapshot.`,
    );
  }
  if (snapshot.name !== entryId) {
    throw new Error(
      `Context name '${sanitizeExtensionText(snapshot.name)}' must match extension entry id '${sanitizeExtensionText(entryId)}'.`,
    );
  }
  const descriptor = parseExtensionContextDescriptor(
    snapshot.content,
    entryId,
    `context entry '${entryId}' in ${sanitizeExtensionText(reference)}`,
  );
  return {
    name: snapshot.name,
    content: snapshot.content,
    paths: descriptor.paths,
    fingerprint: snapshot.fingerprint,
  };
}

function sameContextSnapshots(
  left: ContextSnapshot,
  right: ContextSnapshot,
): boolean {
  return (
    left.fingerprint === right.fingerprint &&
    left.name === right.name &&
    left.content === right.content
  );
}

export function applyExtensionContext(
  target: ExtensionProjectTarget,
  reference: string,
): void {
  const { entryId } = parseExtensionEntryReference(reference);
  const initial = validateContextSnapshot(reference, entryId);
  const relativePath = `context-types/${initial.name}.json`;
  const initialPreflight = preflightTargetFiles(target, [
    { relativePath, content: initial.content },
  ]);
  assertPreflightHasNoConflicts(initialPreflight, "Context");
  if (initialPreflight.files[0]?.action === "create") {
    assertContextRuleCapacity(target, initial.name, initial.paths.length);
  }
  printExtensionApplyPlan(
    initialPreflight,
    target,
    extensionTargetDisplay(target, "context-types"),
  );

  assertExtensionProjectTargetCurrent(target);
  const fresh = validateContextSnapshot(reference, entryId);
  if (!sameContextSnapshots(initial, fresh)) {
    throw new Error(
      `Extension context '${sanitizeExtensionText(reference)}' changed after preview. Aborting without writing changed content; rerun to preview again.`,
    );
  }

  const finalPreflight = preflightTargetFiles(target, [
    { relativePath, content: fresh.content },
  ]);
  assertPreflightHasNoConflicts(finalPreflight, "Context");
  if (finalPreflight.files[0]?.action === "create") {
    assertContextRuleCapacity(target, fresh.name, fresh.paths.length);
  }

  publishPreparedFiles(target, finalPreflight);
  console.log(
    `  Discover: heap context list ${sanitizeExtensionText(initial.name)}; heap context show ${sanitizeExtensionText(initial.name)} --source <logical path>`,
  );
  if (target.status === "shared") {
    console.log(
      "  Compatibility: older project-local scripts may ignore context-types/.",
    );
  }
}
