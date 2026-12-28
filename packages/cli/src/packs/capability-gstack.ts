import { spawnSync } from "node:child_process";
import { chmodSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import {
  assertSha256,
  atomicWriteFile,
  capabilityDir,
  cleanupStagingDir,
  downloadToFile,
  ensureDir,
  extractTarGz,
  findExtractedRoot,
  hasValidInstalledMarker,
  installOwnedStagingDir,
  isExecutable,
  makeOwnedStagingDir,
  pathExists,
  readMarker,
  runChecked,
  sha256File,
  writeMarker,
  type CapabilityAdapter,
  type ProbeResult,
} from "./capability-common.js";

const GSTACK_ID = "gstack";
const GSTACK_VERSION = "09b19ebef0fdc27fa24251459a1b30035416491e";
const GSTACK_SOURCE = "https://github.com/garrytan/gstack";
const GSTACK_ARCHIVE_URL = `https://codeload.github.com/garrytan/gstack/tar.gz/${GSTACK_VERSION}`;
const GSTACK_ARCHIVE_SHA256 =
  "b0d960cd707ce380b1481d923ff2af4841330da606f517158fe50fee1ffb3b65";

const GSTACK_ALLOWED_SYMLINK_EXCLUDES = [
  `gstack-${GSTACK_VERSION}/bin/gstack-redact-prepush`,
  `gstack-${GSTACK_VERSION}/connect-chrome`,
] as const;

const BUN_VERSION = "1.5.0";
const BUN_NPM_PKG = "@oven/bun-linux-x64";
const BUN_NPM_TARBALL_URL = `https://registry.npmjs.org/${BUN_NPM_PKG}/-/bun-linux-x64-${BUN_VERSION}.tgz`;
// npm dist.integrity sha512-... (base64). We verify by SHA256 of tarball bytes? The source gave
// dist.integrity sha512. Better verify sha512 for the bootstrap tarball to be precise.
// But our common helper uses sha256. We'll handle sha512 here.
const BUN_NPM_INTEGRITY_SHA512_BASE64 =
  "D42dKQKqEJGGJ7ECSHkF8BV2M/nTP6ZJPr1p1ph3LHo79R4WPicLRDewd9O7yLRnExExNmr033YebWE8INHAPg==";

import { createHash } from "node:crypto";

function sha512Buffer(buf: Uint8Array): string {
  const hash = createHash("sha512");
  hash.update(buf);
  return hash.digest("base64");
}

function assertSha512Base64(
  actual: string,
  expected: string,
  label: string,
): void {
  if (actual !== expected) {
    throw new Error(
      `SHA512 integrity mismatch for ${label}: expected ${expected}, got ${actual}`,
    );
  }
}

function gstackDir(): string {
  return capabilityDir(GSTACK_ID, GSTACK_VERSION);
}

function gstackSrcDir(): string {
  return path.join(gstackDir(), "src");
}

function gstackRepoRoot(): string | null {
  const src = gstackSrcDir();
  if (!pathExists(src)) return null;
  return findExtractedRoot(src);
}

function bunToolDir(): string {
  return path.join(gstackDir(), "_tools", "bun", BUN_VERSION);
}

function bunBinPath(): string {
  return path.join(bunToolDir(), "bun");
}

function isolatedHome(): string {
  return path.join(gstackDir(), "home");
}

function browseStateFile(): string {
  return path.join(gstackDir(), "state", "browse.json");
}

function wrapperPath(): string {
  return path.join(gstackDir(), "bin", "gstack-browse");
}

function isLinuxX64(): boolean {
  return process.platform === "linux" && process.arch === "x64";
}

function findSystemBun(): string | null {
  const r = spawnSync("which", ["bun"], { encoding: "utf-8" });
  if (r.status !== 0) return null;
  const p = (r.stdout || "").trim().split(/\r?\n/).find(Boolean);
  return p ?? null;
}

function resolveBun(): string | null {
  const local = bunBinPath();
  if (isExecutable(local)) return local;
  const sys = findSystemBun();
  if (sys && isExecutable(sys)) return sys;
  return null;
}

function discoverChromium(): string | null {
  const envPath = process.env.GSTACK_CHROMIUM_PATH?.trim();
  if (envPath && isExecutable(envPath)) return envPath;

  const cacheRoots = [path.join(homedir(), ".cache", "ms-playwright")];
  const candidates: string[] = [];
  for (const root of cacheRoots) {
    if (!pathExists(root)) continue;
    let entries: string[] = [];
    try {
      entries = readdirSync(root);
    } catch {
      continue;
    }
    entries.sort().reverse();
    for (const entry of entries) {
      const full = path.join(root, entry);
      if (entry.startsWith("chromium-")) {
        candidates.push(path.join(full, "chrome-linux", "chrome"));
        candidates.push(path.join(full, "chrome-linux64", "chrome"));
        candidates.push(
          path.join(full, "chrome-linux", "chrome-headless-shell"),
        );
      }
      if (entry.startsWith("chromium_headless_shell-")) {
        candidates.push(
          path.join(
            full,
            "chrome-headless-shell-linux64",
            "chrome-headless-shell",
          ),
        );
        candidates.push(
          path.join(full, "chrome-linux", "chrome-headless-shell"),
        );
      }
      if (entry.includes("chrome")) {
        candidates.push(path.join(full, "chrome-linux", "chrome"));
      }
    }
  }
  for (const c of candidates) {
    if (isExecutable(c)) return c;
  }
  return null;
}

function hasNodeModules(repoRoot: string): boolean {
  return pathExists(path.join(repoRoot, "node_modules"));
}

function hasRequiredPlaywright(repoRoot: string): boolean {
  return (
    pathExists(
      path.join(repoRoot, "node_modules", "playwright", "package.json"),
    ) ||
    pathExists(
      path.join(repoRoot, "node_modules", "playwright-core", "package.json"),
    )
  );
}

function wrapperContent(bunPath: string, repoRoot: string): string {
  // Wrapper uses isolated BROWSE_STATE_FILE and discovered/provided chromium.
  // Does not modify host config. Supports GSTACK_CHROMIUM_PATH override.
  const browseCli = path.join(repoRoot, "browse", "src", "cli.ts");
  const stateFile = browseStateFile();
  const stateDir = path.dirname(stateFile);
  const home = isolatedHome();
  const bunDir = path.dirname(bunPath);
  return `#!/usr/bin/env bash
set -euo pipefail
export HOME=${shellQuote(home)}
export PATH=${shellQuote(bunDir)}:"$PATH"
export BROWSE_STATE_FILE=\${BROWSE_STATE_FILE:-${shellQuote(stateFile)}}
if [ -z "\${GSTACK_CHROMIUM_PATH:-}" ]; then
  for c in ${shellQuote(path.join(homedir(), ".cache", "ms-playwright"))}/chromium-*/chrome-linux/chrome \
           ${shellQuote(path.join(homedir(), ".cache", "ms-playwright"))}/chromium-*/chrome-linux64/chrome \
           ${shellQuote(path.join(homedir(), ".cache", "ms-playwright"))}/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell \
           ${shellQuote(path.join(homedir(), ".cache", "ms-playwright"))}/chromium_headless_shell-*/chrome-linux/chrome-headless-shell; do
    if [ -x "$c" ]; then export GSTACK_CHROMIUM_PATH="$c"; break; fi
  done
fi
mkdir -p ${shellQuote(stateDir)}
exec ${shellQuote(bunPath)} ${shellQuote(browseCli)} "$@"
`;
}

function shellQuote(s: string): string {
  return "'" + s.replace(/'/g, "'\"'\"'") + "'";
}

function writeWrapper(bunPath: string, repoRoot: string): void {
  ensureDir(path.dirname(wrapperPath()));
  ensureDir(path.dirname(browseStateFile()));
  ensureDir(isolatedHome());
  atomicWriteFile(wrapperPath(), wrapperContent(bunPath, repoRoot));
  chmodSync(wrapperPath(), 0o755);
}

async function ensureBunInstalled(): Promise<string> {
  const existing = resolveBun();
  if (existing) return existing;

  if (!isLinuxX64()) {
    throw new Error(
      `gstack requires bun. No bun found and automatic bootstrap is only supported on Linux x64 (current: ${process.platform}/${process.arch}). Install bun ${BUN_VERSION} manually or provide it on PATH.`,
    );
  }

  ensureDir(bunToolDir());
  const archive = path.join(bunToolDir(), "bun-linux-x64.tgz");
  const res = await fetch(BUN_NPM_TARBALL_URL, {
    redirect: "follow",
    signal: AbortSignal.timeout(120_000),
    headers: { "user-agent": "heap-pack-loader" },
  });
  if (!res.ok) {
    throw new Error(
      `Failed to download bun bootstrap: ${res.status} ${res.statusText} (${BUN_NPM_TARBALL_URL})`,
    );
  }
  const body = new Uint8Array(await res.arrayBuffer());
  assertSha512Base64(
    sha512Buffer(body),
    BUN_NPM_INTEGRITY_SHA512_BASE64,
    `bun ${BUN_VERSION} (${BUN_NPM_PKG})`,
  );

  writeFileSync(archive, body);

  const extractDir = path.join(bunToolDir(), "extract");
  const staging = makeOwnedStagingDir(bunToolDir(), "extract");
  try {
    extractTarGz(archive, staging, `bun ${BUN_VERSION}`);
    const stagedCandidate = path.join(staging, "package", "bin", "bun");
    if (!pathExists(stagedCandidate)) {
      throw new Error(
        `Bun bootstrap archive did not contain package/bin/bun at ${stagedCandidate}`,
      );
    }
    installOwnedStagingDir(staging, extractDir, {
      id: GSTACK_ID,
      version: GSTACK_VERSION,
      expectedParent: bunToolDir(),
      hasTrustedMarker: false,
    });
  } catch (err) {
    cleanupStagingDir(staging, bunToolDir());
    throw err;
  }

  const bunCandidate = path.join(extractDir, "package", "bin", "bun");
  if (!pathExists(bunCandidate)) {
    throw new Error(
      `Bun bootstrap archive did not contain package/bin/bun at ${bunCandidate}`,
    );
  }
  const target = bunBinPath();
  writeFileSync(target, readFileSync(bunCandidate));
  chmodSync(target, 0o755);
  if (!isExecutable(target)) {
    throw new Error(`Bootstrapped bun is not executable: ${target}`);
  }
  return target;
}

async function probe(): Promise<ProbeResult> {
  const marker = readMarker(GSTACK_ID, GSTACK_VERSION);
  const repoRoot = gstackRepoRoot();
  const wrapper = wrapperPath();
  const bun = resolveBun();
  const chromium = discoverChromium();

  const missing: string[] = [];
  if (!marker) missing.push("install marker");
  if (marker && marker["archiveSha256"] !== GSTACK_ARCHIVE_SHA256)
    missing.push("marker archive SHA256 mismatch");
  if (!repoRoot) missing.push(`extracted source at ${gstackSrcDir()}`);
  if (repoRoot && !pathExists(path.join(repoRoot, "browse", "src", "cli.ts"))) {
    missing.push("browse/src/cli.ts");
  }
  if (repoRoot && !hasNodeModules(repoRoot)) {
    missing.push("node_modules (run install)");
  } else if (repoRoot && !hasRequiredPlaywright(repoRoot)) {
    missing.push("playwright dependency (run locked bun install)");
  }
  if (!bun) {
    missing.push(
      isLinuxX64()
        ? `bun ${BUN_VERSION} (auto-bootstrap available on Linux x64)`
        : `bun ${BUN_VERSION} on PATH (auto-bootstrap unsupported on ${process.platform}/${process.arch})`,
    );
  }
  if (!wrapper || !isExecutable(wrapper))
    missing.push(`wrapper ${wrapperPath()}`);
  if (!chromium) {
    missing.push(
      "Chromium (set GSTACK_CHROMIUM_PATH or install Playwright Chromium under ~/.cache/ms-playwright)",
    );
  }

  if (missing.length > 0) {
    return {
      ready: false,
      detail: `gstack not ready: missing ${missing.join("; ")}. Source: ${GSTACK_SOURCE}@${GSTACK_VERSION}. Target: ${gstackDir()}`,
    };
  }

  if (!repoRoot || !bun || !chromium) {
    return {
      ready: false,
      detail: `gstack not ready: missing ${missing.join("; ")}. Source: ${GSTACK_SOURCE}@${GSTACK_VERSION}. Target: ${gstackDir()}`,
    };
  }

  const detail = [
    `gstack ready.`,
    `Source: ${GSTACK_SOURCE}@${GSTACK_VERSION}.`,
    `Repo: ${repoRoot}.`,
    `Bun: ${bun}.`,
    `Chromium: ${chromium}.`,
    `Browse CLI: ${path.join(repoRoot, "browse", "src", "cli.ts")}.`,
    `Wrapper: ${wrapper} (sets isolated BROWSE_STATE_FILE/HOME, respects GSTACK_CHROMIUM_PATH).`,
    `Invocation: ${wrapper} <command>  (e.g. ${wrapper} goto about:blank)`,
  ].join(" ");
  return { ready: true, detail };
}

async function install(): Promise<void> {
  const dir = gstackDir();
  ensureDir(dir);

  const current = await probe();
  if (current.ready) {
    const existingBun = resolveBun();
    const existingRoot = gstackRepoRoot();
    if (existingBun && existingRoot) {
      writeWrapper(existingBun, existingRoot);
    }
    return;
  }

  // 1) Ensure source is present.
  const srcDir = gstackSrcDir();
  let repoRoot = gstackRepoRoot();
  const marker = readMarker(GSTACK_ID, GSTACK_VERSION);
  const archive = path.join(dir, "archive.tar.gz");
  const hasTrustedArchive =
    pathExists(archive) && sha256File(archive) === GSTACK_ARCHIVE_SHA256;
  const needsExtract =
    !repoRoot ||
    marker?.["archiveSha256"] !== GSTACK_ARCHIVE_SHA256 ||
    !pathExists(path.join(repoRoot, "browse", "src", "cli.ts"));

  if (needsExtract) {
    if (!hasTrustedArchive) {
      await downloadToFile(
        GSTACK_ARCHIVE_URL,
        archive,
        GSTACK_ARCHIVE_SHA256,
        GSTACK_ID,
      );
    }
    assertSha256(
      sha256File(archive),
      GSTACK_ARCHIVE_SHA256,
      `${GSTACK_ID} archive`,
    );
    const staging = makeOwnedStagingDir(dir, "src");
    try {
      extractTarGz(archive, staging, GSTACK_ID, {
        excludeSymlinkPaths: GSTACK_ALLOWED_SYMLINK_EXCLUDES,
      });
      const extracted = findExtractedRoot(staging);
      if (!pathExists(path.join(extracted, "browse", "src", "cli.ts"))) {
        throw new Error(
          `gstack browse entrypoint missing in archive: ${path.join(extracted, "browse", "src", "cli.ts")}`,
        );
      }
      installOwnedStagingDir(staging, srcDir, {
        id: GSTACK_ID,
        version: GSTACK_VERSION,
        expectedParent: dir,
        hasTrustedMarker: hasValidInstalledMarker(GSTACK_ID, GSTACK_VERSION),
      });
    } catch (err) {
      cleanupStagingDir(staging, dir);
      throw err;
    }
    repoRoot = gstackRepoRoot();
  }
  if (!repoRoot) throw new Error("gstack extraction produced no repo root");
  if (!pathExists(path.join(repoRoot, "browse", "src", "cli.ts"))) {
    throw new Error(
      `gstack browse entrypoint missing: ${path.join(repoRoot, "browse", "src", "cli.ts")}`,
    );
  }

  // 2) Ensure bun.
  const bun = await ensureBunInstalled();

  // 3) Install deps in isolated home.
  const home = isolatedHome();
  ensureDir(home);
  ensureDir(path.join(dir, "state"));

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    XDG_CACHE_HOME: path.join(home, ".cache"),
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_DATA_HOME: path.join(home, ".local", "share"),
    npm_config_cache: path.join(home, ".npm"),
    BUN_INSTALL: path.join(home, ".bun"),
    BROWSE_STATE_FILE: browseStateFile(),
  };
  if (process.env.GSTACK_CHROMIUM_PATH) {
    env.GSTACK_CHROMIUM_PATH = process.env.GSTACK_CHROMIUM_PATH;
  }

  if (!hasNodeModules(repoRoot) || !hasRequiredPlaywright(repoRoot)) {
    runChecked(bun, ["install", "--frozen-lockfile", "--ignore-scripts"], {
      cwd: repoRoot,
      env,
      label: "gstack bun install",
      timeout: 300_000,
    });
  }

  // 4) Write wrapper.
  writeWrapper(bun, repoRoot);

  // 5) Marker.
  writeMarker(GSTACK_ID, GSTACK_VERSION, {
    archiveUrl: GSTACK_ARCHIVE_URL,
    archiveSha256: GSTACK_ARCHIVE_SHA256,
    source: GSTACK_SOURCE,
    target: gstackDir(),
    repoRoot,
    bun,
    wrapper: wrapperPath(),
    installedAt: new Date().toISOString(),
  });

  // Post-install verification; caller also rechecks.
  const after = await probe();
  if (!after.ready) {
    // If the only missing thing is chromium, give a clear actionable error.
    throw new Error(`gstack installed but not ready: ${after.detail}`);
  }
}

export function createGstackCapability(): CapabilityAdapter {
  return {
    id: GSTACK_ID,
    version: GSTACK_VERSION,
    source: GSTACK_SOURCE,
    get target() {
      return `${gstackDir()} (isolated cache; bootstraps pinned Bun ${BUN_VERSION} on Linux x64 when missing; runs bun install --frozen-lockfile --ignore-scripts for locked dependencies)`;
    },
    probe,
    install,
  };
}
