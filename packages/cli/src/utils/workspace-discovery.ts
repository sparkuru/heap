import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  listExtensionWorkspaces,
  readExtensionWorkspace,
  type ExtensionWorkspaceRead,
} from "../extensions/registry.js";
import {
  detectProjectType,
  sanitizePkgName,
  type DetectedPackage,
} from "./project-detector.js";
import { createProjectEvidenceReader } from "./project-evidence.js";
import { parseWorkspaceXml } from "./workspace-xml.js";

export interface ExtensionWorkspaceCandidate {
  reference: string;
  packages: DetectedPackage[];
  verify(): void;
}

export interface ExtensionWorkspaceDiscovery {
  candidates: ExtensionWorkspaceCandidate[];
  warnings: string[];
}

interface FileSnapshot {
  dev: number;
  ino: number;
  mode: number;
  size: number;
  mtimeMs: number;
  ctimeMs: number;
}

interface DirectorySnapshot extends FileSnapshot {
  path: string;
}

interface WorkspaceInspection {
  packages: DetectedPackage[];
  snapshot: string;
}

const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/iu;
const MAX_MODULE_PATH_BYTES = 3072;
const MAX_MODULE_PATH_DEPTH = 128;
const UNSAFE_PATH_CHARACTERS = new Set([
  "\\",
  ":",
  "*",
  "?",
  "#",
  "&",
  "!",
  "{",
  "}",
  "[",
  "]",
  ",",
  "'",
  String.fromCharCode(96),
  '"',
  "<",
  ">",
  "|",
  "$",
  "%",
]);
// eslint-disable-next-line no-control-regex -- workspace paths become project-relative filesystem paths
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/u;

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
    ? error.code
    : undefined;
}

function isMissing(error: unknown): boolean {
  return errorCode(error) === "ENOENT" || errorCode(error) === "ENOTDIR";
}

function isPermissionError(error: unknown): boolean {
  return (
    errorCode(error) === "EPERM" ||
    (error instanceof Error && /\bEPERM\b/u.test(error.message))
  );
}

function fileSnapshot(stat: fs.Stats): FileSnapshot {
  return {
    dev: stat.dev,
    ino: stat.ino,
    mode: stat.mode,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs,
  };
}

function sameSnapshot(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeWorkspaceFile(value: string): string {
  if (
    value?.trim() !== value ||
    value.includes("\\") ||
    value.includes(":") ||
    path.posix.isAbsolute(value) ||
    path.win32.isAbsolute(value) ||
    path.posix.normalize(value) !== value ||
    CONTROL_CHARACTERS.test(value) ||
    /@[^/@]+@/u.test(value)
  ) {
    throw new Error("Workspace file path is unsafe.");
  }
  const segments = value.split("/");
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        segment.startsWith(".") ||
        [...segment].some((character) => UNSAFE_PATH_CHARACTERS.has(character)),
    )
  ) {
    throw new Error("Workspace file path is unsafe.");
  }
  return value;
}

function safePackageSegment(value: string): boolean {
  return (
    value.length > 0 &&
    value !== "." &&
    value !== ".." &&
    !value.includes("/") &&
    !value.startsWith(".") &&
    !value.endsWith(" ") &&
    !value.endsWith(".") &&
    value.trim() === value &&
    !WINDOWS_RESERVED.test(value) &&
    !CONTROL_CHARACTERS.test(value) &&
    ![...value].some((character) => UNSAFE_PATH_CHARACTERS.has(character)) &&
    !/\s/u.test(value)
  );
}

