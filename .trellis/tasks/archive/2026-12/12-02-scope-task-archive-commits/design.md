# Scope task archive commits

## Boundary and design

Pass the actual destination produced by the archive move into the archive commit and path-selection helpers. Stage only that destination, the moved task's source deletion, and child metadata changed by this archive. Do not reconstruct the destination from the current date; collisions and archive placement follow the actual move result.

Preserve unrelated staged and unstaged changes, ignored paths, disabled auto-commit, failed moves and parent/child bookkeeping. Keep the live and packaged Python scripts aligned. The earlier `05-13-fix-auto-commit-gitignore-bleed-273` task addressed a related but different scope. Review [PR #649](https://github.com/mindfold-ai/Trellis/pull/649), then finish this work before optional archival of inherited tasks.

## Validation

Use temporary Git repositories with unrelated staged and unstaged changes in a different archived task, affected child metadata, ignored destinations, and commit disabled/failure. Compare the archive commit and post-command index/worktree. Run the task-archive integration suite and a generated-project smoke test.
