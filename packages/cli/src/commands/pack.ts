import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chalk } from "chalk";
import type { Command } from "commander";
import inquirer from "inquirer";
import { probePackLocation, resolvePackTarget } from "../cli/runtime.js";
import {
  listExtensionSnapshots,
  readExtensionPack,
} from "../extensions/registry.js";
import {
  capabilityIds,
  describeCapability,
  installCapability,
  probeCapability,
  type ProbeResult,
} from "../packs/capabilities.js";
import { getCacheRoot } from "../packs/capability-common.js";
import {
  personalPackDir,
  personalPacks,
  readPersonalPack,
  registerPack,
  unregisterPack,
} from "../packs/registry.js";
import {
  installedPacks,
  officialPacks,
  readPack,
  savePack,
  type PackContent,
  type PackManifest,
} from "../packs/store.js";

const chalk = new Chalk(
  process.env.NO_COLOR === undefined ? undefined : { level: 0 },
);

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

type PackOrigin = "local" | "official" | "user" | "extension";

interface ResolvedPackSource {
  sourceDir: string;
  origin: PackOrigin;
  displaySource: string;
  personalId?: string;
  extensionReference?: string;
  extensionFingerprint?: string;
  pack?: PackContent;
}

type CatalogOrigin = "official" | "user" | "extension";

interface PackCatalogEntry {
  origin: CatalogOrigin;
  id: string;
  version: string;
  description: string;
  reference?: string;
  extensionFingerprint?: string;
}

interface PackSourceSelection {
  source: string;
  expectedExtensionFingerprint?: string;
}

interface CapabilityPlan {
  id: string;
  version: string;
  source: string;
  target: string;
  probe: ProbeResult;
}

interface PackPlan {
  pack: PackContent;
  sourceDir: string;
  sourceFingerprint: string;
  origin: PackOrigin;
  displaySource: string;
  personalId?: string;
  extensionReference?: string;
  extensionFingerprint?: string;
  knowledgeRoot: string;
  businessRoot: string;
  projectStatus: "shared" | "private" | "unmanaged";
  approvedScope: "shared" | "private";
  privateExternal: boolean;
  installed?: PackManifest;
  capabilities: CapabilityPlan[];
}

type ActionChoice = "install-recommended" | "configure-only" | "cancel";

function err(message: string): never {
  throw new Error(message);
}

function sanitizeTerminal(value: string): string {
  // Strip C0/C1 controls; terminal output should not contain raw control chars.
  // eslint-disable-next-line no-control-regex -- intentional terminal control-char stripping
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");
}

function shortReason(message: string, max = 160): string {
  const clean = sanitizeTerminal(message).replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function assertKnownCapabilities(manifest: PackManifest): void {
  const unknown = manifest.capabilities.filter(
    (id) => !(capabilityIds as readonly string[]).includes(id),
  );
  if (unknown.length > 0) {
    err(
      `Pack declares unknown capability id(s): ${unknown.map(sanitizeTerminal).join(", ")}. ` +
        `Known audited capabilities: ${(capabilityIds as readonly string[]).join(", ")}`,
    );
  }
}

function isSafeDirectory(target: string): boolean {
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  return !!stat && !stat.isSymbolicLink() && stat.isDirectory();
}

function isPathLikeSource(source: string): boolean {
  return (
    source === "." ||
    source === ".." ||
    source.startsWith(`.${path.sep}`) ||
    source.startsWith(`..${path.sep}`) ||
    source.startsWith("./") ||
    source.startsWith("../") ||
    path.isAbsolute(source) ||
    source.includes("/") ||
    source.includes(path.sep)
  );
}

function officialCatalogCandidates(): string[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const distCatalog = path.join(here, "../packs/catalog");
  const devCatalog = path.resolve(here, "../../../../marketplace/packs");
  if (isSafeDirectory(distCatalog)) return [distCatalog];
  // Dev-only fallback: allow source marketplace/packs only when this command
  // is running from the source tree (packages/cli/src/commands) and dist catalog is absent.
  const inSrcTree = path.basename(path.dirname(here)) === "src";
  if (inSrcTree && isSafeDirectory(devCatalog)) return [devCatalog];
  return [];
}

function resolveOfficialPackDir(id: string): string | undefined {
  if (!SAFE_ID.test(id) || id === "." || id === "..") return undefined;
  for (const candidate of officialCatalogCandidates()) {
    const packDir = path.join(candidate, id);
    const manifest = path.join(packDir, "pack.yaml");
    const manifestStat = fs.lstatSync(manifest, { throwIfNoEntry: false });
    if (
      manifestStat &&
      !manifestStat.isSymbolicLink() &&
      manifestStat.isFile()
    ) {
      return packDir;
    }
  }
  return undefined;
}

function parsePersonalPackId(reference: string): string {
  const trimmed = reference.trim();
  if (!trimmed) err("Personal pack reference is required.");
  if (!trimmed.startsWith("user:")) {
    err(
      `Expected a personal pack reference like user:<id> (got '${sanitizeTerminal(trimmed)}').`,
    );
  }
  const id = trimmed.slice("user:".length);
  if (!id) err("Personal pack reference requires an id: user:<id>.");
  return id;
}

function loadPersonalCatalog(): { packs: PackManifest[]; warnings: string[] } {
  try {
    return personalPacks();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      packs: [],
      warnings: [`Personal pack catalog could not be read: ${detail}`],
    };
  }
}