function resolveModulePath(file: string, raw: string): string {
  if (
    typeof raw !== "string" ||
    raw.length > MAX_MODULE_PATH_BYTES ||
    Buffer.byteLength(raw, "utf8") > MAX_MODULE_PATH_BYTES
  ) {
    throw new Error("Workspace module path exceeds the size limit.");
  }
  const normalizedSeparators = raw.replace(/\\/g, "/");
  if (
    normalizedSeparators?.trim() !== normalizedSeparators ||
    normalizedSeparators.includes("\0") ||
    path.posix.isAbsolute(normalizedSeparators) ||
    path.win32.isAbsolute(raw) ||
    /^[A-Za-z]:/u.test(normalizedSeparators) ||
    /@[^/@]+@/u.test(normalizedSeparators) ||
    [...normalizedSeparators].some((character) =>
      UNSAFE_PATH_CHARACTERS.has(character),
    )
  ) {
    throw new Error("Workspace module path is unsafe.");
  }

  const segments = normalizedSeparators
    .split("/")
    .filter((segment) => segment.length > 0 && segment !== ".");
  if (
    segments.length === 0 ||
    segments.length > MAX_MODULE_PATH_DEPTH ||
    segments.some((segment) => segment === ".." || !safePackageSegment(segment))
  ) {
    throw new Error("Workspace module path is unsafe or too deep.");
  }

  const fileDirectory = path.posix.dirname(file);
  const modulePath = path.posix.join(
    fileDirectory === "." ? "" : fileDirectory,
    ...segments,
  );
  if (
    !modulePath ||
    modulePath === "." ||
    Buffer.byteLength(modulePath, "utf8") > MAX_MODULE_PATH_BYTES ||
    modulePath.split("/").length > MAX_MODULE_PATH_DEPTH
  ) {
    throw new Error("Workspace module path is unsafe.");
  }
  return modulePath;
}

function captureDirectories(
  root: string,
  file: string,
  modulePaths: string[],
): DirectorySnapshot[] | null {
  const paths = new Set<string>(["."]);
  const fileDirectory = path.posix.dirname(file);
  if (fileDirectory !== ".") {
    const parts = fileDirectory.split("/");
    for (let index = 1; index <= parts.length; index += 1) {
      paths.add(parts.slice(0, index).join("/"));
    }
  }

  for (const modulePath of modulePaths) {
    const parts = modulePath.split("/");
    for (let index = 1; index <= parts.length; index += 1) {
      paths.add(parts.slice(0, index).join("/"));
    }
  }

  const snapshots: DirectorySnapshot[] = [];
  for (const relativePath of [...paths].sort(compareText)) {
    const absolutePath =
      relativePath === "." ? root : path.join(root, ...relativePath.split("/"));
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(absolutePath);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
    if (stat.isSymbolicLink()) {
      throw new Error("Workspace paths cannot use symbolic links.");
    }
    if (!stat.isDirectory()) {
      throw new Error("Workspace module path is not a directory.");
    }
    snapshots.push({
      path: relativePath,
      ...fileSnapshot(stat),
    });
  }
  return snapshots;
}

function readModuleName(
  moduleDirectory: string,
  modulePath: string,
): {
  name: string;
  metadata: string;
} {
  const reader = createProjectEvidenceReader(moduleDirectory);
  const files = ["package.json", "Cargo.toml", "go.mod", "pyproject.toml"];
  const contents = files.map((file) => [file, reader.readText(file)] as const);
  if (reader.getWarnings().length > 0) {
    throw new Error("Workspace module metadata is not a safe regular file.");
  }

  let name = path.posix.basename(modulePath);
  const packageJson = contents[0]?.[1];
  if (packageJson !== null && packageJson !== undefined) {
    try {
      const parsed = JSON.parse(packageJson) as unknown;
      if (isRecord(parsed) && typeof parsed.name === "string" && parsed.name) {
        name = parsed.name;
      }
    } catch {
      // A malformed optional name manifest falls through to the next format.
    }
  }
  if (name === path.posix.basename(modulePath)) {
    const cargo = contents[1]?.[1];
    const cargoName = cargo?.match(
      /\[package\][\s\S]*?^\s*name\s*=\s*"([^"]+)"/mu,
    )?.[1];
    if (cargoName) name = cargoName;
  }
  if (name === path.posix.basename(modulePath)) {
    const goModule = contents[2]?.[1]?.match(/^module\s+(\S+)/mu)?.[1];
    if (goModule) name = goModule.split("/").pop() ?? name;
  }
  if (name === path.posix.basename(modulePath)) {
    const projectName = contents[3]?.[1]?.match(
      /^\[project\][\s\S]*?^\s*name\s*=\s*"([^"]+)"/mu,
    )?.[1];
    if (projectName) name = projectName;
  }

  const metadata = JSON.stringify(
    contents.map(([file, text]) => [
      file,
      text === null ? null : createHash("sha256").update(text).digest("hex"),
    ]),
  );
  return { name, metadata };
}

