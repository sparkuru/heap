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

## Scenario: set or reset one supported project default (P1.2)

### 1. Scope / Trigger

- Trigger: an explicit `heap config set|reset` changes one supported project
  default while keeping the P1.1 query path read-only.
- Only the six keys above are writable. `--task`, batches, arbitrary YAML,
  personal preferences, and task snapshots remain out of scope.
- Shared writes target only the project's `.heap/config.yaml`. External Private
  writes target only `knowledge_root/config.yaml` and use Private history; they
  never commit through the business repository.

### 2. Signatures

```text
heap config set <key> <value> [--yes] [--json]
heap config reset <key> [--yes] [--json]
```

`set` accepts `development|learning|discussion|creative`,
`normal|focused|skip`, `auto|inline`, `true|false`, a non-empty single-line
commit message, or a positive integer, according to key. `reset` removes one
explicit project override. Both commands reject `--task`.

### 3. Contracts

- A successful command reports one object containing only the selected key,
  before/after values and sources, `changed`, scope, effective time, and impact.
  JSON preserves boolean/integer types and emits one object.
- Setting an explicit built-in default still records project source. Repeating
  a semantically identical explicit setting and resetting an absent setting
  leave file bytes and file presence unchanged.
- Edit only the selected root scalar or `codex.dispatch_mode` mapping line.
  Preserve comments, unrelated settings, indentation, and line endings. Reject
  duplicate mappings, conflicting parent shapes, unsupported YAML, linked or
  hard-linked config files, collection-valued targets, tabbed indentation, and
  edits whose round-trip changes another value.
- Risk confirmation is based on effective before/after values: enabling
  automatic commits, switching project testing policy to `skip`, or restoring
  Codex `auto` dispatch. The confirmation prompt runs without a write lock and
  defaults to no. Non-interactive and `--json` calls return
  `confirmation_required` with a change preview; `--yes` confirms only that
  operation.
- Before publication, recheck project identity, config bytes and file identity
  against the snapshot taken before confirmation. Serialize writes, stage on
  the destination filesystem, preserve existing access metadata, verify the
  written bytes and parsed unrelated values, then atomically publish.
- Take a project-file snapshot rooted exactly at Shared `<business-root>/.heap`
  or External Private `knowledge_root`. Do not apply personal integration-source
  HOME or group/world-write policy to project config. Accept ordinary
  umask-created Shared files such as `0664`, preserve their mode/owner/xattrs,
  and require the owner to be able to write at publication. Keep symlink,
  hard-link, special-file, parent-identity, and External Private knowledge-root
  checks; never chmod an existing config to make it writable.
- External Private holds `checked_write` only during publication and history
  recording. Commit only `config.yaml` in the Private knowledge Git repository.
  If history fails before ref publication, remove only this operation's
  matching pending record and restore the original config after checking that
  it still matches the just-written snapshot. If a history ref already moved,
  finish its pending operation when possible; otherwise preserve the pending
  transaction and report `heap history retry` rather than overwrite its state.
- Do not create a config file on reset. Do not change task binding, saved task
  modes, testing overrides, startup reads, host files, or business Git state.

### 4. Validation & Error Matrix

| Condition | Behavior |
| --- | --- |
| `set` receives an unsupported key/value or `reset` an unknown key | Nonzero; one generic JSON error when requested; no write. |
| Write includes `--task` | Nonzero usage error; no task lookup or write. |
| Set value equals the current explicit value | `changed: false`; file bytes unchanged; no confirmation. |
| Set value equals a built-in default that was not explicit | Write the explicit value and report project source. |
| Reset key is absent, including missing config file | `changed: false`; preserve file absence and bytes. |
| Risky change without `--yes` in a non-TTY or JSON call | Nonzero `confirmation_required` with before/after and impact; no write or wait. |
| User declines an interactive confirmation | Nonzero; original config remains. |
| Config identity, bytes, permissions, or parent changes while confirming | Refuse publication; never overwrite the changed file. |
| Duplicate target, scalar/mapping conflict, unsupported YAML, link, or hard link | Refuse as ambiguous/unsafe; no partial write. |
| Candidate round-trip differs from requested value or an unrelated parsed value | Restore the original snapshot when still owned; report failure. |
| External Private history fails before its ref changes | Restore the original config and remove only the matching pending record. |
| External Private history ref changed but cannot finish | Keep recoverable pending state and report `heap history retry`; do not overwrite it. |

### 5. Good/Base/Bad Cases

- Good: setting `task_mode: development # team note` keeps the comment and
  records source `project`; resetting it preserves the comment as a comment.