function loadExtensionPackCatalog(): {
  entries: PackCatalogEntry[];
  warnings: string[];
} {
  try {
    const listed = listExtensionSnapshots();
    const entries: PackCatalogEntry[] = [];
    for (const manifest of listed.extensions) {
      for (const entry of manifest.entries) {
        if (entry.kind !== "pack") continue;
        const reference = `ext:${manifest.id}/${entry.id}`;
        entries.push({
          origin: "extension",
          id: reference,
          version: manifest.version,
          description: manifest.description,
          reference,
          extensionFingerprint: manifest.fingerprint,
        });
      }
    }
    return { entries, warnings: listed.warnings };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      entries: [],
      warnings: [`Extension pack catalog could not be read: ${detail}`],
    };
  }
}

function loadPackCatalog(): {
  entries: PackCatalogEntry[];
  warnings: string[];
} {
  const entries: PackCatalogEntry[] = officialPacks().map((pack) => ({
    origin: "official" as const,
    id: pack.id,
    version: pack.version,
    description: pack.description,
  }));
  const personal = loadPersonalCatalog();
  for (const pack of personal.packs) {
    entries.push({
      origin: "user",
      id: pack.id,
      version: pack.version,
      description: pack.description,
    });
  }
  const extensions = loadExtensionPackCatalog();
  entries.push(...extensions.entries);
  return {
    entries,
    warnings: [...personal.warnings, ...extensions.warnings],
  };
}

export function resolvePackSource(
  source: string,
  cwd: string,
): ResolvedPackSource {
  const trimmed = source.trim();
  if (!trimmed) err("Pack source is required.");

  // Explicit personal references always use the verified snapshot reader; never
  // interpret them as local paths, even when the id contains path separators.
  if (trimmed.startsWith("user:")) {
    const id = parsePersonalPackId(trimmed);
    const pack = readPersonalPack(id);
    return {
      sourceDir: personalPackDir(id),
      origin: "user",
      displaySource: `user:${id}`,
      personalId: id,
      pack,
    };
  }

  if (trimmed.startsWith("ext:")) {
    let content: PackContent & { fingerprint: string };
    try {
      content = readExtensionPack(trimmed);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      err(
        `Extension pack reference '${sanitizeTerminal(trimmed)}' could not be resolved: ${detail}`,
      );
    }
    if (
      typeof content.fingerprint !== "string" ||
      content.fingerprint.length === 0
    ) {
      err(
        `Extension pack reference '${sanitizeTerminal(trimmed)}' is missing a snapshot fingerprint.`,
      );
    }
    return {
      sourceDir: trimmed,
      origin: "extension",
      displaySource: trimmed,
      extensionReference: trimmed,
      extensionFingerprint: content.fingerprint,
      pack: { manifest: content.manifest, documents: content.documents },
    };
  }

  if (isPathLikeSource(trimmed)) {
    const asPath = path.isAbsolute(trimmed)
      ? trimmed
      : path.resolve(cwd, trimmed);
    if (!isSafeDirectory(asPath)) {
      err(`Pack source directory not found: ${asPath}`);
    }
    return { sourceDir: asPath, origin: "local", displaySource: asPath };
  }

  // Bare IDs are official-only. Never load a same-named cwd directory implicitly.
  const officialDir = resolveOfficialPackDir(trimmed);
  if (officialDir) {
    return {
      sourceDir: officialDir,
      origin: "official",
      displaySource: `official:${trimmed}`,
    };
  }

  const known = officialPacks().map((pack) => pack.id);
  const hint =
    known.length > 0
      ? ` Known official packs: ${known.join(", ")}`
      : " No official packs are bundled.";
  err(
    `Unknown official pack id '${trimmed}'. Use ./<path> for a local directory or user:<id> for a registered personal pack.${hint}`,
  );
}

function readResolvedPack(resolved: ResolvedPackSource): PackContent {
  if (resolved.origin === "user") {
    if (!resolved.personalId) err("Personal pack id is missing.");
    return resolved.pack ?? readPersonalPack(resolved.personalId);
  }
  if (resolved.origin === "extension") {
    if (!resolved.pack) err("Extension pack content is missing.");
    return resolved.pack;
  }
  return readPack(resolved.sourceDir);
}

function knownCapability(id: string): boolean {
  return (capabilityIds as readonly string[]).includes(id);
}