function assertNoPackageConflicts(packages: DetectedPackage[]): void {
  const names = new Set<string>();
  const paths: string[] = [];
  for (const pkg of packages) {
    const name = sanitizePkgName(pkg.name);
    if (!safePackageSegment(name)) {
      throw new Error("Workspace package name is unsafe.");
    }
    const nameKey = name.normalize("NFC").toLowerCase();
    if (nameKey === "guides" || names.has(nameKey)) {
      throw new Error("Workspace package names conflict.");
    }
    names.add(nameKey);

    const pathKey = pkg.path.normalize("NFC").toLowerCase();
    if (
      paths.some(
        (previous) =>
          pathKey === previous ||
          pathKey.startsWith(previous + "/") ||
          previous.startsWith(pathKey + "/"),
      )
    ) {
      throw new Error("Workspace package paths conflict.");
    }
    paths.push(pathKey);
  }
}

function inspectWorkspace(
  cwd: string,
  workspace: ExtensionWorkspaceRead,
): WorkspaceInspection | null {
  if (workspace.format !== "xml") {
    throw new Error("Workspace format is unsupported.");
  }
  const file = safeWorkspaceFile(workspace.file);
  const root = path.resolve(cwd);
  let rootStat: fs.Stats;
  try {
    rootStat = fs.lstatSync(root);
  } catch (error) {
    if (isMissing(error)) throw new Error("Workspace project root is missing.");
    throw error;
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error("Workspace project root must be a regular directory.");
  }

  const parentSnapshot = captureDirectories(root, file, []);
  if (parentSnapshot === null) return null;
  const absoluteFile = path.join(root, ...file.split("/"));
  let before: fs.Stats;
  try {
    before = fs.lstatSync(absoluteFile);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  if (before.isSymbolicLink()) {
    throw new Error("Workspace file cannot be a symbolic link.");
  }
  if (!before.isFile() || before.nlink > 1) {
    throw new Error("Workspace file must be a single-link regular file.");
  }

  const reader = createProjectEvidenceReader(root);
  const text = reader.readText(file);
  if (text === null) {
    throw new Error("Workspace file could not be read safely.");
  }
  const afterRead = fs.lstatSync(absoluteFile);
  if (!sameSnapshot(fileSnapshot(before), fileSnapshot(afterRead))) {
    throw new Error("Workspace file changed during discovery.");
  }

  let rawModules: string[];
  try {
    rawModules = parseWorkspaceXml(text, workspace.path);
  } catch (error) {
    if (isPermissionError(error)) throw error;
    throw new Error("Workspace file contains invalid XML.");
  }
  if (!Array.isArray(rawModules) || rawModules.length === 0) {
    return { packages: [], snapshot: JSON.stringify({ file, text }) };
  }

  const modulePaths = rawModules.map((modulePath) =>
    resolveModulePath(file, modulePath),
  );
  const moduleKeys = new Set<string>();
  for (const modulePath of modulePaths) {
    const key = modulePath.normalize("NFC").toLowerCase();
    if (moduleKeys.has(key)) {
      throw new Error("Workspace module paths conflict.");
    }
    moduleKeys.add(key);
  }

  const directorySnapshots = captureDirectories(root, file, modulePaths);
  if (directorySnapshots === null) {
    throw new Error("Workspace module directory is missing.");
  }
  const sourceDirectoryPaths = new Set(
    parentSnapshot.map((snapshot) => snapshot.path),
  );
  const currentSourceDirectories = directorySnapshots.filter((snapshot) =>
    sourceDirectoryPaths.has(snapshot.path),
  );
  if (!sameSnapshot(parentSnapshot, currentSourceDirectories)) {
    throw new Error("Workspace source directories changed during discovery.");
  }
  const moduleMetadata: string[] = [];
  const packages = modulePaths.map((modulePath) => {
    const moduleDirectory = path.join(root, ...modulePath.split("/"));
    const result = readModuleName(moduleDirectory, modulePath);
    moduleMetadata.push(result.metadata);
    return {
      name: result.name,
      path: modulePath,
      type: detectProjectType(moduleDirectory),
      isSubmodule: false,
      isGitRepo: false,
    };
  });
  assertNoPackageConflicts(packages);

  const finalDirectories = captureDirectories(root, file, modulePaths);
  const finalFile = fs.lstatSync(absoluteFile);
  if (
    finalDirectories === null ||
    !sameSnapshot(directorySnapshots, finalDirectories) ||
    !sameSnapshot(
      parentSnapshot,
      finalDirectories.filter((snapshot) =>
        sourceDirectoryPaths.has(snapshot.path),
      ),
    ) ||
    !sameSnapshot(fileSnapshot(before), fileSnapshot(finalFile))
  ) {
    throw new Error(
      "Workspace source or module directories changed during discovery.",
    );
  }

  return {
    packages,
    snapshot: JSON.stringify({
      file,
      source: createHash("sha256").update(text).digest("hex"),
      fileIdentity: fileSnapshot(finalFile),
      directories: finalDirectories,
      modules: packages,
      metadata: moduleMetadata,
    }),
  };
}

function sameWorkspace(
  left: ExtensionWorkspaceRead,
  right: ExtensionWorkspaceRead,
): boolean {
  return (
    left.file === right.file &&
    left.format === right.format &&
    left.fingerprint === right.fingerprint &&
    sameSnapshot(left.path, right.path)
  );
}

function makeCandidate(
  cwd: string,
  reference: string,
  listed?: ExtensionWorkspaceRead,
): ExtensionWorkspaceCandidate | null {
  const workspace = listed ?? readExtensionWorkspace(reference);
  const inspection = inspectWorkspace(cwd, workspace);
  if (inspection === null || inspection.packages.length === 0) return null;

  const expectedSnapshot = inspection.snapshot;
  const verify = (): void => {
    const currentWorkspace = readExtensionWorkspace(reference);
    if (!sameWorkspace(workspace, currentWorkspace)) {
      throw new Error("Workspace source changed: " + reference);
    }
    const current = inspectWorkspace(cwd, currentWorkspace);
    if (
      current === null ||
      current.packages.length === 0 ||
      current.snapshot !== expectedSnapshot
    ) {
      throw new Error("Workspace file or modules changed: " + reference);
    }
  };

  return { reference, packages: inspection.packages, verify };
}

function safeWarning(reference: string, error: unknown): string {
  if (isPermissionError(error)) {
    return "Skipped workspace " + reference + ": permission denied.";
  }
  const message =
    error instanceof Error ? error.message : "workspace could not be read";
  return "Skipped workspace " + reference + ": " + message;
}

/** Discover valid personal workspace rules against one project snapshot. */
export function discoverExtensionWorkspaces(
  cwd: string,
  reference?: string,
): ExtensionWorkspaceDiscovery {
  if (reference !== undefined) {
    const candidate = makeCandidate(cwd, reference);
    if (candidate === null) {
      throw new Error(
        'Workspace reference "' + reference + '" did not match this project.',
      );
    }
    return { candidates: [candidate], warnings: [] };
  }

  const listing = listExtensionWorkspaces();
  const candidates: ExtensionWorkspaceCandidate[] = [];
  const warnings = [...listing.warnings];
  for (const workspace of listing.workspaces) {
    try {
      const candidate = makeCandidate(cwd, workspace.reference, workspace);
      if (candidate !== null) candidates.push(candidate);
    } catch (error) {
      warnings.push(safeWarning(workspace.reference, error));
    }
  }
  candidates.sort((left, right) =>
    compareText(left.reference, right.reference),
  );
  return { candidates, warnings: [...new Set(warnings)].sort(compareText) };
}
