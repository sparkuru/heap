import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { preflightFileAtomic, writeFileAtomic } from "../utils/atomic-write.js";
import { publishLauncher, verifyLauncher } from "./launcher.js";
import { discoverInstallation } from "./discovery.js";
import { developmentBindings, script, type Bindings } from "./takeover.js";
import { configure, run } from "./hosts.js";
import {
  checkLink,
  contains,
  digest,
  directory,
  writable,
  launcherPath,
  runtimePrefix,
  load,
  setLink,
  stat,
  type State,
  type Version,
} from "./storage.js";

interface Replacement {
  development?: string;
  link: string;
  backup: string;
  inode: number;
  digest: string;
}

interface Location {
  conflict?: string;
  replacement?: Replacement;
  bindings?: Bindings;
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
  launcher?: string;
  createdPrefix: boolean;
}

function checkEntries(loc: Location, action: string): void {
  const { old, current, prefix, entry, launcher, target } = loc;
  checkLink(current, old && "versions/" + old.versions[0].id);
  if (launcher && old && (action !== "repair" || stat(launcher)))
    verifyLauncher(launcher, prefix);
  if (launcher && launcher !== entry && !old) checkLink(launcher);
  if (launcher !== entry || !old)
    checkLink(entry, loc.replacement?.link ?? (old && target));
  if (
    old &&
    launcher &&
    action !== "repair" &&
    (!stat(current) || !stat(entry))
  )
    throw new Error("Missing Heap link. Use --repair from the archive.");
}

export function destination(
  payload: string,
  home: string,
  prefix: string,
  bin: string | undefined,
  action: string,
  installDir?: string,
): Location {
  directory(home);
  directory(prefix);
  const receipt = path.join(prefix, ".heap-installer.json");
  const old = load(receipt, home, prefix);
  const defaultBin = path.join(home, ".local/bin");
  const binDir = bin ?? old?.binDir ?? defaultBin;
  directory(binDir);
  const userLayout = prefix === runtimePrefix(home);
  if (
    (userLayout && binDir !== defaultBin) ||
    (!userLayout && installDir !== undefined)
  )
    throw new Error("Incompatible Heap installation directories");
  if (old && old.binDir !== binDir)
    throw new Error("Installed bin directory is " + old.binDir);
  const launcher = userLayout
    ? launcherPath(
        home,
        installDir ?? (old?.launcher ? path.dirname(old.launcher) : defaultBin),
      )
    : undefined;
  if (old && launcher !== old.launcher)
    throw new Error(
      "Uninstall Heap before changing the installation directory.",
    );
  const current = path.join(prefix, "current");
  const versions = path.join(prefix, "versions");
  const entry = path.join(binDir, "heap");
  const target = launcher ?? path.join(current, "bin/heap");
  const self =
    (action === "manage" || action === "uninstall") &&
    old &&
    payload === path.join(versions, old.versions[0].id);
  const dirs = [prefix, binDir];
  if (launcher) dirs.push(path.dirname(launcher));
  for (const dir of dirs) {
    if (
      path.resolve(dir) !== dir ||
      contains(dir, home) ||
      (contains(dir, payload) && !(self && dir === prefix)) ||
      contains(path.dirname(payload), dir) ||
      (contains(path.join(home, ".heap"), dir) &&
        !(userLayout && dir === prefix))
    )
      throw new Error("Unsafe installation path: " + dir);
  }
  if (contains(prefix, binDir) || contains(entry, prefix))
    throw new Error("Overlapping installation paths");
  directory(versions);
  if (!old && stat(prefix) && fs.readdirSync(prefix).length)
    throw new Error("Unmanaged nonempty prefix: " + prefix);
  const loc: Location = {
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
    launcher,
  };
  if (self) {
    verifySelf(loc);
    checkEntries(loc, action);
    return loc;
  }
  try {
    checkEntries(loc, action);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    loc.conflict = error.message;
  }
  return loc;
}

