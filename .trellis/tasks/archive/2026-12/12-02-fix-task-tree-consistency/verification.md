# Task tree consistency verification

## Baseline

The built CLI initialized `/tmp/heap-task-tree-before-P1aoNY9I` with Codex support. In that project, filtered text omitted a matching child that appeared in JSON; `remove-subtask` with the wrong parent returned success and cleared the child's actual parent. The project's `prd.md` and `baseline.log` preserve the commands. New list tests failed against the original templates on filtered descendants and duplicate, one-sided, and cyclic links. New unlink tests failed against the original templates on wrong-parent, duplicate-child, and self-parent cases.

An initial recursive traversal fix also failed with `RecursionError` on a 1,050-level filtered tree. The deep-tree regression was confirmed failing against that intermediate implementation before traversal was changed to an explicit stack.

## Final results

- Rebuilt the CLI and initialized `/tmp/heap-task-tree-final-ZwoT2aW8` using `trellis init -u tester --yes --codex --no-monorepo`. Actual commands confirmed wrong-parent and repeated unlink leave all task records unchanged, valid unlink updates both sides, and filtered human output equals JSON including a 1,050-level tree. The project contains a PRD and command log.
- A separate initialized project, `/tmp/heap-task-tree-after-vsyNjcXn`, also verified duplicate child removal, legacy `children: null` normalization, self-parent cleanup, and multi-level status and assignee filters. Temporary projects may be removed by the environment.
- The complete final suite passed in a network-isolated bubblewrap sandbox containing a temporary checkout and toolchain only: core 399 passed and 1 skipped; CLI 2045 passed across 86 files. Log: `/tmp/heap-task-tree-tests-final.log`. Direct execution of some older tests in the normal sandbox encounters Node subprocess `EPERM`; the isolated run does not mount the user's home.
- `pnpm build`, `pnpm lint`, `pnpm typecheck`, Python compilation, `git diff --check`, and live/template script parity passed. Focused tests verify parent/child bytes on rejection and text/JSON set equality for normal, orphaned, one-sided, duplicate, cyclic, mixed-status, mixed-assignee, and deep trees.

## Limits

For distinct task files, unlink still writes the parent and child separately. If the second write fails, the existing diagnostic reports the half-written relationship; no transaction guarantee is claimed. Concurrent writers remain outside this change. macOS and Windows were not tested on native hosts.
