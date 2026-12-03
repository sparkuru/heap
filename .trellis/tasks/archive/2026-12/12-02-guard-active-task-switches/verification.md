# Active-task switch verification

## Baseline

In `/tmp/heap-task-switch-before-tICY02En`, the built CLI initialized a real Codex-enabled project. Creating A, starting A, and creating B moved the session pointer from A to B without an explicit switch; starting A and then B also succeeded and changed B from `planning` to `in_progress`. The temporary project contains the reproduction PRD; temporary files may be removed by the environment.

## Final results

- Built the CLI and initialized `/tmp/heap-task-switch-after-lZKYd1zk` using `trellis init -u tester --yes --codex --no-monorepo`. With curated context manifests, creating B retained A, re-starting A succeeded, and starting B without `--switch` failed without changing either task record or the session file. Explicit switching, `--no-start`, two independent sessions, and no-identity degraded start passed. The project contains `prd.md` and `acceptance.log`.
- The command-level integration suite covers 20 cases including planning/in-progress/review/unknown status, completed/done, missing and corrupt metadata, stale pointers, same-task path aliases, hooks, context gates, identity isolation, and the real shell-ticket producer/consumer with `--switch` in both argument positions.
- The complete suite passed in a network-isolated bubblewrap sandbox containing a temporary checkout and toolchain only: core 399 passed and 1 skipped; CLI 2038 passed across 86 files. Log: `/tmp/heap-task-switch-tests.log`. The normal sandbox denies Node's synchronous subprocess piping, so direct execution there produced `EPERM` or timed out; the isolated rerun does not mount the user's home.
- `pnpm build`, `pnpm lint`, `pnpm typecheck`, `git diff --check`, and Python compilation passed. Live and packaged Python scripts, the native marketplace workflow mirror, and the local/bundled lifecycle guidance are byte-identical.

## Limits

The guard check and pointer write are separate operations. Simultaneous commands sharing the same session identity can race; no cross-platform locking guarantee is claimed. macOS and Windows were not tested on their native hosts. Session identity must be available for pointer protection; the pre-existing no-identity degraded mode deliberately cannot identify another session's active task.
