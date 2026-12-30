import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { parseAllDocuments } from "yaml";

import {
  canPreserveReplacementMetadata,
  canUseTrustedMetadataHelper,
  captureFileAccessSnapshot,
  writeFileAtomic,
} from "../utils/atomic-write.js";

export type PreferenceKey = "testing_policy" | "task_mode";
type Preferences = Partial<Record<PreferenceKey, string>>;

const VALUES: Record<PreferenceKey, readonly string[]> = {
  testing_policy: ["normal", "focused"],
  task_mode: ["development", "learning", "discussion", "creative"],
};
const PROJECT_MARKERS = [
  "config.yaml",
  "workflow.md",
  "scripts",
  "spec",
  "tasks",
  "workspace",
  ".private",
];
const MAX_BYTES = 16 * 1024;
const LOCK_WAIT_MS = 5000;
const SLEEP_WORD = new Int32Array(new SharedArrayBuffer(4));

interface Location {
  home: string;
  homeStat: fs.BigIntStats;
  directory: string;
  directoryStat?: fs.BigIntStats;
}

interface LoadedPreferences {
  preferences: Preferences;
  stat?: fs.BigIntStats;
}

function unsafe(): never {
  throw new Error("Invalid or unsafe preference store");
}

function identityMatches(a: fs.BigIntStats, b: fs.BigIntStats): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

function fileMatches(a: fs.BigIntStats, b: fs.BigIntStats): boolean {
  return (
    identityMatches(a, b) &&
    a.mode === b.mode &&
    a.uid === b.uid &&
    a.gid === b.gid &&
    a.nlink === b.nlink &&
    a.size === b.size &&
    a.mtimeNs === b.mtimeNs &&
    a.ctimeNs === b.ctimeNs
  );
}

function entry(file: string): fs.BigIntStats | undefined {
  return fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
}

function ownUid(): bigint {
  const uid = process.geteuid?.();
  // Node cannot establish Windows ownership or reparse-point/ACL safety here.
  if (uid === undefined || process.platform === "win32") return unsafe();
  return BigInt(uid);
}

function checkDirectory(stat: fs.BigIntStats, privateDirectory: boolean): void {
  if (!stat.isDirectory() || stat.isSymbolicLink()) unsafe();
  const uid = ownUid();
  if (privateDirectory) {
    if (
      stat.uid !== uid ||
      (stat.mode & 0o077n) !== 0n ||
      (stat.mode & 0o500n) !== 0o500n
    )
      unsafe();
  } else {
    // Sticky system directories such as /tmp do not let unrelated users
    // replace entries they do not own. Other writable ancestors are unsafe.
    if ((stat.mode & 0o022n) !== 0n && (stat.mode & 0o1000n) === 0n) unsafe();
  }
}

function checkFile(stat: fs.BigIntStats): void {
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.nlink !== 1n ||
    stat.uid !== ownUid() ||
    (stat.mode & 0o077n) !== 0n ||
    (stat.mode & 0o400n) === 0n
  )
    unsafe();
}

function ancestors(directory: string): string[] {
  const result: string[] = [];
  for (let current = directory; ; current = path.dirname(current)) {
    result.push(current);
    if (current === path.dirname(current)) return result.reverse();
  }
}

