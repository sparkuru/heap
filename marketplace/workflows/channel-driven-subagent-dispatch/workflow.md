# Channel-Driven Sub-Agent Dispatch Workflow

---

## Core Principles

1. **Plan before code** — define the task, planning artifacts, and acceptance criteria before implementation.
2. **The main session coordinates** — the main session clarifies requirements, plans the task, dispatches workers, updates specs, commits, and finishes the work.
3. **Implementation and checking run in channel workers** — use `heap channel spawn` for implement/check workers by default instead of host-native sub-agents.
4. **Pass context explicitly** — worker context order is `jsonl entries -> prd.md -> design.md -> implement.md`.
5. **Keep results auditable** — use `heap channel messages --raw` for worker events; pretty output is an operator dashboard and may truncate progress.
6. **Persist authorized task decisions** — requirements, research, plans, and review conclusions belong in task files.

---

## Heap System

### Developer Identity

When authorized to set up the project, initialize your identity:

```bash
python3 ./.heap/scripts/init_developer.py <your-name>
```

### Spec System

`.heap/spec/` stores project engineering guidelines. Before writing code, load the package/layer specs relevant to the task:

```bash
python3 ./.heap/scripts/get_context.py --mode packages
```

### Task System

Each task has its own directory under `.heap/tasks/{MM-DD-name}/` with `task.json`, `prd.md`, optional `design.md`, optional `implement.md`, optional `research/`, and `implement.jsonl` / `check.jsonl`.

Common commands:

```bash
python3 ./.heap/scripts/task.py create "<title>" [--slug <name>] [--parent <dir>]
python3 ./.heap/scripts/task.py start <name>
python3 ./.heap/scripts/task.py start <name> --switch # switch from another unfinished task
python3 ./.heap/scripts/task.py current --source
python3 ./.heap/scripts/task.py finish
python3 ./.heap/scripts/task.py archive <name>
python3 ./.heap/scripts/task.py validate <name>
```

With a session identity, creation keeps any different unfinished active task; starting another requires `--switch`. Without identity, binding is unknown. Pause before `start` because it can change status without binding.

### Channel System

Channels are the worker collaboration and event-audit layer. Use `--ephemeral` for temporary implementation/check channels. Use `--type forum` for durable discussion boards; a `thread` is an item inside a forum.

Stable worker handles:

- `implement` — implementation worker
- `check` — default check worker
- `check-cc` — Claude check worker
- `check-cx` — Codex check worker

---

<!--
  WORKFLOW-STATE BREADCRUMB CONTRACT

  [workflow-state:STATUS] blocks are the single source for per-turn prompt injection.
  Do not delete tags or change tag syntax. The body can change; parsers should not.
-->

## Phase Index

```
Phase 1: Plan    -> classify, get task-creation consent, then write planning artifacts
Phase 2: Execute -> implement/check through heap channel workers
Phase 3: Finish  -> verify, update spec, commit, and wrap up
```

### Working agreements

All `heap agreement` subcommands use the trusted installed CLI, never the project-local launcher. Discover redacted agreements during startup and consider applicable preferences and environment facts while planning. Before asking for authorization or each restricted action, use the trusted installed `heap agreement check --json` for the current target, directory, action and data scope; consult `heap agreement --help` and `heap agreement check --help` for the interface. Recheck after compaction, resume, delegation or a copy change, and immediately before each action. A hook, summary, handoff or cached decision is not permission. Respect current user instructions, host permissions and delegated scope; never enlarge delegation. Denied actions stop. For missing or expired coverage, reuse valid current-request authorization and ask only for any remaining gap. Partial coverage permits only independent covered actions. If checking fails or is unavailable, do not rely on historical records.

Save clear, explicitly long-term intent with the trusted installed `heap agreement add` using its `--help`, including proactive requests and replies, without an additional confirmation; do not persist one-time consent, hypotheticals or quotations. Do not override a prohibition with an allow. Report saved scope, expiry, storage, visibility and revocation, or the save failure; explain the personal-directory record when first saved. Saving alone does not execute an action. Keep credentials, full conversations and local-only values out of model context, arguments, logs, task files and handoffs. Ask only for an alias, never the value. For a local-only remote target use `heap agreement local prepare <alias>`, ask the user to edit the returned file independently in their trusted local editor, then use `heap agreement local import <alias>` after they finish. Never read or display the input file. Import is not permission; use the ordinary agreement flow. The path trusts a cooperating user and agent, not human authentication; same-user processes can read the data. Explain that information already sent to a cloud service cannot be recalled. Follow this path when hooks are unavailable.

