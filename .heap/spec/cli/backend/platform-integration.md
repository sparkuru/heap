# Platform Integration Guide

## P11.2 installed names

For generated Heap projects the following mapping supersedes legacy spelling in the historical examples below. Keep this checkout's own Heap tooling, attribution and historical input fixtures intact.

| Surface | New output |
| --- | --- |
| Claude Code and OpenCode | commands/heap/ and /heap: references |
| Skills and platform agents | heap- prefix in files, frontmatter, references and dispatch matchers |
| OpenCode and OMP | lib/heap-context.js and extensions/heap/ with matching imports |
| Copilot | hooks/heap.json and HEAP:COPILOT-GUIDANCE markers |
| CLI sessions and journal | HEAP_CONTEXT_ID and heap-session v2, with legacy read compatibility |
| Channels | HEAP_CHANNEL_ROOT, then legacy override, then ~/.heap/channels with fallback to an existing old store |

Check fresh six-host generation together with actual old receipts, repeated updates, protected edits, user-owned destinations and separate Heap projects. Check both CLI and SDK. A filename change without matching references, hooks and receipt detection is incomplete.

heap bundles exactly six integrations: Claude Code (`claude-code` / `--claude`), Codex (`codex` / `--codex`), GitHub Copilot (`copilot` / `--copilot`), OpenCode (`opencode` / `--opencode`), DeepSeek Harness (`dsh` / `--dsh`), and Oh My Pi (`omp` / `--omp`). The registry in `packages/cli/src/types/ai-tools.ts` and configurators in `packages/cli/src/configurators/` define their installed files.

`heap init --core-only` creates the shared framework without an integration. A user can connect another tool using its own project-local instructions or hooks; heap does not manage those files. Existing retired-platform files and receipt entries remain untouched during updates; see `commands-update.md`. Uninstall removes only the framework directory and recognized AGENTS.md and Copilot guidance blocks; see `commands-uninstall.md`.

## Architecture and contracts

- `AI_TOOLS` supplies built-in names, flags, managed paths, and render contexts. `PLATFORM_FUNCTIONS` maps those IDs to the corresponding template collectors and writers.
- Init and update use the same `collect<Platform>Templates()` map. Keep generated paths and bytes consistent and do not treat native directories alone as proof that heap owns their files.
- Claude Code and Codex perform additional initialization; Copilot, OpenCode, dsh, and OMP use the common map writer. Copilot's agent source files live under its own template directory.
- Codex and dsh share `.agents/skills/`. Render shared skill bytes neutrally and identically for both. Platform-private skills use the relevant platform context.
- Installed .heap/scripts must match the Heap Python templates. The source checkout is managed by its own `.heap/scripts`.
- Shared hook distribution includes only the hooks needed by the built-in platforms. The generic shell-session bridge remains available to project-local integrations, without an automatic native integration for unknown tools.

## Active task identity

`common/active_task.py` resolves a task per session. An explicit `HEAP_CONTEXT_ID` wins, with `TRELLIS_CONTEXT_ID` as a fallback for a missing or blank value; otherwise use verified payload or platform session identity, then a valid short-lived shell ticket. Unknown integrations can supply their own explicit identity. Do not use a global current-task file as a cross-session fallback.

OpenCode's plugin supplies session identity to shell commands with a shell-aware `HEAP_CONTEXT_ID` prefix. Codex uses native `SubagentStart` with a pull fallback; Copilot uses a pull-based prelude. OMP uses its extension, and dsh runs workflow skills inline. See `script-conventions.md` and `workflow-state-contract.md` for the shared resolver and breadcrumb contracts.

### Scenario: Codex Native `SubagentStart` Context Delivery

#### 1. Scope / Trigger

Trigger: Codex has a native sub-agent start hook. Heap must send only the
dispatched role's task context to a child without letting a stale environment
override the parent session or letting a missing parent borrow another window's
task.

#### 2. Signatures

```python
def resolve_active_task(
    repo_root: Path,
    platform_input: dict[str, Any] | None = None,
    platform: str | None = None,
    *,
    allow_single_session_fallback: bool = False,
    allow_environment_context: bool = True,
) -> ActiveTask: ...
```

The native hook path calls this resolver with `platform="codex"` and
`allow_environment_context=False`. The legacy `allow_single_session_fallback` argument is accepted for installed hooks and ignored even if true.

#### 3. Contracts

- Generated `.codex/hooks.json` keeps `UserPromptSubmit` and adds a
  `SubagentStart` matcher for exactly `heap-implement`, `heap-check`,
  and `heap-research`.
- Codex hook input uses parent `session_id`, `agent_type`, and `cwd`. A valid
  result is JSON with
  `hookSpecificOutput.hookEventName="SubagentStart"` and
  `hookSpecificOutput.additionalContext` beginning with
  `<!-- heap-hook-injected -->`.
- Implement/check context order is role JSONL, `prd.md`, optional `design.md`,
  then optional `implement.md`. Research receives the resolved `Active task:`
  path and research-only context; it must not read implement/check manifests.
- Codex may truncate model-visible `SubagentStart.additionalContext`, retain a
  head/tail preview, and add `Full hook output saved to: <path>`. Custom role
  profiles must treat this notice as stronger evidence than the marker: read
  the saved full output first, use the role-specific `Active task:` pull
  fallback if that read fails, and accept the marker as complete only when no
  saved-output notice is present. Marker absence without a saved-output notice
  also uses the pull fallback.
