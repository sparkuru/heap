# Change Local Task Lifecycle

Task lifecycle includes creation, start, context configuration, finish, archive, parent/child tasks, and lifecycle hooks. The default customization targets are `.heap/tasks/`, `.heap/config.yaml`, and `.heap/scripts/`.

## Read These Files First

1. `.heap/workflow.md`
2. `.heap/config.yaml`
3. `.heap/scripts/task.py`
4. `.heap/scripts/common/task_store.py`
5. `.heap/scripts/common/task_utils.py`
6. The current task's `.heap/tasks/<task>/task.json`

## Common Needs And Edit Points

| Need | Edit point |
| --- | --- |
| Automatically sync an external system after task creation | `hooks.after_create` in `.heap/config.yaml`. |
| Automatically update status after task start | `hooks.after_start` in `.heap/config.yaml`. |
| Run a script after task finish | `hooks.after_finish` in `.heap/config.yaml`. |
| Clean external resources after archive | `hooks.after_archive` in `.heap/config.yaml`. |
| Change default task fields | `.heap/scripts/common/task_store.py`. |
| Change task parsing/search | `.heap/scripts/common/task_utils.py`. |
| Change active task behavior | `.heap/scripts/common/active_task.py`. |

## lifecycle hooks

`.heap/config.yaml` supports:

```yaml
hooks:
  after_create:
    - "python3 .heap/scripts/hooks/my_sync.py create"
  after_start:
    - "python3 .heap/scripts/hooks/my_sync.py start"
  after_finish:
    - "python3 .heap/scripts/hooks/my_sync.py finish"
  after_archive:
    - "python3 .heap/scripts/hooks/my_sync.py archive"
```

Hook commands receive the `TASK_JSON_PATH` environment variable, pointing to the current task's `task.json`. Hook failures should usually warn, but not block the main task operation.

## Change Task Fields

If the user wants to add project-local fields, prefer putting them under `meta` in `task.json` to avoid breaking existing scripts' assumptions about standard fields.

Example:

```json
"meta": {
  "linearIssue": "ENG-123",
  "risk": "high"
}
```

If standard fields really need to change, inspect every local script that reads `task.json`.

## Change Active Task

Active task is session-level state stored in `.heap/.runtime/sessions/`. Do not fall back to a global `.current-task` model. If the user wants to change active task behavior, edit:

- `.heap/scripts/common/active_task.py`
- platform hooks or shell session bridges
- active task descriptions in `.heap/workflow.md`

### `task.py create` Sets the Active Pointer

`cmd_create` in `.heap/scripts/common/task_store.py` activates a newly created task best-effort when doing so will not replace a different unfinished task in the same session. The behavior:

- When the calling shell carries session identity (`TRELLIS_CONTEXT_ID` env var, or a recognized platform-specific session env) and the session has no different unfinished task, the pointer at `.heap/.runtime/sessions/<context_key>.json` is set to the new `planning` task. Otherwise creation preserves the current pointer and reports how to switch explicitly with `task.py start <dir> --switch`. Only `completed` and `done` are terminal; unknown or unreadable status is protected, while a missing task directory is stale.
- When session identity is unavailable (raw CLI invocation outside an AI session, or a platform that doesn't propagate identity to shell), the task directory is still created and `status=planning` is still written, but the active pointer is left untouched. The user can attach the task later with `task.py start <dir>` once they're back in an AI session.

When activation succeeds, `[workflow-state:planning]` becomes the live breadcrumb during the brainstorm and JSONL curation work that follows `task.py create`. When an existing task is protected, its breadcrumb remains active until an explicit switch.

If you add a creation path that bypasses `cmd_create`, apply the same session conflict check before `set_active_task`. The full status writer table is in `.heap/spec/cli/backend/workflow-state-contract.md`.

## Modification Steps

1. Confirm the current task with `python3 ./.heap/scripts/task.py current --source`.
2. Read the current task's `task.json` and confirm status and fields.
3. For configuration needs, edit `.heap/config.yaml` first.
4. For script behavior needs, then edit `.heap/scripts/`.
5. If the AI flow changed, synchronize `.heap/workflow.md`.

## Do Not

- Do not directly edit `.heap/.runtime/sessions/` to "fix" business state.
- Do not hard-code project-private fields into scripts; prefer `meta`.
- Do not default to asking the user to fork Heap CLI.