### Request Triage

- Answer questions, discuss options and inspect progress or tasks without asking to create a task, writing files or advancing phases. Use startup and read supporting evidence on demand. No full workflow is needed. `no_task` describes only the session binding.
- Interpret intent from the conversation and the last question: inquiry, hypotheticals and agreement with an idea can remain discussion; recording, planning and implementation are distinct. Clarify once in natural language only when ambiguity changes the next action. Do not reconfirm clear implementation intent. If the user wants only to discuss, wait for them to change intent. Brief assent authorizes only what was clearly asked.
- Before formal planning, resume, execution or state changes, even mid-turn, recheck trusted rules, session identity and binding, selected workflow, phase, artifacts and authority. Stay within delegation and approved batch scope. Reuse valid approvals. Ambiguous assent adds no permission.
- For unbound resume without an explicit target, ask which task even with one candidate. Never infer from history. Report missing identity, stale pointers or conflicting rules and pause affected work without automatic repair.
- For a new small change, ask only whether to create a Heap task when consent is missing. If declined, skip creation and do not ask again for that change. For complex work, briefly recap the intended experience and key unresolved decisions; explain that a task saves conclusions and acceptance criteria, then seek creation and planning consent when missing. If declined, continue discussion or narrow scope without broad inline implementation.
- For record-only requests, create a task if authorized and needed, save the known requirements in `prd.md`, and stop in `planning` without design questions or `task.py start`.
- User approval to create a task is not approval to start implementation. Implementation waits until artifacts are reviewed and `task.py start` has run.

### Planning Artifacts

- `prd.md` — requirements, constraints, and acceptance criteria.
- `design.md` — technical design for complex tasks.
- `implement.md` — execution plan, validation commands, review gates, and rollback points for complex tasks.
- `implement.jsonl` / `check.jsonl` — worker context manifests. Put spec and research files here, not code files.

Lightweight tasks may be PRD-only. Complex tasks must have `prd.md`, `design.md`, and `implement.md` before `task.py start`.

### Parent / Child Task Trees

Use a parent task when one request contains several independently verifiable deliverables. Child tasks own deliverables that can be planned, implemented, checked, and archived independently. Parent/child structure is not a dependency system; dependencies must be written in the child `prd.md` / `implement.md`.

[workflow-state:no_task]
Read-only: answer without asking for tasks; no writes. Work: read Request Triage.
Small change: ask for task-creation consent if undecided; honor refusal.
Resume unclear: ask which, even with one.
Approved batch: check scope; `./.heap/bin/heap unattended next`.
[/workflow-state:no_task]

[workflow-state:task_error]
Report the unreadable task record and pause affected work. Do not clear the pointer or create or activate another task. Repair the record only with explicit authorization. Preserve existing fields and artifacts. Never guess the status.
[/workflow-state:task_error]

### Phase 1: Plan

- 1.0 Create task `[required · once]`
- 1.1 Requirement exploration `[required · repeatable]`
- 1.2 Research `[optional · repeatable]`
- 1.3 Configure context `[required · once]` — Claude Code, OpenCode, Codex, Copilot, Oh My Pi (sub-agent-dispatch platforms only; inline platforms skip)
- 1.4 Activate task `[required · once]`
- 1.5 Completion criteria

[workflow-state:planning]
Answer questions without changes. Record-only: save known requirements in `prd.md` and stop in planning.
For authorized exploration, load `heap-brainstorm` and stay in planning.
Lightweight: `prd.md` can be enough. Complex: finish `prd.md`, `design.md`, and `implement.md`; ask for review before `task.py start`.
Multi-deliverable scope: consider a parent task plus independently verifiable child tasks; dependencies must be written in child artifacts, not implied by tree position.
Channel-worker mode: curate `implement.jsonl` and `check.jsonl` as spec/research manifests before start.
[/workflow-state:planning]

[workflow-state:planning-inline]
Answer questions without changes. Record-only: save known requirements in `prd.md` and stop in planning.
For authorized exploration, load `heap-brainstorm` and stay in planning.
Lightweight: `prd.md` can be enough. Complex: finish `prd.md`, `design.md`, and `implement.md`; ask for review before `task.py start`.
Multi-deliverable scope: consider a parent task plus independently verifiable child tasks; dependencies must be written in child artifacts, not implied by tree position.
Inline mode: skip jsonl curation; Phase 2 reads artifacts/specs via `heap-before-dev`.
[/workflow-state:planning-inline]

