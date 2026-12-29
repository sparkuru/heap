import fs from "node:fs";
import path from "node:path";
import { Chalk } from "chalk";
import { parse as parseYaml } from "yaml";
import { readExtensionSpec } from "../extensions/registry.js";
import { validateInitSpecFiles } from "./init-packages.js";
import {
  assertExtensionProjectTargetCurrent,
  assertPreflightHasNoConflicts,
  errorMessage,
  extensionTargetDisplay,
  parseExtensionEntryReference,
  preflightTargetFiles,
  printExtensionApplyPlan,
  publishPreparedFiles,
  resolveKnowledgeRoot,
  sanitizeExtensionText,
  type ExtensionProjectTarget,
  type ExtensionTargetEntry,
} from "./extension-apply-common.js";

const chalk = new Chalk(
  process.env.NO_COLOR === undefined ? undefined : { level: 0 },
);

interface SpecSnapshot {
  files: Record<string, string>;
  fingerprint: string;
}

interface PackageConfig {
  names: string[];
  defaultPackage?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrorCode(error: unknown, code: string): boolean {
  return (
    error instanceof Error && (error as NodeJS.ErrnoException).code === code
  );
}

function readOptionalConfigText(configPath: string): string | null {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(configPath);
  } catch (error) {
    if (isErrorCode(error, "ENOENT")) return null;
    throw new Error(
      `Cannot read project config.yaml: ${sanitizeExtensionText(
        errorMessage(error),
      )}`,
    );
  }
  if (stat.isSymbolicLink()) {
    throw new Error("Refusing symlink project config.yaml.");
  }
  if (!stat.isFile()) {
    throw new Error("Refusing non-regular project config.yaml.");
  }
  if (stat.nlink !== 1) {
    throw new Error("Refusing hard-linked project config.yaml.");
  }
  const noFollow = fs.constants.O_NOFOLLOW ?? 0;
  let fd: number | undefined;
  try {
    fd = fs.openSync(configPath, fs.constants.O_RDONLY | noFollow);
  } catch (error) {
    throw new Error(
      `Cannot read project config.yaml: ${sanitizeExtensionText(
        errorMessage(error),
      )}`,
    );
  }
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1) {
      throw new Error(
        "Unsafe project config.yaml: file changed while reading.",
      );
    }
    return fs.readFileSync(fd, "utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function readProjectPackages(
  target: ExtensionProjectTarget,
): PackageConfig | null {
  const { root } = resolveKnowledgeRoot(target);
  const configPath = path.join(root, "config.yaml");
  const content = readOptionalConfigText(configPath);
  if (content === null) return null;
  let parsed: unknown;
  try {
    parsed = parseYaml(content);
  } catch (error) {
    throw new Error(
      `Invalid project config.yaml: ${sanitizeExtensionText(
        errorMessage(error),
      )}`,
    );
  }
  if (!isRecord(parsed)) return null;
  const packages = parsed["packages"];
  if (!isRecord(packages)) return null;
  const names = Object.keys(packages).filter((name) =>
    isRecord(packages[name]),
  );
  if (names.length === 0) return null;
  const defaultRaw = parsed["default_package"];
  const defaultPackage =
    typeof defaultRaw === "string" && defaultRaw ? defaultRaw : undefined;
  return { names, defaultPackage };
}

