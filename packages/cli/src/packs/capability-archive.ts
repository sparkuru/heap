import path from "node:path";
import {
  assertSha256,
  capabilityDir,
  cleanupStagingDir,
  downloadToFile,
  ensureDir,
  extractTarGz,
  findExtractedRoot,
  hasValidInstalledMarker,
  installOwnedStagingDir,
  isPathInside,
  makeOwnedStagingDir,
  pathExists,
  readMarker,
  sha256File,
  writeMarker,
  type CapabilityAdapter,
  type ProbeResult,
} from "./capability-common.js";

export interface ArchiveCapabilitySpec {
  id: string;
  version: string; // pinned commit
  source: string;
  archiveUrl: string;
  archiveSha256: string;
  /** Paths relative to extracted repo root that must exist when ready. */
  requiredPaths: string[];
  /** Human description of what target is. */
  target: string | (() => string);
  /** Build the detail string shown to agent/user. */
  detail: (root: string) => string;
}

export function createArchiveCapability(
  spec: ArchiveCapabilitySpec,
): CapabilityAdapter {
  const rootDir = (): string => {
    return path.join(capabilityDir(spec.id, spec.version), "src");
  };

  const extractedRepoRoot = (): string | null => {
    const src = rootDir();
    if (!pathExists(src)) return null;
    return findExtractedRoot(src);
  };

  const requiredPresent = (repoRoot: string): string | null => {
    for (const rel of spec.requiredPaths) {
      const full = path.resolve(repoRoot, rel);
      if (!isPathInside(repoRoot, full)) return `invalid required path: ${rel}`;
      if (!pathExists(full)) return `missing required path: ${full}`;
    }
    return null;
  };

  const resolveTarget = (): string =>
    typeof spec.target === "function" ? spec.target() : spec.target;

  const probe = async (): Promise<ProbeResult> => {
    const target = resolveTarget();
    const marker = readMarker(spec.id, spec.version);
    if (!marker) {
      return {
        ready: false,
        detail: `Not installed. Expected ${target} (source ${spec.source}@${spec.version}).`,
      };
    }
    if (marker["archiveSha256"] !== spec.archiveSha256) {
      return {
        ready: false,
        detail: `Installed marker SHA256 mismatch for ${spec.id}; reinstall required.`,
      };
    }
    const repoRoot = extractedRepoRoot();
    if (!repoRoot) {
      return {
        ready: false,
        detail: `Missing extracted source at ${rootDir()}.`,
      };
    }
    const missing = requiredPresent(repoRoot);
    if (missing) {
      return { ready: false, detail: `Incomplete install: ${missing}` };
    }
    return { ready: true, detail: spec.detail(repoRoot) };
  };

  const install = async (): Promise<void> => {
    const dir = capabilityDir(spec.id, spec.version);
    const src = rootDir();
    const archive = path.join(dir, "archive.tar.gz");
    ensureDir(dir);

    const current = await probe();
    if (current.ready) return;

    await downloadToFile(spec.archiveUrl, archive, spec.archiveSha256, spec.id);
    const actual = sha256File(archive);
    assertSha256(actual, spec.archiveSha256, `${spec.id} archive`);

    const staging = makeOwnedStagingDir(dir, "src");
    try {
      extractTarGz(archive, staging, spec.id);
      const repoRoot = findExtractedRoot(staging);
      const missing = requiredPresent(repoRoot);
      if (missing) {
        throw new Error(`Install incomplete for ${spec.id}: ${missing}`);
      }
      installOwnedStagingDir(staging, src, {
        id: spec.id,
        version: spec.version,
        expectedParent: dir,
        hasTrustedMarker: hasValidInstalledMarker(spec.id, spec.version),
      });
    } catch (err) {
      cleanupStagingDir(staging, dir);
      throw err;
    }

    const repoRoot = extractedRepoRoot();
    if (!repoRoot) {
      throw new Error(`Extraction produced no root for ${spec.id}`);
    }

    writeMarker(spec.id, spec.version, {
      archiveUrl: spec.archiveUrl,
      archiveSha256: spec.archiveSha256,
      source: spec.source,
      target: resolveTarget(),
      repoRoot,
      installedAt: new Date().toISOString(),
    });

    const after = await probe();
    if (!after.ready) {
      throw new Error(
        `Post-install probe failed for ${spec.id}: ${after.detail}`,
      );
    }
  };

  return {
    id: spec.id,
    version: spec.version,
    source: spec.source,
    get target(): string {
      return resolveTarget();
    },
    probe,
    install,
  };
}
