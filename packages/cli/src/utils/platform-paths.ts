// Only derive candidates from bundled outputs, never from paths supplied by
// a receipt. The namespace changed without a version bump.
export function previousPath(file: string): string {
  return file
    .replace(/\/(skills|agents|commands)\/heap-/, "/$1/trellis-")
    .replace("/commands/heap/", "/commands/trellis/")
    .replace(".omp/extensions/heap/", ".omp/extensions/trellis/")
    .replace(
      ".opencode/lib/heap-context.js",
      ".opencode/lib/trellis-context.js",
    )
    .replace(".github/prompts/heap-", ".github/prompts/")
    .replace(".github/hooks/heap.json", ".github/hooks/trellis.json");
}

// A shared skill can belong to several hosts. Only exact bundled paths
// under the host's private config directory establish its identity.
export function hasPlatformReceipt(
  hashes: Readonly<Record<string, string>>,
  configDir: string,
  target: string,
): boolean {
  if (target !== configDir && !target.startsWith(configDir + "/")) return false;
  return [target, previousPath(target)].some(
    (key) => typeof hashes[key] === "string" && hashes[key].trim().length > 0,
  );
}
