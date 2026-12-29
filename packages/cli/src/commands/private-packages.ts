import path from "node:path";
import type { PrivateInitPlanPackage } from "../cli/runtime.js";
import { specTemplates as localSpecTemplates } from "../configurators/workflow.js";
import {
  type DetectedPackage,
  type ProjectType,
} from "../utils/project-detector.js";
import { validateInitPackages } from "./init-packages.js";

export interface ValidatedPrivatePackages {
  packages: PrivateInitPlanPackage[];
  detections: DetectedPackage[];
  defaultPackage: string;
}

export function validatePrivatePackages(
  detected: DetectedPackage[],
): ValidatedPrivatePackages {
  if (!detected.length)
    throw new Error("No packages detected for private monorepo setup.");
  const detections = validateInitPackages(detected);
  const packages: PrivateInitPlanPackage[] = detections.map(
    ({ name, path: packagePath, isSubmodule, isGitRepo }) => ({
      name,
      path: packagePath,
      isSubmodule,
      isGitRepo,
    }),
  );
  const defaultPackage =
    packages.find((pkg) => !pkg.isSubmodule)?.name ?? packages[0].name;
  return { packages, detections, defaultPackage };
}

function specPath(fileName: string): string {
  for (const prefix of [".heap/spec/", "spec/"]) {
    if (fileName.startsWith(prefix)) return fileName.slice(prefix.length);
  }
  return fileName;
}

export function builtinSpecFiles(
  projectType: ProjectType,
  packages?: DetectedPackage[],
  remotePackages?: Set<string>,
): Record<string, string> {
  const files: Record<string, string> = {};
  for (const doc of localSpecTemplates(projectType, packages, remotePackages)) {
    files[specPath(doc.name)] = doc.content;
  }
  return files;
}

export function prefixPackageSpec(
  packageName: string,
  files: Record<string, string>,
): Record<string, string> {
  const prefixed: Record<string, string> = {};
  for (const [file, body] of Object.entries(files)) {
    prefixed[`${packageName}/${file}`] = body;
  }
  return prefixed;
}

const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

function invalidSpecPart(part: string): boolean {
  return (
    !part ||
    part === "." ||
    part === ".." ||
    part.startsWith(".") ||
    part.endsWith(" ") ||
    part.endsWith(".") ||
    part.trim() !== part ||
    WINDOWS_RESERVED.test(part) ||
    /[<>"|?*]/u.test(part)
  );
}

export function validateSpecMap(spec: Record<string, string>): void {
  const names = new Set<string>();
  const parents = new Set<string>();
  for (const [file, body] of Object.entries(spec)) {
    if (
      !file ||
      !file.toLowerCase().endsWith(".md") ||
      /[\p{Cc}\\:]/u.test(file) ||
      path.posix.isAbsolute(file) ||
      typeof body !== "string" ||
      body.includes("\0")
    ) {
      throw new Error(`Unsafe private spec file: ${JSON.stringify(file)}`);
    }
    const parts = file.split("/");
    if (parts.length > 128 || Buffer.byteLength(file, "utf8") > 3072)
      throw new Error(`Unsafe private spec file: ${JSON.stringify(file)}`);
    if (parts.some(invalidSpecPart))
      throw new Error(`Unsafe private spec file: ${JSON.stringify(file)}`);
    const key = file.normalize("NFC").toLowerCase();
    if (names.has(key))
      throw new Error(`Conflicting private spec file: ${file}`);
    names.add(key);
    const slash = key.indexOf("/");
    let offset = slash;
    while (offset !== -1) {
      parents.add(key.slice(0, offset));
      offset = key.indexOf("/", offset + 1);
    }
  }
  for (const parent of parents) {
    if (names.has(parent))
      throw new Error(`Conflicting private spec path: ${parent}`);
  }
}
