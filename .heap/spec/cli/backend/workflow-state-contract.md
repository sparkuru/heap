# Workflow-State Breadcrumb Contract

> Runtime contract for the per-turn `<workflow-state>` breadcrumb that
> `inject-workflow-state.py` / `inject-workflow-state.js` inject into
> every UserPromptSubmit.

---

## Overview

The breadcrumb is the **only** per-turn channel that fires while a Heap task
is active. It is intended for the main AI session, while sub-agent context
normally arrives through `inject-subagent-context` on class-1 platforms or a
pull-based prelude on class-2 platforms. Host behavior can still surface the
breadcrumb inside sub-agent turns, though, and hooks do not currently expose a
stable main-vs-sub-agent identity signal. Therefore: **every `[required · once]`
step that the workflow-walkthrough mandates for a given phase must also be
mentioned in that phase's breadcrumb tag block, and breadcrumb text must be
safe when read by a sub-agent.** If required gates are absent, the AI in the
main session will silently skip them. Prior bugs around planning gates and
Phase 3.4 commit reminders hit exactly this failure mode.

This document is the source of truth for the runtime mechanics. The user-facing
breadcrumb body lives in the bound task's `workflow.md` or the project default
`.heap/workflow.md`; this spec covers everything
**around** it (parsers, writers, lifecycle, reachability).

---

## Interactive finish permissions

Apply the same scope in Phase 3.4, Phase 3.5, generated finish-work skills and Copilot record-session prompts. Resolve the project mode before bookkeeping.

| User intent and project state | Expected action |
| --- | --- |
| Interactive Shared, explicit permission to commit and archive this task | Verify scope and checks. Commit its work, archive it, then record the session with the work hashes. The grant covers both routine metadata commits without another prompt. |
| Only one operation authorized | Do only that operation. For permitted writes without Git authority use `--no-commit`. |
| Metadata excluded or `session_auto_commit: false` | Respect the exclusion. Never manually stage or commit to bypass the setting. |
| Private or unattended | Preserve local metadata isolation and independent batch claims. Do not inherit the interactive grant. |

Branch validation and commit authorization are independent. Check hook effects and staged ownership. On a blocked commit report which records were written and which commits exist. Verify actual Git paths in an isolated project, including unrelated staged work. Check both newly rendered and updated templates.

## Marker syntax

Each breadcrumb body lives in a block of the selected workflow:

```
[workflow-state:STATUS]
<one or more lines of body text>
[/workflow-state:STATUS]
```

- STATUS character set: `[A-Za-z0-9_-]+` (letters, digits, underscores,
  hyphens). Examples: `planning`, `in_progress`, `in-review`, `blocked-by-team`.
- The body is read verbatim and inlined into the `<workflow-state>` block.
- Both the opening and closing tags must end with the same STATUS string.

The regex used by both the Python hook (`packages/cli/src/templates/shared-hooks/inject-workflow-state.py`)
and the OpenCode plugin (`packages/cli/src/templates/opencode/plugins/inject-workflow-state.js`)
is:

```
[workflow-state:([A-Za-z0-9_-]+)]\s*\n(.*?)\n\s*[/workflow-state:\1]
```

### Invariant: parser regex ↔ strip regex must use the same `\1` backreference

There are two regex consumers of the marker syntax:

