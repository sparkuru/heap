import fs from "node:fs";
import path from "node:path";
import { FILE_NAMES, PATHS } from "../constants/paths.js";
import { loadHashes } from "../utils/template-hash.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { isPrivateProject, preparePrivateInit } from "../utils/private-init.js";
import { collectPlatformTemplates, PLATFORM_IDS } from "./index.js";
import { collectClaudeInitTemplates } from "./claude.js";

export function privatePlatformFiles(
  id: (typeof PLATFORM_IDS)[number],
  withStatusline = false,
): string[] {
  const files =
    id === "claude-code"
      ? collectClaudeInitTemplates({ withStatusline })
      : collectPlatformTemplates(id);
  if (!files) throw new Error(`Unknown private outputs for ${id}`);
  return [...files.keys()];
}

// Keep optional hooks, skipped templates and previous .new copies protected
// even when this invocation selects no platforms. Never trust arbitrary paths
// from a project file as instructions to hide files from Git.
export function protectPrivateOutputs(
  cwd: string,
  outputs: string[],
): string[] {
  const marker = path.join(cwd, PATHS.WORKFLOW, ".private");
  const repeat = isPrivateProject(cwd);
  const previous: unknown = repeat
    ? JSON.parse(fs.readFileSync(marker, "utf8"))
    : [];
  const known = new Set([
    FILE_NAMES.AGENTS,
    ...PLATFORM_IDS.flatMap((id) => privatePlatformFiles(id, true)),
  ]);
  if (
    !Array.isArray(previous) ||
    !previous.every(
      (file): file is string =>
        typeof file === "string" && known.has(file.replace(/\.new$/, "")),
    )
  ) {
    throw new Error("Cannot verify private outputs in .heap/.private");
  }
  const files = [...new Set([...previous, ...outputs])].sort();
  if (repeat) {
    // A marker is a plan, not evidence that a write succeeded. Copies
    // never replace their base template in the receipt.
    const hashes = loadHashes(cwd);
    const conflicts = files.filter((file) => {
      if (!fs.existsSync(path.join(cwd, file))) return false;
      const base = file.replace(/\.new$/, "");
      return !previous.includes(file) || !Object.hasOwn(hashes, base);
    });
    if (conflicts.length)
      throw new Error(`Existing user files: ${conflicts.join(", ")}`);
  }
  preparePrivateInit(cwd, files);
  if (!repeat || files.length !== previous.length) {
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    writeFileAtomic(marker, JSON.stringify(files, null, 2) + "\n", {
      requireMissing: !repeat,
      requireExisting: repeat,
    });
  }
  return files;
}
