import { z } from "zod";
import { collectPlatformTemplates } from "../configurators/index.js";
import { replacePythonCommandLiterals } from "../configurators/shared.js";
import { AI_TOOLS, type AITool } from "../types/ai-tools.js";
import { agentsMdContent } from "../templates/markdown/index.js";
import {
  COPILOT_INSTRUCTIONS_PATH,
  COPILOT_INSTRUCTIONS_BLOCK_START,
  COPILOT_INSTRUCTIONS_BLOCK_END,
  getCopilotInstructions,
} from "../templates/copilot/index.js";
import {
  runtimeTemplates,
  preserveRuntimeAttributes,
  getAllAgents,
  workflowMdTemplate,
  configYamlTemplate,
} from "../templates/trellis/index.js";
import {
  HEAP_BLOCK_START,
  HEAP_BLOCK_END,
  TRELLIS_BLOCK_START,
  TRELLIS_BLOCK_END,
  findHeapBlock,
} from "./managed-paths.js";
import { computeHash, isValidPackageSpecRoot } from "./template-hash.js";

export const receipt = ".trellis/.template-hashes.json";

// Managed script paths shipped by Trellis 0.6.17 (from a package-initialized
// project's .trellis/.template-hashes.json). Used to classify managed runtime
// files added after 0.6.17 so migration can add them without a preimage.
const TRELLIS_0617_MANAGED_SCRIPTS = new Set([
  ".trellis/scripts/__init__.py",
  ".trellis/scripts/add_session.py",
  ".trellis/scripts/common/__init__.py",
  ".trellis/scripts/common/active_task.py",
  ".trellis/scripts/common/cli_adapter.py",
  ".trellis/scripts/common/config.py",
  ".trellis/scripts/common/developer.py",
  ".trellis/scripts/common/git.py",
  ".trellis/scripts/common/git_context.py",
  ".trellis/scripts/common/io.py",
  ".trellis/scripts/common/log.py",
  ".trellis/scripts/common/packages_context.py",
  ".trellis/scripts/common/paths.py",
  ".trellis/scripts/common/safe_commit.py",
  ".trellis/scripts/common/session_context.py",
  ".trellis/scripts/common/task_context.py",
  ".trellis/scripts/common/task_queue.py",
  ".trellis/scripts/common/task_store.py",
  ".trellis/scripts/common/task_utils.py",
  ".trellis/scripts/common/tasks.py",
  ".trellis/scripts/common/trellis_config.py",
  ".trellis/scripts/common/types.py",
  ".trellis/scripts/common/workflow_phase.py",
  ".trellis/scripts/get_context.py",
  ".trellis/scripts/get_developer.py",
  ".trellis/scripts/hooks/linear_sync.py",
  ".trellis/scripts/init_developer.py",
  ".trellis/scripts/task.py",
]);

function managedRuntimePath(name: string): boolean {
  return (
    name === ".trellis/.gitattributes" ||
    name.startsWith(".trellis/scripts/") ||
    name.startsWith(".trellis/bin/")
  );
}

export function runtimeAddition(name: string): boolean {
  return managedRuntimePath(name) && !TRELLIS_0617_MANAGED_SCRIPTS.has(name);
}
const blocks = new Map([
  ["AGENTS.md", [HEAP_BLOCK_START, HEAP_BLOCK_END]],
  [
    COPILOT_INSTRUCTIONS_PATH,
    [COPILOT_INSTRUCTIONS_BLOCK_START, COPILOT_INSTRUCTIONS_BLOCK_END],
  ],
]);

// Exact original Trellis 0.6.17 AGENTS block digests, without and with one LF.
// Pre-rename Heap legacy blocks are recognized by managed-paths' findHeapBlock.
const legacyTrellisAgentsHashes = new Set([
  "c1f511b1cfc1902f2147da159f09cc51f380b0c9e341cdb3ac5dea5233f3e307",
  "6cacfe99748b435d0660c2463c697bc323d53798aecf3492283ca8eac1b29682",
  "9dec40778abf8343aa40e3e7197cf8d0e310b500e02647b3e2412edbbfccab1b",
  "2f561e9815f6ab9a8a0190f272f08971aad291c9fd125d9453dc31f2fae44a41",
]);

