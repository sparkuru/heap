# Inspect and change project settings

Use `heap config` to inspect or change the six supported project defaults.
Read commands do not change task binding, configuration, or session state.

```text
heap config [list] [--task <directory-name>] [--json]
heap config get <key> [--task <directory-name>] [--json]
heap config explain <key> [--task <directory-name>] [--json]
heap config set <key> <value> [--yes] [--json]
heap config reset <key> [--yes] [--json]
```

`heap config` is the same as `heap config list`. `get` prints one effective
value. `explain` also describes when it takes effect, its scope, and the
existing adjustment command or configuration field.

`set` changes one project default. `reset` removes its explicit override and
restores the built-in default. Write commands reject `--task`; they do not
update task snapshots or task testing overrides. Repeating the current setting
or resetting a missing override leaves the config file unchanged.

Supported keys and defaults:

| Key | Default | Meaning |
| --- | --- | --- |
| `task_mode` | `development` | Default mode saved on newly created tasks. Existing tasks keep their saved mode. |
| `testing_policy` | `normal` | Project testing policy; a selected task's override takes precedence. |
| `codex.dispatch_mode` | `auto` | Codex dispatch preference. `sub-agent` is a legacy alias for `auto`. |
| `session_auto_commit` | `true` | Shared switch used by Journal and task archive auto-commit paths. |
| `session_commit_message` | `chore: record journal` | Message for automatic Journal commits. |
| `max_journal_lines` | `2000` | Journal line threshold checked on a later write. |

Write values are `development|learning|discussion|creative` for `task_mode`,
`normal|focused|skip` for `testing_policy`, `auto|inline` for
`codex.dispatch_mode`, and `true|false` for `session_auto_commit`.
`session_commit_message` accepts a non-empty single-line string, and
`max_journal_lines` accepts a positive integer. The legacy `sub-agent` dispatch
value remains readable and resolves to `auto`; writes use `auto`.

Without `--task`, the command does not resolve the session's selected task.
With `--task`, provide one exact existing directory name from `.heap/tasks/`;
the output keeps the project value and adds the selected task's saved mode and
testing override when present. It does not accept a path or change binding.
Shared and External Private projects use the same value and source meanings.

`--json` returns one object with `schemaVersion`, `projectMode` (`shared`,
`external-private`, or `legacy-private`), optional `task`, and an `items` array.
Each item has `key`, `default`, `projectValue`,
`projectSource`, `value`, and `source`. `explain` adds an `explanation` object.
Boolean and integer values remain JSON booleans and numbers. `source` can be
`default`, `project`, `fallback`, `private_marker`, `task_snapshot`, or
`task_override`. A task value does not replace the
reported project value.

Successful writes return one JSON object with the target key, before and after
values and sources, `changed`, scope, effective time, and impact. Changes that
enable automatic commits, set the project testing policy to `skip`, or restore
Codex `auto` dispatch require confirmation. Interactive commands ask with a
default of no. Non-interactive and JSON commands return `confirmation_required`
without waiting; pass `--yes` to confirm that one displayed change. Confirmation
is collected before the write lock, and a changed config or project identity
causes the command to stop without overwriting it.

The editor preserves other config keys, comments, indentation, and line
endings. Shared projects change only `.heap/config.yaml`. External Private
projects write only their separate knowledge config and record the change in
Private knowledge history; they do not commit to the business Git repository.

Invalid values follow the existing consumer behavior: unsupported task modes
and testing policies are errors; invalid Codex dispatch falls back to `inline`;
invalid booleans fall back to `true`; invalid scalar journal line counts fall
back to `2000`. Structured values for scalar settings are errors. A legacy
`.private` marker forces auto-commit off. The command reports those effective
values. Unsupported YAML syntax or an
unreadable config file stops the query rather than presenting partial settings
as defaults. JSON errors contain one object with an error code and message.

For a project-local runtime that predates `heap config`, update the project
runtime with `heap update`, then run the command again.

## Testing during implementation and review

From the project root, query the effective policy, its source and recent
evidence. Pass the same task directory name to workers.

| Project | Query | Active task evidence, when present |
| --- | --- | --- |
| Shared | `./.heap/bin/heap task testing --task <directory-name>` | `.heap/tasks/<directory-name>/testing.json` |
| External Private | Global `heap task testing --task <directory-name>` | `<knowledge-root>/tasks/<directory-name>/testing.json` |

Append `--set inherit` to the corresponding command to clear a task override.
External Private keeps its knowledge outside the business repository. It
requires no local launcher or repository `.heap/` directory.

Native, TDD and Channel apply the policy in steps 2.1 and 2.2. `normal` checks
relevant behavior, `focused` narrows by risk and `skip` omits only optional
automated tests. Explicit requirements, mandatory project and workflow checks
and external CI still apply. TDD requires a failing test followed by a pass for
each behavior even under `skip`. If the user forbids a required check, report
the conflict and pause the affected step.

Reuse a pass only when its scope covers the work and relevant inputs, including
local edits, are unchanged. Review task `testing.json` for open failures.
A reasoned skip leaves failures open. Missing evidence remains unverified.

In both modes, the main agent checks the final changes and supporting evidence.
For example, if a reviewer fixes one file, their review can still count for
unrelated edits by others. Their fix needs another qualified reviewer when
independence is required. Keep that part pending if none is available.
Where self-review is allowed, identify it and report remaining gaps.

Send defects back to the original job with a reproduction, expected and actual
results and checks already passed. After an interruption verify that work has
stopped and inspect partial edits before assigning any remaining scope.
Changing providers or taking over requires authorization.

## Local delivery and workflow updates

Task branch fields do not switch checkouts. Follow project conventions for
low-risk changes on the current branch, independent review on a separate
branch or parallel work in an isolated worktree. Check the live branch,
HEAD and ownership first. The full staged diff must match the current approved batch exactly.
If a later batch is staged too, preserve the index and pause.

Check permission for work commits, archive, journal, merge, cleanup and
remote actions separately. Private records stay local. If interrupted,
verify which commits and records exist before retrying. Before cleanup, verify target
content for every merge strategy. Ancestry alone cannot prove delivery.

After upgrading the global CLI, run `heap workflow --template tdd --create-new`
from the project root in either mode. Substitute `native` or
`channel-driven-subagent-dispatch` as needed. This writes a review copy beside
the active project workflow and leaves that workflow unchanged.

- Shared writes `.heap/workflow.md.new` in the project.
- External Private writes `<knowledge-root>/workflow.md.new` in external knowledge.

To adopt the changes, merge the desired guidance into the adjacent `workflow.md`.
Saved task snapshots and separate custom workflow definitions remain unchanged.
