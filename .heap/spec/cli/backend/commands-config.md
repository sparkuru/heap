# `heap config` Command

## Scenario: inspect supported project configuration

### 1. Scope / Trigger

- Trigger: a new on-demand runtime command reads shared configuration and an
  optional task snapshot across the TypeScript CLI, Python template, and local
  project entry.
- Read only these keys: `task_mode`, `testing_policy`,
  `codex.dispatch_mode`, `session_auto_commit`, `session_commit_message`, and
  `max_journal_lines`.
- Do not read configuration during ordinary startup. Do not write config,
  bind or repair a session, create a lock/directory, invoke a host, or use the
  network.
- Shared and External Private must expose the same value/source contract.
  External Private reads from its verified knowledge root through
  `common.private_runtime.identity`; it does not run `checked_write`, `bind`,
  or `check_tree` for this query.

### 2. Signatures

```text
heap config [list] [--task <exact-directory-name>] [--json]
heap config get <key> [--task <exact-directory-name>] [--json]
heap config explain <key> [--task <exact-directory-name>] [--json]
```

`heap config` is equivalent to `heap config list`. The TypeScript runtime
registers `config` as a lazy runtime command. The Python entry loads
`heap_config.py` only for this command. Keep the installed template and local
`.heap/scripts` entry/module copies byte-identical and refresh
`.heap/scripts/runtime.json` hashes for changed Python files.

### 3. Contracts

Supported defaults:

| Key | Default | Resolver |
| --- | --- | --- |
| `task_mode` | `development` | `resolve_task_mode` |
| `testing_policy` | `normal` | `resolve_testing_policy` |
| `codex.dispatch_mode` | `auto` | `resolve_codex_dispatch_mode` |
| `session_auto_commit` | `true` | `resolve_session_auto_commit` |
| `session_commit_message` | `chore: record journal` | `resolve_session_commit_message` |
| `max_journal_lines` | `2000` | `resolve_max_journal_lines` |

Success JSON is one object:

```json
{
  "schemaVersion": 1,
  "projectMode": "shared",
  "task": "optional-exact-directory-name",
  "items": [
    {
      "key": "testing_policy",
      "default": "normal",
      "projectValue": "focused",
      "projectSource": "project",
      "value": "skip",
      "source": "task_override",
      "explanation": {
        "effectiveTime": "...",
        "scope": "...",
        "adjustment": "..."
      }
    }
  ]
}
```

`task` is omitted unless `--task` was supplied. `explanation` is present only
for `explain`. `projectValue` and `projectSource` always describe the project
setting. `value` and `source` describe the effective query value. Values retain
their semantic JSON type: booleans are booleans and `max_journal_lines` is an
integer. Source values are `default`, `project`, `fallback`, `private_marker`,
`task_snapshot`, and `task_override`.

Without `--task`, do not inspect or resolve an active session task. With
`--task`, validate the exact directory name through `task._testing_task`, read
mode metadata only when `task_mode` is requested, read `testing.json` only when
`testing_policy` is requested, and never change the binding.
Do not output task history, unrelated config keys, absolute private paths, or
raw parser diagnostics. Capture YAML parser stderr and use a generic error.

Explanations must state:

- `task_mode` is saved when a task is created; existing task snapshots remain
  stable. Mention `task create --mode` and `task mode --set`.
- `testing_policy` supports task override/inherit. `skip` does not suppress
  explicit testing requests, review, lint, type checks, or CI.
- `codex.dispatch_mode` is only a preference; it proves neither host
  capability nor authorization.
- `session_auto_commit` is shared by Journal and archive. `--no-commit` skips
  only that invocation. Shared archive auto-commit applies to development
  tasks; External Private applies across task modes. Shared commits target
  project Git; External Private commits target knowledge Git. A legacy
  `.private` marker forces the setting off.
- `session_commit_message` affects Journal only; archive owns its message.
- `max_journal_lines` is checked on a later journal write and does not rewrite
  existing journal files.

Invalid scalar fallbacks must report both the configured state and effective
fallback without printing unrelated nested values. Invalid task mode/testing
policy follows existing resolver errors. Unsupported YAML is not partially
reported as defaults.

### 4. Validation & Error Matrix

| Condition | Behavior |
| --- | --- |
| No Heap project | Nonzero exit; JSON is one `{schemaVersion,error:{code,message}}` object |
| Conflicting or unavailable project identity | Nonzero exit with generic identity error; no registry details |
| Missing `config.yaml` | Show built-in defaults with `default` source |
| Unreadable, non-regular, invalid UTF-8, or unsupported YAML config | Nonzero exit; do not echo paths or source lines |
| Invalid `task_mode` or `testing_policy` | Nonzero exit with key-specific expected values |
| Invalid dispatch mode | Report `inline`, source `fallback`, and a warning |
| Invalid `session_auto_commit` | Report `true`, source `fallback`, and a warning; `.private` marker reports `false` / `private_marker` |
| Invalid scalar `max_journal_lines` | Report `2000`, source `fallback`, and a warning |
| Structured value for scalar `max_journal_lines` | Nonzero `invalid_configuration` error; do not print its contents |
| Unknown key | Nonzero exit; list only the six supported keys |
| Missing, malformed, linked, or non-exact task directory | Nonzero exit; never imply inheritance |
| `--task` omitted | Do not resolve the active task or inspect task testing state |
| Old local runtime lacks `heap_config.py` | Explain that `heap update` is needed |

### 5. Good/Base/Bad Cases

- Good: project explicitly sets `task_mode: development`; output keeps
  `projectSource: project`, distinct from the same built-in default.
- Good: `--task review` shows project `testing_policy: focused` and the task's
  `skip` override separately.
- Base: missing config reports all six defaults and `default` sources.
- Bad: an unsupported YAML block contains private notes; print one generic
  error and do not echo the line or return a partial defaults table.
- Bad: an invalid Codex nested mapping is copied into `projectValue`; emit an
  invalid sentinel and the effective `inline` fallback instead.
- Bad: query `--task ../other`; reject it without resolving session binding.

### 6. Tests Required

- Integration test Shared JSON list: six keys, typed booleans/numbers, and
  explicit-same-value source distinction.
- Integration test `get` and `explain`, including explanation presence only
  for `explain`.
- Integration test exact task comparison: stored mode and testing override
  preserve the project values; invalid task name is a nonzero JSON error.
- Integration test invalid/fallback values, unsupported YAML, and output
  privacy: unrelated keys, parser lines, and absolute private paths are absent.
- Integration test External Private: same value semantics; knowledge tree,
  local `.runtime`, task binding, and bytecode state remain unchanged.
- Integration test no-project error: machine-readable JSON and no created
  files.
- Runtime entry tests: global command discovery/help, distribution dispatch,
  local entry parity, and missing-module update guidance.
- Run the existing task-mode and task-testing integrations after changing the
  shared config resolver.

### 7. Wrong vs Correct

#### Wrong

```python
task = resolve_active_task(root)
with checked_write(project):
    private.bind(project)
    return inspect_config(task)
```

This can inspect a task the user did not select and creates a write/repair
boundary for a read-only query.

#### Correct

```python
project = probe()
config = load_supported_config(project)
task = read_exact_task(args.task) if args.task is not None else None
return render_config(config, task)
```

Use existing config resolvers and task path validators; do not query active
session state or enter the private write path.
