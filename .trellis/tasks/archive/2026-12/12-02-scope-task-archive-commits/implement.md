# Execution plan

1. Reproduce #630 in a temporary Git repository and inspect the commit and index.
2. Trace the actual moved destination through `cmd_archive`, `_auto_commit_archive` and `safe_archive_paths_to_add`.
3. Change the packaged and live Python twins; add integration coverage for unrelated staged and unstaged archive content.
4. Exercise ignored paths, disabled auto-commit, child bookkeeping and failed moves in an initialized heap project.
5. Run task-archive and safety regressions; record actual commit paths and validation limits.

## Status

Completed on 2026-12-02. The regression, real CLI smoke and remaining limitations are in `verification.md`. The live and packaged Python twins are byte-identical; the legacy no-`task_name` helper scope and the separate session auto-commit path remain documented boundaries.
