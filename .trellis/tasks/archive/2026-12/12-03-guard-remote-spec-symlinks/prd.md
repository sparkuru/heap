# Guard remote spec append against symlink escapes

## Goal

Prevent remote-template installation from writing through destination symlinks outside the selected spec tree while preserving existing user files and documented skip/append behavior.

## Evidence

While validating the per-package baseline task, a built CLI initialized a temporary monorepo, then appended a controlled remote template containing `nested/escaped.md`. The existing package directory contained `nested` as a symlink to `/tmp/heap-monorepo-before/outside`. `trellis init --append` returned success and created `escaped.md` in that outside directory. The remote index and download were mocked; filesystem operations and the CLI were real. The disposable fixture and log are under `/tmp/heap-monorepo-before/{nested,outside,nested-link.log}`. The inherited `copyMissing` implementation follows a destination-directory symlink when recursively copying. The issue predates the package-baseline fix.

The registry-backed `update --force` path had a separate write boundary: an integration reproduction with a controlled remote file and a real nested symlink created `escaped.md` outside the spec tree. This path downloads to a temporary tree first and then writes update candidates separately, so it needs destination checks at planning and application as well.

## Acceptance Criteria

- [x] Inventory all remote template installation backends and strategy paths, including direct giget and Git registry copies, for symlinked destination ancestors, nested directories, existing and dangling leaf symlinks, source symlinks, and overwrite/skip interactions.
- [x] Prevent writes through existing symlink aliases outside the intended destination; retain user files and avoid claiming unwritten paths. Define the behavior for aliases that resolve inside the project, with safe failure or explicit skipping.
- [x] Account for partial-copy failures and concurrent destination replacement; do not claim race-proof behavior without evidence. Preserve intentionally supported symlinked workflow roots where feasible.
- [x] Add meaningful tests for normal append, skip, overwrite, nested and dangling links, independent backends and receipt ownership; run existing registry and uninstall regressions.
- [x] Verify the built CLI in a temporary initialized project with a task-specific PRD and controlled remote fixture. Record native-platform and live-registry limitations.
- [x] Commit and archive under the standing authorization; implementation commit `122cf1ef`.

## Notes

- The baseline task only guards a directly symlinked package destination during append; it does not fix nested links or other download entrypoints.
