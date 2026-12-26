import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  GLOBAL_PROJECT_KEY,
  type ChannelRef,
  type ChannelScope,
} from "./schema.js";

/** Top-level heap channels directory. */
export function channelRoot(): string {
  const env = [
    process.env.HEAP_CHANNEL_ROOT,
    process.env.TRELLIS_CHANNEL_ROOT,
  ].find(Boolean);
  if (env) return path.resolve(env);
  const home = os.homedir();
  const root = path.join(home, ".heap", "channels");
  // An occupied Heap path (including a dangling link) must never redirect
  // writes to the legacy store. Only a missing path allows fallback.
  if (fs.lstatSync(root, { throwIfNoEntry: false })) return root;
  const legacy = path.join(home, ".trellis", "channels");
  return fs.statSync(legacy, { throwIfNoEntry: false })?.isDirectory()
    ? legacy
    : root;
}

/**
 * Derive a per-project bucket name from an absolute cwd, mirroring
 * Claude Code's `~/.claude/projects/<sanitized-cwd>/` convention.
 */
export function projectKey(cwd: string): string {
  const abs = path.resolve(cwd);
  const slashes = abs.replace(/[\\/_]/g, "-");
  return slashes.replace(/[^A-Za-z0-9.-]/g, "-");
}

/**
 * Project key for the current CLI invocation. Reads
 * `HEAP_CHANNEL_PROJECT` or its legacy alias, then falls back to deriving from
 * `process.cwd()`.
 */
export function currentProjectKey(): string {
  const env = [
    process.env.HEAP_CHANNEL_PROJECT,
    process.env.TRELLIS_CHANNEL_PROJECT,
  ].find(Boolean);
  return env ?? projectKey(process.cwd());
}

export function projectDir(project: string = currentProjectKey()): string {
  return path.join(channelRoot(), project);
}

const BUCKET_MARKER = ".bucket";

/** Characters allowed in a channel or worker name used as a path segment. */
const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

/**
 * Whether a channel/worker name is usable as a filesystem segment.
 * Discovery scans use this to skip directories created before name
 * validation existed (spaces, CJK, ...) — they can never be valid
 * channels, and `assertSafeName` throwing mid-scan would kill the scan.
 */
export function isSafeName(name: string): boolean {
  return name !== "." && name !== ".." && SAFE_SEGMENT_RE.test(name);
}

/**
 * Reject names that would escape their bucket when joined into a path.
 * A channel/worker name becomes a filesystem segment; without this guard
 * a name like `../../x` lets `path.join` resolve outside the store and a
 * later `fs.rmSync(recursive)` deletes arbitrary directories.
 */
export function assertSafeName(name: string, kind = "channel"): void {
  if (!isSafeName(name)) {
    throw new Error(
      `Invalid ${kind} name: ${JSON.stringify(name)}. ` +
        `Names may only contain letters, digits, '.', '_' and '-'.`,
    );
  }
}

export function channelDir(
  name: string,
  project: string = currentProjectKey(),
): string {
  assertSafeName(name);
  const dir = path.join(projectDir(project), name);
  if (project === "_legacy" && !fs.existsSync(dir)) {
    const root = channelRoot();
    if (isFlatChannel(root, name)) return path.join(root, name);
  }
  return dir;
}

export function eventsPath(
  name: string,
  project: string = currentProjectKey(),
): string {
  return path.join(channelDir(name, project), "events.jsonl");
}

export function seqSidecarPath(
  name: string,
  project: string = currentProjectKey(),
): string {
  return path.join(channelDir(name, project), ".seq");
}

export function lockPath(
  name: string,
  project: string = currentProjectKey(),
): string {
  return path.join(channelDir(name, project), `${name}.lock`);
}

export function workerFile(
  name: string,
  worker: string,
  suffix: string,
  project: string = currentProjectKey(),
): string {
  assertSafeName(worker, "worker");
  return path.join(channelDir(name, project), `${worker}.${suffix}`);
}

export function workerLockPath(
  name: string,
  worker: string,
  project: string = currentProjectKey(),
): string {
  assertSafeName(worker, "worker");
  return path.join(channelDir(name, project), `${worker}.spawnlock`);
}

/** Read pre-bucket channels in place without moving user data. */
function isFlatChannel(root: string, name: string): boolean {
  if (!isSafeName(name) || ["_legacy", "_default", GLOBAL_PROJECT_KEY].includes(name)) {
    return false;
  }
  const dir = path.join(root, name);
  return (
    fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() === true &&
    !fs.existsSync(path.join(dir, BUCKET_MARKER)) &&
    fs.existsSync(path.join(dir, "events.jsonl"))
  );
}

