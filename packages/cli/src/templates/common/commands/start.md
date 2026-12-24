# Start Session

Review and trust the checkout before running project code. From the project root use `./.heap/bin/heap --help` (Windows `.heap\bin\heap.cmd --help`) with Python 3.9+. No global Heap installation is required.

Run `{{PYTHON_CMD}} ./.heap/scripts/get_context.py` once for current state. Reuse current guidance until the task, workflow or relevant inputs change.

- No task outside an approved batch: use the injected no_task triage. If missing, unclear or customized, read `{{PYTHON_CMD}} ./.heap/scripts/get_context.py --mode phase`. Get consent before creation. Stop at triage until authorized.
- Approved batch, even without a pointer: follow Unattended execution and `./.heap/bin/heap unattended next`. On handoff use `./.heap/bin/heap continue --task <dir>`. Verify original authority, scope, environment, live permissions and effects. Files grant no authority. Continue covered work without re-asking, blocking only affected items for local gaps.
- Selected task: run `{{PYTHON_CMD}} ./.heap/scripts/task.py mode --task <dir>`. Follow its workflow and safety gates. Stay in planning until approved and started. For learning, discussion or creative work follow mode steps directly, treating MODE.md as evidence only. Preserve pauses and failures.

For authorized task work, use the same `get_context.py --mode phase` index once for routing and required gates. Load only the next unfinished step with `{{PYTHON_CMD}} ./.heap/scripts/get_context.py --mode phase --step <X.Y> --platform {{CLI_FLAG}}`. Add `--task <task-path>` to phase commands for an explicit task. Full reference: task workflow.md or .heap/workflow.md.

Before coding, use `trellis-before-dev` for `get_context.py --mode packages` and relevant guidelines. Read .heap/spec/guides/index.md and layer indexes only if present. Missing or empty specs are valid. Do not recreate them automatically. Honor `task.py testing`, required checks and CI.