async function planCapabilities(
  manifest: PackManifest,
): Promise<CapabilityPlan[]> {
  const plans: CapabilityPlan[] = [];
  for (const id of manifest.capabilities) {
    if (!knownCapability(id)) {
      plans.push({
        id,
        version: "unknown",
        source: "unknown",
        target: "unknown",
        probe: {
          ready: false,
          detail: `Unsupported capability '${id}' (no audited adapter).`,
        },
      });
      continue;
    }
    const desc = describeCapability(id);
    const probe = await probeCapability(id);
    plans.push({
      id,
      version: desc.version,
      source: desc.source,
      target: desc.target,
      probe,
    });
  }
  return plans;
}

function findInstalled(
  knowledgeRoot: string,
  id: string,
): PackManifest | undefined {
  return installedPacks(knowledgeRoot).find((pack) => pack.id === id);
}

function packFingerprint(pack: PackContent): string {
  const payload = JSON.stringify({
    manifest: pack.manifest,
    documents: Object.keys(pack.documents)
      .sort()
      .map((key) => [key, pack.documents[key]]),
  });
  return crypto.createHash("sha256").update(payload).digest("hex");
}

async function buildPlan(
  source: string,
  cwd: string,
  target?: {
    knowledgeRoot: string;
    businessRoot: string;
    status: "shared" | "private" | "unmanaged";
  },
  opts?: {
    privateInit?: boolean;
    expectedExtensionFingerprint?: string;
  },
): Promise<PackPlan> {
  const resolved = resolvePackSource(source, cwd);
  if (
    opts?.expectedExtensionFingerprint !== undefined &&
    (resolved.origin !== "extension" ||
      resolved.extensionFingerprint !== opts.expectedExtensionFingerprint)
  ) {
    err(
      `Pack extension source '${sanitizeTerminal(source)}' changed after it was listed. Aborting without applying changed content; rerun the selection.`,
    );
  }
  const pack = readResolvedPack(resolved);
  assertKnownCapabilities(pack.manifest);
  const location = target ?? resolvePackTarget(cwd);
  const privateExternal = Boolean(
    opts?.privateInit && location.status === "unmanaged",
  );
  const approvedScope: "shared" | "private" =
    location.status === "private" || privateExternal ? "private" : "shared";
  const knowledgeRoot = privateExternal
    ? "(private external knowledge root; resolved after init)"
    : location.knowledgeRoot;
  const installed =
    location.status === "unmanaged"
      ? undefined
      : findInstalled(location.knowledgeRoot, pack.manifest.id);
  const capabilities = await planCapabilities(pack.manifest);
  return {
    pack,
    sourceDir: resolved.sourceDir,
    sourceFingerprint: packFingerprint(pack),
    origin: resolved.origin,
    displaySource: resolved.displaySource,
    personalId: resolved.personalId,
    ...(resolved.extensionReference !== undefined
      ? { extensionReference: resolved.extensionReference }
      : {}),
    ...(resolved.extensionFingerprint !== undefined
      ? { extensionFingerprint: resolved.extensionFingerprint }
      : {}),
    knowledgeRoot,
    businessRoot: location.businessRoot,
    projectStatus: location.status,
    approvedScope,
    privateExternal,
    installed,
    capabilities,
  };
}

function shortVersion(version: string): string {
  return version.length > 12 ? version.slice(0, 12) : version;
}

function targetNote(target: string): string {
  const match = target.match(/\s+\(([^)]+)\)\s*$/);
  return match ? match[1] : "";
}

function compactCapabilityLine(cap: CapabilityPlan): string {
  const state = cap.probe.ready ? "ready" : "missing";
  const ver = shortVersion(cap.version);
  const note = targetNote(cap.target);
  const suffix = note ? ` — ${sanitizeTerminal(note)}` : "";
  return `  - ${sanitizeTerminal(cap.id)} [${state}] v=${sanitizeTerminal(ver)} source=${sanitizeTerminal(cap.source)}${suffix}`;
}

function printPlan(plan: PackPlan): void {
  const m = plan.pack.manifest;
  console.log(chalk.bold("Pack plan"));
  console.log(
    `  Pack: ${sanitizeTerminal(m.id)}@${sanitizeTerminal(m.version)} (${plan.origin}, ${sanitizeTerminal(plan.displaySource)})`,
  );
  console.log(
    `  Scope: ${plan.approvedScope}${plan.privateExternal ? " (external knowledge root, resolved after init; no checkout paths)" : ` (${plan.projectStatus})`}`,
  );
  if (plan.privateExternal) {
    console.log(
      "  Knowledge root: <private external knowledge root> (resolved after init)",
    );
  } else {
    console.log(`  Knowledge root: ${sanitizeTerminal(plan.knowledgeRoot)}`);
  }
  const files = [m.workflow, ...m.files];
  console.log(
    "  Files (pack save): pack.yaml, " +
      files.map((f) => sanitizeTerminal(f)).join(", "),
  );
  if (plan.installed) {
    const same = plan.installed.version === m.version;
    console.log(
      `  Existing install: ${sanitizeTerminal(plan.installed.version)} (${same ? "same version; reapply is idempotent and preserves user-modified files" : "different version installed; reapply preserves user-modified files and may require manual resolution on conflicts"})`,
    );
  } else {
    console.log("  Existing install: none");
  }
  if (m.capabilities.length === 0) {
    console.log("  Capabilities: none");
  } else {
    console.log(
      `  Capabilities (isolated cache: ${sanitizeTerminal(getCacheRoot())}; no host/global config):`,
    );
    for (const cap of plan.capabilities) {
      console.log(compactCapabilityLine(cap));
    }
  }
}