1. **Parser** — extracts tag content for breadcrumb emission. Lives in `inject-workflow-state.py` (`_TAG_RE`) and `inject-workflow-state.js`.
2. **Stripper** — removes tag blocks from the workflow.md range injected at SessionStart (so AI doesn't read each block twice — once in the workflow overview, once in the per-turn breadcrumb). Lives in `session-start.py` (shared / codex / copilot copies), `workflow_phase.py`, and any future SessionStart-equivalent script.

Both regexes MUST use the `\1` backreference variant — `[workflow-state:([A-Za-z0-9_-]+)]...[/workflow-state:\1]` — so they only match well-formed pairs (same STATUS on open and close). A non-backreference variant like `[workflow-state:[A-Za-z0-9_-]+]...[/workflow-state:[A-Za-z0-9_-]+]` permits `STATUS_A...STATUS_B` mismatches, which can swallow surrounding content if a user typo'd the closing tag.

**Symptom of drift**: parser would refuse to emit content for a typo'd block (because parser uses `\1`), but stripper would silently consume it from the SessionStart payload (because stripper used the loose form). End result: the AI never sees that content via either channel — silent loss.

**Test invariant**: `test/regression.test.ts` `[strip-breadcrumb] _strip_breadcrumb_tag_blocks only strips matched STATUS pairs` covers the three boundary cases (matched, mismatched, nested orphan) for the strip side. The parser already enforces same-status pairing structurally via `\1`.

---

## Runtime contract

1. On every UserPromptSubmit (or platform equivalent — see hook reachability
   matrix below), the hook receives stdin JSON containing `cwd`.
2. It walks up from `cwd` to find `.heap/`. If none, exit 0.
3. It calls `common.active_task.resolve_active_task()` to look up the
   per-session active task. If absent → status is the pseudo `no_task`. If
   the pointer is stale (task dir deleted) → status is `stale_<source_type>`.
4. Otherwise it reads `task.json.status` from the resolved task directory. If
   the task directory exists but `task.json` is missing, malformed, or has no
   usable status, the hook emits the `task_error` pseudo-status and keeps the
   task directory name in the breadcrumb header.
5. It resolves the exact session's task snapshot when bound, otherwise the
   project `.heap/workflow.md`, and parses every `[workflow-state:STATUS]`
   block. A broken binding emits a diagnostic instead of using project text.
6. Codex may map `planning` / `in_progress` to `planning-inline` /
   `in_progress-inline` based on `codex.dispatch_mode`; all other platforms
   use the plain status.
7. It looks up the current status in the parsed map. If found → emits the
   block body in `<workflow-state>...</workflow-state>`. If not found →
   emits the generic line `Refer to workflow.md for current step.`
8. The output JSON has shape:

   ```json
   {"hookSpecificOutput": {
     "hookEventName": "<platform-event-name>",
     "additionalContext": "<workflow-state>...</workflow-state>"
   }}
   ```

   The platform host injects `additionalContext` as system-level preamble
   for that turn.

   `hookEventName` MUST echo the host's per-turn event name or the host's
   schema validator will reject the payload. The shared Python hook emits
   `UserPromptSubmit` for Claude, Codex, and Copilot. `_detect_platform()`
   resolves their session identity; an explicit platform value may also be
   supplied by project-local integrations. OpenCode and OMP use their own
   plugin or extension event formats instead of this Python envelope.

---

## OpenCode messages.transform contract

### 1. Scope / Trigger

OpenCode SessionStart and per-turn workflow-state plugins inject Heap
context through `experimental.chat.messages.transform`. That hook runs on
the in-memory transcript OpenCode is about to convert to model messages
(`SessionPrompt.run` and compaction). It does not write SQLite / TUI /
Web history. `chat.message` remains the persist path and must not be used
for Heap context (issue #553, replacing the persisted-synthetic-part
contract from #524).

### 2. Signatures

- `findLatestUserMessageIndex(messages) -> number`
- `latestUserPromptText(messages) -> string`
- `platformInputFromMessages(messages) -> { sessionID, agent } | null`
- `prependEphemeralText(messages, text) -> boolean`
- Hook name: `experimental.chat.messages.transform`
- Hook input from OpenCode is `{}`; session identity is read from the
  latest user message `info`.

### 3. Contracts

- Only the latest `info.role === "user"` message is cloned. Earlier user
  and assistant messages stay the original object references.
- The clone prepends `{ type: "text", text, synthetic: true }` parts.
  Ordinary parts on the clone keep their original objects; the original
  message's `parts` array is not mutated.
- Injection does not require a persisted `prt_...` identity. Attachment-only
  latest user messages still receive the ephemeral text parts.
- Workflow-state checks the skip keyword only against ordinary user text
  (`findUserTextPart`), never against ephemeral or stored synthetic parts.
- SessionStart injects rebuilt compact context onto the latest user message
  every model call. `<first-reply-notice>` is included only when the
  transcript has no assistant message.
- Plugin error handling leaves `output.messages` unchanged (prepend is the
  last step).
- Heap sub-agent turns (`info.agent` matching `heap-implement` /
  `heap-check` / `heap-research`) skip both plugins.

### 4. Validation & Error Matrix

| Condition | Required behavior |
|---|---|
| `messages` is missing or has no user message | No-op |
| Latest user message has no ordinary text part | Still prepend ephemeral text (attachment-only turns) |
| Skip keyword present in ordinary latest-user text | Workflow-state no-op; SessionStart still injects |
| `HEAP_HOOKS=0` / `HEAP_DISABLE_HOOKS=1` (legacy `TRELLIS_HOOKS=0` / `TRELLIS_DISABLE_HOOKS=1`) / `OPENCODE_NON_INTERACTIVE=1` | Both plugins no-op |
| Plugin order is reversed | Both ephemeral parts still precede ordinary latest-user parts |

### 5. Good / Base / Bad Cases

- Good: a two-turn transcript's first user message is byte-identical after
  transform; only the latest user message clone carries `<session-context>`
  and `<workflow-state>`.
- Base: an attachment-only latest user message gets ephemeral text parts
  prepended; the file part object is unchanged.
- Bad: mutating `chat.message` `output.parts` persists Heap context into
  history and makes revert restore it into the prompt box.

### 6. Tests Required

- Helper tests cover latest-user selection, clone-not-mutate, and prepend
  onto attachment-only messages.
- Real plugin tests run both plugin orders against a multi-turn transcript
  and deep-compare every historical message.
- SessionStart tests cover first-reply-notice presence vs absence after an
  assistant turn. Workflow tests cover default/custom/disabled skip keywords.
- Existing hook-disable, non-interactive, and Heap sub-agent exclusion
  tests remain mandatory, aimed at the transform hook.
- Template collection tests assert the helper ships through both fresh init
  and `heap update`; dogfood `.opencode/` copies must match template bytes.

### 7. Wrong vs Correct

#### Wrong

```javascript
parts[0].text = `${breadcrumb}\n\n${parts[0].text}`
insertSyntheticTextPart(parts, breadcrumb, "workflowState")
```

Both persist machine context into OpenCode history. The first also rewrites
the user's visible message.

#### Correct

```javascript
if (promptHasSkipKeyword(latestUserPromptText(messages), skipKeyword)) return
prependEphemeralText(messages, breadcrumb)
```

This changes only the in-memory model payload. Stored history and the TUI
keep the original user message.

---

## Source of truth

The selected `workflow.md` is **the only editable source** for breadcrumb body text. The
hook scripts (`.py` and `.js`) contain only the parser, no fallback text.

**Why no fallback dicts**: prior to v0.5.0-beta.20, both hook scripts shipped
a `_FALLBACK_BREADCRUMBS` / `FALLBACK_BREADCRUMBS` dict mirroring the
workflow.md content. The mirror inevitably drifted (different word polish in
each file), and the architecture invited copy-paste skew. Removing the
fallback collapses three sources to one. When `workflow.md` is missing or a
tag is absent, the hook degrades to the generic line — visible to the user as
an obvious bug they can fix, rather than being silently masked.

To customize breadcrumb wording, edit the `[workflow-state:STATUS]` block in
the bound task snapshot or project default, according to the intended scope.
No script change is required.

### Update boundary

The `[workflow-state:STATUS]` blocks are not the only runtime-sensitive
content in `workflow.md`. Phase headings, step headings, and platform marker
blocks such as `[codex-inline, Kilo, Antigravity, Devin]` are parsed by
`workflow_phase.py` / `get_context.py` when step-specific instructions are
loaded.

For that reason, `heap update` must update `workflow.md` as one managed
template file whenever the installed file still matches its tracked template
hash. It must not partially merge only `[workflow-state:*]` blocks. User edits
are protected by the normal hash-based modified-file flow, not by preserving
arbitrary prose outside tag blocks during automatic updates.

Regression invariant: an older hash-tracked workflow containing stale Codex
markers (`[Codex]` plus `[Kilo, Antigravity, Windsurf]`) must be replaced by
the current packaged template so `--platform codex` can resolve to
`codex-inline` or `codex-sub-agent` and still load Phase 2.1 detail.

---

## Status writer table

The table below enumerates every code path that writes `task.json.status` —
i.e., every path that can change which breadcrumb fires next turn. **Adding
a new writer requires updating this spec.**

| # | Writer | File:Line | Value | Trigger |
|---|--------|-----------|-------|---------|
| 1 | `cmd_create` | `packages/cli/src/templates/trellis/scripts/common/task_store.py` | `"planning"` | `task.py create "<title>"` (auto-sets the session pointer when available and no different unfinished task is active; `--no-start` always skips pointer movement) |
| 2 | `_record_start_state` (called from both `cmd_start` branches) | `packages/cli/src/templates/trellis/scripts/task.py` | `"in_progress"` (gated on prior `"planning"`; the same write also records `task.json.branch` when empty) | `task.py start <dir>`; a different unfinished active task requires `--switch` |
| 3 | `cmd_archive` | `packages/cli/src/templates/trellis/scripts/common/task_store.py:1275` | `"completed"` (flip + archive `mv`, but only after `_validate_branch_metadata` passes) | `task.py archive <dir>` |
| 4 | `emptyTaskJson` factory | `packages/cli/src/utils/task-json.ts:54` | `"planning"` (default) | TS callers (init, update) |
| 5 | `getBootstrapTaskJson` | `packages/cli/src/commands/init.ts:535` | `"in_progress"` (override) | `heap init` (creator path) |
| 6 | `getJoinerTaskJson` | `packages/cli/src/commands/init.ts:587` | `"in_progress"` (override) | `heap init` (joiner path) |
| 7 | migration-task via `emptyTaskJson` | `packages/cli/src/commands/update.ts:2483-2494` | `"planning"` (override on factory) | `heap update --migrate` for breaking-change manifest |

**No other writer exists.** No hook script writes `task.json.status` — verified
by `grep -rn '"status"' .heap/scripts/`. Linear-sync hook (`linear_sync.py`)
writes `meta.linear_issue` only.

### Scenario: active-task conflict guard

#### 1. Scope / trigger

`task.py create` and `task.py start` must not silently replace another unfinished task's pointer in the calling session.

#### 2. Signatures

`task.py create <title> --description <description> [--no-start]`; `task.py start <dir> [--switch] [--allow-empty-context]`; `find_active_task_conflict(task_path: str, repo_root: Path) -> ActiveTask | None`.

#### 3. Contracts

Inspect only the resolved calling session, with no single-session fallback. A different existing task blocks implicit switching unless its status is `completed` or `done`. Unknown, missing, and unreadable status stays protected; a stale pointer to a missing directory does not. Creation still runs `after_create` after reporting the retained pointer. `start <dir> --switch` is explicit and still respects the context-manifest gate. Same-task aliases are compared as resolved paths. Without identity, creation has no pointer and start retains degraded status updates. Shell-ticket-backed hosts must retain identity when `--switch` is before or after the task argument. The check and pointer write are separate operations, so concurrent writers sharing one session identity remain subject to a race.

#### 4. Validation & error matrix

| Condition | Result |
| --- | --- |
| Different active unfinished task, create | Create the task, keep the pointer, print switch guidance to stderr. |
| Different active unfinished task, start without `--switch` | Exit 1; keep the pointer and both task records unchanged; do not run `after_start`. |
| Same task, terminal task or stale pointer | Allow activation and preserve normal start/create hooks. |
| No session identity | Create without a pointer; start warns and updates the status in degraded mode. |
| `--switch` with an uncurated seeded manifest | Reject as before unless `--allow-empty-context` is also passed. |

#### 5. Good / base / bad cases

Good: create B while A is in review, see A retained, then deliberately switch to B. Base: create and start A with no prior active task. Bad: silently replace A, or treat a malformed A record as proof that A is finished.

#### 6. Tests required

Run real commands for protected and terminal statuses, missing or corrupt metadata, stale pointers, same-task path aliases, two sessions, no identity, `--no-start`, hooks and explicit switching. Assert pointer and both task records remain unchanged on rejection. Exercise the actual shell-ticket producer and consumer with the switch flag in either position.

#### 7. Wrong vs correct

Wrong: `set_active_task(new_task, repo_root)` without checking the current session. Correct: use `find_active_task_conflict(new_task, repo_root)` before implicit activation, or require an explicit `--switch` for start.

---

## Lifecycle events ≠ status transitions

Lifecycle events fire on task-management commands, NOT on status changes.
Subscribers must understand the difference:

| Event | Emitted at | Status when fired |
|-------|------------|-------------------|
| `after_create` | end of `cmd_create` | `"planning"` (just written) |
| `after_start` | end of `cmd_start` | `"in_progress"` if status was `"planning"`; otherwise unchanged. Re-running `start` does NOT re-fire status flip. |
| `after_finish` | end of `cmd_finish` | **unchanged** — `cmd_finish` only clears the per-session active-task pointer. Status stays whatever it was (typically `"in_progress"`). |
| `after_archive` | end of `cmd_archive` | `"completed"` (just written, then dir moved to `archive/YYYY-MM/`) |

**Common mistake**: subscribing to `after_finish` to mark a task "done" in an
external system (Linear, Jira). `after_finish` means "AI session closed its
pointer to this task" — the task may resume in a different session. The
correct event for "task is done" is `after_archive`.

---

## Reachability matrix

Which breadcrumbs actually fire in normal flow:

| Status | Reachability | Notes |
|--------|--------------|-------|
| `no_task` | ✅ reachable | Pseudo-status; emitted when `resolve_active_task()` returns no pointer. |
| `task_error` | ✅ reachable | Pseudo-status for an invalid binding, unreadable task record or unusable status. Report the gap and pause affected work. Repairs require authorization. |
| `planning` | ✅ reachable | After `cmd_create` (which now auto-sets the session pointer when available) and before `cmd_start`. `planning-inline` is the Codex inline-mode breadcrumb body for the same task status. |
| `in_progress` | ✅ reachable | After `cmd_start`, until `cmd_archive`. `in_progress-inline` is the Codex inline-mode breadcrumb body for the same task status. |
| `completed` | ❌ DEAD in normal flow | `cmd_archive` writes `status="completed"` and immediately moves the task dir to `archive/`. The session-pointer cleanup in `clear_task_from_sessions` runs before the move, so the resolver loses the pointer in the same call. The block body in workflow.md is preserved for a future status-transition redesign (e.g. an explicit `in_progress → completed` command) but no current code path produces it. |
| `stale_<source_type>` | ✅ reachable (rare) | Synthesized when the session pointer references a deleted task directory. Emits the generic body via `build_breadcrumb` because no `stale_*` tag is shipped. |

**Test invariant** (`test/regression.test.ts`): workflow-state blocks must
preserve the runtime gates that cannot be recovered from model memory:
`no_task` allows ordinary Q&A and read-only inspection without a task prompt
and requires consent before creating a task. A phase hint alone cannot
replace the [startup checks](project-context.md#questions-and-transitions-to-action).
Planning distinguishes lightweight PRD-only tasks from complex tasks requiring
`prd.md`, `design.md`,
and `implement.md`; in-progress keeps the commit step reachable before
`/heap:finish-work`. See:

- `test that workflow.md [workflow-state:in_progress] mentions commit (Phase 3.4)`
- `test that workflow.md [workflow-state:planning] mentions planning artifact gate`
- `test that workflow.md [workflow-state:no_task] asks for task-creation consent`

---

## Custom statuses

Forks can define custom statuses. To do so:

1. Add a `[workflow-state:my-status]...[/workflow-state:my-status]` block to
   the selected workflow (STATUS charset: `[A-Za-z0-9_-]+`).
2. Add a lifecycle hook (`hooks.after_*` in `.heap/config.yaml`) that writes
   `task.json.status = "my-status"` at the appropriate event. Without a
   writer, the tag is never read because no task ever carries that status.
3. (Optional) Add the status to `.heap/spec/cli/backend/workflow-state-contract.md`'s
   writer table when shipping the customization to other repos.

---

## Hook reachability matrix

The breadcrumb is **intended** for the main AI session. Sub-agents have their
own context loading paths, but host platforms may still run per-turn breadcrumb
hooks for child turns or inherit main-session per-turn context. Heap must not
rely on categorical breadcrumb invisibility inside sub-agents.

| Channel | Main session | Hook-inject sub-agent | Pull-prelude sub-agent | Extension-backed sub-agent |
|---------|:------------:|:---------------------:|:----------------------:|:--------------------------:|
| `<workflow-state>` per-turn breadcrumb | ✅ | ⚠️ possible host-dependent exposure | ⚠️ possible host-dependent exposure | ⚠️ possible host-dependent exposure |
| `inject-subagent-context` (`implement.jsonl`/`check.jsonl` + task artifact injection) | ❌ | ✅ | ❌ | ❌ |
| Pull-based prelude (`shared.ts:buildPullBasedPrelude`) | N/A | N/A | ✅ | fallback |

Hook-inject integrations: Claude, Codex (native `SubagentStart`), and OpenCode
(JS plugin). Copilot uses a pull-based prelude; Codex also has a marker-gated
pull fallback. OMP uses its extension, and dsh loads workflow skills inline.

**Implication**: sub-agent-required guidance must still be propagated through
`inject-subagent-context` for hook-inject platforms, `buildPullBasedPrelude` for
pull-prelude platforms, or OMP's task-context builder. Shared Python and
OpenCode load JSONL entries before PRD, optional design, and implementation
artifacts; OMP currently loads `prd.md`, optional `info.md`, then JSONL entries.
Breadcrumb text must additionally be safe if a sub-agent sees it:
main-session dispatch guidance must self-exempt `heap-implement` /
`heap-check` readers so they implement or check directly instead of spawning
nested Heap sub-agents.

---

## DO

- Edit the selected workflow's `[workflow-state:STATUS]` blocks for breadcrumb
  body changes; never duplicate the body in parser scripts.
- Keep `heap update` whole-file behavior for hash-tracked `workflow.md`.
  Breadcrumb tag updates alone are insufficient because platform routing
  markers outside those tags are runtime input too.
- Add a writer-table row to this spec when introducing a new status writer.
- Run the regression tests after editing breadcrumb bodies.
- When adding a `[required · once]` step to the workflow walkthrough, add a
  matching enforcement line to that phase's breadcrumb tag block in the
  same commit.

## DON'T

- Don't add fallback breadcrumb dicts back to `inject-workflow-state.py` or
  `.js`. Drift is structurally guaranteed.
- Don't implement special partial merging for `workflow.md` unless every
  runtime parser that consumes headings, platform blocks, and breadcrumb tags
  has an explicit compatibility strategy and upgrade test coverage.
- Don't introduce a `task.json.status` writer without updating this spec.
- Don't subscribe to `after_finish` to detect task completion — it doesn't
  mean what you think. Use `after_archive`.
- Don't silently re-route a writer to a different status without auditing
  every breadcrumb consumer (`session-start.py`, `inject-workflow-state.py`,
  `task.py list`, etc.).
- Don't rely on sub-agents not seeing the breadcrumb. If guidance is sub-agent
  relevant, propagate it via the appropriate channel above and keep the
  breadcrumb wording self-exempting.

---

## Mandatory triggers (must update this spec when changing)

- Marker syntax (regex / charset)
- Hook script structural change (parser, output envelope, what reads
  `task.json.status`)
- `workflow.md` update semantics in `heap update`
- New `task.json.status` writer (any path that mutates the field)
- Breadcrumb body that changes the contract (e.g. removing a `[required ·
  once]` enforcement line — flag in PR description)
- New lifecycle event added to `run_task_hooks`
- Reachability changes (e.g. wiring a new status transition that makes
  `completed` reachable)

Cross-reference: `cli/backend/quality-guidelines.md` "Routing Fixes: Audit
ALL Entry Paths" — that audit pattern is what this contract enforces for
the breadcrumb subsystem.

## Heap testing policy

The installed task.py testing command resolves the task override, project testing_policy and normal fallback in that order. A session without a task can read project policy. Writes require an explicit task or the current session's task. Use --set inherit to remove the override. Preserve testing.json when archiving. A policy is a requested behavior, never proof of a result.

The bundled workflow, native mirror, both in-progress breadcrumbs, inline skills and agent prompts must agree on scoped verification. Full review need not repeat tests. Focused mode should reuse valid evidence when relevant inputs match. Skip suppresses only optional automated tests; record actual omissions as skipped with a reason. Keep mandatory project and workflow checks, including applicable TDD requirements, and explicit user requirements. Never infer resolution of failures from a later unrelated check, matching HEAD or skipped work. Keep lint, types and CI separate.

## Heap task modes

Resolve task_mode at creation only. Missing task metadata always means development, even after a project changes its default. Allow mode selection while planning and preserve notes across changes. Once execution starts, keep the mode fixed across restarts and forced recreation. Make the same choice visible in both workflow hooks, handoff, inline prompts and the native workflow mirror.

Learning, discussion and creative work use MODE.md. Check for filled sections before archiving, leaving quality and unresolved disagreements to review. Pure non-code work does not require code manifests or Git commits. Actual code changes still follow the relevant engineering checks.

## Approved batches

The active agent verifies current user authority, permissions and target. Approval references and HANDOFF.md supply context only. A claimed step must be reconciled after interruption. Advise independent work only after checking scope, dependencies, ownership and actual side effects. Preserve explicit stops and the normal interactive flow.

Use immutable checkpoints under ignored `.heap/.runtime/unattended/` for Shared and legacy Private. For External Private follow [the project-level checkpoint contract](filesystem-safety.md#external-private-batches). Verify with a fresh scoped task.py testing result. Under skip the latest matching result may be passed or skipped; normal and focused require passed. Keep skipped distinct from passed, and keep the existing task, policy, source, time and history-digest checks. Neither result resolves unrelated failures or proves all required checks ran. Commit and archive require explicit coverage. Avoid implicit metadata commits. Preserve the same rules across breadcrumbs, session hooks, inline skills and the native workflow mirror.

### Unattended verification

#### 1. Scope

Check readiness when recommending, claiming and completing approved
work in Shared, legacy Private and External Private. Preserve the original
approval boundaries. Never start, switch or bind a task on behalf of a batch.

#### 2. Signatures

Use the existing `unattended next`, `begin DIR ACTION` and
`finish DIR ACTION --evidence TEXT` commands. The input reader takes the
business root, knowledge root and actual task folder. Return only a
versioned checkpoint with digests, never a copy of business input bytes.
Capture the Git revision at verify claim (or the unborn or manual marker).
Compare later committed changes against that baseline even if the working
files have been restored. Keep the revision with its original verification.
Report the reason for a recommended recheck in the optional `reason` field.

#### 3. Contracts

For `verify`, compare the claimed input with the current input and require
fresh task testing evidence. Resolve the task's actual mode. Reuse the
archive section validator on non-development outcomes and retain a digest
of the evaluated text. Check both input and outcome again before delivery.
Keep original testing records and completed actions when verifying again.
Changed inputs must not grant additional actions, reset an exhausted
retry budget, or override expiry or revocation.
Read version 1 without rewriting it. On the next successful mutation write
version 2, retain legacy evidence as such and preserve earlier verifications
in `previousVerify` when replacing the current proof. Refuse unknown formats.

#### 4. Validation and errors

| Condition | Expected behavior |
| --- | --- |
| Planning task | Permit planning. Withhold implementation, verification and delivery until start succeeds. |
| Missing or malformed lifecycle state | Reject unsafe progress. Keep independent tasks eligible. |
| Missing outcome or placeholder sections | No successful verification even if testing passed. |
| Changed business input or outcome | Withhold delivery. Reverify only when covered by current approval. |
| Real non-Git project | Explain the manual business-content check. Preserve policy and mode checks. |
| Unreadable Git state or unsafe input | Never silently treat the project as non-Git. |
| Pending side effect | Reconcile first. Accept an archive only at the confirmed destination of the same task. |

#### 5. Cases

Good: stage and commit the verified text without triggering verification
solely because the content moved from worktree to index to commit.
Base: a completed legacy batch stays closed. A missing legacy input digest
cannot certify a pending delivery. Bad: restore a previous policy value
after editing a file and reuse the old testing digest alone.

#### 6. Tests

Exercise real repositories with staged differences, same-size edits,
deletions and untracked files. Check generated project entry points and
the installed private runtime, including interrupted claims and old data.
Assert that startup does not inspect verification inputs. Confirm no
project-configured executable runs during content checks.

#### 7. Wrong vs correct

A matching HEAD and clean status do not identify the bytes that were
verified. Compare the visible business and task inputs and retain the
agent's independent review of check scope and actual Git effects.