function exactLegacyBlock(name: string, span: string, text: string): boolean {
  const kind = name === COPILOT_INSTRUCTIONS_PATH ? "copilot" : "agents";
  const existing = findHeapBlock(text, kind);
  if (typeof existing === "object" && existing.legacy) return true;
  if (name !== "AGENTS.md") return false;
  const normalized = span.replaceAll("\r\n", "\n");
  return (
    legacyTrellisAgentsHashes.has(computeHash(normalized)) ||
    legacyTrellisAgentsHashes.has(computeHash(normalized + "\n"))
  );
}

export function safeName(name: string): boolean {
  return (
    !/[\\:\0]/.test(name) &&
    name
      .split("/")
      .every(
        (part) =>
          part &&
          part !== "." &&
          part !== ".." &&
          part.toLowerCase() !== ".git",
      )
  );
}

export function moved(name: string): string {
  return name.replace(/^\.trellis(?=\/|$)/, ".heap");
}

// Keep the old spelling as the key throughout planning and recovery.
export function localTemplates(): Map<string, string> {
  return templateCatalog().files;
}

function templateCatalog(): {
  files: Map<string, string>;
  owners: Map<string, AITool[]>;
} {
  const owners = new Map<string, AITool[]>();
  const files = new Map([
    ["AGENTS.md", agentsMdContent],
    [COPILOT_INSTRUCTIONS_PATH, getCopilotInstructions()],
    [".trellis/workflow.md", workflowMdTemplate],
    [".trellis/config.yaml", configYamlTemplate],
  ]);
  for (const [key, value] of runtimeTemplates(replacePythonCommandLiterals))
    files.set(".trellis/" + key, value);
  for (const [key, value] of getAllAgents())
    files.set(".trellis/agents/" + key, value);
  const core = new Set(files.keys());
  core.delete(COPILOT_INSTRUCTIONS_PATH);
  for (const id of Object.keys(AI_TOOLS) as AITool[]) {
    for (const [key, value] of collectPlatformTemplates(id) ?? []) {
      if (core.has(key)) continue;
      files.set(key, value);
      owners.set(key, [...(owners.get(key) ?? []), id]);
    }
  }
  return { files, owners };
}

const session = /^\.trellis\/\.runtime\/sessions\/[^/]+\.json$/;
const context =
  /^\.trellis\/tasks\/[^/]+\/(?:implement\.jsonl|check\.jsonl|task\.json)$/;
export function operational(name: string): boolean {
  return (
    name === ".trellis/.current-task" ||
    session.test(name) ||
    (context.test(name) && !name.startsWith(".trellis/tasks/archive/"))
  );
}

