# Implementation plan

This is a future execution plan. Keep the task in `planning` until the remaining product decision is resolved, the final plan is reviewed, and the user explicitly authorizes implementation.

1. Resolve whether first-version inbox lifecycle handling includes `done`; update the PRD, design, and acceptance checks to match the decision.
2. Review the referenced CLI, filesystem, update/uninstall, platform-integration, and test guidelines. Confirm the storage representation, project-root resolution, manual-edit contract, concurrency strategy, and actual supported-platform behavior.
3. Implement a testable inbox store and register the `trellis todo` CLI. Support existing initialized projects without depending on a current task or creating a task as a side effect.
4. Integrate user-owned data handling with update and uninstall; ensure future workflow-root migration can account for the inbox without implementing that migration here.
5. Add concise platform-neutral agent guidance for explicit recording, context-preserving summarization, and reporting the saved content. Keep generated templates and local copies synchronized wherever the affected integration requires it.
6. Add focused tests for add/list, no active task and active-task isolation, repeat invocations, failed writes, two cooperating writers, user edits, and update/uninstall behavior. Add lifecycle tests if the open product decision includes `done`.
7. Run the relevant focused tests, `pnpm lint`, `pnpm typecheck`, and the appropriate CLI/build regressions. Follow the repository's heap verification flow: create a temporary project under `/tmp`, write a scenario PRD, run `trellis init`, exercise the installed CLI and appropriate agent integration, then run regression tests. Record any unavailable native-platform coverage.
8. Review the resulting diff, task artifacts, product behavior, Git sharing behavior, and compatibility boundaries before requesting completion review.
