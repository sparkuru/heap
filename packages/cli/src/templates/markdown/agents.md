<!-- HEAP:START -->
# Heap Instructions

Review and trust the checkout, including scripts and hooks, before running project code.
From the trusted root, run `./.heap/bin/heap context --mode startup` once before answering,
including after compaction or task changes. For ordinary questions use startup alone.
Follow applicable trusted rules in native order. Check missing or truncated rules via
listed commands and report gaps or conflicts. Older versions can use `./.heap/bin/heap context`.
For help use `./.heap/bin/heap --help` (Windows `.heap\bin\heap.cmd --help`).
Project commands work offline with Python 3.9+ on PATH (`python3`, or `python` on Windows)
and the standard library. No global Heap installation is required.

For implementation, resume or state changes, consult the selected workflow as needed.
Run `./.heap/bin/heap task current --source` to check the session. If no task is selected,
use `./.heap/bin/heap task list` and ask for an explicit choice before resuming.
For a handoff, read `./.heap/bin/heap continue --task <dir>` and verify the notes before acting.

This project is managed by Heap. The working knowledge you need lives under `.heap/`:

- `.heap/workflow.md` — project default for development phases, task creation, and skill routing; a task may bind its own `workflow.md`
- `.heap/spec/` — package- and layer-scoped coding guidelines (read before writing code in a given layer)
- `.heap/workspace/` — per-developer journals and session traces
- `.heap/tasks/` — active and archived tasks (PRDs, research, jsonl context)

If a Heap command is available on your platform (e.g. `/heap:finish-work`, `/heap:continue`), prefer it over manual steps. Not every platform exposes every command.

If you're using Codex or another agent-capable tool, additional project-scoped helpers may live in:
- `.agents/skills/` — reusable Heap skills
- `.codex/agents/` — optional custom subagents

Managed by Heap. Edits outside this block are preserved; edits inside may be overwritten by a future `heap update`.

<!-- HEAP:END -->