function missingCapabilities(plan: PackPlan): CapabilityPlan[] {
  return plan.capabilities.filter((cap) => !cap.probe.ready);
}

function selectableCapabilities(plan: PackPlan): CapabilityPlan[] {
  // Only capabilities with a known adapter can be installed.
  return missingCapabilities(plan).filter((cap) => knownCapability(cap.id));
}

async function promptAction(
  plan: PackPlan,
  interactive: boolean,
): Promise<{ action: ActionChoice; selectedIds?: string[] }> {
  if (!interactive) return { action: "cancel" };
  const missing = missingCapabilities(plan);
  const selectable = selectableCapabilities(plan);
  const choices: { name: string; value: ActionChoice | "select" }[] = [];

  if (missing.length > 0 && selectable.length > 0) {
    choices.push({
      name: `Install recommended dependencies (all ${selectable.length} installable missing)`,
      value: "install-recommended",
    });
    choices.push({
      name: "Select dependencies to install...",
      value: "select",
    });
  }
  choices.push({
    name: "Configure only (save pack files, no dependency install)",
    value: "configure-only",
  });
  choices.push({ name: "Cancel (no changes)", value: "cancel" });

  const answer = await inquirer.prompt<{ action: ActionChoice | "select" }>([
    {
      type: "list",
      name: "action",
      message: "Pack action",
      choices,
      default: "cancel",
    },
  ]);

  if (answer.action === "select") {
    const ids = await promptSelectedCapabilities(plan, interactive);
    if (ids.length === 0) {
      const proceed = await confirmProceed(
        "No dependencies selected. Save pack files only (configure only)?",
        interactive,
      );
      return { action: proceed ? "configure-only" : "cancel" };
    }
    return { action: "install-recommended", selectedIds: ids };
  }
  if (answer.action === "install-recommended") {
    return {
      action: "install-recommended",
      selectedIds: selectable.map((cap) => cap.id),
    };
  }
  return { action: answer.action };
}

async function promptSelectedCapabilities(
  plan: PackPlan,
  interactive: boolean,
): Promise<string[]> {
  const selectable = selectableCapabilities(plan);
  if (selectable.length === 0) return [];
  if (!interactive) return [];
  const answer = await inquirer.prompt<{ ids: string[] }>([
    {
      type: "checkbox",
      name: "ids",
      message: "Select capabilities to install (space to toggle)",
      choices: selectable.map((cap) => ({
        name: `${cap.id} — ${cap.target}`,
        value: cap.id,
        checked: true,
      })),
    },
  ]);
  // Keep only known ids.
  const allowed = new Set(selectable.map((cap) => cap.id));
  return answer.ids.filter((id) => allowed.has(id));
}

async function confirmProceed(
  message: string,
  interactive: boolean,
): Promise<boolean> {
  if (!interactive) return false;
  const answer = await inquirer.prompt<{ ok: boolean }>([
    {
      type: "confirm",
      name: "ok",
      message,
      default: false,
    },
  ]);
  return answer.ok;
}

interface ApplyOptions {
  installDeps: boolean;
  selectedCapabilityIds?: string[];
  interactive: boolean;
}

interface ApplyResult {
  saved: boolean;
  installed: string[];
  failed: { id: string; error: string }[];
  probes: CapabilityPlan[];
}

async function recheckCapabilities(
  manifest: PackManifest,
): Promise<CapabilityPlan[]> {
  return planCapabilities(manifest);
}

interface RereadPlanSource {
  pack: PackContent;
  extensionFingerprint?: string;
}

