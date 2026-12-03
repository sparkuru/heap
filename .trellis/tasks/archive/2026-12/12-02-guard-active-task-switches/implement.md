# Execution plan

1. Reproduce creation and start switching in a real `trellis init` project and document the result.
2. Implement a shared session conflict check, guarded create and explicit `start --switch`; preserve degraded behavior and template parity.
3. Preserve shell-ticket identity with the new flag in either supported argument position.
4. Add command-level regressions for statuses, stale and missing pointers, same-task aliases, `--no-start`, identity isolation, and hooks.
5. Update command help, workflow, bundled task-lifecycle guidance, and the workflow-state contract.
6. Run focused and task/session regressions, build, lint, typecheck, and the isolated-project acceptance scenario; record limitations and update the handoff.
