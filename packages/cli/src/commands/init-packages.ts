import path from "node:path";
import {
  sanitizePkgName,
  type DetectedPackage,
} from "../utils/project-detector.js";

const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
const YAML_BREAKERS = new Set([..."/\\:*?#&!{}[],'`\"<>|"]);

function safeMetadataText(value: string): boolean {
  for (const char of value) {
    if (char === " ") continue;
    if (/\p{C}/u.test(char) || /\s/u.test(char)) return false;
    if (YAML_BREAKERS.has(char)) return false;
  }
  return true;
}

function invalidPart(part: string): boolean {
  return (
    !part ||
    part === "." ||
    part === ".." ||
    part.startsWith(".") ||
    part.endsWith(" ") ||
    part.endsWith(".") ||
    part.trim() !== part ||
    WINDOWS_RESERVED.test(part) ||
    !safeMetadataText(part)
  );
}

function safePackageName(raw: string): string {
  const name = sanitizePkgName(raw);
  if (
    !name ||
    Buffer.byteLength(name, "utf8") > 255 ||
    name.trim() !== name ||
    invalidPart(name)
  ) {
    throw new Error(`Unsafe package name: ${JSON.stringify(raw)}`);
  }
  return name;
}

function safePackagePath(raw: string): string {
  if (
    !raw ||
    Buffer.byteLength(raw, "utf8") > 3072 ||
    raw.trim() !== raw ||
    path.posix.isAbsolute(raw) ||
    raw.endsWith("/")
  ) {
    throw new Error(`Unsafe package path: ${JSON.stringify(raw)}`);
  }
  const parts = raw.split("/");
  if (parts.length > 128 || parts.some(invalidPart)) {
    throw new Error(`Unsafe package path: ${JSON.stringify(raw)}`);
  }
  return raw;
}

/**
 * Normalize package names/paths and reject ambiguous or unsafe package
 * metadata before either initialization mode downloads or writes specs.
 */
export function validateInitPackages(
  packages: DetectedPackage[],
): DetectedPackage[] {
  const names = new Set<string>();
  const paths = new Set<string>();
  return packages.map((pkg) => {
    const name = safePackageName(pkg.name);
    const packagePath = safePackagePath(pkg.path);
    const nameKey = name.normalize("NFC").toLowerCase();
    const pathKey = packagePath.normalize("NFC").toLowerCase();
    if (pkg.isSubmodule && pkg.isGitRepo)
      throw new Error(`Conflicting package type: ${name}`);
    if (nameKey === "guides")
      throw new Error(`Conflicting package spec path: ${name}`);
    if (names.has(nameKey))
      throw new Error(`Conflicting package name: ${name}`);
    if (paths.has(pathKey))
      throw new Error(`Conflicting package path: ${packagePath}`);
    names.add(nameKey);
    paths.add(pathKey);
    return { ...pkg, name, path: packagePath };
  });
}