function rereadPlanSource(captured: PackPlan): RereadPlanSource {
  if (captured.origin === "extension") {
    if (!captured.extensionReference) {
      err("Extension pack reference is missing.");
    }
    try {
      const fresh = readExtensionPack(captured.extensionReference);
      return {
        pack: { manifest: fresh.manifest, documents: fresh.documents },
        extensionFingerprint: fresh.fingerprint,
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      err(
        `Pack source changed after preview/approval or could not be re-verified: ${detail}`,
      );
    }
  }
  if (captured.origin !== "user") {
    return { pack: readPack(captured.sourceDir) };
  }
  if (!captured.personalId) err("Personal pack id is missing.");
  try {
    return { pack: readPersonalPack(captured.personalId) };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    err(
      `Pack source changed after preview/approval or could not be re-verified: ${detail}`,
    );
  }
}

function assertCapturedPackUnchanged(captured: PackPlan): PackContent {
  const current = rereadPlanSource(captured);
  const currentFingerprint = packFingerprint(current.pack);
  const extensionChanged =
    captured.origin === "extension" &&
    (!captured.extensionFingerprint ||
      current.extensionFingerprint !== captured.extensionFingerprint);
  if (extensionChanged || currentFingerprint !== captured.sourceFingerprint) {
    err(
      "Pack source changed after preview/approval. Aborting without applying changed materials; rerun preview.",
    );
  }
  return current.pack;
}

async function buildApplyPlanFromCaptured(
  captured: PackPlan,
  cwd: string,
): Promise<PackPlan> {
  const current = assertCapturedPackUnchanged(captured);
  assertKnownCapabilities(current.manifest);
  const location = probePackLocation(cwd);
  if (location.status !== captured.approvedScope) {
    err(
      `Pack approved for ${captured.approvedScope} scope but effective project is ${location.status}. Aborting without writes; rerun preview.`,
    );
  }
  const installed = findInstalled(location.knowledgeRoot, current.manifest.id);
  const capabilities = await planCapabilities(current.manifest);
  return {
    ...captured,
    pack: current,
    knowledgeRoot: location.knowledgeRoot,
    businessRoot: location.businessRoot,
    projectStatus: location.status,
    installed,
    capabilities,
  };
}

export async function applyPackPlan(
  plan: PackPlan,
  options: ApplyOptions,
): Promise<ApplyResult> {
  if (plan.projectStatus === "unmanaged") {
    err(
      "Cannot apply pack: no Heap project found at target. Run heap init first.",
    );
  }
  assertKnownCapabilities(plan.pack.manifest);

  // Save pack files first (pack is usable/configured even without deps).
  savePack(plan.knowledgeRoot, plan.pack);
  console.log(
    chalk.green(
      `Saved pack ${sanitizeTerminal(plan.pack.manifest.id)}@${sanitizeTerminal(plan.pack.manifest.version)} to ${sanitizeTerminal(path.join(plan.knowledgeRoot, "packs", plan.pack.manifest.id))}`,
    ),
  );

  const installed: string[] = [];
  const failed: { id: string; error: string }[] = [];

  if (options.installDeps) {
    const selectable = selectableCapabilities(plan);
    const selected = options.selectedCapabilityIds
      ? selectable.filter((cap) =>
          options.selectedCapabilityIds?.includes(cap.id),
        )
      : selectable;

    for (const cap of selected) {
      console.log(chalk.cyan(`Installing ${sanitizeTerminal(cap.id)}...`));
      try {
        await installCapability(cap.id);
        const probe = await probeCapability(cap.id);
        if (!probe.ready) {
          const reason = shortReason(probe.detail);
          failed.push({ id: cap.id, error: `verification failed: ${reason}` });
          console.log(
            chalk.red(
              `  ${sanitizeTerminal(cap.id)}: verification failed — ${reason}`,
            ),
          );
        } else {
          installed.push(cap.id);
          console.log(chalk.green(`  ${sanitizeTerminal(cap.id)}: ready`));
        }
      } catch (error) {
        const reason = shortReason(
          error instanceof Error ? error.message : String(error),
        );
        failed.push({ id: cap.id, error: reason });
        console.log(
          chalk.red(`  ${sanitizeTerminal(cap.id)}: failed — ${reason}`),
        );
      }
    }
  }

  const probes = await recheckCapabilities(plan.pack.manifest);
  return { saved: true, installed, failed, probes };
}

function printCapabilityStatus(capabilities: CapabilityPlan[]): void {
  if (capabilities.length === 0) {
    console.log("  Capabilities: none");
    return;
  }
  for (const cap of capabilities) {
    const state = cap.probe.ready
      ? chalk.green("ready")
      : chalk.yellow("not ready");
    console.log(`  - ${sanitizeTerminal(cap.id)} [${state}]`);
  }
}

function printResultSummary(result: ApplyResult): void {
  if (result.failed.length > 0) {
    console.log(
      chalk.yellow(
        "Some capabilities are not ready. Retry with `heap pack add <source> --install-deps`.",
      ),
    );
    for (const failure of result.failed) {
      console.log(
        chalk.red(
          `  - ${sanitizeTerminal(failure.id)}: ${shortReason(failure.error)}`,
        ),
      );
    }
  }
}

async function runPackAdd(
  source: string,
  options: { installDeps?: boolean; yes?: boolean },
  cwd = process.cwd(),
): Promise<void> {
  const interactive =
    Boolean(process.stdin.isTTY && process.stdout.isTTY) && !options.yes;
  const location = probePackLocation(cwd);
  const plan = await buildPlan(source, cwd, location);
  printPlan(plan);

  if (options.yes) {
    console.log(
      chalk.yellow(
        "Note: -y skips prompts and does not authorize dependency installs (config-only unless --install-deps).",
      ),
    );
  }

  if (!interactive) {
    // Non-interactive: save configuration only unless --install-deps explicitly authorizes isolated installs.
    const installDeps = Boolean(options.installDeps);
    const selectedIds = installDeps
      ? selectableCapabilities(plan).map((cap) => cap.id)
      : [];
    assertCapturedPackUnchanged(plan);
    const result = await applyPackPlan(plan, {
      installDeps,
      selectedCapabilityIds: selectedIds,
      interactive: false,
    });
    console.log(chalk.bold("Pack status after apply:"));
    printCapabilityStatus(result.probes);
    printResultSummary(result);
    if (result.failed.length > 0) process.exitCode = 1;
    return;
  }

  // Interactive: one authorization. --install-deps skips action picker (explicit install intent) but still confirms once.
  let installDeps = false;
  let selectedIds: string[] = [];
  if (options.installDeps) {
    installDeps = true;
    selectedIds = selectableCapabilities(plan).map((cap) => cap.id);
    const msg =
      selectedIds.length > 0
        ? `Proceed? Save pack files and install ${selectedIds.length} isolated capability(ies): ${selectedIds.join(", ")}. No host config/global hooks will be changed.`
        : "Proceed? Save pack files (no missing/installable dependencies). No host config/global hooks will be changed.";
    const ok = await confirmProceed(msg, true);
    if (!ok) {
      console.log("No changes made.");
      return;
    }
  } else {
    const decision = await promptAction(plan, true);
    if (decision.action === "cancel") {
      console.log("No changes made.");
      return;
    }
    installDeps = decision.action === "install-recommended";
    selectedIds = installDeps
      ? (decision.selectedIds ?? selectableCapabilities(plan).map((c) => c.id))
      : [];
    // The action picker is the single authorization; no redundant confirmation.
  }

  assertCapturedPackUnchanged(plan);
  const result = await applyPackPlan(plan, {
    installDeps,
    selectedCapabilityIds: selectedIds,
    interactive: false,
  });
  console.log(chalk.bold("Pack status after apply:"));
  printCapabilityStatus(result.probes);
  printResultSummary(result);
  if (result.failed.length > 0) process.exitCode = 1;
}

async function runPackStatus(cwd = process.cwd()): Promise<void> {
  const location = probePackLocation(cwd);
  const packs = installedPacks(location.knowledgeRoot);

  console.log(chalk.bold("Heap pack status"));
  console.log(
    `  Project: ${location.status} (${sanitizeTerminal(location.knowledgeRoot)})`,
  );

  if (packs.length === 0) {
    console.log("  Installed packs: none");
    return;
  }

  for (const manifest of packs) {
    const packDir = path.join(location.knowledgeRoot, "packs", manifest.id);
    console.log("");
    console.log(
      chalk.bold(
        `  ${sanitizeTerminal(manifest.id)}@${sanitizeTerminal(manifest.version)}`,
      ),
    );
    console.log(
      `    Workflow: ${sanitizeTerminal(path.join(packDir, manifest.workflow))}`,
    );
    const files = ["pack.yaml", manifest.workflow, ...manifest.files];
    console.log(
      `    Files: ${files
        .map((f) => {
          const full = path.join(packDir, f);
          return (
            sanitizeTerminal(f) + (fs.existsSync(full) ? "" : " [missing]")
          );
        })
        .join(", ")}`,
    );
    if (manifest.capabilities.length === 0) {
      console.log("    Capabilities: none");
    } else {
      const plans = await planCapabilities(manifest);
      for (const cap of plans) {
        const state = cap.probe.ready
          ? chalk.green("ready")
          : chalk.yellow("not ready");
        console.log(
          `    - ${sanitizeTerminal(cap.id)} [${state}] ${sanitizeTerminal(cap.probe.detail)}`,
        );
      }
    }
  }
}

function runPackRegister(
  source: string,
  options: { replace?: boolean },
  cwd = process.cwd(),
): void {
  const trimmed = source.trim();
  if (!trimmed) err("Pack source is required.");
  if (!isPathLikeSource(trimmed)) {
    err(
      "Pack register requires an explicit local directory path (for example ./my-pack).",
    );
  }
  const sourceDir = path.resolve(cwd, trimmed);
  const manifest = registerPack(sourceDir, Boolean(options.replace));
  const id = sanitizeTerminal(manifest.id);
  const version = sanitizeTerminal(manifest.version);
  console.log(chalk.green(`Registered personal pack user:${id}@${version}.`));
  console.log(`Next: heap pack add user:${id} (in a project to apply it)`);
}

function runPackList(): void {
  const catalog = loadPackCatalog();
  console.log(chalk.bold("Heap packs"));

  const sections: { origin: CatalogOrigin; label: string }[] = [
    { origin: "official", label: "Official" },
    { origin: "user", label: "Personal" },
    { origin: "extension", label: "Extensions" },
  ];
  for (const { origin, label } of sections) {
    const entries = catalog.entries.filter((entry) => entry.origin === origin);
    if (entries.length === 0) {
      const suffix =
        origin === "user"
          ? " (register with `heap pack register ./<path>`)"
          : origin === "extension"
            ? " (register with `heap extension register ./<path>`)"
            : "";
      console.log(`  ${label}: none${suffix}`);
      continue;
    }
    console.log(`  ${label}:`);
    for (const entry of entries) {
      const ref =
        origin === "user"
          ? `user:${entry.id}`
          : origin === "extension"
            ? (entry.reference ?? entry.id)
            : entry.id;
      console.log(
        `    - ${sanitizeTerminal(ref)}@${sanitizeTerminal(entry.version)} — ${sanitizeTerminal(entry.description)}`,
      );
    }
  }

  if (catalog.warnings.length > 0) {
    console.log(chalk.yellow("  Warnings:"));
    for (const warning of catalog.warnings) {
      console.log(`    - ${sanitizeTerminal(warning)}`);
    }
  }
}

function runPackUnregister(reference: string): void {
  const id = parsePersonalPackId(reference);
  unregisterPack(id);
  console.log(
    chalk.green(`Unregistered personal pack ${sanitizeTerminal(id)}.`),
  );
  console.log("  Project copies, sources, and dependencies are unchanged.");
}

async function promptPackSource(
  interactive: boolean,
): Promise<PackSourceSelection | undefined> {
  if (!interactive) return undefined;
  const catalog = loadPackCatalog();
  const choices: { name: string; value: string }[] = [
    { name: "Skip (no pack)", value: "__skip__" },
  ];
  for (const entry of catalog.entries) {
    if (entry.origin === "official") {
      choices.push({
        name: `Official: ${entry.id}@${entry.version} — ${entry.description}`,
        value: `__official__:${entry.id}`,
      });
    } else if (entry.origin === "user") {
      choices.push({
        name: `Personal: user:${entry.id}@${entry.version} — ${entry.description}`,
        value: `__personal__:${entry.id}`,
      });
    } else {
      const reference = entry.reference ?? entry.id;
      choices.push({
        name: `Extension: ${reference}@${entry.version} — ${entry.description}`,
        value: `__extension__:${reference}`,
      });
    }
  }
  choices.push({ name: "Local path...", value: "__local__" });

  const answer = await inquirer.prompt<{ source: string }>([
    {
      type: "list",
      name: "source",
      message:
        "Optional pack (adds domain workflow/docs and optional isolated dependencies)",
      choices,
      default: "__skip__",
    },
  ]);

  if (answer.source === "__skip__") return undefined;
  if (answer.source.startsWith("__official__:")) {
    return { source: answer.source.slice("__official__:".length) };
  }
  if (answer.source.startsWith("__personal__:")) {
    return { source: `user:${answer.source.slice("__personal__:".length)}` };
  }
  if (
    answer.source.startsWith("__extension__:") ||
    answer.source.startsWith("ext:")
  ) {
    const raw = answer.source.startsWith("__extension__:")
      ? answer.source.slice("__extension__:".length)
      : answer.source;
    const reference = raw.startsWith("ext:") ? raw : `ext:${raw}`;
    const selected = catalog.entries.find(
      (entry) =>
        entry.origin === "extension" &&
        (entry.reference ?? entry.id) === reference,
    );
    if (!selected) {
      err(`Unknown extension pack selection '${sanitizeTerminal(reference)}'.`);
    }
    return {
      source: reference,
      ...(selected.extensionFingerprint !== undefined
        ? { expectedExtensionFingerprint: selected.extensionFingerprint }
        : {}),
    };
  }
  if (answer.source === "__local__") {
    const local = await inquirer.prompt<{ path: string }>([
      {
        type: "input",
        name: "path",
        message: "Local pack directory path",
      },
    ]);
    const trimmed = local.path.trim();
    return trimmed ? { source: trimmed } : undefined;
  }
  return undefined;
}

export async function prepareInitPack(
  options: {
    pack?: string;
    installDeps?: boolean;
    yes?: boolean;
    frontendTools?: string;
    private?: boolean;
  },
  interactive: boolean,
): Promise<(() => Promise<void>) | undefined> {
  const explicitPack = options.pack?.trim() ? options.pack.trim() : undefined;
  const hasOtherExplicitPreset = Boolean(options.frontendTools);
  const canPrompt = interactive && !options.yes;

  let selection: PackSourceSelection | undefined;
  if (explicitPack) {
    selection = { source: explicitPack };
  } else {
    // No extra prompts when another explicit preset is selected, or when not interactive.
    if (hasOtherExplicitPreset || !canPrompt) return undefined;
    selection = await promptPackSource(true);
    if (!selection) return undefined;
  }

  const cwd = process.cwd();
  const target = resolvePackTarget(cwd);
  const plan = await buildPlan(selection.source, cwd, target, {
    privateInit: Boolean(options.private),
    expectedExtensionFingerprint: selection.expectedExtensionFingerprint,
  });
  printPlan(plan);

  if (options.yes) {
    console.log(
      chalk.yellow("Note: -y does not authorize dependency installs."),
    );
  }

  if (!canPrompt) {
    // Non-interactive explicit pack: save config only by default; --install-deps is explicit install consent.
    const installDeps = Boolean(options.installDeps);
    const selectedIds = installDeps
      ? selectableCapabilities(plan).map((cap) => cap.id)
      : [];
    const captured = plan;
    return async () => {
      const realPlan = await buildApplyPlanFromCaptured(
        captured,
        process.cwd(),
      );
      const result = await applyPackPlan(realPlan, {
        installDeps,
        selectedCapabilityIds: selectedIds,
        interactive: false,
      });
      console.log(chalk.bold("Pack status after init:"));
      printCapabilityStatus(result.probes);
      printResultSummary(result);
      if (result.failed.length > 0) {
        throw new Error(
          "Pack applied with failures. See capability status above; retry with `heap pack add <source> --install-deps`.",
        );
      }
    };
  }

  // Interactive: one authorization.
  let installDeps = false;
  let selectedIds: string[] = [];
  if (options.installDeps) {
    // Explicit install intent; skip action picker, single confirm.
    installDeps = true;
    selectedIds = selectableCapabilities(plan).map((cap) => cap.id);
    const msg =
      selectedIds.length > 0
        ? `Proceed after init? Save pack files and install ${selectedIds.length} isolated capability(ies): ${selectedIds.join(", ")}. No host config/global hooks will be changed.`
        : "Proceed after init? Save pack files (no missing/installable dependencies). No host config/global hooks will be changed.";
    const ok = await confirmProceed(msg, true);
    if (!ok) {
      console.log("No changes made.");
      return undefined;
    }
  } else {
    const decision = await promptAction(plan, true);
    if (decision.action === "cancel") {
      console.log("No changes made.");
      return undefined;
    }
    installDeps = decision.action === "install-recommended";
    selectedIds = installDeps
      ? (decision.selectedIds ?? selectableCapabilities(plan).map((c) => c.id))
      : [];
  }

  if (plan.origin === "extension") {
    assertCapturedPackUnchanged(plan);
  }

  const captured = plan;
  return async () => {
    const realPlan = await buildApplyPlanFromCaptured(captured, process.cwd());
    const result = await applyPackPlan(realPlan, {
      installDeps,
      selectedCapabilityIds: selectedIds,
      interactive: false,
    });
    console.log(chalk.bold("Pack status after init:"));
    printCapabilityStatus(result.probes);
    printResultSummary(result);
    if (result.failed.length > 0) {
      throw new Error(
        "Pack applied with failures. See capability status above; retry with `heap pack add <source> --install-deps`.",
      );
    }
  };
}

function reportPackError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error(chalk.red("Error:"), sanitizeTerminal(message));
  if (process.env.DEBUG || process.env.TRELLIS_DEBUG) {
    console.error(
      error instanceof Error && error.stack
        ? sanitizeTerminal(error.stack)
        : error,
    );
  }
  process.exitCode = 1;
}

