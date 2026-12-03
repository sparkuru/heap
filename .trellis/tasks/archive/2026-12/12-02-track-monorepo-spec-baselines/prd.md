# Track per-package remote spec baselines

## Goal

P2: investigate and preserve the correct ownership and update baseline for remote spec files installed separately into monorepo package directories.

## Evidence and boundary

In `packages/cli/src/commands/init.ts`, monorepo per-package downloads populate `remoteSpecPackages`, but an invocation without a later successful top-level remote download may leave `useRemoteTemplate` false. The subsequent remote-spec hash recording is conditional on that separate flag, while `initializeHashes` excludes `.trellis/spec/`. Independent review identified this as an existing gap, not a regression introduced by #620.

First verify actual installed behavior and whether later update has sufficient per-package source information. Do not assume that one global registry setting can represent multiple package sources. This follow-up depends on the completed #620 ownership fix and must preserve pre-existing user files.

## Acceptance Criteria

- [x] Reproduce a monorepo initialization using per-package remote templates without a successful top-level remote download and inspect the resulting files and receipt.
- [x] Record baselines only for files actually installed or overwritten by that invocation; preserve existing edits and absent baselines under skip and append, including repeated initialization.
- [x] Define and test update behavior for independently selected package templates without inventing unsupported per-package registry semantics.
- [x] Cover fresh and existing monorepos, default marketplace and configured registry cases, plus relevant ownership and uninstall regressions.
- [x] Verify the locally built heap CLI in a temporary project with a task-specific PRD; distinguish mocked remote-download tests from real registry verification.

## Out of scope

Do not silently adopt unrelated user specs, redesign the registry configuration, or claim automatic refresh for per-package sources without a separately reviewed contract.
