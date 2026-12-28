import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { constants } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Command } from "commander";
import { isHelpFlag, scopeLabel } from "./help.js";
import { conversionTemplates } from "../commands/convert.js";
import { DIR_NAMES } from "../constants/paths.js";

const groups = new Map([
  ["probe", "Inspect project identity as JSON without writing"],
  ["project", "Register, list, attach or detach private projects"],
  ["history", "Inspect or restore private knowledge history"],
  [
    "convert",
    "Convert Shared and External Private projects or recover a conversion",
  ],
  ["private-convert", "Convert a legacy private project"],
  ["integration", "Manage user-level host integrations"],
  ["context", "Read session context and manage project notes"],
  ["developer", "Initialize a developer identity"],
  ["session", "Record a session"],
  ["journal", "Record a session"],
  ["task", "Manage project tasks"],
  ["todo", "Review project ideas"],
  ["handoff", "Prepare a task handoff"],
  ["continue", "Resume work from a handoff"],
  ["fork", "Manage upstream changes in a fork"],
  ["unattended", "Manage unattended task execution"],
  ["blueprint", "Manage project blueprints"],
]);

export function isRuntimeCommand(name: string): boolean {
  return groups.has(name);
}

const entry = fileURLToPath(
  new URL("../templates/trellis/scripts/heap.py", import.meta.url),
);

// Never search the working directory implicitly (including on Windows).
function findPython(): string | undefined {
  const exe = process.platform === "win32" ? "python3.exe" : "python3";
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!path.isAbsolute(dir) || path.resolve(dir) === process.cwd()) continue;
    const candidate = path.join(dir, exe);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // Continue searching the user's executable path.
    }
  }
  return undefined;
}

export interface PrivateInitPlan {
  version: 1;
  user?: string;
  spec?: Record<string, string>;
  workflow?: string;
  mainline?: string;
  bootstrap?: { task: object; prd: string };
  append?: boolean;
}

function setupRuntime(cwd: string, args: string[], input?: string): string {
  const python = findPython();
  if (!python) throw new Error("Heap requires Python 3.9+ (python3 on PATH).");
  const result = spawnSync(python, ["-IS", entry, "--distribution", ...args], {
    cwd,
    encoding: "utf8",
    input,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `Heap ${args[0]} failed`);
  }
  return result.stdout.trim();
}

interface PrivateBinding {
  status: "private";
  project_id: string;
  copy_id: string;
  business_root: string;
}

export function probeUninstall(
  cwd: string,
):
  | PrivateBinding
  | { status: "shared" | "legacy-private" | "unmanaged" | "unavailable" } {
  const result: unknown = JSON.parse(setupRuntime(cwd, ["probe", "--json"]));
  if (result && typeof result === "object" && "status" in result) {
    const { status } = result;
    if (status === "unmanaged" || status === "unavailable") return { status };
    if (
      status === "shared" ||
      status === "legacy-private" ||
      status === "private"
    ) {
      if (
        !("business_root" in result) ||
        result.business_root !== fs.realpathSync.native(cwd)
      ) {
        throw new Error("Run heap uninstall at the project root.");
      }
      if (status !== "private") return { status };
      if (
        "project_id" in result &&
        typeof result.project_id === "string" &&
        "copy_id" in result &&
        typeof result.copy_id === "string"
      ) {
        return {
          status,
          business_root: result.business_root,
          project_id: result.project_id,
          copy_id: result.copy_id,
        };
      }
    }
  }
  throw new Error(
    "Cannot uninstall with conflicting or ambiguous project identity. Check heap probe.",
  );
}

export function detachForUninstall(cwd: string, binding: PrivateBinding): void {
  setupRuntime(cwd, [
    "uninstall-detach",
    binding.business_root,
    binding.project_id,
    binding.copy_id,
  ]);
}

// Registration can precede initialization. An attached copy may already
// share populated knowledge, even when its own developer state is absent.
function needsPrivateKnowledge(root: string): boolean {
  let current = path.parse(root).root;
  for (const part of root.slice(current.length).split(path.sep)) {
    current = path.join(current, part);
    const entry = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!entry) return true;
    if (!entry.isDirectory()) {
      throw new Error("Unsafe private knowledge path. Check heap probe.");
    }
  }
  return fs.readdirSync(root).length === 0;
}

export function probePrivateInit(cwd: string): {
  first: boolean;
  root: string;
} {
  const probe: unknown = JSON.parse(setupRuntime(cwd, ["probe", "--json"]));
  if (
    probe &&
    typeof probe === "object" &&
    "status" in probe &&
    (probe.status === "private" || probe.status === "unmanaged")
  ) {
    const root = "business_root" in probe ? probe.business_root : cwd;
    if (typeof root === "string" && path.isAbsolute(root)) {
      if (probe.status === "unmanaged") return { first: true, root };
      if (
        "knowledge_root" in probe &&
        typeof probe.knowledge_root === "string" &&
        path.isAbsolute(probe.knowledge_root) &&
        path.normalize(probe.knowledge_root) === probe.knowledge_root
      ) {
        return { first: needsPrivateKnowledge(probe.knowledge_root), root };
      }
    }
  }
  throw new Error("Cannot initialize External Private here. Check heap probe.");
}

export interface PackLocation {
  status: "shared" | "private";
  businessRoot: string;
  knowledgeRoot: string;
}

