# Verification record

Commit: `c5f174c5` (#630 implementation, tests, spec and task records).

## Before the fix

The pre-fix behavior was captured in `/tmp/heap-630-before-8EOCfJ/results.log`: a temporary initialized project had a synthetic archived task `archive/2025-01/test-previous` with one staged and one unstaged edit. Archiving `test-current` committed both unrelated files:

```
M  .trellis/tasks/archive/2025-01/test-previous/staged.md
 M .trellis/tasks/archive/2025-01/test-previous/unstaged.md
```

The archive commit contained those two paths plus the current task's destination and source metadata, and the post-command index/worktree was empty. The root cause was `safe_archive_paths_to_add` returning the whole `.trellis/tasks/archive` pathspec whenever `task_name` was supplied.

A new regression test in `packages/cli/test/scripts/task-archive.integration.test.ts` reproduced the same leak against the current checkout before the fix (`expected []` received both `previous` paths).

## Implementation

- `cmd_archive` now passes the concrete `archived_task_dir` returned by `archive_task_complete` into `_auto_commit_archive`.
- `_auto_commit_archive` forwards it to `safe_archive_paths_to_add`.
- `safe_archive_paths_to_add` resolves and validates that destination, converts it to a repo-relative POSIX pathspec, and stages only that exact path plus explicitly modified child task directories.
- Scoped calls no longer fall back to the whole archive root when the destination is absent; the legacy wide scan remains only for the no-`task_name` backwards-compatible path.
- Source deletions still use `git rm -r --cached --ignore-unmatch` and the tracked/untracked split from the existing #579/#629 logic. The fix does not force-add ignored paths or change the disabled-auto-commit path.
- The live `.trellis/scripts/common/{safe_commit,task_store}.py` and packaged `packages/cli/src/templates/trellis/scripts/common/{safe_commit,task_store}.py` twins are byte-identical.

## Validation

- `pnpm --filter @mindfoldhq/trellis test -- test/scripts/task-archive.integration.test.ts` — **8 passed**, including:
  - another archived task's staged and unstaged edits stay out of HEAD and keep their index state (#630);
  - a parent archive commits the child `task.json` metadata update;
  - a never-tracked task still auto-commits destination-only (#629);
  - existing scope-creep, #579 pre-staged-file, phantom-delete and commit-failure cases.
- `test/scripts/add-session.integration.test.ts` and `test/regression.test.ts` — **546 passed** together, covering gitignored `.trellis/`, `session_auto_commit: false`, index-lock retries and dogfood/template byte equality.
- Full CLI suite with `LC_ALL=C LANG=C` — **2007 passed**. Core suite — **399 passed, 1 skipped**. `pnpm lint`, `pnpm typecheck` and `python3 -m py_compile` passed; `lint:py` reported 0 errors and 68 pre-existing unused-import warnings.
- Real CLI smoke in `/tmp/opencode/heap-630-e2e-L952K4`: `trellis init -y --cursor` produced the project, `task.py archive` of `12-02-current` committed only the current task's archive move (git reported renames from `.trellis/tasks/12-02-current/*` to `archive/2026-12/12-02-current/*`). The previously archived task's `M  .../prd.md` and ` M .../task.json` remained exactly as before the archive.
- `python3 -m py_compile` passed for both script twins.

## Limits

- The legacy no-`task_name` callers of `safe_archive_paths_to_add` retain the wide scope for backwards compatibility; all live archive callers now pass both `task_name` and the actual destination.
- `safe_trellis_paths_to_add` (session auto-commit) is a separate staging path and was not changed. Its existing task-name and no-task-name behavior is covered by the regression suite.
- The fix does not make archive auto-commit transactional with the directory move. A failed `git add`/commit still leaves the move on disk and reports failure; ignored paths still skip rather than force-add.
- Cross-platform behavior for symlinked repository roots is handled by resolving both the repository root and the destination before computing the relative pathspec; Windows paths are converted with `as_posix()`. No real Windows run was performed.
