import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface PersonalPackLock {
  release: () => void;
}

export const PERSONAL_LOCKS_DIR = ".locks";

const LOCK_TIMEOUT_MS = 10_000;
const EMPTY_LOCK_STALE_MS = 2_000;
const MAX_LOCK_FILE_BYTES = 4 * 1024;
const SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(4));
// eslint-disable-next-line no-control-regex -- intentional terminal control-char sanitization
const CONTROL_CHARS = /[\u0000-\u001f\u007f\u0080-\u009f]/g;

function sanitizeDiagnostic(value: string): string {
  return value.replace(CONTROL_CHARS, "?");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrorCode(error: unknown, code: string): boolean {
  return (
    error instanceof Error && (error as NodeJS.ErrnoException).code === code
  );
}

function lstatOrNull(targetPath: string): fs.Stats | null {
  try {
    return fs.lstatSync(targetPath);
  } catch (error) {
    if (isErrorCode(error, "ENOENT") || isErrorCode(error, "ENOTDIR")) {
      return null;
    }
    throw error;
  }
}

function ensureLocksDirectory(root: string, label: string): string {
  const locksDir = path.join(root, PERSONAL_LOCKS_DIR);
  let stat = lstatOrNull(locksDir);
  if (!stat) {
    try {
      fs.mkdirSync(locksDir, { mode: 0o700 });
    } catch (error) {
      if (!isErrorCode(error, "EEXIST")) throw error;
    }
    stat = fs.lstatSync(locksDir);
  }
  if (stat.isSymbolicLink()) {
    throw new Error(
      `Refusing symlink personal ${label} lock directory: ${locksDir}`,
    );
  }
  if (!stat.isDirectory()) {
    throw new Error(
      `Personal ${label} lock directory is not a directory: ${locksDir}`,
    );
  }
  return locksDir;
}

function sleepSync(ms: number): void {
  Atomics.wait(SLEEP_BUFFER, 0, 0, ms);
}

function createLockFile(lockPath: string, token: string): boolean {
  const content = `${JSON.stringify({
    pid: process.pid,
    token,
    createdAt: Date.now(),
  })}\n`;
  let fd: number | undefined;
  try {
    fd = fs.openSync(
      lockPath,
      fs.constants.O_WRONLY |
        fs.constants.O_CREAT |
        fs.constants.O_EXCL |
        (fs.constants.O_NOFOLLOW ?? 0),
      0o600,
    );
    fs.writeFileSync(fd, content, "utf-8");
    return true;
  } catch (error) {
    if (isErrorCode(error, "EEXIST")) return false;
    throw error;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close errors; the caller verifies the lock path.
      }
    }
  }
}

function readLockFile(lockPath: string, label: string): string | undefined {
  const stat = lstatOrNull(lockPath);
  if (!stat) return undefined;
  if (
    stat.isSymbolicLink() ||
    !stat.isFile() ||
    stat.nlink !== 1 ||
    stat.size > MAX_LOCK_FILE_BYTES
  ) {
    throw new Error(`Unsafe personal ${label} lock path: ${lockPath}`);
  }
  return fs.readFileSync(lockPath, "utf-8");
}

function inspectLockState(
  lockPath: string,
  label: string,
): "missing" | "held" | "stale" {
  const stat = lstatOrNull(lockPath);
  if (!stat) return "missing";
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1) {
    throw new Error(`Unsafe personal ${label} lock path: ${lockPath}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readLockFile(lockPath, label) ?? "") as unknown;
  } catch {
    parsed = undefined;
  }
  if (isRecord(parsed)) {
    const pid = parsed["pid"];
    if (typeof pid === "number" && Number.isSafeInteger(pid) && pid > 0) {
      let alive = true;
      try {
        process.kill(pid, 0);
      } catch (error) {
        if (isErrorCode(error, "ESRCH")) alive = false;
      }
      if (!alive) return "stale";
      return "held";
    }
  }
  if (stat.size > MAX_LOCK_FILE_BYTES) {
    throw new Error(`Unsafe personal ${label} lock path: ${lockPath}`);
  }
  if (Date.now() - stat.mtimeMs > EMPTY_LOCK_STALE_MS) return "stale";
  return "held";
}

function tryRemoveStaleLock(lockPath: string, label: string): void {
  const before = lstatOrNull(lockPath);
  if (!before) return;
  let state: "missing" | "held" | "stale";
  try {
    state = inspectLockState(lockPath, label);
  } catch {
    return;
  }
  if (state !== "stale") return;
  const after = lstatOrNull(lockPath);
  if (!after) return;
  if (
    after.dev !== before.dev ||
    after.ino !== before.ino ||
    after.isSymbolicLink() ||
    !after.isFile()
  ) {
    return;
  }
  try {
    fs.unlinkSync(lockPath);
  } catch (error) {
    if (!isErrorCode(error, "ENOENT")) throw error;
  }
}

export function acquirePersonalPackLock(
  root: string,
  id: string,
  label = "pack",
): PersonalPackLock {
  const locksDir = ensureLocksDirectory(root, label);
  const lockPath = path.join(locksDir, `${id}.lock`);
  const token = crypto.randomBytes(16).toString("hex");
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  for (;;) {
    if (createLockFile(lockPath, token)) {
      return {
        release: () => {
          let text: string | undefined;
          try {
            text = readLockFile(lockPath, label);
          } catch {
            return;
          }
          if (text === undefined) return;
          let parsed: unknown;
          try {
            parsed = JSON.parse(text) as unknown;
          } catch {
            return;
          }
          if (!isRecord(parsed) || parsed["token"] !== token) return;
          try {
            fs.unlinkSync(lockPath);
          } catch {
            // Best-effort release must not mask the operation result.
          }
        },
      };
    }
    const state = inspectLockState(lockPath, label);
    if (state === "missing") continue;
    if (state === "stale") {
      tryRemoveStaleLock(lockPath, label);
      continue;
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `Timed out waiting for personal ${label} lock for '${sanitizeDiagnostic(id)}'`,
      );
    }
    sleepSync(20);
  }
}
