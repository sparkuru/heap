# Guard active task switches

## Boundary and contract

The session-scoped active-task resolver owns the conflict check shared by `task.py create` and `task.py start`. Compare resolved task directories rather than raw spellings, and consult only the caller's session; never infer ownership from another session's pointer. A pointer to a missing or invalid directory is stale and can be replaced. A different existing directory is protected unless its readable `task.json` says `completed` or `done`; missing, malformed, unrecognized, `planning`, `in_progress`, `review`, and other statuses are protected conservatively.

`create` continues to create the new planning task and run `after_create`, but preserves a protected pointer and prints the task and `start <new> --switch` guidance to stderr. `--no-start` keeps its existing meaning. Same-task activation and activation with no protected task remain unchanged. A failed optional activation remains a warning, and no identity still produces a task without a pointer.

`start` refuses a different protected pointer before writing either task status, branch or session state and before running `after_start`. `start <task> --switch` explicitly permits the transition. Re-starting the same task is idempotent, including different path spellings. Without identity, start retains its existing degraded behavior and does not inspect other sessions. The existing JSONL context gate still applies to explicit switches.

The shared shell-ticket bridge must identify the task argument whether `--switch` precedes or follows it, so the new argparse option cannot accidentally downgrade ticket-backed sessions. Keep live and packaged scripts byte-identical and synchronize help, workflow, and bundled task-lifecycle guidance. The pointer check and write are not a transaction: concurrent operations using the same session identity can race, as with the existing atomic-write helper; this task does not introduce a cross-platform lock protocol. A deliberate `--force` replacement of an existing task record is outside the pointer guard's scope.

## Validation

Run real commands in a freshly initialized temporary project for creation, same-task resume, rejected and explicit switches, stale pointers, absent identity, terminal and unknown statuses, and independent sessions. Assert pointer, task records, and lifecycle-hook effects on rejection. Add meaningful automated regressions and run existing session/task tests, build, lint and typecheck; report untested platforms and the same-session concurrent-writer limitation.