/** Check the storage location, never the caller's current project. */
function locate(): Location {
  const home = os.homedir();
  if (!path.isAbsolute(home) || path.resolve(home) !== home) return unsafe();
  const chain = ancestors(home);
  const uid = ownUid();
  const systemOwner = entry(chain[0])?.uid;
  if (systemOwner === undefined) return unsafe();

  for (let index = 0; index < chain.length; index += 1) {
    const current = chain[index];
    const stat = entry(current);
    if (!stat) return unsafe();
    checkDirectory(stat, false);
    if (stat.uid !== uid && stat.uid !== systemOwner) return unsafe();
    if (current === home && stat.uid !== uid) return unsafe();
    const gitPath = path.join(current, ".git");
    const git = entry(gitPath);
    if (git) {
      // Some sandboxes mount a read-only, empty .git placeholder in /tmp.
      // It is not a Git directory and cannot contain a worktree's metadata.
      const emptyPlaceholder =
        current !== home &&
        (stat.mode & 0o1000n) !== 0n &&
        git.isDirectory() &&
        !git.isSymbolicLink() &&
        (git.mode & 0o222n) === 0n &&
        fs.readdirSync(gitPath).length === 0;
      if (!emptyPlaceholder) return unsafe();
    }

    // Do not place preferences inside Heap's private project storage either.
    if (
      path.basename(current) === ".heap" &&
      chain[index + 1] !== undefined &&
      path.basename(chain[index + 1]) === "projects"
    )
      unsafe();

    for (const name of [".heap", ".trellis"]) {
      const candidate = path.join(current, name);
      const candidateStat = entry(candidate);
      if (!candidateStat) continue;
      if (!candidateStat.isDirectory() || candidateStat.isSymbolicLink())
        return unsafe();
      if (current === home && name === ".heap")
        checkDirectory(candidateStat, true);
      if (
        PROJECT_MARKERS.some(
          (marker) => entry(path.join(candidate, marker)) !== undefined,
        )
      )
        unsafe();
      if (
        current === home &&
        name === ".heap" &&
        [".git", ".heap", ".trellis"].some(
          (marker) => entry(path.join(candidate, marker)) !== undefined,
        )
      )
        unsafe();
    }
  }

  // A linked component cannot silently move the store across the checked boundary.
  if (fs.realpathSync(home) !== home) return unsafe();
  const homeStat = entry(home);
  if (homeStat?.uid !== uid) return unsafe();
  const directory = path.join(home, ".heap");
  return { home, homeStat, directory, directoryStat: entry(directory) };
}

function sameHome(expected: Location): Location {
  const current = locate();
  if (
    current.home !== expected.home ||
    !identityMatches(expected.homeStat, current.homeStat)
  )
    unsafe();
  return current;
}

function sameLocation(expected: Location): void {
  const current = sameHome(expected);
  if (
    !expected.directoryStat ||
    !current.directoryStat ||
    !identityMatches(expected.directoryStat, current.directoryStat)
  )
    unsafe();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateValue(
  key: unknown,
  value: unknown,
  allowReset: boolean,
): asserts key is PreferenceKey {
  if (key !== "testing_policy" && key !== "task_mode") unsafe();
  if (allowReset && value === null) return;
  if (typeof value !== "string" || !VALUES[key].includes(value)) unsafe();
}

function parsePreferences(text: string): Preferences {
  const data: unknown = JSON.parse(text);
  // JSON.parse alone silently accepts duplicate keys, including escaped names.
  const documents = parseAllDocuments(text, {
    schema: "core",
    uniqueKeys: true,
    strict: true,
    merge: false,
    prettyErrors: false,
  });
  if (
    documents.length !== 1 ||
    documents[0]?.errors.length !== 0 ||
    documents[0]?.warnings.length !== 0 ||
    !isRecord(data) ||
    Object.keys(data).length !== 2 ||
    data.schemaVersion !== 1 ||
    !isRecord(data.preferences)
  )
    return unsafe();

  const preferences: Preferences = {};
  for (const [key, value] of Object.entries(data.preferences)) {
    validateValue(key, value, false);
    preferences[key] = value as string;
  }
  return preferences;
}

function load(directory: string): LoadedPreferences {
  const target = path.join(directory, "preferences.json");
  const initial = entry(target);
  if (!initial) return { preferences: {} };
  checkFile(initial);
  if (initial.size > BigInt(MAX_BYTES)) return unsafe();
  const fd = fs.openSync(
    target,
    fs.constants.O_RDONLY |
      (fs.constants.O_NOFOLLOW ?? 0) |
      (fs.constants.O_NONBLOCK ?? 0),
  );
  try {
    const opened = fs.fstatSync(fd, { bigint: true });
    if (!fileMatches(initial, opened)) return unsafe();
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const count = fs.readSync(
        fd,
        buffer,
        length,
        buffer.length - length,
        null,
      );
      if (count === 0) break;
      length += count;
    }
    const bytes = buffer.subarray(0, length);
    const after = fs.fstatSync(fd, { bigint: true });
    const current = entry(target);
    if (
      bytes.length > MAX_BYTES ||
      !current ||
      !fileMatches(opened, after) ||
      !fileMatches(after, current)
    )
      return unsafe();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { preferences: parsePreferences(text), stat: after };
  } finally {
    fs.closeSync(fd);
  }
}

