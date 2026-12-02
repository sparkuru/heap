# Per-package remote spec ownership

## Boundary

Per-package remote downloads and top-level registry downloads are separate control-flow branches. The current top-level receipt update is guarded by `useRemoteTemplate`; per-package success is recorded separately in `remoteSpecPackages`. The workflow hash helper intentionally excludes user spec directories. Verify this combination through a real init path before selecting an implementation.

## Design direction

Track the concrete files actually created or overwritten by each successful per-package download, with separate handling for skip and append. Reuse the existing ownership contract and preserve any old baseline or intentional absence for untouched files. A before/after path snapshot is insufficient for arbitrary overwrite operations unless the overwritten destination is known; inspect the fetcher's actual destination and strategy.

Per-package update source persistence is a separate compatibility question: the existing registry configuration may identify only one project-level source. If correct refresh requires a new schema or user-facing behavior, document that decision before implementation rather than inferring it from the presence of a hash.

## Validation

Use temporary monorepos and actual init paths with no later top-level download. Cover fresh installs, existing edited and untracked specs, append/skip/overwrite, multiple packages, repeated init and update classification. Run manifest ownership and uninstall regressions after the #620 fix.