### Phase 2: Execute

- 2.1 Implement `[required · repeatable]`
- 2.2 Quality check `[required · repeatable]`
- 2.3 Rollback `[on demand]`

Channel-driven sub-agent dispatch is the default execution model for this workflow. The main session uses `heap channel create`, `heap channel spawn`, `heap channel send`, and `heap channel wait` to coordinate workers. Fall back to native host sub-agents only when the user explicitly asks for native dispatch or a host-only capability is required.

[workflow-state:in_progress]
Answer questions without changes. Only the main session advances phases with authorization. Workers stay within their briefs.
Flow: channel-driven `implement` worker -> channel-driven `check` worker -> `heap-update-spec` -> commit (Phase 3.4) -> `/heap:finish-work`.
Main-session default: use `heap channel spawn` with `.heap/agents/implement.md` and `.heap/agents/check.md`; do not use native Claude Task / Codex sub_agent unless explicitly requested or host-only tools require it.
Worker context order: jsonl entries -> `prd.md` -> `design.md if present` -> `implement.md if present`. Use stable worker handles such as `implement`, `check`, `check-cx`, `check-cc`; read results with `heap channel messages --raw` when precision matters.
[/workflow-state:in_progress]

[workflow-state:in_progress-inline]
Answer questions without changes. Only the main session advances phases with authorization. Workers stay within their briefs.
Flow: `heap-before-dev` -> edit -> channel-driven `check` worker -> validation -> `heap-update-spec` -> commit (Phase 3.4) -> `/heap:finish-work`.
Inline implementation is allowed only when the user asked for it or the change is too small to justify a worker. After editing, prefer `heap channel spawn --agent check` for independent review.
Read context before editing: `prd.md` -> `design.md if present` -> `implement.md if present`, plus relevant spec/research loaded by skills.
[/workflow-state:in_progress-inline]

### Phase 3: Finish

- 3.2 Debug retrospective `[on demand]`
- 3.3 Spec update `[required · once]`
- 3.4 Commit changes `[when authorized · once]`
- 3.5 Wrap-up reminder

> Note: step 3.1 was folded into 2.2 (last-iteration full-scope check) and 3.4 (commit preamble). Numbering kept stable to avoid breaking external references.

[workflow-state:completed]
Verify actual commits and wrap-up permission before running `/heap:finish-work`.
[/workflow-state:completed]

---

## Rules

1. For authorized task work, identify the current Phase, then continue from the next step in that Phase.
2. Run steps in order inside each Phase; `[required]` steps cannot be skipped.
3. Phase 2 uses channel workers by default. Do not implement large changes directly in the main session unless the user asked for inline work or the task is small enough.
4. Worker briefs must state the active task, goal, editable scope, validation commands, and forbidden actions.
5. `heap channel messages --raw` is the precise audit path; pretty output is only for quick status checks.
6. After a worker completes, the main session integrates the result and runs check workers when needed. Final judgment stays with the main session.

### Active Task Routing

[Claude Code, OpenCode, codex-sub-agent, Copilot, Oh My Pi]

- Planning or unclear requirements -> `heap-brainstorm`.
- `in_progress` implementation -> `heap channel spawn --agent implement`.
- `in_progress` quality check -> `heap channel spawn --agent check`.
- Repeated debugging -> `heap-break-loop`; spec updates -> `heap-update-spec`.

[/Claude Code, OpenCode, codex-sub-agent, Copilot, Oh My Pi]

[codex-inline, DeepSeek Harness]

- Planning or unclear requirements -> `heap-brainstorm`.
- Before editing -> `heap-before-dev`; after editing -> prefer a channel-driven `check` worker.
- Repeated debugging -> `heap-break-loop`; spec updates -> `heap-update-spec`.

[/codex-inline, DeepSeek Harness]

---

## Phase 1: Plan

Goal: clarify requirements, get task-creation consent, and produce planning artifacts that must be reviewed before implementation.

#### 1.0 Create task `[required · once]`

For a record-only request, after creation save the known requirements in `prd.md` and stop in planning. Do not ask design questions or start the task.

Create the task directory only after task-creation consent:

```bash
python3 ./.heap/scripts/task.py create "<task title>" --description "<one-line summary>" --slug <name>
```