function verifySelf(loc: Location): void {
  const { old, payload, current, entry } = loc;
  directory(payload);
  if (
    !old ||
    fs.readlinkSync(current) !== "versions/" + old.versions[0].id ||
    !stat(entry) ||
    !intact(payload, old.versions[0])
  )
    throw new Error(
      "Invalid active Heap installation. Use --repair from the archive.",
    );
}

// Accept exactly the link chain published by debug/pack.mjs. Read checkout
// metadata only. Neither discovery nor recovery may invoke this package.
function developmentSource(
  loc: Location,
  root: string,
  build: string,
  link: string,
): string {
  const dist = path.dirname(root);
  const checkout = path.resolve(dist, "../..");
  const current = path.join(dist, "current");
  const version = path.basename(root);
  const manifest = path.join(checkout, "packages/cli/package.json");
  directory(path.dirname(manifest));
  directory(path.dirname(path.join(root, script)));
  directory(path.join(root, "dist/cli"));
  const git = path.join(checkout, ".git");
  if (
    link !== path.join(current, "bin/heap") ||
    contains(checkout, loc.prefix) ||
    contains(checkout, loc.entry) ||
    (loc.launcher && contains(checkout, loc.launcher)) ||
    !/^[a-f0-9]{12,64}$/.test(build) ||
    !version.startsWith(build + "-") ||
    !/^[a-zA-Z0-9]{6}$/.test(version.slice(build.length + 1)) ||
    fs.readlinkSync(current) !== version ||
    !stat(path.join(git, "HEAD"))?.isFile() ||
    !stat(manifest)?.isFile() ||
    JSON.parse(fs.readFileSync(manifest, "utf8")).name !== "@sparkuru/heap"
  )
    throw new Error("Unverified development checkout");
  for (const file of [
    current,
    path.join(root, "bin/heap"),
    path.join(root, "bin/heap.js"),
    path.join(root, script),
    path.join(root, "BUILD_ID"),
    path.join(root, "package.json"),
    path.join(root, "dist/cli/index.js"),
    path.join(checkout, "debug/pack.mjs"),
  ]) {
    const info = fs.lstatSync(file);
    if (
      info.uid !== process.geteuid?.() ||
      info.nlink !== 1 ||
      (!info.isSymbolicLink() && (!info.isFile() || info.mode & 2)) ||
      (info.isSymbolicLink() &&
        file !== current &&
        file !== path.join(root, "bin/heap"))
    )
      throw new Error("Unsafe development file: " + file);
  }
  return version;
}