- Good: adding `codex.dispatch_mode` to an existing nested mapping keeps its
  sibling keys, unknown root settings, and CRLF line endings.
- Base: resetting an absent override reports unchanged and does not create
  `config.yaml`.
- Bad: rewriting the entire YAML mapping drops comments or unknown settings;
  editing `codex` when it is a scalar silently replaces its meaning; or a
  confirmation prompt holds the Private registry lock while waiting.

### 6. Tests Required

- Exercise valid and invalid values for all six keys, explicit same-as-default,
  repeated set/reset no-ops, and rejection of `--task`.
- Use real files to verify comments, unrelated nested settings, quote escaping,
  unknown keys, LF/CRLF, duplicate/unsupported YAML, symlinks, hard links, and
  preserved access mode. With umask `002`, exercise Shared roots both inside
  and outside HOME and External Private under a group-writable HOME.
- Verify JSON confirmation previews, `--yes`, non-TTY refusal, interactive
  decline/accept, and a file change during confirmation.
- Verify External Private writes and commits only `knowledge_root/config.yaml`,
  leaves the business Git state and local `.runtime` untouched, and restores
  the original config after a pre-ref failure such as `index.lock`.
- Compare shipped script bytes with the source checkout's explicit config
  command mirror and verify both local receipt hashes.

### 7. Wrong vs Correct

#### Wrong

```python
config = parse_simple_yaml(path.read_text())
config[key] = value
path.write_text(dump_yaml(config))
```

This loses comments and unrelated formatting, truncates on failure, and can
overwrite an edit made while confirmation was open.

#### Correct

```python
snapshot = checked_config_snapshot(path)
candidate = edit_one_mapping_line(snapshot.text, key, value)
publish_document(path, candidate, validate=lambda: recheck(snapshot, project))
```

Use the existing atomic document publisher and Private checked-write/history
boundary; validate the exact affected path before and after publication.

## Scenario: personal preference candidates and comparison

The installed CLI provides `heap config --user [list|get|explain|set|reset]`
and `heap config explain <key> --compare-user [--task <dir>]`. Personal keys
are `testing_policy` (`normal|focused`) and `task_mode`
(`development|learning|discussion|creative`). Personal commands work outside a
project; comparison requires a valid project and reads at most one explicitly
selected task. The local project launcher retains project-only semantics.

Route only exact options before `--`, without interpreting an option's value as
another option. Validate action, scope, key and value before loading the
personal store. Ordinary `config`, root help and `init --user` retain their
existing routes. Comparison invokes only the installed distribution's isolated
Python `config explain --json`; validate its schema, selected key, values and
sources before combining it with the selected personal candidate. Never send
personal data to a project-local entry or execute repository code to compare.
When selecting Python for a non-Git External Private project, do not treat the
user's `.heap` library as the project root; exclude interpreters in the project
or reached through links into it. Suppress debug event writes for personal and
comparison invocations, including help, while leaving ordinary commands intact.

The versioned personal file contains only explicitly saved values. Unset is
distinct from an explicit default; repeated sets and resets of missing keys are
no-ops. The store validates its own inputs and file, while the CLI converts all
store exceptions to a generic `preference_store_error`. Do not expose store
paths, raw errors or unrelated personal values. User-only JSON reports
`scope: "user"`, `items` containing `key`, `set` and nullable `value`, and
write results containing the key, before/after and `changed`. Comparison keeps
the existing project result and adds `userPreference` and `comparison` with a
relation of `unset`, `same` or `different`. Same value is not inheritance.

Changing personal values requires Linux on ext-family filesystems or tmpfs;
ext4 and tmpfs have been exercised. Check for a trusted system Python 3.9 or
newer before changing the store. The atomic-write helper invokes it from a
fixed system location with `-IS`, without using `PATH` for personal metadata.
The user `.heap` directory and preference file must be user-owned and private
from group and other users; changing values requires owner write access. Reads
may succeed on other Unix filesystems when safety checks pass. Windows store
operations fail closed when ownership cannot be verified. Never automatically
take over an abandoned preference lock. Local `config --help` points to the
installed CLI for personal management and comparison without reading the store.

Candidates do not automatically affect task creation, testing, project config,
startup, hooks, authorization or evidence. Explain the effective time and
manual adjustment path. Read-only operations do not change task binding,
project files or Private history. Normal commands do not load the personal
store. Verify routing, scope mixing, option terminators, enum and error privacy,
selected-task sources and unchanged ordinary entry behavior in isolated homes.
