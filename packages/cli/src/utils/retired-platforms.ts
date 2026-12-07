/** Historical project paths retained only for safe updates and notices. */
const RETIRED_PLATFORM_ROOTS: readonly (readonly [string, string, boolean?])[] = [
  ["Cursor", ".cursor"],
  ["iFlow", ".iflow"],
  ["Kilo", ".kilocode"],
  ["Kiro", ".kiro"],
  ["Gemini", ".gemini", true],
  ["Antigravity", ".agent"],
  ["Devin", ".devin"],
  ["Windsurf", ".windsurf"],
  ["Qoder", ".qoder"],
  ["CodeBuddy", ".codebuddy"],
  ["Factory Droid", ".factory"],
  ["Pi Agent", ".pi", true],
  ["Reasonix", ".reasonix"],
  ["ZCode", ".zcode"],
  ["Trae", ".trae"],
  ["Grok", ".grok"],
  ["Kimi", ".kimi-code", true],
  ["Snow", ".snow"],
];

function belongsToRoot(filePath: string, root: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  return normalized === root || normalized.startsWith(`${root}/`);
}

export function isRetiredPlatformPath(filePath: string): boolean {
  return RETIRED_PLATFORM_ROOTS.some(([, root]) =>
    belongsToRoot(filePath, root),
  );
}

/** Detect former integrations using receipt entries, not unrelated native dirs. */
export function retiredPlatformsInReceipt(
  hashes: Record<string, string>,
): string[] {
  const paths = Object.keys(hashes);
  return RETIRED_PLATFORM_ROOTS.filter(([, root]) =>
    paths.some((filePath) => belongsToRoot(filePath, root)),
  ).map(([name]) => name);
}

/** Whether a former integration could have created legacy Codex skill markers. */
export function hasRetiredSharedSkillsPlatform(
  hashes: Record<string, string>,
): boolean {
  const paths = Object.keys(hashes);
  return RETIRED_PLATFORM_ROOTS.some(
    ([, root, sharedSkills]) =>
      sharedSkills && paths.some((filePath) => belongsToRoot(filePath, root)),
  );
}

/** Old Gemini, Pi and Kimi integrations also used this cross-platform root. */
export function isSharedSkillsPath(filePath: string): boolean {
  return belongsToRoot(filePath, ".agents/skills");
}
