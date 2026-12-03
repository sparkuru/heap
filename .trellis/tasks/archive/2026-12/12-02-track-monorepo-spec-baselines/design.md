# Per-package remote spec ownership

## Boundary

Per-package remote downloads and top-level registry downloads are separate control-flow branches. The current top-level receipt update is guarded by `useRemoteTemplate`; per-package success is recorded separately in `remoteSpecPackages`. The workflow hash helper intentionally excludes user spec directories. Verify this combination through a real init path before selecting an implementation.

## Design direction

Track the concrete files actually created or overwritten by each successful per-package download, with separate handling for skip and append. The fetcher skips the whole destination, copies only missing files for append, and replaces the whole destination on overwrite. Snapshot only the relevant package destination before append; after a successful skip into a new directory or overwrite, the destination's files are the files installed. Refuse append through a directly symlinked package root before the snapshot; skip remains a no-op. Do not walk skipped destinations or unrelated spec directories. Preserve any old baseline or intentional absence for untouched files.

Hashes alone are not source identities: [the collision reproduction](research/baseline.md) proves that adding plain hashes can make the existing global registry update automatically replace a package file with an unrelated source. Extend the existing version-2 receipt with an optional set of package-spec directory roots alongside the normal hash dictionary. Preserve those roots across receipt rewrites, including when all recorded files are deleted, and clear them when an explicitly selected top-level registry replaces or recreates the whole spec tree. Exclude global-registry update candidates under those roots, including identical, deleted, newly introduced and locally modified paths. Appending a global template inside a marked package root does not establish a safe future update source for the mixed directory; it remains conservatively excluded. This records ownership and baselines without inventing package-source refresh semantics or modifying `config.yaml`.

When a subsequent top-level overwrite replaces the spec tree, package files from the earlier stage no longer belong to their former package source; a top-level append leaves earlier package files intact and should not claim them. Process both sources into a single receipt update reflecting the final successful writers. Preserve the existing top-level download behavior, including its explicit overwrite semantics, rather than redefining registry selection in this task.

Old CLI versions do not understand the new marker and can discard it when rewriting the receipt; they must not be claimed to protect this new distinction. Existing receipts without markers keep their previous behavior because their original sources cannot be inferred reliably. Document this compatibility boundary; no guessed migration or source auto-refresh.

An independent pre-existing nested-symlink escape in remote template copying was reproduced during review. It is tracked as P1 in [the dedicated task](../../../12-03-guard-remote-spec-symlinks/prd.md); the direct-root guard here is not a complete fix for that issue.

## Validation

Use temporary monorepos and actual init paths with no later top-level download. Cover fresh installs, existing edited and untracked specs, append/skip/overwrite, multiple packages, repeated init and update classification. Run manifest ownership and uninstall regressions after the #620 fix.
