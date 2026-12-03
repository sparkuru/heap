# Execution plan

1. Reproduce nested-directory and dangling-leaf symlink escapes with the built CLI and direct Git/giget fetcher paths.
2. Trace copy ordering, source traversal, metadata preservation, and race boundaries; record the narrow safety contract.
3. Implement common destination protection with meaningful tests and no silent user-file adoption.
4. Run focused and full regressions, validate a temporary initialized project, update specs/handoff, then commit and archive.