function translate(root: string, name: string, text: string): string {
  function ref(value: unknown): unknown {
    if (typeof value !== "string") return value;
    const prefix = root + "/";
    const relative = value.startsWith(prefix)
      ? value.slice(prefix.length)
      : value;
    const normalized = relative.replaceAll("\\", "/").replace(/^\.\//, "");
    if (!normalized.startsWith(".trellis/")) return value;
    if (!safeName(normalized.replace(/\/$/, "")))
      throw new Error("Unsafe task reference in " + name);
    return (relative === value ? "" : prefix) + moved(normalized);
  }
  if (name.endsWith(".current-task"))
    return text.replace(/\S[^\r\n]*?(?=\s*$)/, (v) => String(ref(v)));
  return (name.endsWith(".jsonl") ? text.split(/(\r?\n)/) : [text])
    .map((line) => {
      if (!line.trim()) return line;
      try {
        // Validate structure, but never serialize parsed numbers back to disk.
        // Match whole JSON strings so punctuation in prose cannot change depth.
        z.record(z.string(), z.unknown()).parse(JSON.parse(line));
        const fields = session.test(name)
          ? ["current_task"]
          : name.endsWith(".jsonl")
            ? ["file", "path"]
            : ["parent"];
        let depth = 0,
          key = "",
          paths = false;
        return line.replace(
          /"(?:\\.|[^"\\])*"\s*:|"(?:\\.|[^"\\])*"|[[\]{}]/g,
          (token: string) => {
            if (token === "{" || token === "[") {
              if (depth === 1)
                paths =
                  token === "[" &&
                  name.endsWith("/task.json") &&
                  ["children", "relatedFiles"].includes(key);
              depth++;
            } else if (token === "}" || token === "]") depth--;
            else if (depth === 1 && token.endsWith(":"))
              key = String(JSON.parse(token.slice(0, -1)));
            else if (
              (depth === 1 && fields.includes(key)) ||
              (depth === 2 && paths)
            ) {
              const value: unknown = JSON.parse(token);
              const next = ref(value);
              if (value !== next) return JSON.stringify(next);
            }
            return token;
          },
        );
      } catch {
        throw new Error("Invalid task record in " + name);
      }
    })
    .join("");
}

function block(
  text: string,
  start: string,
  end: string,
  name: string,
): [number, number] {
  const a = text.indexOf(start),
    b = text.indexOf(end);
  if (
    a < 0 ||
    b < a ||
    text.lastIndexOf(start) !== a ||
    text.lastIndexOf(end) !== b
  )
    throw new Error("Ambiguous managed block in " + name);
  return [a, b + end.length];
}

export function planMigration(
  root: string,
  names: string[],
  read: (name: string) => string | undefined,
): Map<string, string> {
  if (read(".trellis/.version")?.trim() !== "0.6.17")
    throw new Error("Expected Trellis 0.6.17");
  const metadata = z
    .strictObject({
      __version: z.literal(2),
      hashes: z.record(
        z.string().refine(safeName),
        z.string().regex(/^[a-f0-9]{64}$/),
      ),
      packageSpecRoots: z
        .array(
          z
            .string()
            .refine(
              (p) =>
                safeName(p) &&
                p.startsWith(".trellis/spec/") &&
                isValidPackageSpecRoot(moved(p)),
            ),
        )
        .optional(),
    })
    .parse(JSON.parse(read(receipt) ?? "null"));
  const hashes = metadata.hashes;
  if (Object.keys(hashes).some((k) => k === ".heap" || k.startsWith(".heap/")))
    throw new Error("Mixed roots in " + receipt);
  const changes = new Map<string, string>();
  const { files: templates, owners } = templateCatalog();
  // Renamed host assets stay at their original paths and retain their
  // baselines for the separate, conflict-aware platform upgrade.
  // The reader also snapshots external files. Read each receipted path once.
  const platformFiles = new Map<string, string | undefined>();
  const present = new Set<AITool>();
  for (const [name, ids] of owners) {
    if (!hashes[name]) continue;
    const content = read(name);
    platformFiles.set(name, content);
    // Shared skills alone cannot establish which host is installed.
    if (content !== undefined && ids.length === 1) present.add(ids[0]);
  }
  for (const [name, template] of templates) {
    const script =
      name.startsWith(".trellis/scripts/") || name.startsWith(".trellis/bin/");
    if (name === ".trellis/.gitattributes") {
      const existing = read(name);
      if (existing !== undefined) {
        preserveRuntimeAttributes(existing);
        continue;
      }
    } else if (!hashes[name] && !script) continue;
    // Both supported releases ship the same default config. Init may also
    // receipt generated package settings, which must survive even if clean.
    if (
      name === ".trellis/config.yaml" &&
      hashes[name] !==
        "a966e6d374e9e6ff283cf761ccd99631323ee1754856cef51ad154ca0afb9dfa"
    )
      continue;
    const ids = owners.get(name);
    const old = ids ? platformFiles.get(name) : read(name);
    if (ids && old === undefined) {
      // Keep the original hash so update continues to respect deletion.
      const status = ids.some((id) => present.has(id))
        ? "partially missing"
        : "no confirmed installation";
      console.warn(
        `Platform ${ids.join("/")} (${status}): preserved missing ${name}; check Git tracking with git ls-files -- ${name}`,
      );
      continue;
    }
    if (name === ".claude/settings.json" && old?.includes('"statusLine"')) {
      console.warn("Preserved status line, review " + name);
      continue;
    }
    let next = script ? template : replacePythonCommandLiterals(template);
    const markers = blocks.get(name);
    if (old === undefined) {
      if (!runtimeAddition(name) || hashes[name])
        throw new Error("Missing managed file " + name);
    } else if (!hashes[name]) {
      throw new Error("Untracked script " + name);
    } else if (markers) {
      // Explicit migration accepts original Trellis input, including Copilot
      // guidance. Never select one namespace from a mixed document.
      const legacy =
        name === "AGENTS.md"
          ? [TRELLIS_BLOCK_START, TRELLIS_BLOCK_END]
          : [
              "<!-- TRELLIS:COPILOT-GUIDANCE:START -->",
              "<!-- TRELLIS:COPILOT-GUIDANCE:END -->",
            ];
      const hasLegacy = legacy.some((marker) => old.includes(marker));
      if (hasLegacy && markers.some((marker) => old.includes(marker)))
        throw new Error("Ambiguous managed block in " + name);
      const input = hasLegacy ? legacy : markers;
      const [a, b] = block(old, input[0], input[1], name);
      const [x, y] = block(next, markers[0], markers[1], name);
      const knownLegacy =
        hasLegacy && exactLegacyBlock(name, old.slice(a, b), old);
      if (name === "AGENTS.md") {
        const installed = old.slice(a, b);
        const trusted = hasLegacy
          ? knownLegacy
          : installed === next.slice(x, y) ||
            computeHash(installed) ===
              "f4cd0cd9318d1a66ec614e820d916f056c25ff183e179e1da7200cabf9aed100";
        if (!trusted)
          throw new Error("Modified or unverified managed block in " + name);
        // A known legacy block remains independently verifiable after users
        // edit text outside it and make a whole-document receipt stale.
        if (
          !knownLegacy &&
          ![old, installed, installed + "\n"].some(
            (value) => computeHash(value) === hashes[name],
          )
        )
          throw new Error("Unverified template receipt for " + name);
      }
      if (
        computeHash(old) !== hashes[name] &&
        ![old.slice(a, b), old.slice(a, b) + "\n"].some(
          (v) => computeHash(v) === hashes[name],
        ) &&
        !knownLegacy
      ) {
        console.warn("Preserved customized block, review " + name);
        continue;
      }
      // Include the template's own final newline, leaving every byte after the
      // old closing marker in the user's suffix untouched for conversion.
      const ending =
        name === "AGENTS.md" ? (/^\r?\n/.exec(next.slice(y))?.[0] ?? "") : "";
      next = old.slice(0, a) + next.slice(x, y) + ending + old.slice(b);
    } else if (computeHash(old) !== hashes[name]) {
      if (!ids && (script || /\.(py|js|ts|sh)$/.test(name)))
        throw new Error("Customized runtime file " + name);
      console.warn("Preserved customizations, review paths in " + name);
      continue;
    }
    if (old !== next) changes.set(name, next);
    // AGENTS is a mixed document. Update and conversion need the installed
    // managed-template baseline, not a hash that claims the user's suffix.
    hashes[name] = computeHash(
      name === "AGENTS.md" ? replacePythonCommandLiterals(template) : next,
    );
  }
  for (const name of names) {
    if (operational(name)) {
      const old = read(name) ?? "";
      const next = translate(root, name, old);
      if (old !== next) changes.set(name, next);
    } else if (
      name.startsWith(".trellis/scripts/") &&
      !templates.has(name) &&
      /\.(py|sh|js)$/.test(name)
    ) {
      console.warn("Preserved unknown runtime file, review " + name);
    }
  }
  for (const name of [".trellis/config.yaml", ".trellis/hooks.local.json"]) {
    if (
      read(name)
        ?.split("\n")
        .some(
          (line) =>
            !line.trimStart().startsWith("#") && line.includes(".trellis/"),
        )
    )
      console.warn("Preserved configuration, review legacy paths in " + name);
  }
  changes.set(
    receipt,
    JSON.stringify(
      {
        ...metadata,
        hashes: Object.fromEntries(
          Object.entries(hashes).map(([k, v]) => [moved(k), v]),
        ),
        packageSpecRoots: metadata.packageSpecRoots?.map(moved),
      },
      null,
      2,
    ),
  );
  return changes;
}
