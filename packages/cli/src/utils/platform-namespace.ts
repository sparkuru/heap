import fs from "node:fs";
import path from "node:path";
import {
  collectPlatformTemplates,
  PLATFORM_IDS,
} from "../configurators/index.js";
import {
  applyCodexAgentModelKeys,
  codexAgentPristineContent,
  extractCodexAgentModelKeys,
} from "../configurators/codex.js";
import { AI_TOOLS, type AITool } from "../types/ai-tools.js";
import type { TemplateHashes } from "../types/migration.js";
import { hasPlatformReceipt, previousPath } from "./platform-paths.js";
import { cleanupEmptyDirs } from "./managed-paths.js";
import {
  hasRetiredSharedSkillsPlatform,
  isSharedSkillsPath,
} from "./retired-platforms.js";
import { computeHash, loadHashes, saveHashes } from "./template-hash.js";

export function platformNamespace(
  hashes: TemplateHashes,
  platforms: Set<AITool>,
): Map<string, string> {
  const aliases = new Map<string, string>();
  for (const id of PLATFORM_IDS) {
    const root = AI_TOOLS[id].configDir;
    for (const target of collectPlatformTemplates(id)?.keys() ?? []) {
      const source = previousPath(target);
      if (source === target) continue;
      aliases.set(source, target);
      // In particular OMP has no unchanged path to activate its collector.
      if (hasPlatformReceipt(hashes, root, target)) platforms.add(id);
    }
  }
  return aliases;
}

// null means missing, undefined means unsafe (including linked ancestors).
function inspect(cwd: string, file: string): string | null | undefined {
  let current = cwd;
  const parts = file.split("/");
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!stat) return null;
    if (index < parts.length - 1) {
      if (!stat.isDirectory()) return undefined;
    } else if (!stat.isFile() || stat.nlink !== 1) return undefined;
  }
  const bytes = fs.readFileSync(current);
  const content = bytes.toString("utf8");
  return Buffer.from(content).equals(bytes) ? content : undefined;
}

const contextModule = ".opencode/lib/heap-context.js";