export function probePackLocation(cwd: string): PackLocation {
  const probe: unknown = JSON.parse(setupRuntime(cwd, ["probe", "--json"]));
  if (!probe || typeof probe !== "object" || !("status" in probe)) {
    throw new Error(
      "Cannot locate project for pack operation. Check heap probe.",
    );
  }
  const status = (probe as { status?: unknown }).status;
  if (status === "private") {
    const businessRoot = (probe as { business_root?: unknown }).business_root;
    const knowledgeRoot = (probe as { knowledge_root?: unknown })
      .knowledge_root;
    if (
      typeof businessRoot === "string" &&
      path.isAbsolute(businessRoot) &&
      typeof knowledgeRoot === "string" &&
      path.isAbsolute(knowledgeRoot) &&
      path.normalize(knowledgeRoot) === knowledgeRoot
    ) {
      return { status: "private", businessRoot, knowledgeRoot };
    }
    throw new Error("Cannot locate private knowledge root. Check heap probe.");
  }
  if (status === "shared") {
    const businessRoot = (probe as { business_root?: unknown }).business_root;
    if (typeof businessRoot === "string" && path.isAbsolute(businessRoot)) {
      return {
        status: "shared",
        businessRoot,
        knowledgeRoot: path.join(businessRoot, DIR_NAMES.WORKFLOW),
      };
    }
  }
  if (status === "unmanaged") {
    throw new Error(
      "No Heap project found. Run heap init first, or run from a Heap project.",
    );
  }
  if (status === "legacy-private") {
    throw new Error(
      "Legacy private project is not supported for pack operations. Migrate first.",
    );
  }
  if (status === "conflict" || status === "unavailable") {
    throw new Error(
      "Cannot locate project for pack operation. Check heap probe.",
    );
  }
  throw new Error(
    "Cannot locate project for pack operation. Check heap probe.",
  );
}

export function resolvePackTarget(cwd: string): {
  knowledgeRoot: string;
  businessRoot: string;
  status: "shared" | "private" | "unmanaged";
} {
  const probe: unknown = JSON.parse(setupRuntime(cwd, ["probe", "--json"]));
  if (probe && typeof probe === "object" && "status" in probe) {
    const status = (probe as { status?: unknown }).status;
    if (status === "private") {
      const businessRoot = (probe as { business_root?: unknown }).business_root;
      const knowledgeRoot = (probe as { knowledge_root?: unknown })
        .knowledge_root;
      if (
        typeof businessRoot === "string" &&
        path.isAbsolute(businessRoot) &&
        typeof knowledgeRoot === "string" &&
        path.isAbsolute(knowledgeRoot) &&
        path.normalize(knowledgeRoot) === knowledgeRoot
      ) {
        return { status: "private", businessRoot, knowledgeRoot };
      }
    }
    if (status === "shared") {
      const businessRoot = (probe as { business_root?: unknown }).business_root;
      if (typeof businessRoot === "string" && path.isAbsolute(businessRoot)) {
        return {
          status: "shared",
          businessRoot,
          knowledgeRoot: path.join(businessRoot, DIR_NAMES.WORKFLOW),
        };
      }
    }
    if (status === "unmanaged") {
      const root = fs.realpathSync.native(cwd);
      return {
        status: "unmanaged",
        businessRoot: root,
        knowledgeRoot: path.join(root, DIR_NAMES.WORKFLOW),
      };
    }
  }
  throw new Error(
    "Cannot locate project for pack operation. Check heap probe.",
  );
}

export function addInitialContext(
  cwd: string,
  kind: string,
  text: string,
): void {
  // Keep flag-like input (including --minimal) out of runtime dispatch.
  const args = text.startsWith("-") ? [`--text=${text}`] : ["--text", text];
  setupRuntime(cwd, ["context", "add", kind, ...args]);
}

export function installUserIntegration(cwd: string, host: string): string {
  return setupRuntime(cwd, ["integration", "install", host]);
}

export function initializeRuntime(
  cwd: string,
  external: boolean,
  user?: string,
  plan?: PrivateInitPlan,
): string {
  const args = [external ? "init-private" : "init-check"];
  let input: string | undefined;
  if (plan) {
    input = JSON.stringify({ ...plan, user: user ?? plan.user });
    if (Buffer.byteLength(input) > 16 * 1024 * 1024) {
      throw new Error("Private initialization plan exceeds 16 MiB.");
    }
    args.push("--plan");
  } else if (user !== undefined) {
    args.push(user);
  }
  return setupRuntime(cwd, args, input);
}

export function runRuntime(group: string, args: string[]): number {
  if (!fs.statSync(entry, { throwIfNoEntry: false })?.isFile()) {
    console.error(`Missing installed runtime ${entry}. Reinstall Heap.`);
    return 1;
  }
  const python = findPython();
  if (!python) {
    console.error("Heap requires Python 3.9+ (python3 on PATH).");
    return 1;
  }
  const result = spawnSync(
    python,
    ["-IS", entry, "--distribution", group, ...args],
    {
      input: group === "convert" ? conversionTemplates() : undefined,
      stdio: group === "convert" ? ["pipe", "inherit", "inherit"] : "inherit",
      shell: false,
    },
  );
  if (result.error) {
    console.error(`Cannot start Python 3.9+: ${result.error.message}`);
    return 1;
  }
  if (result.signal) return 128 + constants.signals[result.signal];
  return result.status ?? 1;
}

export function registerRuntimeCommands(
  program: Command,
  argv: string[],
): void {
  for (const [name, description] of groups) {
    program
      .command(name)
      .description(description)
      .helpOption(false)
      .allowUnknownOption()
      .passThroughOptions()
      .argument("[args...]")
      .action(() => {
        // Commander consumes a leading "--". Forward the original tokens.
        const args = argv.slice(argv.indexOf(name) + 1);
        process.exitCode = runRuntime(name, args);
        if (
          process.exitCode === 0 &&
          args.length === 1 &&
          isHelpFlag(args[0])
        ) {
          console.log(scopeLabel(name));
        }
      });
  }
}