Run only `create` here. Do not also run `start`. `start` switches status to `in_progress`, which moves the breadcrumb into execution.

#### 1.1 Requirement exploration `[required · repeatable]`

Load `heap-brainstorm` and write user requirements into `prd.md`. Complex tasks also need `design.md` and `implement.md`.

Carry forward the conversation, distinguishing confirmed decisions from suggestions. Check project facts before asking about unresolved user-owned decisions.

Requirements:

- Ask one question at a time.
- Prefer researching over asking for information that can be discovered.
- Update task artifacts immediately when requirements change.
- Split broad work into parent task + child tasks.
- Keep `prd.md` focused on requirements and acceptance criteria, not implementation checklists.

#### 1.2 Research `[optional · repeatable]`

When research is needed, write results to `{TASK_DIR}/research/`. Research files must be usable by later workers.

#### 1.3 Configure context `[required · once]`

Curate worker context manifests:

- `implement.jsonl` — specs and research needed by the implementation worker.
- `check.jsonl` — quality specs, test specs, and research needed by the check worker.

Do not put code files in jsonl. Workers read code during execution.

#### 1.4 Activate task `[required · once]`

After artifact review and implementation approval, start the task:

```bash
python3 ./.heap/scripts/task.py start <task-dir>
```

#### 1.5 Completion criteria

| Condition | Required |
| --- | :---: |
| `prd.md` exists | yes |
| user confirms task should enter implementation | yes |
| `task.py start` has run | yes |
| `design.md` exists for complex tasks | yes |
| `implement.md` exists for complex tasks | yes |
| `implement.jsonl` and `check.jsonl` each contain at least one real curated entry (seed row does not count) | yes |

Runtime consumers tolerate missing or seed-only manifests for compatibility, but that tolerance is not a planning-ready state.

---

## Phase 2: Execute

Goal: the main session turns reviewed planning artifacts into checked code through channel workers.

#### 2.1 Implement `[required · repeatable]`

In Git projects follow local naming and placement rules. Use the current branch for low-risk compatible work, a separate branch for independent review or rollback, or an isolated worktree for parallel checkouts. Task branch fields only record intent. Before writing, verify the actual root, branch, HEAD, target, other worktrees and active owners. Inspect staged, unstaged and untracked changes by hunk or path. Serialize overlapping edits. On mixed ownership, conflicts or drift preserve the state and pause affected writes. Never switch or clear others' work without authority. Keep Private knowledge outside business Git.

Main and worker each run `heap task testing --task <task-directory-name>` for policy, source and recent evidence. Shared may invoke `./.heap/bin/heap` from the project root. Private uses global `heap`. Pass the same directory name, applicable results and gaps in the brief. Never rebind.
`normal` checks relevant behavior. `focused` narrows by risk. `skip` omits only optional automated tests. Keep explicit requirements, workflow and project checks, review, lint, type-check and external CI. If forbidden, report the conflict and pause only the affected work.
Reuse passes only for covered scope with unchanged inputs (including dirty files). Check task `testing.json` for unresolved failures. Record new outcomes with the same command plus `--record passed|failed|skipped --reason "<scope, command, reason>"`. Missing evidence stays unverified. Skips never clear failures. Channel workers return concise evidence references and remaining gaps via the channel. Main verifies them before accepting completion.

Follow user constraints, host capabilities and workflow defaults. Where permitted, keep coupled edits inline and delegate separable work. Respect the chosen executor and provider. Identify each owner, allowed files, forbidden actions and expected evidence in the brief. Serialize overlapping writes. Report actual changes, checks, results and gaps with available references. For interruptions follow 2.2.
Use native sub-agents only on explicit user request or when host-only capabilities are required. Start native dispatch prompts with `Active task: <task path>`.

[Claude Code, OpenCode, codex-sub-agent, Copilot, Oh My Pi]

Use channel-driven implement dispatch:

```bash
TASK=.heap/tasks/<active-task>
heap channel create impl-<topic> --task "$TASK" --by main --ephemeral
heap channel spawn impl-<topic> \
  --agent implement \
  --as implement \
  --jsonl "$TASK/implement.jsonl" \
  --file "$TASK/prd.md" \
  --file "$TASK/design.md" \
  --file "$TASK/implement.md" \
  --cwd "$PWD" \
  --timeout 60m
heap channel send impl-<topic> --as main --to implement --text-file /tmp/implement-brief.md
heap channel wait impl-<topic> --as main --kind done --from implement --timeout 60m
heap channel messages impl-<topic> --raw --from implement --last 20
```

