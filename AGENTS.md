<!-- TRELLIS:START -->
# Trellis Instructions

These instructions are for AI assistants working in this project.

This project is managed by Trellis. The working knowledge you need lives under `.trellis/`:

- `.trellis/workflow.md` — development phases, when to create tasks, skill routing
- `.trellis/spec/` — package- and layer-scoped coding guidelines (read before writing code in a given layer)
- `.trellis/workspace/` — per-developer journals and session traces
- `.trellis/tasks/` — active and archived tasks (PRDs, research, jsonl context)

If a Trellis command is available on your platform (e.g. `/trellis:finish-work`, `/trellis:continue`), prefer it over manual steps. Not every platform exposes every command.

If you're using Codex or another agent-capable tool, additional project-scoped helpers may live in:
- `.agents/skills/` — reusable Trellis skills
- `.codex/agents/` — optional custom subagents

Managed by Trellis. Edits outside this block are preserved; edits inside may be overwritten by a future `trellis update`.

<!-- TRELLIS:END -->

## check when refering upstream

I have already: 

- delete `CONTRIBUTING*` file
- delete `CLAUDE.md`
- mv original `readme.md` into `0.6.17-readme.md`
- some PRs from upstream were merge/review-modify-and-merge

## how to verify our 'trellis'(heap)

1. create dir in `/tmp`
2. according to the fix, design a prd.md
3. run `trellis init` in the workspace
4. use opencode/codex/claude code on demand.
5. verify the fix, then regression tests.

## Heap local build handoff

When delivering a local CLI build, run `pnpm build` at the repository root.
On an opted-in checkout this also verifies the packaged CLI and atomically
updates `debug/dist/current`. Keep `~/.local/bin/heap` pointing through
`current/bin/heap`. Verify the resolved target and `heap --version` before
handoff. Preserve the working target on failure. See the
[post-build contract](.trellis/spec/cli/backend/release-process.md#heap-local-post-build)
and [local setup](debug/README.md).

## Current upstream issue and PR workstream

Status: the tracked backlog was completed and archived on 2026-12-04. Its final handoff is `.trellis/tasks/archive/2026-12/12-02-upstream-issue-pr-triage/handoff-upstream-work.md`; separately scoped open risks are recorded there.

Until this backlog is complete or the user changes direction, use the following context and execution flow for sessions continuing this work:

1. Read `.trellis/tasks/12-02-upstream-issue-pr-triage/handoff-upstream-work.md` and its `prd.md` for the current state, decisions, and priority order.
2. Check `git status --short` and `python3 ./.trellis/scripts/task.py current --source`. Select the highest-priority unfinished item from the task documents and current evidence; do not assume an `in_progress` status means implementation remains. The P0 init-baseline fix has already been implemented and committed, but awaits safe archival. The next planned item is `.trellis/tasks/12-02-preserve-atomic-file-metadata/`.
3. Start the selected Trellis task for the current session as appropriate. Before implementation, load the files listed in its `implement.jsonl`, then read its `prd.md`, `design.md`, and `implement.md` when present. For review, also load its `check.jsonl` and referenced files.
4. Investigate the selected item, implement it, and verify it using the heap workflow above and relevant regression tests. Record decisions, results, remaining limitations, and the next action in the task and handoff documents. Continue through the backlog in priority order as authorized by the user.
5. Preserve inherited task history. Until the archive commit-scope issue (#630) has been fixed and verified, do not use task archival to clean up the backlog: it can include unrelated archived-task changes in a commit.
