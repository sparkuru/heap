# Monorepo spec baseline verification

## Reproduction

The built CLI initialized `/tmp/heap-monorepo-before/project` with two package templates and no top-level download; installed package files were absent from the receipt. A separate reproduction showed that simply adding their plain hashes lets an unrelated global registry file at the same path replace a package file during `update --skip-all`. Both runs used a controlled mock of the remote index and `giget`; [baseline.md](research/baseline.md) records the commands and distinction from a real registry.

## Results

- The final built CLI initialized `/tmp/heap-monorepo-final2/project` with a task-specific PRD and two packages. Both installed file hashes and package source-root markers matched. A mocked global registry returned a conflicting package path; `update --skip-all` reported the exclusion and preserved package contents and markers. Separate real-CLI runs refused append to a directly symlinked package directory before download and left the symlink target untouched when skipped. Logs are in `/tmp/heap-monorepo-final2/`; temporary files may be cleaned.
- Integration cases cover separate selected package sources; default and configured registries; fresh and existing projects; skip, append, explicit overwrite, repeated init, duplicate destination overwrites, case-distinct destinations, and malformed metadata. A global registry can update unrelated root specs but cannot add or replace files inside marked package roots, even with `--force`.
- Receipt tests cover ordinary rewrites, removed hashes, invalid roots, explicit clearing and conservative case/Unicode path comparison. Existing init, update, uninstall, template fetcher and ownership regressions passed. The earlier focused integration run passed 277 with 8 environment-dependent skips; additional targeted tests passed after final edits.
- Complete network- and PID-isolated suite: core **399 passed, 1 skipped**, CLI **2127 passed** across 91 files (`/tmp/heap-monorepo-tests-final2.log`). Final `pnpm build`, `pnpm lint`, `pnpm typecheck`, and `git diff --check` passed. A targeted test also verified `update --force` respects package roots.

## Boundaries

No live remote registry, native Windows/macOS host, or real case-folding filesystem was tested. Path matching is intentionally case-insensitive and Unicode-normalized even on case-sensitive filesystems; this may skip a distinct global directory. Per-package sources are not persisted for automatic refresh, and a project-wide registry is not assumed to represent them. A global append into a marked package directory also remains excluded from later global refresh.

Existing receipts without source markers retain their old behavior because the original sources cannot be reconstructed. Older CLI versions ignore and may discard `packageSpecRoots` when rewriting a receipt, removing this protection. Explicit top-level spec-tree overwrite retains its existing semantics and clears the markers; skip and append do not adopt untouched files. Remote-template init still inherits the existing atomic-receipt replacement limitations on unverified filesystems.

The direct package-root symlink guard does not fix the separately reproduced nested-symlink escape in the downloader. That P1 follow-up is [tracked here](../../../12-03-guard-remote-spec-symlinks/prd.md).