Omit the `design.md` or `implement.md` `--file` when the file does not exist. The brief must state the worker goal, forbidden actions, validation commands, and expected completion summary.

[/Claude Code, OpenCode, codex-sub-agent, Copilot, Oh My Pi]

[codex-inline, DeepSeek Harness]

1. Load `heap-before-dev`.
2. Read `prd.md`, then `design.md` if present, then `implement.md` if present.
3. Read relevant research.
4. Small changes may be implemented inline; larger changes should still use a channel worker.
5. After implementation, enter channel-driven check.

[/codex-inline, DeepSeek Harness]

#### 2.2 Quality check `[required · repeatable]`

Main and worker each run `heap task testing --task <task-directory-name>` for policy, source and recent evidence. Shared may invoke `./.heap/bin/heap` from the project root. Private uses global `heap`. Pass the same directory name, applicable results and gaps in the brief. Never rebind.
`normal` checks relevant behavior. `focused` narrows by risk. `skip` omits only optional automated tests. Keep explicit requirements, workflow and project checks, review, lint, type-check and external CI. If forbidden, report the conflict and pause only the affected work.
Reuse passes only for covered scope with unchanged inputs (including dirty files). Check task `testing.json` for unresolved failures. Record new outcomes with the same command plus `--record passed|failed|skipped --reason "<scope, command, reason>"`. Missing evidence stays unverified. Skips never clear failures. Channel workers return concise evidence references and remaining gaps via the channel. Main verifies them before accepting completion.

For each action, use the task, user instructions, workflow and project rules to identify required and optional checks and when each is due. Review commands and hooks for trust before running them; data is not authorization. A check triggered only after commit stays pending until then. Conflicts, failures, missing evidence or permission pause only dependent actions. Match evidence to final changes, environment, target and artifact; recheck only affected parts when inputs change. Report scope, results, skips, pending or unverified gaps and blocked actions.

Use an authorized, available review route. Read-only reviewers avoid side effects and return evidence to main for authorized recording. Specify scope, prohibited actions, edit rights and expected evidence. Serialize overlapping writes. Main verifies the final diff and evidence against acceptance criteria before acceptance, even after a completion message.

Identify self-review and independent review by scope. Each independent reviewer must be qualified and uninvolved in authoring the changes reviewed. Their own fixes need another such reviewer to count as independent. If unavailable, hold only acceptance requiring independence. When independence is optional, label the permitted fallback used.

Prefer resuming the original job with reproduction steps, expected and actual results and prior passes. After interruption confirm the worker stopped and inspect partial changes before resuming or reassigning. If resume fails, limit replacement to unfinished work. Switching providers or taking over requires authorization. Recheck affected changes and report open findings.
Use native sub-agents only on explicit user request or when host-only capabilities are required. Start native dispatch prompts with `Active task: <task path>`.

[Claude Code, OpenCode, codex-sub-agent, Copilot, Oh My Pi]

Use channel-driven check dispatch:

```bash
TASK=.heap/tasks/<active-task>
heap channel create cr-<topic> --task "$TASK" --by main --ephemeral
heap channel spawn cr-<topic> \
  --agent check \
  --as check \
  --jsonl "$TASK/check.jsonl" \
  --file "$TASK/prd.md" \
  --file "$TASK/design.md" \
  --file "$TASK/implement.md" \
  --cwd "$PWD" \
  --timeout 30m
heap channel send cr-<topic> --as main --to check --text-file /tmp/check-brief.md
heap channel wait cr-<topic> --as main --kind done --from check --timeout 30m
heap channel messages cr-<topic> --raw --from check --last 40
```

For authorized cross-provider review, repeat the check dispatch with distinct handles and approved providers. Give parallel reviewers read-only briefs and verify each raw result.

Check workers may fix issues only within explicit edit authority in their brief. Report all other findings without edits. The main session reads raw events and makes the final judgment.

[/Claude Code, OpenCode, codex-sub-agent, Copilot, Oh My Pi]

[codex-inline, DeepSeek Harness]

Load `heap-check` or use a channel-driven check worker. Report findings. Fix and re-check only within authorized scope.

[/codex-inline, DeepSeek Harness]

#### 2.3 Rollback `[on demand]`