- Native dispatch (`codex.dispatch_mode: auto`) does not set a model on the
  spawned sub-agent by default — Codex's own precedence (spawn value ->
  `[agents]` default -> parent) means the child **inherits the main
  session's model** unless the generated `.codex/agents/heap-*.toml`
  pins one. Users tune this by editing `model` / `model_reasoning_effort`
  directly on those three files (matches Codex's own docs); there is no
  `.heap/config.yaml` indirection. `configureCodex()` and
  `collectTemplateFiles()` (via `preserveCodexAgentModelKeys()` in
  `configurators/codex.ts`) both extract any existing top-level `model` /
  `model_reasoning_effort` lines from the on-disk file and re-insert them
  after `sandbox_mode` in the freshly rendered template. Init and update
  record the pristine template hash for recognized model overrides, and
  update compares against the same baseline before auto-updating. If a file
  contains other edits, unsupported syntax, or an old customized receipt
  whose pristine baseline cannot be recovered, retain the normal conflict
  behavior instead of assuming it is safe to overwrite. Static templates
  ship these settings as commented hint lines only.

#### 4. Validation & Error Matrix

| Condition | Required result |
| --- | --- |
| recognised role + parent session maps to a live task | emit role-specific `additionalContext` |
| unknown/missing/malformed parent session | exit successfully with no output |
| one unrelated runtime session exists | no output; never use sole-session fallback |
| inherited `TRELLIS_CONTEXT_ID` conflicts with parent session | parent `session_id` wins on this native path |
| complete output contains marker and no saved-output notice | child uses the injected role context directly |
| output contains `Full hook output saved to: <path>` | child reads the referenced full output before role work |
| referenced full-output file cannot be read | child uses its role-specific `Active task:` pull fallback |
| no saved-output notice and marker is absent | child uses its role-specific `Active task:` pull fallback |
| stale/missing task, malformed hook JSON, or unexpected error | fail open; Codex still starts the child |
| non-Heap `agent_type` | no Heap output |

#### 5. Good / Base / Bad Cases

- Good: a parent session dispatches `heap-implement`; the child receives
  its curated implementation context and does not dispatch another role.
- Good: Codex truncates a long payload but supplies a saved-output path; the
  child reads that file before using any marker retained in the head preview.
- Base: project Hook trust is pending; the child reads the dispatch prompt's
  `Active task:` value and follows the marker-absent pull protocol.
- Bad: a retained marker causes the child to ignore a saved-output notice, or
  research loads `implement.jsonl` / `check.jsonl`.

#### 6. Tests Required

- Parse generated Hook config and assert both event registrations plus the
  narrowed matcher.
- Black-box the shared hook for valid, unknown, malformed, concurrent, and
  non-Heap subagents; assert the output envelope, marker, ordering, and
  environment-override isolation.
- Cover `auto` default, explicit `inline`, legacy `sub-agent`, and invalid
  configuration across JSONL seeding, effective workflow platform, and the
  Codex workflow-state banner.
- Assert `configureCodex()` and `collectPlatformTemplates("codex")` remain
  byte-equivalent and distribute the shared injector.
- Assert all three generated role profiles place the saved-output notice check
  before marker handling, fall back when the saved file is unreadable or the
  marker is absent, and preserve implement/check/research role boundaries.

#### 7. Wrong vs Correct

**Wrong:** call the ordinary resolver with defaults from `SubagentStart`; its
environment override can select a
different parent task.

**Correct:** make the strict native call explicit while preserving the defaults
for legacy shell, hook, and pull-based consumers.

**Wrong:** treat `<!-- heap-hook-injected -->` as proof that the entire
model-visible payload survived host truncation.

**Correct:** let `Full hook output saved to: <path>` take precedence, read that
file first, and use the role-specific pull fallback only when recovery fails.

### Scenario: Hook installation root resolution

#### 1. Scope / Trigger

Codex hook commands run in the session working directory, which may be below the Heap installation or inside a nested Git repository. Shared subagent hooks also need the Heap root for task and context lookup.

#### 2. Signatures

Generated `.codex/hooks.json` registers `UserPromptSubmit` and `SubagentStart` commands using `{{PYTHON_CMD}} -X utf8 -c <launcher> .codex/hooks/<script>.py`. `find_repo_root(start_path: str) -> str | None` in the shared subagent hook returns the nearest ancestor containing a `.heap` directory.

#### 3. Contracts

The Codex launcher walks the actual process cwd and its ancestors, chooses the nearest `.heap` directory, and invokes the corresponding hook with the same Python interpreter. It does not use the JSON payload to select the executable. Without any `.heap`, it falls back to cwd. The hook path remains the final argument so managed uninstall can recognize it. The child inherits stdin, stdout, and stderr and its exit status is returned. A nearer installation with a missing hook fails instead of silently selecting an outer one. `{{PYTHON_CMD}}` supports the configured host interpreter, including `python` or `py -3` on Windows.

The shared subagent hook resolves its task root from the event cwd, regardless of nested `.git` directories or worktree `.git` files, and accepts a `.heap` directory symlink. Native Codex still requires the exact parent session and never uses the single-session fallback. All roles require a matching binding or explicit task context. OMP prioritizes HEAP_CONTEXT_ID over session ID and transcript path (with TRELLIS_CONTEXT_ID as legacy fallback). Missing or unmatched identity yields no task even with a single runtime record.

Codex hashes the project hook command declaration, so changing it can require renewed `/hooks` approval. The host does not supply an authenticated source-config path to the command. A parent-approved launcher can execute a nearer nested hook, and the shared hook imports Python from the selected event root; the user explicitly chose nearest-installation behavior after this risk was reproduced. Trust the selected nested project and its Heap runtime. This is not an execution isolation mechanism.

#### 4. Validation & Error Matrix

| Condition | Required behavior |
| --- | --- |
| Root, nested directory, nested Git repo, or linked worktree | Both generated Codex commands locate the installation and preserve task context. |
| Heap installed below a larger Git root | Select the installation, not the Git top level. |
| Nearest `.heap` is a file or broken link | Ignore the invalid marker and continue looking upward. |
| Nearest valid installation has no matching script | Fail without executing an outer installation's script. |
| Shared hook has no valid Heap root | Exit successfully without injected context. |
| Child hook exits nonzero or writes stderr | Return the same status and stderr; stdin and stdout remain intact. |
| Missing or unrelated Codex parent session | Emit no native subagent context; never borrow another session. |

#### 5. Good / Base / Bad Cases

Good: a child Git repository inherits the enclosing Heap task while the command executes its selected installation's hook. Base: a single project starts Codex at its installation root. Bad: use `git rev-parse --show-toplevel` when Heap was initialized inside a larger checkout, or treat a command hash as proof that a dynamically selected nested script is trusted.

#### 6. Tests Required

Execute both generated commands with real input and task contexts from roots, nested Git directories, paths containing spaces, installations below a Git root, worktrees, and symlinked `.heap` directories. Assert nearest-root selection, streams and exit codes, missing marker behavior, exact-session isolation, Windows command rendering, and managed update/uninstall behavior. Record whether native Windows and live Codex trust review were tested.

#### 7. Wrong vs Correct

Wrong: invoke `.codex/hooks/<script>.py` relative to session cwd, or equate the nearest `.git` with the Heap root. Correct: resolve the nearest `.heap` from the execution cwd for the launcher and from the event cwd for shared context lookup, with the trust limitation above.

## Retained platform context delivery

| Platform | Context mechanism |
| --- | --- |
| Claude Code | Shared Python hooks and agent definitions. |
| Codex | Native `SubagentStart` with marker-gated pull fallback. |
| GitHub Copilot | Pull-based agent prelude plus its project hooks. |
| OpenCode | Plugin injects session and sub-agent context. |
| DeepSeek Harness | Shared workflow skills run inline. |
| Oh My Pi | Project extension and `.omp/agents/` definitions; no Python hook installation. |

#### OpenCode injection contract (issue #264)

OpenCode is a hybrid class-1 platform: its main session uses `tool.execute.before` for sub-agent prompt mutation, while separate `session-start.js` and `inject-workflow-state.js` plugins add context to model requests. V1 uses `experimental.chat.messages.transform` and V2 uses `session.hook("context")`. Both can fire in child sessions, so filter Heap subagents before adding main-session context.

**Required contract** for either request-context adapter:

```js
import { isTrellisSubagent } from "../lib/trellis-context.js"

if (isTrellisSubagent(platformInput)) {
  // Context was supplied by the parent's tool.execute.before.
  return
}
```

`isTrellisSubagent()` lives in `lib/trellis-context.js`; it matches the three Heap agent names, optionally preceded by a single OpenCode namespace and `/` or `:`.

**Sub-agent task resolution order** in `inject-subagent-context.js` `tool.execute.before` (only later steps run when earlier ones miss):

1. Exact session runtime context lookup for `input.sessionID` (writes a `session:<key>` source)
2. `Active task: <path>` line parsed from `args.prompt` first non-empty line (source `prompt-hint`). If neither lookup succeeds, leave the task unbound.

`buildPrompt()` for implement / check / finish / research **must** prepend `<!-- heap-hook-injected -->` so generated agent definitions in `.opencode/agents/*.md` can detect a successful injection (Heap-internal contract; OpenCode itself ignores the marker).

A sole runtime record never establishes ownership. Test unknown and unmatched sessions against a single unrelated file and verify its bytes remain unchanged.

#### OpenCode v1/v2 plugin entrypoints

OpenCode 1.2 invokes every module export as a function; OpenCode v2 requires a default object with `id` and `setup`. V2 also discovers the direct files used by v1, so separate nested v2 plugins still leave the v1 files reported as failed. See the [v1.2 loader](https://raw.githubusercontent.com/anomalyco/opencode/v1.2.0/packages/opencode/src/plugin/index.ts) and [v2 migration guide](https://opencode.ai/docs/build/plugins/migrate-v1/).

- Each generated direct plugin has exactly one default export. `lib/opencode-entrypoint.js` selects the v1 factory or v2 object once per process. Probe only the currently running executable with `--version`, without a shell, with a bounded timeout and output; validate the complete version string and cache the result. Never search `PATH` for a different binary.
- Accept explicit `TRELLIS_OPENCODE_MAJOR=1|2` for source-hosted or otherwise unidentifiable launchers. Node/Bun/Deno runtime versions are not OpenCode versions. On unknown or future majors use the historical v1 shape and warn where a host can be identified; users can set the explicit override. Do not infer that a future major supports the v2 protocol.
- V2 adapts `session.hook("context")` into ephemeral message copies and `tool.hook("execute.before")` into the existing handler. Accept v2 `shell`/`subagent` and `agent` as well as v1 `bash`/`task` and `subagent_type`; propagate the exact session key to shell commands. Honor existing hook-disable flags and keyword filtering. Do not register the v2 compaction hook.
- Init and update collect the same assets. Preserve user-modified plugins during update and report the conflict: an old customized v1 plugin requires user reconciliation before it can work in v2. Keep the repo-local plugin and library copies aligned with generated assets.
- Test actual exports with a 1.2-style callable loader and v2 event registration; exercise prompt ordering, no history mutation, skip/disabled behavior, session isolation, and subagent injection. Where available, initialize a temporary project and use a real v2 process with a local simulated provider to inspect model requests and stored history. Record versions and any native-platform or runtime limits.

### Scenario: research output and available tools

#### Scope and signatures

The shared Python hook's `validated_research_task(repo_root, task_dir)` and OpenCode's `validatedResearchTask(ctx, taskRef)` validate a research output target before it enters an injected prompt. `get_research_context` / `getResearchContext` supplies the resulting scope to Claude-compatible, native Codex, and OpenCode research agents.

#### Contracts

- A valid active task must exist within the resolved `.heap/tasks` tree. Support a symlinked `.heap`, normalize supported task aliases, and reject outside/stale paths, control characters, backticks, and a `research` path that is a symlink or a non-directory.
- Never use the sole-other-session fallback to select a research write destination, even when the caller has no identity. Exact session context and an explicit context-key override remain valid; OpenCode also accepts a validated `Active task:` dispatch hint. The same rule applies to implement and check.
- If a target is valid, direct the researcher to persist findings only under that task's `research/`; forbid modifying code, specs, other task files, or other paths. If no valid target exists, instruct it to ask the caller to establish a task or explicitly authorize a location before writing. Native Codex emits no context when its strict parent session has no valid task, so the agent definition remains its fallback.
- These are instructions, not filesystem authorization or protection against later symlink changes. A platform's sandbox and permissions remain responsible for enforcing actual writes.
- Refer to available, configured search and documentation tools without assuming Exa. OpenCode agent templates must not contain obsolete `mcp__exa__*` permission entries or introduce a blanket MCP allow; retain other pre-existing permissions and respect user policy.
- The shared hook and Claude/Codex local copies must match. Keep the generated and repository-local OpenCode guidance, validation and v1/v2 adapters aligned.

#### Validation matrix

| Condition | Required behavior |
| --- | --- |
| Exact session points to a valid task | Inject that task's research directory and forbid other writes. |
| Missing/stale session with one foreign session | Do not infer the foreign task; ask for a destination. |
| OpenCode explicit valid task hint | Use the validated hint, including with a symlinked workflow. |
| Task or research path escapes or is unsafe | Do not present it as a write destination. |
| Search provider absent or denied | Do not name it as required or override the user's permissions. |

#### Good / bad and tests

Good: a researcher writes a concise topic report under the selected task and returns its path. Bad: a prompt simultaneously requires persistence and forbids every file write, or borrows another session's sole task. Exercise generated hooks and OpenCode v1/v2 event adapters with exact, missing, stale, foreign, hinted, symlinked and escaping task paths; assert retained permissions and provider-neutral guidance. Validate built CLI output in an initialized project and record whether a live model/provider was available.

## Sub-agent dispatch protocol

The main session prefixes each Heap sub-agent dispatch with `Active task: <path>`. Implement/check agents work directly and do not recursively spawn another implement/check agent. Retained platform hooks or pull-based preludes load the relevant PRD, optional design and implementation plans, and JSONL-referenced context. Test these paths using generated files and do not claim live-host behavior without running that host.

## Planning Artifact and JSONL Context Contract

### Scope / Trigger

Task planning is artifact-driven:

- `prd.md` is created by `task.py create` and stores requirements, constraints, and acceptance criteria.
- `design.md` is required for complex tasks and stores technical design, boundaries, data flow, contracts, and tradeoffs.
- `implement.md` is required for complex tasks and stores execution order, checklist, validation commands, and rollback points.
- `implement.jsonl` / `check.jsonl` are spec and research manifests for implement/check context. They do not replace `implement.md`.

Lightweight tasks may be PRD-only. Complex tasks must have `prd.md`, `design.md`, and `implement.md` before `task.py start` moves the task into implementation.

### Lifecycle

1. **Create** — `task.py create` writes `task.json` with `status = planning`, creates the default `prd.md`, and creates empty `implement.jsonl` / `check.jsonl` when a sub-agent-capable platform is detected. Curation instructions are printed to the console, never written into the files.
2. **Plan** — AI updates `prd.md`. If the task is complex, AI also writes `design.md` and `implement.md`; if sub-agent/spec context is needed, AI curates jsonl entries.
3. **Review / start** — the user reviews the planning artifacts. `task.py start` is valid when the task's artifact gate is satisfied.
4. **Consume** — the shared hook and OpenCode plugin load jsonl entries followed by `prd.md`, `design.md` and `implement.md` when present. OMP currently loads `prd.md`, optional `info.md`, then role-specific jsonl entries; other task artifacts remain available on disk for the agent to read.

### Signatures

**Placeholder row schema** (`{"_example": "..."}`) — written by Trellis versions before this contract change. `task.py validate` rejects it, matching PR preflight, which treats it as unresolved scaffolding. Remediation: delete the line, or replace it with a curated row.

**Curated row schema** (written by AI):

```json
{ "file": "<repo-relative-path>", "reason": "<one-line rationale>" }
```

Optional `type: "directory"` is supported for directory entries. Consumers ignore any other fields.

### Contracts

| Contract                  | Enforcer                                        | Behavior                                                                           |
| ------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| Task creation             | `task_store.py`                                 | Always creates default `prd.md`; never auto-creates `design.md` or `implement.md`. |
| Lightweight planning gate | workflow-state / SessionStart / continue        | PRD-only is valid when the task is clearly small.                                  |
| Complex planning gate     | workflow-state / SessionStart / continue        | Requires `prd.md`, `design.md`, and `implement.md` before `task.py start`.         |
| Non-entry detection       | Every jsonl consumer                            | Row without a `file` key is treated as non-entry and skipped.                      |
| Empty-file tolerance      | hook / prelude / plugin readers                 | Missing or empty jsonl is tolerated; task artifacts still load.                    |
| Context order             | shared hook / OpenCode plugin                   | jsonl entries → `prd.md` → optional `design.md` → optional `implement.md`. |
| OMP context order         | OMP extension                                   | `prd.md` → optional `info.md` → role-specific jsonl entries. |
| Archived self-references  | `task_context.py` validation                    | Preserve JSONL bytes. For an archived task, remap only exact `.heap/tasks/<same-task-name>/...` references into that archive copy. Other paths retain repo-root resolution. |

### Validation & Error Matrix

| Condition                                              | Behavior                                                                                              | Exit / Surface          |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ----------------------- |
| `implement.jsonl` is empty (freshly created)           | `cmd_validate` reports 0 errors; `cmd_list_context` prints "(no curated entries yet)"                 | Exit 0                  |
| `implement.jsonl` holds a legacy `{"_example": …}` row | `cmd_validate` prints "Placeholder \`_example\` row …" with file, line, and remediation                | Exit 1                  |
| `implement.jsonl` entry points at non-existent file    | `cmd_validate` prints "File not found: …" per row                                                     | Exit 1                  |
| Archived self-reference exists in the archive copy     | Resolve inside `.heap/tasks/archive/<year-month>/<same-task-name>/`; do not rewrite the manifest        | Exit 0                  |
| Archived self-reference is absent from the archive copy | Report it missing even if an active task with the same name has recreated the path                         | Exit 1                  |
| Archived self-reference traverses or follows a symlink outside the archive | Reject it as missing; never fall back to the historical active-task path                    | Exit 1                  |
| Lightweight task has only `prd.md`                     | Valid planning state; SessionStart / continue can ask for start review                                | No error                |
| Complex task is missing `design.md` or `implement.md`  | Stay in planning; ask user to complete missing planning artifacts                                     | Hook / command guidance |
| Sub-agent platform detected, but jsonl is missing      | Context readers fall back to task artifacts and warn where applicable                                 | No create failure       |

### Good / Base / Bad Cases

- **Good**: complex task has `prd.md`, `design.md`, `implement.md`, and curated jsonl manifests. Context consumers load jsonl entries first, then all three artifacts.
- **Good (archived)**: a moved task keeps its JSONL byte-for-byte; validation binds exact historical self-references to files or directories inside its archive copy while unrelated repository paths still resolve from the repository root.
- **Base**: lightweight task has only `prd.md`. SessionStart / continue treats this as a valid planning state and may ask for start review.
- **Bad**: complex task has only `prd.md` plus seed-only jsonl. SessionStart / continue must keep the task in planning; it must not treat jsonl file existence as implementation readiness.
- **Bad (archived)**: validation resolves a historical self-reference through a recreated active task, or accepts `..` / a symlink that escapes the archived task directory.

### Wrong vs Correct

#### Wrong

```python
def is_ready(task_dir: Path) -> bool:
    return (task_dir / "prd.md").is_file() and (task_dir / "implement.jsonl").is_file()
```

File existence alone cannot distinguish a lightweight PRD-only task from an incomplete complex task, and a seed-only jsonl manifest is not curated context.

#### Correct

```python
def planning_next_action(task_dir: Path, is_complex: bool, inline_mode: bool) -> str:
    if not (task_dir / "prd.md").is_file():
        return "write-prd"
    if is_complex and (
        not (task_dir / "design.md").is_file()
        or not (task_dir / "implement.md").is_file()
    ):
        return "complete-complex-artifacts"
    if not inline_mode and not has_curated_jsonl(task_dir):
        return "curate-jsonl"
    return "review-before-start"
```

The route depends on task intent, artifact presence, and execution mode. Missing optional artifacts are skipped for lightweight tasks, but complex tasks cannot enter implementation until their planning artifacts are complete.

For archived validation, resolving every JSONL path as `repo_root / file_path`
is wrong because a preserved self-reference points at the task's former active
location. Resolve only the exact same-task prefix against the archived task
directory, require its canonical target to stay within that directory, and
leave every unrelated path on normal repository-root resolution.

### Tests Required

- **Create behavior**: `task.py create` creates default `prd.md` and empty jsonl only on sub-agent-capable platforms, and prints the curation instructions to the console.
- **Consumer tolerance**: `inject-subagent-context.py` skips rows without a `file` key and still injects task artifacts.
- **Validate placeholder**: `task.py validate` passes for empty jsonl and fails with a remediation message for a legacy `{"_example": …}` row, in both active and archived tasks.
- **Validate archive binding**: cover archived self files and directories, unrelated paths, a missing archive copy with a recreated active task, traversal, symlink escape, and unchanged active-task behavior.
- **List-context empty**: `task.py list-context` prints "(no curated entries yet)" for an uncurated jsonl.
- **Artifact gates**: workflow-state, SessionStart, and continue distinguish PRD-only lightweight tasks from complex tasks that still need `design.md` / `implement.md`.

## Context Injection Limits Contract (`context_injection`)

### 1. Scope / Trigger

Sub-agent context injection (hook Python + OMP extension TS + OpenCode plugin)
caps how much task context is inlined into a sub-agent's first prompt. Added for
#441 (task `07-22-subagent-context-limits`). Any change to injection formatting,
caps, binary detection, or config keys MUST be applied to **all three**
implementations:

- `packages/cli/src/templates/shared-hooks/inject-subagent-context.py`
- `packages/cli/src/templates/omp/extensions/trellis/index.ts.txt`
- `packages/cli/src/templates/opencode/lib/trellis-context.js`

### 2. Signatures

- Python: `common.config.get_context_injection_limits() -> dict[str, int]`,
  `truncate_utf8(data: bytes, cap: int) -> bytes`,
  `_is_binary_content(data: bytes) -> bool`
- OMP TS: `readContextInjectionLimits(projectRoot: string)`,
  `truncateUtf8(data: Buffer, cap: number)`, tested through the extension hooks
- OpenCode JS: `readContextInjectionLimits(repoRoot)`, `truncateUtf8(buf, cap)`,
  `materializeFile(basePath, filePath, reason, limits, budget)`

### 3. Contracts

`.heap/config.yaml` section (ships commented in the template; defaults live in code):

```yaml
context_injection:
  max_file_bytes: 32768        # per implement.jsonl / check.jsonl referenced file
  max_artifact_bytes: 65536    # per task artifact (prd.md / design.md / implement.md)
  max_total_bytes: 131072      # whole payload; overflow degrades to index lines
```

- `0` disables that limit; invalid values fall back to the default. Python and
  OpenCode warn about invalid values; OMP currently ignores them silently.
- Shared Python/OpenCode notice strings:
  - truncation: `\n[heap: truncated at {cap} bytes — read {path} for the full content]`
  - degradation: `[heap: not inlined (total context limit reached) — {path} ({size} bytes): {reason}]`
  - binary reference: `[heap: not inlined (binary file) — {path} ({size} bytes): {reason}]`
- Artifact reasons: `Requirements document` / `Technical design document` / `Execution plan document`.
- Accounting includes headers and notices in `max_total_bytes`. Shared Python
  and OpenCode process jsonl entries before prd → design → implement.md.
  OMP uses its own Markdown layout, loads prd and optional info before jsonl,
  and supplies its own omission and required-read notices.
- Truncation is UTF-8-safe: back off over continuation bytes; drop an incomplete lead byte.
- JSONL-referenced files are classified from bytes, not extensions. A NUL byte
  or invalid UTF-8 marks the file as binary. Binary bytes are never decoded or
  inlined, including when `max_file_bytes` and `max_total_bytes` are `0`; only
  the binary-reference notice counts toward the total budget.
- `task.py validate` emits non-blocking hygiene warnings (yellow, exit code unchanged):
  code-file extension outside `.heap/spec/`, `docs/`, `docs-site/`, or the task's
  own dir; and entries larger than `max_file_bytes`.

### 4. Validation & Error Matrix

- unreadable referenced file → skipped (pre-existing behavior, unchanged)
- file > `max_file_bytes` → truncated + truncation notice
- artifact > `max_artifact_bytes` → truncated + truncation notice
- next block would exceed `max_total_bytes` → index line instead of content
- referenced file contains NUL or invalid UTF-8 → binary-reference notice only
- invalid config value → default for that key + stderr warning, never a crash

### 5. Good/Base/Bad Cases

- Good: curated spec files of a few KB — output byte-identical to pre-cap behavior.
- Base: one 2 MiB file → ≤32 KiB inlined + notice; total payload ≤128 KiB.
- Binary: PNG or invalid UTF-8 with unlimited caps → path/size/reason notice,
  with no `=== path ===` block and no decoded bytes.
- Bad (guarded): setting values via env vars or CLI flags — not supported; config.yaml only.

### 6. Tests Required

- Python: `packages/cli/test/scripts/context-injection-limits.integration.test.ts`
  (probe-spawned; fixture matrix: at-cap / 1-over / UTF-8 straddle 2-byte & 3-byte /
  3-file total overflow / `0` disable / config override / golden under-cap / validate warnings).
- OMP: `packages/cli/test/templates/omp.test.ts` exercises configured limits,
  truncation, binary input, and total-budget handling through extension hooks.
- OpenCode: `packages/cli/test/templates/opencode.test.ts`
  `describe("opencode context injection limits (issue #441)")` — same binary
  and limit behavior through the real prompt-injection plugin seam.
- Template: `trellis.test.ts` asserts config.yaml's `context_injection` section exists and is fully commented.

### 7. Wrong vs Correct

#### Wrong

Change a notice string, binary predicate, or cap semantics in one implementation
only; infer binary content from the extension; or account only file bodies (not
headers/notices) toward the total budget.

#### Correct

Keep the configured limits, byte-based binary predicate, safe truncation, and
accounting behavior consistent across loaders, while preserving OMP's distinct
format and order. Update the relevant regression suites with any change.

## Parent / Child Task Tree Contract

### Scope / Trigger

Use parent/child task trees when a request contains multiple deliverables that can be planned, implemented, checked, and archived independently. The hierarchy is for work structure and review scope, not for dependency scheduling.

### Signatures

```bash
python3 ./.heap/scripts/task.py create "<title>" --description "<one-line summary>" --slug <name> --parent <parent-dir>
python3 ./.heap/scripts/task.py add-subtask <parent-dir> <child-dir>
python3 ./.heap/scripts/task.py remove-subtask <parent-dir> <child-dir>
```

### Contracts

| Contract              | Enforcer                                      | Behavior                                                                                                                          |
| --------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| New child creation    | `task_store.py`                               | `create --parent` writes the child's `parent` field and appends the child directory name to the parent's `children` list.         |
| Existing task link    | `task_store.py`                               | `add-subtask` links two existing active tasks; the child must not already have a different parent.                                |
| Unlink                | `task_store.py`                               | `remove-subtask` verifies the child's `parent`, removes all matching child entries, and clears the child's `parent`.                |
| Filtered listing      | `task.py`                                     | `list` traverses descendants of filtered-out nodes and matches the same task set as `list --json`.                                |
| Parent responsibility | workflow / skills                             | Parent task owns source requirements, task map, cross-child acceptance, and final integration review.                             |
| Child responsibility  | workflow / skills                             | Child task owns one independently verifiable deliverable, including its own dependencies and acceptance criteria.                 |
| Archive progress      | `script-conventions.md` / `children_progress` | Parent `children` is historical. Archiving a child does not prune it from the parent; missing active children count as completed. |

### Validation & Error Matrix

| Condition | Required behavior |
| --- | --- |
| Child records a different or absent parent | `remove-subtask` exits 1 before either task file is written, including on repeated unlink. |
| Child records the requested parent but `children` is missing, malformed, or lacks the child | Normalize the parent list and clear the child's parent, preserving legacy repair behavior. |
| Parent lists the same child more than once | Remove every occurrence while leaving unrelated entries intact. |
| A self-parent task is unlinked | Update its parent and children together in a single file write. |
| A nonmatching task has matching descendants | Traverse through it; print each matching descendant once at the nearest visible depth. |
| Duplicate, one-sided, or cyclic links | Visit every valid active task at most once; filtered text and JSON expose the same matching set. |
| The tree exceeds Python's recursion limit | Iterative traversal completes and still exposes matching descendants. |
| The second unlink write fails | Report the half-written relationship; do not claim the two files changed atomically. |

### Good / Base / Bad Cases

- **Good**: parent task records the overall requirement set and lists child deliverables; each child has its own PRD and any ordering dependency is written in that child's planning artifacts.
- **Base**: a single lightweight task uses no parent/child structure.
- **Bad**: parent task is started as a generic "manager" implementation task while child tasks are the only real deliverables.
- **Bad**: one child depends on another but the dependency is only implied by the parent/child tree. The child artifact must state the dependency explicitly.

### Tests Required

- Workflow template guidance must mention when to use parent/child task trees and where dependency ordering belongs.
- Task system references must match the archive invariant in `script-conventions.md`.
- Exercise wrong-parent and repeated unlink without changing either file, valid and legacy unlink, duplicate and self-links, and the existing checked-write failure path. Compare filtered text and JSON across multi-level, deep, orphaned, one-sided, duplicate, and cyclic trees.

### Wrong vs Correct

Wrong: clear `child.parent` before verifying it refers to the requested parent, or stop traversing when a parent fails a list filter. Correct: validate the relationship before writes and apply filters to display independently of traversal.

---

## Workflow Step Detail Loading

`.heap/workflow.md` contains per-phase step detail under `#### X.X` headings, with per-platform variants demarcated by `[Platform Name, ...]` … `[/Platform Name, ...]` blocks.

Load step detail on demand (both commands and hooks use this):

```bash
python3 ./.heap/scripts/get_context.py --mode phase                                   # Phase Index (no --step)
python3 ./.heap/scripts/get_context.py --mode phase --step 1.1                        # Step 1.1 (all platforms)
python3 ./.heap/scripts/get_context.py --mode phase --step 1.2 --platform codex       # Step 1.2, Codex-filtered
```

Platform markers are filtered by matching `[...]` block membership against the given platform name (case-insensitive; accepts `claude-code` and `Claude Code`). Lines outside any marker block are always kept.

---

## Windows Encoding Fix

All hook scripts that output to stdout must include the Windows encoding fix.
This includes platform-specific `session-start.py` copies that opt out of
`shared-hooks/session-start.py` (`codex/hooks/session-start.py` and
`copilot/hooks/session-start.py`), because they still print JSON payloads with
`ensure_ascii=False`.

When a hook can resolve the Heap project directory before printing, prefer
the shared helper from `.heap/scripts/common/__init__.py`:

```python
def configure_project_encoding(project_dir: Path) -> None:
    scripts_dir = project_dir / ".heap" / "scripts"
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))

    try:
        from common import configure_encoding  # type: ignore[import-not-found]

        configure_encoding()
    except Exception:
        pass
```

Call it after resolving `project_dir` and before `json.dumps(...,
ensure_ascii=False)` is printed.

For standalone hooks that cannot safely import `.heap/scripts/common`, use
the local fallback pattern:

```python
# IMPORTANT: Force stdout to use UTF-8 on Windows
# This fixes UnicodeEncodeError when outputting non-ASCII characters
if sys.platform == "win32":
    import io as _io
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[union-attr]
    elif hasattr(sys.stdout, "detach"):
        sys.stdout = _io.TextIOWrapper(sys.stdout.detach(), encoding="utf-8", errors="replace")  # type: ignore[union-attr]
```

### Tests Required

- Regression coverage must assert every platform-specific Python
  `session-start.py` template contains:
  - `from common import configure_encoding`
  - `configure_encoding()` before printing JSON
  - `ensure_ascii=False` at the JSON output boundary
- When a platform copies rather than consumes `shared-hooks/session-start.py`,
  treat Windows stdout encoding as part of the copied contract, not as an
  optional implementation detail.

---

## SessionStart Hook: additionalContext Size Constraint

### Adaptive First-Reply Notice

#### 1. Scope / Trigger

Heap uses a one-shot visible acknowledgment as proof that otherwise-hidden
SessionStart context loaded. This contract applies to every live implementation
that already provides that proof: the shared Claude Code Python hook, the
Codex hook, and OpenCode's startup plugin.

The acknowledgment is an instruction inside the existing context string, not a
new payload field or host UI feature. Copilot remains notice-free until its
model-visible consumption is verified end to end.

#### 2. Signatures

| Implementation | Injection signature | Adaptive notice? |
| --- | --- | ---: |
| `shared-hooks/session-start.py` | Existing shared hook output (`hookSpecificOutput.additionalContext`) | Yes |
| `codex/hooks/session-start.py` | Existing Codex SessionStart payload when hooks are enabled and approved | Yes |
| `opencode/lib/session-utils.js` + `plugins/session-start.js` | Compact context prepended to the first user message and marked for persistence | Yes |
| `copilot/hooks/session-start.py` | Microsoft's documented `SessionStart.hookSpecificOutput.additionalContext` payload | No |

The **update-hint rider** (see below) is narrower still — it exists only in
`shared-hooks/session-start.py`. Codex's own `session-start.py`, the OpenCode
plugin each build their own payload and do not carry it.

#### 3. Contracts

- Put `<first-reply-notice>` near the top of model-visible startup context,
  before current-state or other orientation blocks.
- On the first visible assistant reply, briefly acknowledge that Heap
  SessionStart context loaded, then continue directly with the user's request.
- Choose the acknowledgment language in this exact order:
  1. the language of the user's current request, meaning the user message that
     triggered the first visible reply;
  2. if that request has no clear natural language, an explicitly established
     project communication language;
  3. if neither provides a language, the language-neutral fallback exactly
     `heap SessionStart ✓`.
- The acknowledgment must not alter the language used for the remainder of the
  response.
- Emit the acknowledgment only once per session. Do not repeat it on later
  assistant replies.
- Do not infer a fallback language from operating-system locale, source files,
  README frequency, commit history, or other repository content.
- Keep hook payload keys, compact context content, event timing, and
  per-session deduplication unchanged.
- OpenCode persists startup context once per session. OMP has a separate
  extension-backed startup and per-turn workflow injection path.
- **The Heap update reminder rides this block, and only this block.** When
  `get_update_hint()` returns a hint, exactly one line is inserted between the
  notice head and tail: `Also relay this heap maintenance notice on its own
  line in that same reply: {update_hint}`. When it returns `None` the notice is
  **byte-identical** to the plain `FIRST_REPLY_NOTICE` constant — no empty
  block, no placeholder line, nothing to diff. See "SessionStart update
  reminder" below.

#### 4. Validation & Error Matrix

| Condition | Required behavior |
| --- | --- |
| First request has a clear natural language | Acknowledgment uses that request language; the rest of the response keeps its intended language |
| Request has no clear natural language and project instructions explicitly establish a communication language | Acknowledgment uses the explicit project language |
| Neither request nor project instructions provide a language | Acknowledgment is exactly `heap SessionStart ✓` |
| Later assistant reply in the same session | No repeated acknowledgment |
| Repeated OpenCode message in one session | Startup context is not prepended again |
| Shared or Codex hook output | Existing payload keys and `SessionStart` event name remain unchanged |
| Copilot SessionStart | Context remains notice-free |

#### 5. Good / Base / Bad Cases

- **Good:** an English request receives a brief English proof-of-load sentence,
  then the requested work continues in English.
- **Base:** a code-only request in a project that explicitly establishes Japanese
  as its communication language receives a brief Japanese acknowledgment.
- **Fallback:** a request and project with no language signal receive
  `heap SessionStart ✓`, then processing continues directly.
- **Bad:** the notice says `say once in Chinese`, requires `exactly one short
  Chinese sentence`, includes a fixed Chinese acknowledgment, or causes the
  remainder of an otherwise non-Chinese response to switch languages.

#### 6. Tests Required

- Execute shared and Codex hook templates; assert exact payload shape, normal
  compact context blocks, the adaptive priority, neutral fallback, one-shot
  rule, and absence of fixed Chinese wording.
- Build OpenCode context and exercise its plugin entry point; assert adaptive
  notice content, first-message prefix and persistence, and no second injection
  in the same session.
- Exercise OMP startup and `before_agent_start` with its own event contract.
- Keep Copilot regression assertions notice-free.
- Validate the injected instruction contract deterministically. Do not attempt
  to test an LLM's actual language classification in template tests.

#### 7. Wrong vs Correct

```text
# Wrong: fixed language steers the conversation
<first-reply-notice>Say once in Chinese that Heap loaded.</first-reply-notice>

# Correct: request language -> explicit project language -> neutral fallback
<first-reply-notice>
Use the language of the user message that triggered this reply. If it has no
clear natural language, use an explicitly established project communication
language. Otherwise output exactly `heap SessionStart ✓`. Continue directly
without altering the language of the remainder of the response. Emit once.
</first-reply-notice>
```

### SessionStart update reminder

#### 1. Scope / Trigger

Cross-layer contract change: a Python module's private helper became public and
gained a second caller in a different layer (the shared hook), and that caller
changes user-visible output. The reminder previously existed only on the
`get_context.py` text-mode path, so hook-driven platforms — Claude Code
included — never saw it. This repo ran ten versions behind before anyone
noticed.

#### 2. Signatures

```python
# .heap/scripts/common/session_context.py:460
def get_update_hint(repo_root: Path, context_key: str | None = None) -> str | None

# .heap/scripts/common/session_context.py:421 (private)
def _update_marker_path(repo_root: Path, context_key: str | None = None) -> Path

# shared-hooks/session-start.py:322 (private)
def _resolve_update_hint(trellis_dir: Path, context_key: str | None) -> str | None

# shared-hooks/session-start.py:85 (private)
def _build_first_reply_notice(update_hint: str | None) -> str
```

#### 3. Contracts

- `get_update_hint` returns `"heap update available: {current} -> {latest}, run heap update"` or `None`. It is public because two layers call it; do not re-privatize.
- `context_key` is **passed in, not re-resolved**. The hook already read the session id from hook stdin; that is more reliable than `session_context`'s environment-only fallback chain. Shell entry points pass nothing and keep the old behavior.
- The once-per-session marker is `.heap/.runtime/update-check-{safe_key}.marker`, where `safe_key` is the sanitized context key truncated to 160 chars. With no context key it falls back to `TERM_SESSION_ID`, then `ppid-{n}`. **That fallback is why the key must be threaded through**: `TERM_SESSION_ID` identifies a terminal *window*, so the marker would mute the reminder for every later session opened in the same window.
- The marker is written before the version comparison, not after, so a probe that finds no update still costs one `heap --version` per session rather than one per turn.
- The whole path is best-effort. A missing scripts dir, an import error, or any exception while probing versions leaves the payload untouched (`session-start.py:341` catches bare `Exception` on purpose).
- Scope is the shared hook only. Codex's own `session-start.py`, the OpenCode plugin, and the OMP extension build their own payloads and do not carry the rider.

#### 4. Validation & Error Matrix

| Condition | Behavior |
| --- | --- |
| Marker already exists for this context key | `None` — no version probe at all |
| No project version readable | `None` |
| Version probe fails, hangs, or the CLI is absent | `None`, marker **not** written, so the next session retries |
| Current version ≥ latest | Marker written, `None` returned |
| Current version < latest | Marker written, hint returned |
| Hint is `None` | Notice is byte-identical to `FIRST_REPLY_NOTICE` |
| Scripts dir missing / import fails | `None`; SessionStart context still emitted normally |

#### 5. Good / Base / Bad Cases

- **Good:** a session on an outdated install gets one extra line inside `<first-reply-notice>`, the model relays it on its own line in the first reply, and no later turn repeats it.
- **Base:** an up-to-date install produces the unchanged notice, byte for byte. This is the property to assert — it is what proves the feature is invisible when it has nothing to say.
- **Bad:** the reminder is added as a separate context block. It then lives where `<first-reply-notice>` does not — model context nobody reads — which is the exact failure this change fixed.

#### 6. Tests Required

- `regression.test.ts` `[session-update-hint]`: assert the hint line appears between head and tail when a newer version is available. Assertion point is the rendered payload string, not `get_update_hint`'s return value.
- Assert byte-identity of the notice against `FIRST_REPLY_NOTICE` when no hint exists.
- Assert a failing or hanging `heap` CLI leaves the payload untouched **and** leaves the check for the next session (covered by "[session-update-hint] a failing or hanging heap CLI stays silent and leaves the check for the next session").
- Assert the marker filename derives from the passed context key, not from `TERM_SESSION_ID`, when both are present.

#### 7. Wrong vs Correct

##### Wrong

```python
# A second, always-present block
blocks.append(f"<heap-update>{get_update_hint(repo_root)}</heap-update>")
```

Two problems: it emits an empty block when there is no hint (so every payload differs from the previous release's bytes), and it lands in a channel the model reads but never speaks.

##### Correct

```python
notice = _build_first_reply_notice(_resolve_update_hint(trellis_dir, context_key))
```

One line inside the block that is already contracted to become spoken output; identical bytes to the plain constant when there is nothing to say.

### Constraint

Claude Code truncates `hookSpecificOutput.additionalContext` at **~20 KB**. When exceeded, only a ~2 KB preview is shown and the full payload is written to a fallback file (`tool-results/hook-*-additionalContext.txt`). AI agents do **not** proactively read the fallback file, so any content past the preview is effectively invisible.

Codex has even tighter limits — users report 40-80 KB payloads consuming most of the context window on large projects.

### Size Budget (measured on Heap dev repo)

| Block                |       Size | Notes                                                                                                                                 |
| -------------------- | ---------: | ------------------------------------------------------------------------------------------------------------------------------------- |
| `<session-context>`  |     0.1 KB | Fixed                                                                                                                                 |
| `<current-state>`    |     0.3 KB | Compact developer/git/task state                                                                                                      |
| `<heap-workflow>` |     4.4 KB | Compact Phase Index after stripping workflow-state blocks, comments, and platform markers; detailed phase bodies are loaded on demand |
| `<guidelines>`       |     0.5 KB | Context order + spec index paths only                                                                                                 |
| `<ready>`            |     0.1 KB | Fixed                                                                                                                                 |
| **Total**            | **6.0 KB** | **Under 20 KB ✓**                                                                                                                     |

Historical note: pre-workflow-rewrite (v0.4.0-beta.10) the payload included a 16 KB `<instructions>` block (start.md content). Later iterations injected a large `<workflow>` block. Current SessionStart uses `<heap-workflow>` with a compact Phase Index and leaves detailed steps to `/heap:continue` / phase-context loading.

### Guidelines: Paths-only

Before: every `.heap/spec/*/index.md` was inlined in `<guidelines>` (10 KB+
on this repo). Main agents rarely need every index at SessionStart, and
sub-agents receive their specific spec / research context through
`implement.jsonl` / `check.jsonl` or pull-based prelude loading.

Now: `<guidelines>` contains only the artifact read order and available spec
index paths, including `.heap/spec/guides/index.md`. Agents read the relevant
index on demand after the task and phase are known.

### Task Status Guidance

`SessionStart` reports task status and artifact presence, but it does not
approve implementation. Planning tasks stay behind the review gate: lightweight
tasks may be PRD-only, while complex tasks need `prd.md`, `design.md`, and
`implement.md` before `task.py start`.

For `in_progress` tasks, `SessionStart` points the AI to the per-turn
`<workflow-state>` block and restates the implementation/check context order.
Dispatch-vs-inline behavior belongs to workflow-state, skills, and agent
definitions, not to a large SessionStart instruction block.

### Design Decision: Inject Orientation, Not References

**Context**: earlier SessionStart payloads injected full `workflow.md`, full
`get_context.py` output, and sometimes command-sized instruction blocks. Large
repositories crossed host truncation thresholds, leaving the AI with a preview
instead of the actual workflow guidance.

**Decision**: SessionStart now injects only compact orientation:

1. compact current state (developer, git summary, active task, journal, spec
   index count)
2. compact `<heap-workflow>` Phase Index
3. artifact read order and spec index paths
4. current `<task-status>`

Detailed workflow steps, task artifacts, and spec content are loaded on demand
through `/heap:continue`, `get_context.py --mode phase --step <X.Y>`, skills,
sub-agent context injection, or pull-based preludes.

**Rule**: When adding content to SessionStart, prefer paths and one-action
orientation over inline reference text. Keep the measured total comfortably
below host truncation limits.

---

## Workflow-state injection

Per-turn breadcrumb bodies are sourced from `[workflow-state:STATUS]` blocks in the selected task workflow or the project default. Shared hooks, OpenCode plugins, and OMP extension must preserve the same task identity and state semantics. `prompt_injection.skip_keyword` is an exact first-line token; do not broaden it into a substring match. See `workflow-state-contract.md` for validation and failure behavior.

## Bootstrap & Joiner Task Auto-Generation

`heap init` generates a first-session task based on checkout state. Three branches dispatch off two filesystem flags:

| `.heap/` exists? | `.heap/.developer` exists? | Meaning                                                           | Task generated                           |
| ------------------- | ----------------------------- | ----------------------------------------------------------------- | ---------------------------------------- |
| no                  | n/a                           | First-time `init` on this project                                 | `00-bootstrap-guidelines` (creator flow) |
| yes                 | no                            | Fresh clone / per-checkout first-init (new machine, new teammate) | `00-join-<slug>` (joiner flow)           |
| yes                 | yes                           | Same dev re-running init                                          | none (no-op)                             |

### Design Decision: `.developer` File Is the Per-Checkout Signal

**Context**: we need a signal for "this checkout has never been init'd by this developer before" to trigger joiner onboarding.

**Options Considered**:

1. `.heap/workspace/<name>/` directory existence — ❌ this dir is committed to git, so a fresh clone already has it
2. A registry file listing onboarded developers — ❌ needs migration + bookkeeping, over-engineered for single-user checkouts
3. `.heap/.developer` file existence — ✅ **chosen**

**Decision**: Use `.heap/.developer` (gitignored) as the per-checkout onboarding signal.

**Why**: `.heap/.developer` is declared in `.heap/.gitignore` (template `gitignore.txt`), so it is never committed. A fresh clone has an empty `.developer` slot by construction; the first `init` writes it. Subsequent same-machine re-inits see the file and no-op.

**Consequence (accepted)**: Same developer on two machines (laptop A + laptop B) gets a joiner task on laptop B. This is fine — it's a chance to re-read the spec, and archiving is one command.

**Anti-pattern**: Do not use `.heap/workspace/<name>/` existence as "this developer already onboarded" — that directory is the journal archive and belongs to git.

### Gotcha: Joiner Dispatch Must Be Wired in Two Places

`heap init` has two code paths that both reach the end of initialization but through different branches of `init()`. Any new init-time trigger (joiner onboarding, future first-session tasks, etc.) must be registered in **both**:

**Path 1 — Main dispatch** (`src/commands/init.ts`, near the end of `init()`):

- Reached only when `!isFirstInit` is false **OR** `options.force` / `options.skipExisting` is set
- Fires from the block that runs after `createWorkflowStructure` + `init_developer.py`

**Path 2 — Re-init fast path** (`handleReinit`, inside `doAddDeveloper` branch):

- Reached when `.heap/` already exists AND user runs default `heap init --user <name>` (no `--force`, no `--skip-existing`)
- `init()` short-circuits via `if (!isFirstInit && !options.force && !options.skipExisting) { await handleReinit(...); return; }` — main dispatch is **never executed**

Both paths must capture the pre-existing `.developer` state **before** running `init_developer.py` (which writes the file), then use that snapshot to decide whether joiner generation applies.

```typescript
// Path 1 (init end) — snapshot at init() start
const hadDeveloperFileAtStart = fs.existsSync(developerFilePath);
// ... later, after init_developer.py:
if (!isFirstInit && !hadDeveloperFileAtStart) {
  createJoinerOnboardingTask(cwd, developerName);
}

// Path 2 (handleReinit) — snapshot just before init_developer.py
const hadDeveloperFileBefore = fs.existsSync(developerFilePath);
execSync(`${pythonCmd} ${initDeveloperScript} "${devName}"`, { ... });
if (!hadDeveloperFileBefore) {
  createJoinerOnboardingTask(cwd, devName);
}
```

**Test coverage requirement**: integration tests must cover BOTH paths. The quick way to detect regressions is to run `init` without `force: true` and assert joiner-task creation — tests that all pass `{ force: true }` will miss Path 2 bugs entirely.

---

## Scenario: Initialize without generic specs

### 1. Scope / Trigger

Applies to `heap init --empty-spec` and the interactive empty-spec choices for single repositories, monorepos, and custom registries.

### 2. Signatures

The CLI accepts `--empty-spec`; programmatic `init(options)` receives `emptySpec?: boolean`. Empty mode cannot be combined with `--template`, `--append`, or `--overwrite`.

### 3. Contracts

Empty mode skips built-in backend, frontend, package, and shared-guide spec files. A fresh project need not contain `.heap/spec/`; an existing spec tree is never rewritten or deleted by empty mode, including under `--force`. Runtime files, selected platforms, developer setup, and monorepo configuration still initialize. The explicit flag ignores a supplied registry without looking it up or persisting a new source. An existing registry source is preserved and may still supply future updates. Empty mode is not a persistent ban on a later explicit spec or registry operation.

Plain `--yes` and the existing “from scratch” default keep the generic templates. Interactive single-repo and monorepo flows offer an empty option; marketplace, direct and unavailable registry flows retain their existing defaults while allowing empty selection. The first bootstrap task uses domain-neutral, optional spec guidance and does not invent backend/frontend related paths. Generated start, before-dev, and check instructions treat missing indexes as valid and do not recreate them automatically.

### 4. Validation & Error Matrix

| Condition | Required behavior |
| --- | --- |
| `--empty-spec` with a registry | No registry probe or download for that initialization. |
| `--empty-spec` with template, append, or overwrite | Report a conflict before project writes. |
| Existing spec tree plus empty mode | Preserve its files; do not claim new spec ownership. |
| Interactive registry has no index or is unavailable | Offer empty mode while preserving direct-download or abort defaults. |
| Later update without a configured registry | Do not regenerate the omitted generic specs. |
| Previously configured registry | Preserve its normal update behavior; empty mode does not disable it. |

### 5. Good / Base / Bad Cases

Base: plain `heap init -y` still creates the usual starter specs. Good: `heap init -y --empty-spec` sets up runtime files and leaves specs absent. Bad: calling “from scratch” empty while silently creating backend/frontend guides, or deleting existing specs during forced empty re-init.

### 6. Tests Required

Cover fresh and existing projects, forced re-init, monorepo, interactive defaults, explicit conflicting flags, configured/direct/offline registries, no registry lookup for the flag, bootstrap metadata, generated entry guidance, and update. Test the built CLI and context scripts in a temporary project; separately report native-platform and live-registry limits.

### 7. Wrong vs Correct

```ts
// Wrong: a single-repo-only skip leaves monorepo generic guides behind.
skipSpecTemplates: emptySpec

// Correct: skip all generic spec generation in both modes.
skipAllSpecTemplates: skipAllSpecTemplates || emptySpec
```

---

## Common mistakes

- Updating a configurator without its registry entry, CLI flag, init behavior, and update collector.
- Writing platform-specific bytes to the shared `.agents/skills/` root.
- Changing generated scripts without syncing the dogfood copy.
- Treating an old platform receipt as authority to delete user files.
- Assuming a native agent or hook capability without checking its actual integration.

## External Private host discovery

### Scope
User-level hooks and plugins resolve Private projects without project-local instructions. Test the event and the subsequent CLI process separately.

### Commands
Use `heap integration install|doctor|update|uninstall <host>` for codex, claude or opencode. Run `heap probe`, `heap context` and `heap task current --source` inside the host shell.

### Contract
Host cwd and native session ID identify the copy and pointer. A confirmed Private hook returns minimal phase and binding data. A new session must check its own binding. Prompt guidance cannot enforce authorization. Caller-controlled text and other sessions' pointers must stay out of initial instructions.

In a verified Private copy, only an absent pointer for a known session
means `no_task`. A damaged pointer, missing task or phase outside the public
allowlist yields `status=unavailable`, `phase=unknown`, `bound=false` in
the minimal lookup. Check status before interpreting the boolean. Only after
rechecking identity and integration ownership may the hook emit a fixed
diagnostic directing the agent to `heap context --mode startup`. Never
disclose task names, private rules or custom phase names in that diagnostic.
The trusted full report can resolve a valid custom phase.

### Validation
An unregistered project, conflict or HEAP_INTEGRATION_DISABLE=1 must produce no private context. A current installation can still report unknown approval. Verify the host's actual delivery. A shell with a different filesystem view can return unmanaged even after a successful hook.

### Cases
On Linux with Codex CLI 0.180.0, workspace-write at the registered root and read-only discovery below it both worked. A writable subdirectory sandbox exposed a read-only .git placeholder at its working directory. The resolver stopped there as designed for ambiguous nested boundaries.

### Assertions
Use PROJECT/EXTERNAL/README.md and test/scripts/user-integration.test.ts. Assert the first command sequence, tool exit codes, an unbound second session awaiting explicit choice, and the original pointer hash after switching. Check the private history and business index after uninstall.

### Common mistake
A successful model turn can contain failed shell commands. Record the failure and verify the same workflow at the registered root with `codex -C <business-root>`. Never bypass an ambiguous .git boundary based on its permissions alone.

## First-run choices

### Scope

Apply to a new installation, including a repository with existing code.
Keep re-entry, joining an existing team and explicit reconfiguration separate.

### Signatures

Use `heap init [--private] [--monorepo | --no-monorepo]`. Explicit tool,
workflow, Spec and Pack options supply their respective decisions.

### Contracts

After resolving identity, offer tools, workflow, Spec and an optional Pack
in that order. Only ask for missing choices. Default to Native, built-in
guidelines and no Pack with no configured sources. Gate package selection
on detection. Offer one policy for all packages before asking per package.
Use the [workflow source rules](commands-workflow.md), [Pack installation
contract](commands-pack.md) and [deferred knowledge entry](project-context.md).
Tool detection is a local hint. It grants no installation permission and
does not establish file ownership.

### Validation and errors

| Input | Expected result |
| --- | --- |
| Cancel during selection | No new project files, host changes or private registration |
| Conflicting normalized package names | Stop before writing package files |
| User declines cross-project hooks | Continue Private setup without host changes |
| Non-interactive defaults | No new prompts, implicit remote lookups or dependency installation |
| Optional installation fails after publication | Identify completed work and the failed operation |

### Examples

Use a single project for the baseline. For a workspace with `@team/api`
and `web`, selecting a default of `api` must refer to the actual package
key. Reject another package that maps to the same key.

### Regression checks

Exercise both modes in a terminal and via flags. Check the selected
workflow, package scope with `heap context --mode packages`, Spec ownership,
unchanged user edits on re-entry and an unchanged Private business index.

### Common mistake

Writing a package template before asking about the Pack can leave files
behind on cancellation. Resolve all choices before publishing the first
project file.

## External Private initialization

### Scope
Fresh External Private uses installed scripts and external knowledge. Keep Shared and Legacy writers separate. A registration alone does not establish a populated workspace.

### Interface
Route `heap init --private` through the read-only probe and Private planner. Send a version 1 JSON plan on stdin to `heap.py --distribution init-private --plan` (16 MiB maximum). Preserve the positional developer form for existing callers.

For a monorepo, send `packages` (entries with `name`, `path`, `isSubmodule` and `isGitRepo`) together with `defaultPackage` and an explicit `spec` map. Use unique, safe unscoped names and checkout-relative paths. The default must name a declared package. Only declared package roots and shared `guides` may receive specs. Omit both package fields for the original single-project plan. Private `-y` requires explicit `--monorepo` to enable package detection.

Render `config.yaml` in external knowledge from the installed template and validated metadata. On recovery validate the pending package fields again and compare the rendered config with the pending copy before publication. Never accept arbitrary YAML from the plan.

### Contract
Only prompt on first use with terminal input and output, without -y. Collect the first-run choices before registration. Use built-in defaults offline. Empty spec is an explicit empty map. Missing spec requests the bundled default. Inspect project evidence without executing scripts. Store mainline.md and optional review in private history. User-level installation follows successful initialization and needs independent confirmation or explicit host flags with --install-integrations.

### Validation and failure
Keep Git checkout environment independent of the calling repository. Reject non-Markdown Spec assets, links and escaped paths. Check the private tree under checked_write. Resume pending files from the original copy, refuse conflicting edits and never infer success from a non-empty directory alone. A host failure must identify what succeeded and how to retry.

### Cases
Preserve empty and custom specs on repeat. Append missing files only. An attached developer may add their own journal without committing existing edits. Register then initialize must still offer choices. A normal team .trellis tree stays intact.

### Tests
Use private-assets, private-init-plan, init-private and private-init-plan.integration tests. Verify with the built CLI under an isolated HOME, a real terminal and a dirty checkout. Include cancellation, Git environment overrides, interrupted writes and a separate clone.

### Common mistake
The Shared Codex label promises project skills. Use the user-level label for Private and never dispatch a project-level configurator there.