export function ensureBucketMarker(project: string): void {
  const dir = projectDir(project);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const marker = path.join(dir, BUCKET_MARKER);
  if (!fs.existsSync(marker)) {
    fs.writeFileSync(marker, "");
  }
}

export function listProjects(): string[] {
  const root = channelRoot();
  if (!fs.existsSync(root)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(root)) {
    const dir = path.join(root, entry);
    try {
      if (!fs.statSync(dir).isDirectory()) continue;
    } catch {
      continue;
    }
    if (
      fs.existsSync(path.join(dir, BUCKET_MARKER)) ||
      entry === "_legacy" ||
      entry === "_default" ||
      entry === GLOBAL_PROJECT_KEY
    ) {
      out.push(entry);
    }
  }
  return out;
}

/**
 * List channel names inside a project bucket — subdirectories that
 * contain an `events.jsonl` file. Used by the cross-channel watcher for
 * dynamic channel discovery.
 */
export function listChannelNamesInProject(project: string): string[] {
  const dir = projectDir(project);
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return [];
  }
  for (const entry of entries) {
    if (entry.startsWith(".")) continue;
    // Pre-validation legacy dirs (spaces, CJK, ...) can never be valid
    // channels; returning them would make the watcher's channelDir/
    // eventsPath calls throw and kill cross-channel discovery.
    if (!isSafeName(entry)) continue;
    const channelEvents = path.join(dir, entry, "events.jsonl");
    if (fs.existsSync(channelEvents)) out.push(entry);
  }
  return out;
}

export interface ResolveChannelOptions {
  scope?: ChannelScope;
  cwd?: string;
}

export function resolveChannelProjectForCreate(
  name: string,
  opts: ResolveChannelOptions = {},
): ChannelRef {
  const scope = opts.scope ?? "project";
  const project =
    scope === "global"
      ? GLOBAL_PROJECT_KEY
      : opts.cwd
        ? projectKey(opts.cwd)
        : currentProjectKey();
  return {
    name,
    scope,
    project,
    dir: channelDir(name, project),
  };
}

function selectProject(project: string): void {
  process.env.HEAP_CHANNEL_PROJECT = project;
  process.env.TRELLIS_CHANNEL_PROJECT = project;
}

export function resolveExistingChannelRef(
  name: string,
  opts: ResolveChannelOptions = {},
): ChannelRef {
  assertSafeName(name);

  if (opts.scope) {
    const project =
      opts.scope === "global"
        ? GLOBAL_PROJECT_KEY
        : opts.cwd
          ? projectKey(opts.cwd)
          : currentProjectKey();
    if (!fs.existsSync(eventsPath(name, project))) {
      throw new Error(
        `Channel '${name}' not found in ${opts.scope} scope (${project})`,
      );
    }
    selectProject(project);
    return { name, scope: opts.scope, project, dir: channelDir(name, project) };
  }

  const current = currentProjectKey();
  const projectMatches = listProjects()
    .filter((project) => project !== GLOBAL_PROJECT_KEY)
    .filter((project) => fs.existsSync(eventsPath(name, project)));
  if (!projectMatches.includes("_legacy") && isFlatChannel(channelRoot(), name)) {
    projectMatches.push("_legacy");
  }
  const globalExists = fs.existsSync(eventsPath(name, GLOBAL_PROJECT_KEY));

  if (globalExists && projectMatches.length > 0) {
    throw new Error(
      `Channel '${name}' exists in global and project scopes. Use --scope global or --scope project.`,
    );
  }

  if (globalExists) {
    selectProject(GLOBAL_PROJECT_KEY);
    return {
      name,
      scope: "global",
      project: GLOBAL_PROJECT_KEY,
      dir: channelDir(name, GLOBAL_PROJECT_KEY),
    };
  }

  if (fs.existsSync(eventsPath(name, current))) {
    selectProject(current);
    return {
      name,
      scope: "project",
      project: current,
      dir: channelDir(name, current),
    };
  }

  if (projectMatches.length === 1) {
    selectProject(projectMatches[0]);
    return {
      name,
      scope: "project",
      project: projectMatches[0],
      dir: channelDir(name, projectMatches[0]),
    };
  }

  if (projectMatches.length > 1) {
    throw new Error(
      `Channel '${name}' exists in multiple project buckets: ${projectMatches.join(", ")}. Run from the owning project cwd or use --scope.`,
    );
  }

  throw new Error(
    `Channel '${name}' not found in current project bucket (${current}) or any known scope`,
  );
}

export function selectExistingChannelProject(name: string): string {
  return resolveExistingChannelRef(name).project;
}
