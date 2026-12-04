# Task inheritance and current repository evidence

## Decision

Keep the inherited task directories and their original metadata in place. Reference their conclusions and regression boundaries from the new child tasks; do not reparent, archive, or silently mark them complete merely because source commits exist. The archive command can create a Git commit, and the current archive path selection also includes unrelated archive content (#630). Existing `in_progress` metadata describes historical task state, not proof that the work is pending.

The initial 11 selected work items have no confirmed identical acceptance target among the 12 inherited active tasks. Separate per-package remote-spec and atomic-file-metadata follow-ups were added after code review exposed existing gaps. Previously completed work and abandoned experiments are constraints or evidence, not mandatory prerequisites to redo. Each new child remains independently traceable to its source and the relevant earlier task.

## Inherited active tasks

| Existing task | Evidence at current HEAD | Treatment |
| --- | --- | --- |
| `06-17-architecture-diagram` | PRD expects a `tmp/architecture/` deliverable that is not present in this checkout. | Preserve as an independent historical task; do not assume completion. |
| `06-17-benchmark-showcase` | Planning includes unresolved model, budget, and isolation choices; its architecture dependency is documented. | Preserve independently; it is outside this implementation queue. |
| `07-23-codex-inline-default-agent-model` | Commit `ee4bffcc` is an ancestor; the PRD chooses auto dispatch and preservation of user-set Codex model keys. | Reuse the current behavior and regression constraints; the old task title and status are stale. |
| `08-05-session-identity-propagation` | Commit `cb3d0396` contains the platform investigation and its corrected conclusions. | Reuse the evidence for session/root work; do not assume every early recommendation survived later experiments. |
| `08-05-opencode-shell-env` | Its PRD explicitly records ABANDONED after the existing shell prefix propagated identity without the proposed plugin. | Preserve the experiment; do not resurrect a second identity propagation mechanism. |
| `08-05-session-identity-hardening` | Commit `c5465d04` is an ancestor and current templates retain the hardening. | Preserve script/template parity, bounded environment-file behavior and update reminders. |
| `08-05-purge-fake-env-names` | Commit `8ab47a77` is an ancestor and the current resolver documents identity provenance. | Preserve the verified environment names and conservative missing-identity behavior. |
| `08-05-shell-ticket-bridge` | Commit `2e90b149` implemented six additional platforms; Kiro remains deferred pending an actual supported trigger. | Reuse shell-ticket and Cursor compatibility tests; do not add speculative Kiro wiring. |
| `08-06-converge-platform-templates` | Commit `6ddd9412` is an ancestor and configurators share platform template descriptions. | Keep collect/write parity and use the existing registry when changing generated files. |
| `08-06-mem-full-recall` | Commit `08d43351` is an ancestor; encrypted Codex user instructions are explicitly reported as unrecoverable in its follow-up. | Preserve as unrelated history; do not claim encrypted messages can be recovered. |
| `08-06-purge-stale-references` | Commit `599455b7` is an ancestor. | Reuse its runtime/template parity approach; the research-guidance issues are separate. |
| `09-09-codex-session-fallback-isolation` | Commit `992b2ee4` is an ancestor; strict opt-in fallback was implemented despite the old PRD retaining its prior blocking question. | Preserve strict session matching. The new task-switch guard concerns a different failure within one session. |

Commit ancestry was independently verified with `git merge-base --is-ancestor <commit> HEAD`; that establishes inclusion in history, not that all historical tests were rerun in this session.

## Earlier archived work to retain

- `.trellis/tasks/archive/2026-05/05-13-uninstall-overdelete-manifest-leak/prd.md`: a manifest entry can also confer uninstall ownership. Preserve actual-write recording, excluded user data, and platform/root ownership when fixing hash baselines.
- Commit `5ba30a97` implements upstream #575 for already-identical update files. The new #620 task addresses init-time rebaselining and must not undo that update repair.
- `.trellis/tasks/archive/2026-05/05-13-fix-auto-commit-gitignore-bleed-273/prd.md` is historical context for archive staging. The new #630 task covers the remaining other-archived-task case.
- `.trellis/tasks/archive/2026-08/08-01-pi-concurrent-session-isolation/prd.md` explicitly excludes platform-independent task-switch guarding (#511).
- `.trellis/tasks/archive/2026-05/05-15-workflow-marketplace-feature-flag/` contains earlier workflow-template research and must be checked before designing task-specific workflows.
