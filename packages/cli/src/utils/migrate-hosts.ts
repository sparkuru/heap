import { posix } from "node:path";
import {
  applyCodexAgentModelKeys,
  codexAgentPristineContent,
  extractCodexAgentModelKeys,
} from "../configurators/codex.js";
import {
  PLATFORM_IDS,
  collectPlatformTemplates,
} from "../configurators/index.js";
import { replacePythonCommandLiterals } from "../configurators/shared.js";
import { COPILOT_INSTRUCTIONS_PATH } from "../templates/copilot/index.js";
import { AI_TOOLS, type AITool } from "../types/ai-tools.js";
import { moved, receipt, safeName } from "./migrate-plan.js";
import { platformNamespace } from "./platform-namespace.js";
import { hasPlatformReceipt, previousPath } from "./platform-paths.js";
import {
  hasRetiredSharedSkillsPlatform,
  isSharedSkillsPath,
} from "./retired-platforms.js";
import { computeHash } from "./template-hash.js";

interface TemplateReceipt {
  __version: number;
  hashes: Record<string, string>;
  [key: string]: unknown;
}

function parseReceipt(text: string | undefined): TemplateReceipt | undefined {
  if (text === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
    return undefined;
  const record = parsed as Record<string, unknown>;
  if (
    record.__version !== 2 ||
    record.hashes === null ||
    typeof record.hashes !== "object" ||
    Array.isArray(record.hashes)
  )
    return undefined;
  const hashes: Record<string, string> = {};
  for (const [key, value] of Object.entries(
    record.hashes as Record<string, unknown>,
  )) {
    if (typeof value !== "string" || !safeName(key)) return undefined;
    hashes[key] = value;
  }
  return { ...record, __version: 2, hashes };
}

function recorded(
  hashes: Readonly<Record<string, string>>,
  name: string,
): string | undefined {
  return Object.prototype.hasOwnProperty.call(hashes, name)
    ? hashes[name]
    : undefined;
}

function receiptHash(pathName: string, content: string): string {
  const pristine = codexAgentPristineContent(pathName, content);
  return computeHash(pristine ?? content);
}

function migratedContent(
  pathName: string,
  oldContent: string,
  template: string,
  baseline: string,
): string | undefined {
  const rawMatches = computeHash(oldContent) === baseline;
  const codexAgent =
    pathName.startsWith(".codex/agents/") && pathName.endsWith(".toml");
  const pristine = codexAgentPristineContent(pathName, oldContent);
  if (
    pristine !== undefined &&
    (rawMatches || computeHash(pristine) === baseline)
  ) {
    return applyCodexAgentModelKeys(
      template,
      extractCodexAgentModelKeys(oldContent),
    );
  }
  if (rawMatches && !codexAgent) return template;
  return undefined;
}

function nextHostContent(
  pathName: string,
  oldContent: string,
  template: string,
  baseline: string,
): string | undefined {
  const next = migratedContent(pathName, oldContent, template, baseline);
  if (next === undefined || pathName !== ".claude/settings.json") return next;
  try {
    const oldSettings: unknown = JSON.parse(oldContent);
    const nextSettings: unknown = JSON.parse(next);
    if (
      oldSettings !== null &&
      typeof oldSettings === "object" &&
      !Array.isArray(oldSettings) &&
      nextSettings !== null &&
      typeof nextSettings === "object" &&
      !Array.isArray(nextSettings)
    ) {
      const oldRecord = oldSettings as Record<string, unknown>;
      const nextRecord = nextSettings as Record<string, unknown>;
      if (
        Object.prototype.hasOwnProperty.call(oldRecord, "statusLine") &&
        !Object.prototype.hasOwnProperty.call(nextRecord, "statusLine")
      ) {
        nextRecord.statusLine = oldRecord.statusLine;
        return `${JSON.stringify(nextRecord, null, 2)}\n`;
      }
    }
    return next;
  } catch {
    return undefined;
  }
}

function findRoot(parent: Map<AITool, AITool>, id: AITool): AITool {
  let current = id;
  for (;;) {
    const next = parent.get(current);
    if (next === undefined || next === current) return current;
    current = next;
  }
}

function pathsOverlap(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  for (const value of a) if (b.has(value)) return true;
  return false;
}

function requiredDependencies(
  targets: ReadonlyMap<string, string>,
): Set<string> {
  const dependencies = new Set<string>();
  const paths = [...targets.keys()];
  for (const [importer, content] of targets) {
    if (/\.(?:md|mdx|txt)$/i.test(importer)) continue;
    const directory = posix.dirname(importer);
    for (const candidate of paths) {
      if (candidate === importer) continue;
      if (content.includes(candidate)) {
        dependencies.add(candidate);
        continue;
      }
      const relative = posix.relative(directory, candidate);
      if (!relative) continue;
      if (relative.includes("/")) {
        if (content.includes(relative)) dependencies.add(candidate);
      } else if (content.includes("./" + relative)) {
        dependencies.add(candidate);
      }
    }
  }
  return dependencies;
}

/**
 * Plan conflict-aware host renames after planMigration. The transaction owns
 * writes and moves; this planner only updates the in-memory plan.
 */
export function planHosts(
  root: string,
  read: (name: string) => string | undefined,
  changes: Map<string, string>,
  moves: Map<string, string>,
): void {
  void root;
  const original = parseReceipt(read(receipt));
  const current = parseReceipt(changes.get(receipt) ?? read(receipt));
  if (!original || !current) return;
  const originalHashes = original.hashes;

  const installed = new Set<AITool>();
  platformNamespace({ ...originalHashes }, installed);
  for (const id of PLATFORM_IDS) {
    if (installed.has(id)) continue;
    const root = AI_TOOLS[id].configDir;
    for (const target of collectPlatformTemplates(id)?.keys() ?? []) {
      if (hasPlatformReceipt(originalHashes, root, target)) {
        installed.add(id);
        break;
      }
    }
  }
  if (installed.size === 0) return;

  const templatesByPlatform = new Map<AITool, Map<string, string>>();
  const pathsByPlatform = new Map<AITool, Set<string>>();
  for (const id of PLATFORM_IDS) {
    if (!installed.has(id)) continue;
    const templates = new Map(collectPlatformTemplates(id) ?? []);
    // Mixed guidance blocks are planned by planMigration itself.
    templates.delete(COPILOT_INSTRUCTIONS_PATH);
    const paths = new Set<string>();
    for (const target of templates.keys()) {
      paths.add(target);
      paths.add(previousPath(target));
    }
    templatesByPlatform.set(id, templates);
    pathsByPlatform.set(id, paths);
  }

  const parent = new Map<AITool, AITool>();
  for (const id of templatesByPlatform.keys()) parent.set(id, id);
  for (const [i, a] of [...parent.keys()].entries()) {
    const aPaths = pathsByPlatform.get(a);
    if (!aPaths) continue;
    for (const b of [...parent.keys()].slice(i + 1)) {
      const bPaths = pathsByPlatform.get(b);
      if (!bPaths || !pathsOverlap(aPaths, bPaths)) continue;
      const rootA = findRoot(parent, a);
      const rootB = findRoot(parent, b);
      if (rootA !== rootB) parent.set(rootB, rootA);
    }
  }
  const grouped = new Map<AITool, AITool[]>();
  for (const id of PLATFORM_IDS) {
    if (!templatesByPlatform.has(id)) continue;
    const key = findRoot(parent, id);
    const list = grouped.get(key) ?? [];
    list.push(id);
    grouped.set(key, list);
  }

  const originalMapped = new Map<string, string>();
  for (const [key, value] of Object.entries(originalHashes)) {
    originalMapped.set(moved(key), value);
  }

  for (const ids of grouped.values()) {
    const groupTargets = new Map<string, string>();
    const duplicateConflicts = new Set<string>();
    for (const id of ids) {
      const templates = templatesByPlatform.get(id);
      if (!templates) continue;
      for (const [target, content] of templates) {
        const existing = groupTargets.get(target);
        if (existing !== undefined && existing !== content)
          duplicateConflicts.add(target);
        else groupTargets.set(target, content);
      }
    }
    const groupPaths = new Set<string>();
    for (const target of groupTargets.keys()) {
      groupPaths.add(target);
      groupPaths.add(previousPath(target));
    }

    let blocked = false;
    for (const target of duplicateConflicts) {
      blocked = true;
      console.warn(
        `Preserved ${target}: platform template collectors disagree on this path.`,
      );
    }
    if (
      hasRetiredSharedSkillsPlatform(originalHashes) &&
      [...groupPaths].some((name) => isSharedSkillsPath(name))
    ) {
      blocked = true;
      console.warn(
        "Preserved shared platform files: ownership is ambiguous because a retired platform is in the receipt.",
      );
    }

    const localChanges = new Map<string, string>();
    const localMoves = new Map<string, string>();
    const hashUpdates = new Map<string, string | undefined>();
    const dependencies = requiredDependencies(groupTargets);
    const outcomes = new Map<string, "provided" | "missing" | "blocked">();

    const planExisting = (
      pathName: string,
      template: string,
      baseline: string,
    ): void => {
      const content = read(pathName);
      if (content === undefined) {
        outcomes.set(pathName, "missing");
        return;
      }
      const next = nextHostContent(pathName, content, template, baseline);
      if (next === undefined) {
        blocked = true;
        outcomes.set(pathName, "blocked");
        console.warn(
          `Preserved customized platform file ${pathName}; kept dependent host files at previous names.`,
        );
        return;
      }
      if (next !== content) localChanges.set(pathName, next);
      hashUpdates.set(pathName, receiptHash(pathName, next));
      outcomes.set(pathName, "provided");
    };

    for (const target of [...groupTargets.keys()].sort()) {
      const rawTemplate = groupTargets.get(target);
      if (rawTemplate === undefined) continue;
      const template = replacePythonCommandLiterals(rawTemplate);
      const source = previousPath(target);
      const sourceHash = recorded(originalHashes, source);
      const targetHash = recorded(originalHashes, target);

      if (source === target) {
        if (targetHash !== undefined)
          planExisting(target, template, targetHash);
        continue;
      }
      if (sourceHash !== undefined && targetHash !== undefined) {
        blocked = true;
        outcomes.set(target, "blocked");
        read(source);
        read(target);
        console.warn(
          `Preserved ${source}: both the previous and current host paths are recorded in the template receipt.`,
        );
        continue;
      }
      if (sourceHash !== undefined) {
        const sourceContent = read(source);
        const targetContent = read(target);
        if (targetContent !== undefined) {
          blocked = true;
          outcomes.set(target, "blocked");
          console.warn(
            `Preserved existing destination ${target}; kept dependent host files at previous names.`,
          );
          continue;
        }
        if (sourceContent === undefined) {
          outcomes.set(target, "missing");
          console.warn(
            `Preserved missing managed file ${source}; kept its receipt for update.`,
          );
          continue;
        }
        const next = nextHostContent(
          target,
          sourceContent,
          template,
          sourceHash,
        );
        if (next === undefined) {
          blocked = true;
          outcomes.set(target, "blocked");
          console.warn(
            `Preserved customized platform file ${source}; kept dependent host files at previous names.`,
          );
          continue;
        }
        localChanges.set(source, next);
        localMoves.set(source, target);
        hashUpdates.set(source, undefined);
        hashUpdates.set(target, receiptHash(target, next));
        outcomes.set(target, "provided");
        continue;
      }
      if (targetHash !== undefined) planExisting(target, template, targetHash);
    }

    for (const dependency of dependencies) {
      if (outcomes.has(dependency)) continue;
      const rawTemplate = groupTargets.get(dependency);
      if (rawTemplate === undefined) continue;
      const source = previousPath(dependency);
      if (
        recorded(originalHashes, dependency) !== undefined ||
        recorded(originalHashes, source) !== undefined
      )
        continue;
      const existing = read(dependency);
      if (existing !== undefined) {
        blocked = true;
        outcomes.set(dependency, "blocked");
        console.warn(
          `Preserved existing unmanaged dependency ${dependency}; kept dependent host files at previous names.`,
        );
        continue;
      }
      if (source !== dependency && read(source) !== undefined) {
        blocked = true;
        outcomes.set(dependency, "blocked");
        console.warn(
          `Preserved unmanaged previous path ${source}; kept dependent host files at previous names.`,
        );
        continue;
      }
      const template = replacePythonCommandLiterals(rawTemplate);
      localChanges.set(dependency, template);
      hashUpdates.set(dependency, receiptHash(dependency, template));
      outcomes.set(dependency, "provided");
    }

    for (const dependency of dependencies) {
      if (outcomes.get(dependency) === "provided") continue;
      blocked = true;
      if (outcomes.get(dependency) === "missing")
        console.warn(
          `Missing required platform dependency ${dependency}; kept dependent host files at previous names.`,
        );
    }

    if (blocked) {
      for (const pathName of groupPaths) {
        changes.delete(pathName);
        const originalHash = originalMapped.get(pathName);
        if (originalHash === undefined)
          Reflect.deleteProperty(current.hashes, pathName);
        else current.hashes[pathName] = originalHash;
      }
      continue;
    }

    for (const pathName of groupPaths) changes.delete(pathName);
    for (const [pathName, content] of localChanges)
      changes.set(pathName, content);
    for (const [source, target] of localMoves) moves.set(source, target);
    for (const [pathName, value] of hashUpdates) {
      if (value === undefined) Reflect.deleteProperty(current.hashes, pathName);
      else current.hashes[pathName] = value;
    }
  }

  changes.set(receipt, JSON.stringify(current, null, 2));
}
