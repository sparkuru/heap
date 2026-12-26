import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { preflightFileAtomic, writeFileAtomic } from "../utils/atomic-write.js";
import { configure, run } from "./hosts.js";
import {
  checkLink,
  contains,
  digest,
  directory,
  writable,
  load,
  setLink,
  stat,
  type State,
  type Version,
} from "./storage.js";

interface Location {
  payload: string;
  home: string;
  prefix: string;
  binDir: string;
  receipt: string;
  old: State | undefined;
  current: string;
  versions: string;
  entry: string;
  target: string;
  createdPrefix: boolean;
}

export function destination(
  payload: string,
  home: string,
  prefix: string,
  bin?: string,
): Location {
  directory(home);
  directory(prefix);
  const receipt = path.join(prefix, ".heap-installer.json");
  const old = load(receipt, home, prefix);
  const binDir = bin ?? old?.binDir ?? path.join(home, ".local/bin");
  directory(binDir);
  if (old && old.binDir !== binDir)
    throw new Error("Installed bin directory is " + old.binDir);
  const current = path.join(prefix, "current");
  const versions = path.join(prefix, "versions");
  const entry = path.join(binDir, "heap");
  const target = path.join(current, "bin/heap");
  for (const dir of [prefix, binDir]) {
    if (
      contains(dir, home) ||
      contains(dir, payload) ||
      contains(path.dirname(payload), dir) ||
      contains(path.join(home, ".heap"), dir)
    )
      throw new Error("Unsafe installation path: " + dir);
  }
  if (contains(prefix, binDir) || contains(entry, prefix))
    throw new Error("Overlapping installation paths");
  directory(versions);
  if (!old && stat(prefix) && fs.readdirSync(prefix).length)
    throw new Error("Unmanaged nonempty prefix: " + prefix);
  checkLink(entry, old && target);
  checkLink(current, old && "versions/" + old.versions[0].id);
  return {
    createdPrefix: old?.createdPrefix ?? !stat(prefix),
    payload,
    home,
    prefix,
    binDir,
    receipt,
    old,
    current,
    versions,
    entry,
    target,
  };
}

export function intact(root: string, version: Version): boolean {
  try {
    return digest(root) === version.digest;
  } catch {
    return false;
  }
}

function removeOwned(
  loc: Location,
  versions: Version[],
  warnings: string[],
): void {
  for (const version of versions) {
    const root = path.join(loc.versions, version.id);
    if (!stat(root)) continue;
    if (!intact(root, version)) {
      warnings.push("Preserved changed version: " + root);
      continue;
    }
    try {
      fs.rmSync(root, { recursive: true });
    } catch (error) {
      warnings.push("Incomplete cleanup of " + root + ": " + String(error));
    }
  }
}

