import fs from "node:fs";
import path from "node:path";
import { TextDecoder } from "node:util";
import { isAlias, isMap, isScalar, isSeq, parseAllDocuments } from "yaml";

const MAX_EVIDENCE_FILES = 32;
const MAX_EVIDENCE_FILE_BYTES = 256 * 1024;
const MAX_EVIDENCE_TOTAL_BYTES = 1024 * 1024;
const MAX_EVIDENCE_PATH_BYTES = 512;
const MAX_EVIDENCE_PATH_DEPTH = 32;
const MAX_DOCUMENT_DEPTH = 32;
const MAX_DOCUMENT_NODES = 4096;
const MAX_WARNINGS = 12;
const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
// eslint-disable-next-line no-control-regex -- evidence paths must not contain terminal controls
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/u;

export interface ProjectEvidenceReader {
  exists(relativePath: string): boolean;
  readText(relativePath: string): string | null;
  readObject(relativePath: string): Record<string, unknown> | null;
  getWarnings(): string[];
}

interface CachedRead {
  text: string | null;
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

function safeRelativePath(value: string): string | null {
  if (
    value.length === 0 ||
    value.includes("\0") ||
    value.includes("\\") ||
    value.includes(":") ||
    path.isAbsolute(value) ||
    path.posix.isAbsolute(value) ||
    Buffer.byteLength(value, "utf8") > MAX_EVIDENCE_PATH_BYTES ||
    path.posix.normalize(value) !== value
  ) {
    return null;
  }
  const segments = value.split("/");
  if (
    segments.length > MAX_EVIDENCE_PATH_DEPTH ||
    segments.some(
      (segment) =>
        segment.length === 0 ||
        segment === "." ||
        segment === ".." ||
        CONTROL_CHARS.test(segment),
    )
  ) {
    return null;
  }
  return value;
}

function isWithinRoot(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative === "" ||
    (relative !== ".." &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
}

function sameFile(left: fs.Stats, right: fs.Stats): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

function readBounded(fd: number, maximum: number): Buffer | null {
  const chunks: Buffer[] = [];
  let total = 0;
  while (total <= maximum) {
    const buffer = Buffer.allocUnsafe(Math.min(16 * 1024, maximum + 1 - total));
    const count = fs.readSync(fd, buffer, 0, buffer.length, null);
    if (count === 0) return Buffer.concat(chunks, total);
    total += count;
    if (total > maximum) return null;
    chunks.push(buffer.subarray(0, count));
  }
  return null;
}

function validateYamlNode(
  node: unknown,
  depth: number,
  count: { value: number },
): void {
  count.value += 1;
  if (depth > MAX_DOCUMENT_DEPTH || count.value > MAX_DOCUMENT_NODES) {
    throw new Error("document limit");
  }
  if (isAlias(node)) throw new Error("alias");
  if (isScalar(node)) {
    if (node.tag !== undefined || node.anchor !== undefined) {
      throw new Error("tag or anchor");
    }
    return;
  }
  if (isMap(node)) {
    if (node.tag !== undefined || node.anchor !== undefined) {
      throw new Error("tag or anchor");
    }
    for (const pair of node.items) {
      if (!isScalar(pair.key) || typeof pair.key.value !== "string") {
        throw new Error("non-string key");
      }
      if (FORBIDDEN_KEYS.has(pair.key.value) || pair.key.value === "<<") {
        throw new Error("unsafe key");
      }
      validateYamlNode(pair.key, depth + 1, count);
      validateYamlNode(pair.value, depth + 1, count);
    }
    return;
  }
  if (isSeq(node)) {
    if (node.tag !== undefined || node.anchor !== undefined) {
      throw new Error("tag or anchor");
    }
    for (const item of node.items) {
      validateYamlNode(item, depth + 1, count);
    }
    return;
  }
  throw new Error("unsupported node");
}

function parseProjectObject(
  text: string,
  relativePath: string,
): Record<string, unknown> | null {
  const extension = path.posix.extname(relativePath).toLowerCase();
  if (extension !== ".json" && extension !== ".yaml" && extension !== ".yml") {
    return null;
  }

  let jsonValue: unknown;
  if (extension === ".json") {
    try {
      jsonValue = JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  }

  let documents;
  try {
    documents = parseAllDocuments(text, {
      schema: "core",
      uniqueKeys: true,
      strict: true,
      merge: false,
      prettyErrors: false,
    });
  } catch {
    return null;
  }
  if (documents.length !== 1) return null;
  const document = documents[0];
  if (
    document === undefined ||
    document.errors.length > 0 ||
    document.warnings.length > 0 ||
    !isMap(document.contents)
  ) {
    return null;
  }
  try {
    validateYamlNode(document.contents, 0, { value: 0 });
  } catch {
    return null;
  }

  const value = extension === ".json" ? jsonValue : document.toJS();
  return isRecord(value) ? value : null;
}

/** Create a cached, bounded reader for project-local evidence files. */
export function createProjectEvidenceReader(
  cwd: string,
): ProjectEvidenceReader {
  let root: string | null = null;
  try {
    const absolute = path.resolve(cwd);
    const rootStat = fs.lstatSync(absolute);
    if (!rootStat.isSymbolicLink() && rootStat.isDirectory()) {
      root = fs.realpathSync.native(absolute);
    }
  } catch {
    root = null;
  }

  const reads = new Map<string, CachedRead>();
  const objects = new Map<string, Record<string, unknown> | null>();
  const existence = new Map<string, boolean>();
  const seenFiles = new Set<string>();
  const warningSet = new Set<string>();
  let warningOverflow = false;
  let totalBytes = 0;

  function warn(message: string): void {
    if (warningSet.has(message)) return;
    if (warningSet.size < MAX_WARNINGS - 1) warningSet.add(message);
    else warningOverflow = true;
  }

  function reserveFile(safePath: string): boolean {
    if (seenFiles.has(safePath)) return true;
    if (seenFiles.size >= MAX_EVIDENCE_FILES) {
      warn("Project evidence file limit reached.");
      return false;
    }
    seenFiles.add(safePath);
    return true;
  }

  function inspectFile(safePath: string): {
    absolutePath: string;
    stat: fs.Stats;
  } | null {
    if (root === null) {
      warn("Project evidence root is unavailable or linked.");
      existence.set(safePath, false);
      return null;
    }

    let current = root;
    const segments = safePath.split("/");
    for (let index = 0; index < segments.length; index += 1) {
      current = path.join(current, segments[index] ?? "");
      let stat: fs.Stats;
      try {
        stat = fs.lstatSync(current);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "ENOENT" && code !== "ENOTDIR") {
          warn(`Could not inspect project evidence path '${safePath}'.`);
        }
        existence.set(safePath, false);
        return null;
      }
      if (stat.isSymbolicLink()) {
        warn(`Skipped linked project evidence path '${safePath}'.`);
        existence.set(safePath, false);
        return null;
      }
      const isLast = index === segments.length - 1;
      if (!isLast && !stat.isDirectory()) {
        warn(`Skipped non-directory project evidence path '${safePath}'.`);
        existence.set(safePath, false);
        return null;
      }
      if (isLast) {
        if (!stat.isFile() || stat.nlink > 1) {
          warn(`Skipped non-regular project evidence file '${safePath}'.`);
          existence.set(safePath, false);
          return null;
        }
        existence.set(safePath, true);
        return { absolutePath: current, stat };
      }
    }
    existence.set(safePath, false);
    return null;
  }

  function exists(relativePath: string): boolean {
    const safePath = safeRelativePath(relativePath);
    if (safePath === null) {
      warn("Skipped an invalid project evidence path.");
      return false;
    }
    const cached = existence.get(safePath);
    if (cached !== undefined) return cached;
    if (!reserveFile(safePath)) return false;
    return inspectFile(safePath) !== null;
  }

  function readText(relativePath: string): string | null {
    const safePath = safeRelativePath(relativePath);
    if (safePath === null) {
      warn("Skipped an invalid project evidence path.");
      return null;
    }
    const cached = reads.get(safePath);
    if (cached !== undefined) return cached.text;
    if (!reserveFile(safePath)) return null;
    reads.set(safePath, { text: null });
    const projectRoot = root;
    if (projectRoot === null) {
      warn("Project evidence root is unavailable or linked.");
      return null;
    }
    const inspected = inspectFile(safePath);
    if (inspected === null) return null;
    const { absolutePath, stat: finalStat } = inspected;

    const remainingBytes = MAX_EVIDENCE_TOTAL_BYTES - totalBytes;
    const readLimit = Math.min(MAX_EVIDENCE_FILE_BYTES, remainingBytes);
    if (finalStat.size > readLimit) {
      warn(`Skipped oversized project evidence file '${safePath}'.`);
      return null;
    }

    let fd: number | undefined;
    try {
      const flags =
        fs.constants.O_RDONLY |
        (fs.constants.O_NOFOLLOW ?? 0) |
        (fs.constants.O_NONBLOCK ?? 0);
      fd = fs.openSync(absolutePath, flags);
      const opened = fs.fstatSync(fd);
      if (
        !opened.isFile() ||
        opened.nlink > 1 ||
        !sameFile(finalStat, opened)
      ) {
        warn(`Skipped changed project evidence file '${safePath}'.`);
        return null;
      }
      const canonical = fs.realpathSync.native(absolutePath);
      if (!isWithinRoot(projectRoot, canonical)) {
        warn(`Skipped out-of-root project evidence file '${safePath}'.`);
        return null;
      }
      const bytes = readBounded(fd, readLimit);
      if (bytes === null) {
        warn(`Skipped oversized project evidence file '${safePath}'.`);
        return null;
      }
      const after = fs.fstatSync(fd);
      if (!sameFile(opened, after) || after.size !== opened.size) {
        warn(`Skipped changed project evidence file '${safePath}'.`);
        return null;
      }
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        warn(`Skipped non-UTF-8 project evidence file '${safePath}'.`);
        return null;
      }
      totalBytes += bytes.byteLength;
      existence.set(safePath, true);
      reads.set(safePath, { text });
      return text;
    } catch {
      warn(`Could not read project evidence file '${safePath}'.`);
      return null;
    } finally {
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch {
          warn(`Could not close project evidence file '${safePath}'.`);
        }
      }
    }
  }

  function readObject(relativePath: string): Record<string, unknown> | null {
    const safePath = safeRelativePath(relativePath);
    if (safePath === null) {
      warn("Skipped an invalid project evidence path.");
      return null;
    }
    if (objects.has(safePath)) return objects.get(safePath) ?? null;
    const text = readText(safePath);
    if (text === null) {
      objects.set(safePath, null);
      return null;
    }
    const value = parseProjectObject(text, safePath);
    if (value === null) {
      warn(
        `Skipped invalid or over-complex project evidence document '${safePath}'.`,
      );
    }
    objects.set(safePath, value);
    return value;
  }

  function getWarnings(): string[] {
    const warnings = [...warningSet];
    if (warningOverflow)
      warnings.push("Additional project evidence warnings omitted.");
    return warnings.sort(compareText);
  }

  return { exists, readText, readObject, getWarnings };
}