Verify authorization before changing artifacts, reverting owned edits or resuming execution. Preserve other contributors’ work.

- If check finds a PRD defect -> return to Phase 1, fix artifacts, then execute again.
- If an implement worker goes off-track -> narrow the brief and follow the recovery rules in 2.2.
- If more research is needed -> write to `{TASK_DIR}/research/`, then follow 2.2 to resume.

---

## Phase 3: Finish

Goal: verify quality, capture lessons, and commit the work.

#### 3.2 Debug retrospective `[on demand]`

If the same class of issue recurred, load `heap-break-loop` and record root cause plus prevention.

#### 3.3 Spec update `[required · once]`

Load `heap-update-spec` and decide whether new patterns, pitfalls, or technical decisions should be written back to `.heap/spec/`.

#### 3.4 Commit changes `[when authorized · once]`

Query `heap task testing --task <task-directory-name>` (Shared may use `./.heap/bin/heap`; Private uses global `heap`). `skip` omits only optional automated tests; keep mandatory project and workflow checks, including applicable TDD requirements, and explicit user requirements. If a required check is forbidden, report the conflict and pause only dependent actions. Before each commit reconcile checks required before that commit; return failures or missing prerequisites to 2.2. Pre-commit hooks run during the commit: inspect their actual result. CI triggered only after a commit remains pending and does not by itself prevent that commit; apply it to later actions that require it. If an explicit prerequisite conflicts with its trigger, report the conflict and pause the affected action.

**Spec-sync preamble**: before drafting commits, ask: did this task fix a bug or surface non-obvious knowledge that should land in `.heap/spec/` so future-you (or future-AI) doesn't repeat the mistake? If yes, return to Phase 3.3 first — spec writes belong in the same task's commit batch, not as a forgotten follow-up.

For Git work the main session groups task changes by purpose before bookkeeping. Follow local history for messages. In interactive work reuse clear in-scope commit authorization. Otherwise present messages, paths and exclusions once for confirmation. On rejection leave commits to the user and wait for confirmation before wrap-up.

Before each commit recheck root, branch, HEAD, target and concurrent owners. Inspect staged and unstaged diffs plus untracked files. On unrelated staged changes, mixed ownership, conflict or drift preserve everything and pause affected operations. Stage only the current batch. Before committing, the entire index diff must exactly match the current approved batch. On any mismatch, including later batches of this task, preserve the index and pause. Never stage Private metadata. Do not amend. Do not push.

Verify each commit ID, actual diff against that batch, hook effects and remaining changes before proceeding. After interruption reconcile history, index and files first. Skip verified commits and report uncertain results.

#### 3.5 Wrap-up reminder

Before acceptance or each delivery action, reconcile checks required then and current evidence; pending post-commit CI blocks only actions that require it. For applicable deliverables, verify build, packaging, installation and actual use separately as required by the project. Check actual artifacts, version or identity, target and any required isolated use. Do not infer installation, publication or authorization from a build. For tasks without a build, do not invent packaging, installation or release checks. Report passed, failed, skipped and unverified work separately.

Check work commits, archive, journal, merge, cleanup and remote actions separately against existing authority and finish-work rules. Local approval grants no remote access. Keep Private records local with `--no-commit`. Before retrying verify files, history, archive and journal. Report completed and blocked effects without repeating them.

For authorized Git integration recheck both tips, ownership and worktrees. Preserve conflicts or drift and pause affected actions. Follow project policy. For every strategy (merge, squash or rebase), verify the actual target HEAD content includes the intended changes. Ancestry alone is insufficient. Before cleanup confirm delivery, no unique work, dirty files or active users in the affected checkout. Remove only authorized task resources and verify the result.

If the user already gave clear in-scope authorization to commit and archive this same task, run `/heap:finish-work` directly to close out (no extra confirmation). Otherwise remind the user to run `/heap:finish-work` to archive the task and record the session.

---

## Customizing Heap

This workflow is customized through `.heap/workflow.md`. Scripts parse tags and headings; they do not store fallback prose.

### Change a step

Edit the corresponding Phase 1 / 2 / 3 step body.

### Change per-turn prompt text

Edit the body of the matching `[workflow-state:STATUS]` block. Do not change tag names or syntax.

### Add a custom status

Add:

```text
[workflow-state:my-status]
...
[/workflow-state:my-status]
```

Custom tags apply only when an authorized lifecycle transition produces that status. Never edit `task.json.status` to trigger a prompt.