export function registerPackCommands(program: Command): void {
  const pack = program
    .command("pack")
    .description(
      "Inspect, register, and apply optional Heap packs (domain workflows/docs + isolated capabilities)",
    );

  pack
    .command("add")
    .description(
      "Preview and apply a pack from an official id, user:<id>, ext:<id>/<entry>, or local directory",
    )
    .argument(
      "<source>",
      "Official pack id, user:<id> personal pack, ext:<id>/<entry> extension pack, or local pack directory path",
    )
    .option(
      "--install-deps",
      "Explicitly authorize saving the pack and installing its declared isolated dependencies (non-interactive)",
    )
    .option(
      "-y, --yes",
      "Skip prompts; save pack config/files only. Does not authorize dependency installs (use --install-deps)",
    )
    .action(
      async (
        source: string,
        options: { installDeps?: boolean; yes?: boolean },
      ) => {
        try {
          await runPackAdd(source, options);
        } catch (error) {
          reportPackError(error);
        }
      },
    );

  pack
    .command("status")
    .description(
      "Show installed packs, workflow locations, and capability status",
    )
    .action(async () => {
      try {
        await runPackStatus();
      } catch (error) {
        reportPackError(error);
      }
    });

  pack
    .command("register")
    .description(
      "Validate and snapshot a local pack directory into your personal pack registry (offline; does not apply it)",
    )
    .argument(
      "<path>",
      "Explicit local pack directory path (for example ./my-pack)",
    )
    .option(
      "--replace",
      "Explicitly replace the registered version for the same pack id (project copies are unchanged)",
    )
    .action((source: string, options: { replace?: boolean }) => {
      try {
        runPackRegister(source, options);
      } catch (error) {
        reportPackError(error);
      }
    });

  pack
    .command("list")
    .description(
      "List available official, personal, and extension packs without requiring a Heap project",
    )
    .action(() => {
      try {
        runPackList();
      } catch (error) {
        reportPackError(error);
      }
    });

  pack
    .command("unregister")
    .description(
      "Remove a personal pack registration and its unmodified managed snapshot",
    )
    .argument("<source>", "Personal pack reference (user:<id>)")
    .action((source: string) => {
      try {
        runPackUnregister(source);
      } catch (error) {
        reportPackError(error);
      }
    });
}
