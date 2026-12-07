# Project TODO inbox: proposed design

This design records the discussion and identifies technical decisions to validate during planning. It does not authorize implementation or settle the open product decision in `prd.md`.

## Boundaries and data flow

1. A person invokes `trellis todo add <text>` or `trellis todo` from an initialized project. A conversational agent uses the same entry point only after an explicit request to record an idea.
2. The CLI resolves the containing Trellis project, independent of the session-scoped active-task pointer, and reads or updates one project-owned inbox.
3. On successful addition, the CLI returns enough information for an agent to report the saved content. A failure must not be reported as a successful capture.
4. The inbox travels through Git when the user chooses to commit it; the command does not stage or commit it.

The existing task resolver is session-scoped (`.trellis/scripts/common/active_task.py`); an idea can relate to work outside the active task. Do not make task ownership or successful session identity resolution a prerequisite for using the inbox.

## Proposed commands and representation

```text
trellis todo add "Review data preservation during migration"
trellis todo
trellis todo list
```

The assistant also proposed `trellis todo done <id>` and `trellis todo list --all`; these depend on the open lifecycle decision in `prd.md`. If included, `done` means the inbox entry was handled, not necessarily that a feature was implemented.

The preferred initial storage is a human-readable Markdown file under the configured workflow root, currently `.trellis/todo.md`, with one checkbox entry per idea and a stable unique identifier. For example, a machine-readable HTML comment could carry a full UUID while the CLI displays an unambiguous short prefix. The exact format and multiline-input behavior require design validation; arbitrary hand-edited content must not be silently discarded or rewritten.

The single-file approach is easy to inspect and edit, but independent branches can produce ordinary Git conflicts. Revisit per-entry files only if actual collaboration needs justify the additional file and format complexity.

## Integration points and ownership

- Register the top-level command near the existing command registrations in `packages/cli/src/cli/index.ts`; keep storage and CLI behavior testable outside the argument parser.
- Resolve paths using the project's workflow-root convention rather than inventing a separate task or session store. `packages/cli/src/constants/paths.ts` currently defines the root as `.trellis`, despite the README mentioning `.heap`; do not assume the migration has already happened.
- Treat the inbox as user-owned content, not a generated template. Extend the relevant protections in `packages/cli/src/commands/update.ts` and the uncommitted-data warning/guard in `packages/cli/src/commands/uninstall.ts`. The existing uninstall operation still removes the whole workflow directory after its existing confirmation/guard flow.
- Expose concise command guidance to agent workflows so that explicit user requests can use the CLI without loading the whole inbox into every prompt. Preserve the distinction between user-requested recording and an agent proactively acting on an idea.
- Create the inbox lazily so existing initialized projects can use the CLI without an initialization migration. Define clear errors when no initialized project can be found.

## Data integrity and portability

- Serialize cooperating CLI writers across the full read-modify-write operation and use a crash-safe write strategy; atomic replacement alone does not prevent concurrent lost updates. Handle interrupted/stale locks and avoid reporting success for a failed write.
- Preserve user content and access metadata according to the repository's filesystem-safety contract. Detect conflicting direct edits where practical; a lock used only by this CLI cannot guarantee cooperation from an external editor.
- The existing `packages/cli/src/utils/atomic-write.ts` rejects replacement of existing files on macOS, Windows, and unverified Linux filesystems. Do not assume it is a portable solution: choose and validate a safe behavior consistent with project guarantees, or explicitly document a supported-platform limitation before implementation.
- Treat each Git worktree/branch as its own checkout. Local locking does not synchronize separate worktrees or resolve Git merges.

## Evidence and references

- Feature request: `readme.md:36`.
- Existing CLI registration: `packages/cli/src/cli/index.ts`.
- Session-scoped active-task resolution: `.trellis/scripts/common/active_task.py:646`.
- Workflow root: `packages/cli/src/constants/paths.ts:9`.
- Existing update-protected paths: `packages/cli/src/commands/update.ts:140`.
- Uninstall's uncommitted user-data guard: `packages/cli/src/commands/uninstall.ts:128`.
- Replacement restrictions: `packages/cli/src/utils/atomic-write.ts:35` and `.trellis/spec/cli/backend/filesystem-safety.md`.