export function planPlatformNamespace(
  cwd: string,
  hashes: TemplateHashes,
  aliases: Map<string, string>,
  templates: Map<string, string>,
  skip: string[],
): Map<string, string> {
  const cleanup = new Map<string, string>();
  const ambiguousSkills = hasRetiredSharedSkillsPlatform(hashes);
  const keptSkills = new Set<string>();
  const skillRoot = (file: string): string =>
    file.split("/").slice(0, 3).join("/");
  const warn = (file: string): void =>
    console.warn(
      `Kept ${file}: modified, unsafe or unverified platform file. Review manually.`,
    );

  // Mixed configuration may contain platform choices and unrelated hooks.
  // Repeated forced updates must not reset them after the paths have moved.
  for (const file of [
    ".claude/settings.json",
    ".codex/config.toml",
    ".codex/hooks.json",
    ".github/copilot/hooks.json",
    ".opencode/package.json",
  ]) {
    if (!templates.has(file)) continue;
    const content = inspect(cwd, file);
    if (
      content === undefined ||
      (content !== null &&
        content !== templates.get(file) &&
        computeHash(content) !== hashes[file])
    ) {
      warn(file);
      templates.delete(file);
    }
  }

  for (const [source, target] of aliases) {
    const skill = skillRoot(source);
    if (!templates.has(target)) {
      if (hashes[source]) keptSkills.add(skill);
      continue;
    }
    const old = inspect(cwd, source);
    const existing = inspect(cwd, target);
    if (
      skip.some(
        (s) => source === s || source.startsWith(s.endsWith("/") ? s : s + "/"),
      ) ||
      (old === null && hashes[source] && !hashes[target])
    ) {
      // Keep the user's deletion or skip decision across subsequent runs.
      templates.delete(target);
      keptSkills.add(skill);
      continue;
    }
    if (
      existing === undefined ||
      (existing !== null &&
        (!hashes[target] ||
          ((old !== null || hashes[source]) &&
            computeHash(existing) !== hashes[target])))
    ) {
      warn(target);
      templates.delete(target);
      keptSkills.add(skill);
      continue;
    }
    if (old === null) continue;
    const pristine = old && codexAgentPristineContent(source, old);
    const fresh = templates.get(target);
    if (
      existing === null &&
      fresh &&
      old &&
      pristine &&
      hashes[source] === computeHash(pristine)
    ) {
      // Carry only recognized preferences into a new profile. An edited
      // source is still retained and never authorized for deletion.
      templates.set(
        target,
        applyCodexAgentModelKeys(fresh, extractCodexAgentModelKeys(old)),
      );
    }
    if (
      old === undefined ||
      hashes[source] !== computeHash(old) ||
      (ambiguousSkills && isSharedSkillsPath(source)) ||
      (existing === null && hashes[target])
    ) {
      warn(source);
      keptSkills.add(skill);
      // A second auto-discovered extension or hook would fire twice.
      if (
        source.startsWith(".omp/extensions/") ||
        source === ".github/hooks/trellis.json"
      )
        templates.delete(target);
      continue;
    }
    cleanup.set(source, target);
  }

  // Keep the references of a retained skill alongside its entry point.
  for (const source of cleanup.keys()) {
    if (source.includes("/skills/") && keptSkills.has(skillRoot(source)))
      cleanup.delete(source);
  }

  // OpenCode imports the context module from plugins and lib/session-utils.
  // Keep the old dependency if even one consumer cannot be switched.
  const legacyContext = previousPath(contextModule);
  if (hashes[legacyContext] || templates.has(contextModule)) {
    const consumers = new Set(templates.keys());
    if (
      fs
        .lstatSync(path.join(cwd, ".opencode"), { throwIfNoEntry: false })
        ?.isDirectory()
    ) {
      for (const dir of [".opencode/lib", ".opencode/plugins"]) {
        const root = path.join(cwd, dir);
        if (!fs.lstatSync(root, { throwIfNoEntry: false })?.isDirectory())
          continue;
        for (const name of fs.readdirSync(root))
          consumers.add(dir + "/" + name);
      }
    }
    const available =
      templates.has(contextModule) &&
      !(hashes[contextModule] && inspect(cwd, contextModule) === null);
    for (const file of consumers) {
      if (
        !/^\.opencode\/(lib|plugins)\/.*\.[cm]?js$/.test(file) ||
        file === legacyContext ||
        file === contextModule
      )
        continue;
      const content = inspect(cwd, file);
      const desired = templates.get(file);
      if (
        content === undefined ||
        (content?.includes("trellis-context.js") &&
          (!desired || hashes[file] !== computeHash(content))) ||
        (!available && desired?.includes("heap-context.js"))
      ) {
        warn(file);
        templates.delete(file);
        cleanup.delete(legacyContext);
      }
    }
  }
  return cleanup;
}

export function finishPlatformNamespace(
  cwd: string,
  backup: string,
  cleanup: Map<string, string>,
  templates: Map<string, string>,
): void {
  const hashes = loadHashes(cwd);
  const removed = new Set<string>();
  for (const [source, target] of cleanup) {
    const old = inspect(cwd, source);
    const replacement = inspect(cwd, target);
    if (
      typeof old !== "string" ||
      computeHash(old) !== hashes[source] ||
      inspect(backup, source) !== old ||
      typeof replacement !== "string" ||
      replacement !== templates.get(target) ||
      computeHash(replacement) !== hashes[target]
    ) {
      console.warn(
        `Kept ${source}: could not verify backup or replacement ${target}.`,
      );
      continue;
    }
    fs.unlinkSync(path.join(cwd, source));
    cleanupEmptyDirs(cwd, path.dirname(source));
    removed.add(source);
  }
  if (removed.size) {
    saveHashes(
      cwd,
      Object.fromEntries(
        Object.entries(hashes).filter(([key]) => !removed.has(key)),
      ),
    );
  }
}