export function replacementFor(
  loc: Location,
  takeover = false,
  backup = loc.entry + ".backup-" + randomUUID(),
): Replacement | undefined {
  try {
    const info = stat(loc.entry);
    if (
      loc.old ||
      !info?.isSymbolicLink() ||
      info.uid !== process.getuid?.() ||
      info.nlink !== 1
    )
      return;
    if (loc.launcher && loc.launcher !== loc.entry && stat(loc.launcher))
      return;
    const link = fs.readlinkSync(loc.entry);
    const source = discoverInstallation(loc.home, loc.entry);
    const root = source.root;
    if (
      !root ||
      source.kind !== (takeover ? "development" : "standalone") ||
      !source.buildId ||
      contains(root, loc.entry) ||
      (loc.launcher && contains(root, loc.launcher)) ||
      contains(root, loc.prefix) ||
      (!takeover &&
        !["bin/heap", "bin/heap.js"].some(
          (name) => link === path.join(root, name),
        )) ||
      !stat(path.join(root, "dist/cli/index.js"))?.isFile() ||
      !stat(path.join(root, "bin/heap.js"))?.isFile() ||
      (link.endsWith("/heap") && fs.readlinkSync(link) !== "heap.js")
    )
      return;
    directory(path.join(root, "bin"));
    const launcher = path.join(root, "bin/heap.js");
    const known = fs.readFileSync(path.join(loc.payload, "bin/heap.js"));
    if (
      fs.statSync(launcher).size !== known.length ||
      !known.equals(fs.readFileSync(launcher))
    )
      return;
    const development = takeover
      ? developmentSource(loc, root, source.buildId, link)
      : undefined;
    return { development, link, backup, inode: info.ino, digest: digest(root) };
  } catch {
    return;
  }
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
    launcher,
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
    const owned = old?.managed ?? loc.bindings?.managed ?? {};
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
    if (launcher && !stat(launcher)) {
      fs.mkdirSync(path.dirname(launcher), { recursive: true, mode: 0o755 });
      directory(path.dirname(launcher));
    }
    const replacement = loc.replacement;
    function verifyReplacement(): void {
      if (
        replacement &&
        JSON.stringify(
          replacementFor(loc, !!replacement.development, replacement.backup),
        ) !== JSON.stringify(replacement)
      )
        throw new Error("Heap link or package changed. Inspect again.");
    }
    checkEntries(loc, action);
    if (replacement?.development) {
      verifyReplacement();
      if (
        developmentBindings(home, replacement.link, desired).snapshot !==
        loc.bindings?.snapshot
      )
        throw new Error("Heap bindings changed. Inspect again.");
    }
    const managed = configure(
      home,
      root,
      previousSafe,
      owned,
      uninstall ? [] : desired,
      undo,
      warnings,
    );
    checkEntries(loc, action);
    verifyReceipt(loc);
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
    if (replacement) {
      verifyReplacement();
      fs.symlinkSync(replacement.link, replacement.backup);
      undo.push(() => setLink(replacement.backup, replacement.link, undefined));
      warnings.push(
        "Original Heap link saved at " +
          replacement.backup +
          ". After uninstall, rename it back to " +
          entry +
          ".",
      );
    }
    if (launcher)
      publishLauncher(
        launcher,
        prefix,
        !!old && (action !== "repair" || !!stat(launcher)),
        uninstall,
        undo,
        launcher === entry ? replacement?.link : undefined,
      );
    if (launcher !== entry)
      publish(
        entry,
        replacement?.link ?? (old && target),
        uninstall ? undefined : target,
      );
    if (!uninstall) {
      const state: State = {
        format: 1,
        createdPrefix: loc.createdPrefix,
        home,
        prefix,
        binDir,
        launcher,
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

function verifyReceipt(loc: Location): void {
  directory(loc.prefix);
  directory(loc.versions);
  directory(loc.binDir);
  if (loc.launcher) directory(path.dirname(loc.launcher));
  const latest = load(loc.receipt, loc.home, loc.prefix);
  if (JSON.stringify(latest) !== JSON.stringify(loc.old))
    throw new Error("Installation changed. Inspect again.");
}

export function apply(
  loc: Location,
  action: string,
  desired: string[],
  warnings: string[],
): State | undefined {
  if (loc.conflict && !(action === "install" && loc.replacement))
    throw new Error(loc.conflict);
  if (!loc.old && action !== "install")
    throw new Error("No managed Heap installation");
  verifyReceipt(loc);
  writable(loc.prefix);
  if (loc.launcher) writable(path.dirname(loc.launcher));
  writable(loc.binDir);
  writable(loc.versions);
  fs.mkdirSync(loc.prefix, { recursive: true, mode: 0o700 });
  directory(loc.prefix);
  const lock = path.join(loc.prefix, ".heap-installer.lock");
  fs.mkdirSync(lock, { mode: 0o700 });
  try {
    verifyReceipt(loc);
    checkEntries(loc, action);
    if (contains(loc.prefix, loc.payload)) verifySelf(loc);
    if (
      !loc.old &&
      fs.readdirSync(loc.prefix).some((name) => name !== path.basename(lock))
    )
      throw new Error("Installation changed. Inspect again.");
    if (
      loc.old &&
      action !== "uninstall" &&
      (action !== "install" || desired.some((id) => !loc.old?.managed[id]))
    )
      preflightFileAtomic(loc.receipt);
    const hostLock = path.join(loc.home, ".heap-installer-hosts.lock");
    const touchesHosts =
      !!loc.bindings ||
      desired.length > 0 ||
      Object.keys(loc.old?.managed ?? {}).length > 0;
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
