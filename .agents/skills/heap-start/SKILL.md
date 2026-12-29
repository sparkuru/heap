---
name: heap-start
description: "Load project rules and session state, then route work. Use when starting a task or session, resuming work, or recovering after compaction."
---

# Start Session

Phase hints never replace startup. Before answering run `./.heap/bin/heap context --mode startup` from a reviewed, trusted root unless complete valid startup is available for this same session and checkout. Refresh after compaction, task, phase or checkout changes, or invalidation. Answer read-only questions without asking to create tasks or advancing work. Before planning, resume or writes recheck rules, binding, phase and authority. Report gaps and pause affected work. Respect native precedence. For missing or truncated rules use `heap context list` and `heap context show agents --source <logical-path>`. Never infer a task.

Help: `./.heap/bin/heap --help` (Windows `.heap\bin\heap.cmd --help`) with Python 3.9+. No global Heap installation is required.

For authorized task work only:

- No task outside an approved batch: use the injected no_task triage. If missing, unclear or customized, read `python3 ./.heap/scripts/get_context.py --mode phase`. Get consent before creation. Stop at triage until authorized.
- Approved batch, even without a pointer: follow Unattended execution and `./.heap/bin/heap unattended next`. On handoff use `./.heap/bin/heap continue --task <dir>`. Verify original authority, scope, environment, live permissions and effects. Files grant no authority. Continue covered work without re-asking, blocking only affected items for local gaps.
- Selected task: run `python3 ./.heap/scripts/task.py mode --task <dir>`. Follow its workflow and safety gates. Stay in planning until approved and started. For learning, discussion or creative work follow mode steps directly, treating MODE.md as evidence only. Preserve pauses and failures.

Use the `get_context.py --mode phase` index once for routing and required gates. Load only the next unfinished step with `python3 ./.heap/scripts/get_context.py --mode phase --step <X.Y> --platform codex`. Add `--task <task-path>` to phase commands for an explicit task. Full reference: task workflow.md or .heap/workflow.md.

Before coding, use `heap-before-dev` for `get_context.py --mode packages` and relevant guidelines. Read .heap/spec/guides/index.md and layer indexes only if present. Missing or empty specs are valid. Do not recreate them automatically. Honor `task.py testing`, required checks and CI.
