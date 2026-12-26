import fs from "node:fs";
import path from "node:path";

import { isManagedPath, isManagedRootDir } from "../configurators/index.js";
import { computeHash } from "./template-hash.js";

export const HEAP_BLOCK_START = "<!-- HEAP:START -->";
export const HEAP_BLOCK_END = "<!-- HEAP:END -->";
export const TRELLIS_BLOCK_START = "<!-- TRELLIS:START -->";
export const TRELLIS_BLOCK_END = "<!-- TRELLIS:END -->";

// Only these shipped Heap blocks used Trellis delimiters. The original
// Trellis template shares those delimiters, even in a poisoned receipt.
const legacyHeapBlocks = new Set([
  "79d35834c94981abfdd77a576480a54f5f5d0ba1335dd3eb9181c1ce47a157ab",
  "cfc5e730c255283f56bd4fba6ddae595c90ee4614e98483db31396f890f63592",
]);

// P11.1 .github/copilot-instructions.md without its trailing newline.
const legacyCopilotBlocks = new Set([
  "9e6e07921d92537d8162c6cfbd33f54c394b6a21a36898fee331893ca2d5c9de",
]);

/** Validate both namespaces before selecting a single Heap-owned span. */
export function findHeapBlock(
  input: string | Buffer,
  kind: "agents" | "copilot" = "agents",
):
  | { start: number; end: number; legacy: boolean }
  | "invalid"
  | "foreign"
  | undefined {
  // On uninstall, keep byte offsets even for non-UTF-8 surrounding notes.
  const content = typeof input === "string" ? input : input.toString("latin1");
  let open: { start: number; legacy: boolean } | undefined;
  let owned: { start: number; end: number; legacy: boolean } | undefined;
  let foreign = false;
  const markers =
    kind === "copilot"
      ? /<!-- (HEAP|TRELLIS):COPILOT-GUIDANCE:(START|END) -->/g
      : /<!-- (HEAP|TRELLIS):(START|END) -->/g;
  const known = kind === "copilot" ? legacyCopilotBlocks : legacyHeapBlocks;
  for (const match of content.matchAll(markers)) {
    const legacy = match[1] === "TRELLIS";
    if (match[2] === "START") {
      if (open) return "invalid";
      open = { start: match.index, legacy };
      continue;
    }
    if (open?.legacy !== legacy) return "invalid";
    const end = match.index + match[0].length;
    if (
      legacy &&
      !known.has(computeHash(input.slice(open.start, end).toString()))
    ) {
      foreign = true;
    } else {
      if (owned) return "invalid";
      owned = { ...open, end };
    }
    open = undefined;
  }
  if (open) return "invalid";
  return owned ?? (foreign ? "foreign" : undefined);
}

/** Remove empty managed parents without deleting a managed root directory. */
export function cleanupEmptyDirs(cwd: string, dirPath: string): void {
  const dirPosix = dirPath.replace(/\\/g, "/");
  const segments = dirPosix.split("/");

  if (
    path.posix.isAbsolute(dirPosix) ||
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    ) ||
    !isManagedPath(dirPosix) ||
    isManagedRootDir(dirPosix)
  ) {
    return;
  }

  const canonicalCwd = fs.realpathSync(cwd);
  const fullPath = path.resolve(canonicalCwd, ...segments);
  const relative = path.relative(canonicalCwd, fullPath);
  if (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return;
  }
  if (!fs.existsSync(fullPath)) return;

  try {
    const canonicalFullPath = fs.realpathSync(fullPath);
    const canonicalRelative = path.relative(canonicalCwd, canonicalFullPath);
    if (
      canonicalRelative === "" ||
      canonicalRelative === ".." ||
      canonicalRelative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(canonicalRelative)
    ) {
      return;
    }

    const stat = fs.lstatSync(fullPath);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return;

    if (fs.readdirSync(fullPath).length === 0) {
      fs.rmdirSync(fullPath);
      const parent = path.posix.dirname(dirPosix);
      if (parent !== "." && parent !== dirPosix && !isManagedRootDir(parent)) {
        cleanupEmptyDirs(cwd, parent);
      }
    }
  } catch {
    // Cleanup is best-effort; permission/race failures leave the directory.
  }
}