function change(
  loc: Location,
  action: string,
  desired: string[],
  warnings: string[],
): State | undefined {
  const {
    home,
    payload,
    prefix,
    binDir,
    receipt,
    old,
    current,
    versions,
    entry,
    target,
  } = loc;

  const uninstall = action === "uninstall";
  const history = old?.versions.slice() ?? [];
  const prior = history[0];
  const previous = prior && path.join(versions, prior.id);
  const undo: (() => void)[] = [];
  let staged: string | undefined;
  try {
    if (action === "rollback") {
      if (history.length < 2) throw new Error("No previous version");
      [history[0], history[1]] = [history[1], history[0]];
    }
    const copy = !old || action === "upgrade" || action === "repair";
    if (copy) {
      fs.mkdirSync(versions, { recursive: true, mode: 0o700 });
      directory(versions);
      const id = "heap-" + randomUUID();
      const root = path.join(versions, id);
      fs.mkdirSync(root, { mode: 0o700 });
      staged = root;
      fs.cpSync(payload, root, {
        recursive: true,
        verbatimSymlinks: true,
        force: false,
        errorOnExist: true,
      });
      const hash = digest(root);
      fs.accessSync(path.join(root, "bin/heap"), fs.constants.X_OK);
      const version = run(root, ["--version"]);
      if (!version) throw new Error("Empty Heap version");
      run(root, ["probe", "--json"]);
      history.unshift({
        id,
        version,
        buildId: fs.readFileSync(path.join(root, "BUILD_ID"), "utf8").trim(),
        digest: hash,
      });
    }
    const root = path.join(versions, history[0].id);
    const owned = old?.managed ?? {};
    const needsRuntime = !uninstall || Object.keys(owned).length > 0;
    if (!copy && needsRuntime && !intact(root, history[0]))
      throw new Error("Changed or missing Heap runtime. Use --repair.");
    if (!copy && needsRuntime) {
      run(root, ["--version"]);
      if (action === "rollback") run(root, ["probe", "--json"]);
    }
    const previousSafe =
      previous && (previous === root || intact(previous, prior))
        ? previous
        : undefined;
    if (!uninstall) fs.mkdirSync(binDir, { recursive: true, mode: 0o755 });
    directory(binDir);
    const managed = configure(
      home,
      root,
      previousSafe,
      owned,
      uninstall ? [] : desired,
      undo,
      warnings,
    );
    const publish = (
      file: string,
      expected: string | undefined,
      next: string | undefined,
    ): void => {
      const before = stat(file) ? expected : undefined;
      setLink(file, expected, next);
      undo.push(() => setLink(file, next, before));
    };
    publish(
      current,
      prior && "versions/" + prior.id,
      uninstall ? undefined : "versions/" + history[0].id,
    );
    publish(entry, old && target, uninstall ? undefined : target);
    if (!uninstall) {
      const state: State = {
        format: 1,
        createdPrefix: loc.createdPrefix,
        home,
        prefix,
        binDir,
        versions: history,
        managed,
      };
      if (old && JSON.stringify(old) === JSON.stringify(state)) return state;
      writeFileAtomic(receipt, JSON.stringify(state, null, 2) + "\n", {
        requireExisting: !!old,
        requireMissing: !old,
      });
      return state;
    }
    fs.unlinkSync(receipt);
  } catch (error) {
    let restored = true;
    for (const revert of undo.reverse()) {
      try {
        revert();
      } catch (failure) {
        restored = false;
        warnings.push("Recovery failed: " + String(failure));
      }
    }
    if (staged && restored) fs.rmSync(staged, { recursive: true, force: true });
    else if (staged) warnings.push("Retained for recovery: " + staged);
    throw error;
  }
  removeOwned(loc, history, warnings);
  if (stat(versions) && !fs.readdirSync(versions).length)
    fs.rmdirSync(versions);
}

export function apply(
  loc: Location,
  action: string,
  desired: string[],
  warnings: string[],
): State | undefined {
  if (!loc.old && action !== "install")
    throw new Error("No managed Heap installation");
  writable(loc.prefix);
  writable(loc.binDir);
  writable(loc.versions);
  fs.mkdirSync(loc.prefix, { recursive: true, mode: 0o700 });
  directory(loc.prefix);
  const lock = path.join(loc.prefix, ".heap-installer.lock");
  fs.mkdirSync(lock, { mode: 0o700 });
  try {
    const latest = load(loc.receipt, loc.home, loc.prefix);
    if (JSON.stringify(latest) !== JSON.stringify(loc.old))
      throw new Error("Installation changed. Inspect again.");
    if (
      loc.old &&
      action !== "uninstall" &&
      (action !== "install" || desired.some((id) => !loc.old?.managed[id]))
    )
      preflightFileAtomic(loc.receipt);
    const hostLock = path.join(loc.home, ".heap-installer-hosts.lock");
    const touchesHosts =
      desired.length > 0 || Object.keys(loc.old?.managed ?? {}).length > 0;
    if (touchesHosts) fs.mkdirSync(hostLock, { mode: 0o700 });
    try {
      return change(loc, action, desired, warnings);
    } finally {
      if (touchesHosts) fs.rmdirSync(hostLock);
      if (
        !loc.old &&
        stat(loc.versions)?.isDirectory() &&
        !fs.readdirSync(loc.versions).length
      )
        fs.rmdirSync(loc.versions);
    }
  } finally {
    fs.rmdirSync(lock);
    if (loc.createdPrefix && !fs.readdirSync(loc.prefix).length)
      fs.rmdirSync(loc.prefix);
  }
}