function assertSafePackageSegment(name: string): void {
  const unsafe =
    name.length === 0 ||
    name.trim() !== name ||
    name === "." ||
    name === ".." ||
    name.startsWith(".") ||
    name.endsWith(".") ||
    // eslint-disable-next-line no-control-regex -- intentional path-segment validation
    /[\u0000-\u001f\u007f-\u009f/\\:<>"|?*]/u.test(name) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(name);
  if (unsafe) {
    throw new Error(
      `Unsafe package name in config.yaml: ${sanitizeExtensionText(JSON.stringify(name))}`,
    );
  }
}

function resolveSpecPackage(
  target: ExtensionProjectTarget,
  packageOption: string | undefined,
): { packageName?: string; packages: PackageConfig | null } {
  const packages = readProjectPackages(target);
  if (!packages) {
    if (packageOption !== undefined) {
      throw new Error(
        "--package is only valid for a monorepo project with packages configured in config.yaml (single-repo mode).",
      );
    }
    return { packages };
  }
  if (packageOption !== undefined) {
    const requested = packageOption.trim();
    if (!requested) {
      throw new Error("--package requires a non-empty package name.");
    }
    if (!packages.names.includes(requested)) {
      throw new Error(
        `Unknown package '${sanitizeExtensionText(requested)}'. Configured packages: ${packages.names
          .map(sanitizeExtensionText)
          .join(", ")}.`,
      );
    }
    assertSafePackageSegment(requested);
    return { packageName: requested, packages };
  }
  if (
    packages.defaultPackage &&
    packages.names.includes(packages.defaultPackage)
  ) {
    assertSafePackageSegment(packages.defaultPackage);
    return { packageName: packages.defaultPackage, packages };
  }
  throw new Error(
    `This project configures multiple packages (${packages.names
      .map(sanitizeExtensionText)
      .join(", ")}). Specify --package <name>.`,
  );
}

function validateSpecSnapshot(reference: string): SpecSnapshot {
  const snapshot = readExtensionSpec(reference);
  if (
    !snapshot ||
    typeof snapshot !== "object" ||
    typeof snapshot.fingerprint !== "string" ||
    !snapshot.fingerprint ||
    !isRecord(snapshot.files)
  ) {
    throw new Error(
      `Extension spec '${sanitizeExtensionText(reference)}' returned an invalid snapshot.`,
    );
  }
  const files: Record<string, string> = {};
  for (const [file, body] of Object.entries(snapshot.files)) {
    if (typeof body !== "string") {
      throw new Error(
        `Invalid extension spec file '${sanitizeExtensionText(file)}': expected Markdown text.`,
      );
    }
    files[file] = body;
  }
  if (Object.keys(files).length === 0) {
    throw new Error(
      `Extension spec '${sanitizeExtensionText(reference)}' lists no files.`,
    );
  }
  validateInitSpecFiles(files);
  return { files, fingerprint: snapshot.fingerprint };
}

function sameSpecSnapshots(left: SpecSnapshot, right: SpecSnapshot): boolean {
  if (left.fingerprint !== right.fingerprint) return false;
  const leftKeys = Object.keys(left.files).sort();
  const rightKeys = Object.keys(right.files).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  for (let index = 0; index < leftKeys.length; index += 1) {
    const key = leftKeys[index];
    if (key !== rightKeys[index]) return false;
    if (left.files[key ?? ""] !== right.files[key ?? ""]) return false;
  }
  return true;
}

function buildEntries(
  files: Record<string, string>,
  packageName: string | undefined,
): { entries: ExtensionTargetEntry[]; specTargetDisplay: string } {
  const specMap: Record<string, string> = {};
  for (const [file, body] of Object.entries(files)) {
    const key = packageName ? `${packageName}/${file}` : file;
    specMap[key] = body;
  }
  validateInitSpecFiles(specMap);
  return {
    entries: Object.entries(specMap).map(([relative, content]) => ({
      relativePath: `spec/${relative}`,
      content,
    })),
    specTargetDisplay: packageName ? `spec/${packageName}` : "spec",
  };
}

export function applyExtensionSpec(
  target: ExtensionProjectTarget,
  reference: string,
  options: { package?: string },
): void {
  parseExtensionEntryReference(reference);
  const initial = validateSpecSnapshot(reference);
  const { packageName } = resolveSpecPackage(target, options.package);
  const initialEntries = buildEntries(initial.files, packageName);
  const initialPreflight = preflightTargetFiles(target, initialEntries.entries);

  console.log(chalk.bold("Extension apply (spec)"));
  console.log(`  Entry: ${sanitizeExtensionText(reference)}`);
  if (packageName)
    console.log(`  Package: ${sanitizeExtensionText(packageName)}`);
  printExtensionApplyPlan(
    initialPreflight,
    target,
    extensionTargetDisplay(target, initialEntries.specTargetDisplay),
  );
  assertPreflightHasNoConflicts(initialPreflight, "Spec");

  assertExtensionProjectTargetCurrent(target);
  const fresh = validateSpecSnapshot(reference);
  if (!sameSpecSnapshots(initial, fresh)) {
    throw new Error(
      `Extension spec '${sanitizeExtensionText(reference)}' changed after preview. Aborting without writing changed content; rerun to preview again.`,
    );
  }

  const freshEntries = buildEntries(fresh.files, packageName);
  const finalPreflight = preflightTargetFiles(target, freshEntries.entries);
  assertPreflightHasNoConflicts(finalPreflight, "Spec");

  const result = publishPreparedFiles(target, finalPreflight);
  if (result.created === 0) {
    console.log(
      chalk.green(
        `  Applied ${sanitizeExtensionText(reference)}: 0 created, ${result.unchanged} unchanged (already up to date).`,
      ),
    );
  } else {
    console.log(
      chalk.green(
        `  Applied ${sanitizeExtensionText(reference)}: ${result.created} created, ${result.unchanged} unchanged.`,
      ),
    );
  }
}
