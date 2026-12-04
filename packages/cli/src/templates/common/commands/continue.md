# Continue Current Task

Resume work on the current task using its selected workflow, or the project default when the task has none.

---

## Step 1: Load Current Context

```bash
{{PYTHON_CMD}} ./.trellis/scripts/get_context.py
```

Confirms: current task, git state, recent commits.

## Step 2: Load the Phase Index

```bash
{{PYTHON_CMD}} ./.trellis/scripts/get_context.py --mode phase
```

Shows the selected Phase Index. If session identity is unavailable but the task path is known, add `--task <task-path>` to phase commands.

## Step 3: Decide Where You Are

Use the task status and artifacts together with the selected Phase Index to choose the next step. This command does not itself approve implementation. Follow the selected workflow's ordering and completion rules.

## Step 4: Load the Specific Step

Once you know which step to resume at:

```bash
{{PYTHON_CMD}} ./.trellis/scripts/get_context.py --mode phase --step <X.X> --platform {{CLI_FLAG}}
```

Follow the loaded instructions. After each `[required]` step completes, move to the next.

---

## Reference

The full workflow is the task's `workflow.md` when bound, or `.trellis/workflow.md` otherwise. This command is only an entry point.