function openDirectory(location: Location): { fd: number; path: string } {
  if (!location.directoryStat) return unsafe();
  const fd = fs.openSync(
    location.directory,
    fs.constants.O_RDONLY |
      (fs.constants.O_DIRECTORY ?? 0) |
      (fs.constants.O_NOFOLLOW ?? 0),
  );
  try {
    const stat = fs.fstatSync(fd, { bigint: true });
    checkDirectory(stat, true);
    if (!identityMatches(location.directoryStat, stat)) return unsafe();
    const procPath = `/proc/self/fd/${fd}`;
    return {
      fd,
      path:
        process.platform === "linux" && fs.existsSync(procPath)
          ? procPath
          : location.directory,
    };
  } catch (error) {
    fs.closeSync(fd);
    throw error;
  }
}

function createDirectory(location: Location): Location {
  const fd = fs.openSync(
    location.home,
    fs.constants.O_RDONLY |
      (fs.constants.O_DIRECTORY ?? 0) |
      (fs.constants.O_NOFOLLOW ?? 0),
  );
  try {
    const opened = fs.fstatSync(fd, { bigint: true });
    if (!identityMatches(opened, location.homeStat)) return unsafe();
    const current = sameHome(location);
    if (!current.directoryStat) {
      const procPath = `/proc/self/fd/${fd}`;
      const parent =
        process.platform === "linux" && fs.existsSync(procPath)
          ? procPath
          : location.home;
      try {
        fs.mkdirSync(path.join(parent, ".heap"), { mode: 0o700 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    return sameHome(location);
  } finally {
    fs.closeSync(fd);
  }
}

function acquireLock(
  directory: string,
  location: Location,
): { fd: number; path: string; stat: fs.BigIntStats } {
  const lock = path.join(directory, ".preferences.lock");
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (true) {
    sameLocation(location);
    try {
      const fd = fs.openSync(
        lock,
        fs.constants.O_WRONLY |
          fs.constants.O_CREAT |
          fs.constants.O_EXCL |
          (fs.constants.O_NOFOLLOW ?? 0),
        0o600,
      );
      let stat: fs.BigIntStats | undefined;
      try {
        stat = fs.fstatSync(fd, { bigint: true });
        checkFile(stat);
        return { fd, path: lock, stat };
      } catch (error) {
        try {
          const current = entry(lock);
          if (
            stat &&
            current &&
            identityMatches(stat, current) &&
            current.nlink === 1n
          )
            fs.unlinkSync(lock);
        } catch {
          // Leave an unidentifiable or inaccessible entry untouched.
        }
        fs.closeSync(fd);
        throw error;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const existing = entry(lock);
    if (existing) checkFile(existing);
    if (Date.now() >= deadline) return unsafe();
    Atomics.wait(SLEEP_WORD, 0, 0, 20);
  }
}

function releaseLock(lock: {
  fd: number;
  path: string;
  stat: fs.BigIntStats;
}): void {
  try {
    const current = entry(lock.path);
    if (
      !current ||
      !identityMatches(current, lock.stat) ||
      current.nlink !== 1n
    )
      return unsafe();
    fs.unlinkSync(lock.path);
  } finally {
    fs.closeSync(lock.fd);
  }
}

function createFile(
  directory: string,
  target: string,
  text: string,
  location: Location,
): void {
  const temporary = path.join(directory, `.preferences-${randomUUID()}.tmp`);
  let fd: number | undefined;
  let opened: fs.BigIntStats | undefined;
  try {
    fd = fs.openSync(
      temporary,
      fs.constants.O_WRONLY |
        fs.constants.O_CREAT |
        fs.constants.O_EXCL |
        (fs.constants.O_NOFOLLOW ?? 0),
      0o600,
    );
    opened = fs.fstatSync(fd, { bigint: true });
    checkFile(opened);
    fs.writeFileSync(fd, text);
    const current = entry(temporary);
    if (!current || !identityMatches(opened, current) || current.nlink !== 1n)
      unsafe();
    sameLocation(location);
    // link is an exclusive publication: a concurrently created target wins.
    fs.linkSync(temporary, target);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (opened) {
      const current = entry(temporary);
      if (current && identityMatches(opened, current)) fs.unlinkSync(temporary);
      else if (current) unsafe();
    }
  }
}

/** Read only on explicit request; a missing store never creates files or locks. */
export function readPreferences(): Preferences {
  try {
    const location = locate();
    if (!location.directoryStat) return {};
    const directory = openDirectory(location);
    try {
      sameLocation(location);
      const result = load(directory.path).preferences;
      sameLocation(location);
      return result;
    } finally {
      fs.closeSync(directory.fd);
    }
  } catch {
    return unsafe();
  }
}

/** Update one key, re-reading under an exclusive cross-process lock. */
export function updatePreference(
  key: PreferenceKey,
  value: string | null,
): { before: string | null; after: string | null; changed: boolean } {
  try {
    validateValue(key, value, true);
    let location = locate();
    const initial = location.directoryStat ? readPreferences() : {};
    const before = initial[key] ?? null;
    if (before === value) return { before, after: value, changed: false };
    if (
      !canPreserveReplacementMetadata(
        location.directoryStat ? location.directory : location.home,
      )
    )
      unsafe();
    if (!canUseTrustedMetadataHelper()) unsafe();

    if (!location.directoryStat) {
      location = createDirectory(location);
    }
    const directory = openDirectory(location);
    try {
      sameLocation(location);
      if (!canPreserveReplacementMetadata(directory.path)) unsafe();
      if (!canUseTrustedMetadataHelper()) unsafe();
      const lock = acquireLock(directory.path, location);
      try {
        sameLocation(location);
        const current = load(directory.path);
        const oldValue = current.preferences[key] ?? null;
        if (oldValue === value)
          return { before: oldValue, after: value, changed: false };
        if (value === null) {
          if (key === "testing_policy")
            delete current.preferences.testing_policy;
          else delete current.preferences.task_mode;
        } else current.preferences[key] = value;
        const text = `${JSON.stringify({ schemaVersion: 1, preferences: current.preferences }, null, 2)}\n`;
        const target = path.join(directory.path, "preferences.json");
        sameLocation(location);
        if (current.stat) {
          const access = captureFileAccessSnapshot(target, {
            trustedSystemPython: true,
          });
          if (
            access.identity.dev !== current.stat.dev ||
            access.identity.ino !== current.stat.ino ||
            access.identity.size !== current.stat.size ||
            access.identity.mtimeNs !== current.stat.mtimeNs ||
            access.identity.ctimeNs !== current.stat.ctimeNs
          )
            unsafe();
          sameLocation(location);
          writeFileAtomic(target, text, {
            requireExisting: true,
            expectedIdentity: access.identity,
            expectedAccessFingerprint: access.fingerprint,
            trustedSystemPython: true,
          });
        } else {
          createFile(directory.path, target, text, location);
        }
        sameLocation(location);
        return { before: oldValue, after: value, changed: true };
      } finally {
        releaseLock(lock);
      }
    } finally {
      fs.closeSync(directory.fd);
    }
  } catch {
    return unsafe();
  }
}
