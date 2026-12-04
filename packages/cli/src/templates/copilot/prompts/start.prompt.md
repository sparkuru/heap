---
description: "Trellis Copilot prompt: Start Session"
---

# Start Session

Initialize a Trellis-managed development session. This platform has no session-start hook, so manually load the equivalent context by following these steps (each one mirrors a section the hook would otherwise inject).

---

## Step 1: Current state
Identity, git status, current task, active tasks, journal location.

```bash
{{PYTHON_CMD}} ./.trellis/scripts/get_context.py
```

If this output includes a line beginning `Trellis update available:`, copy the full line verbatim when summarizing session context. Do not shorten operational command hints.

## Step 2: Workflow overview
Phase Index + skill routing table + DO-NOT-skip rules.

```bash
{{PYTHON_CMD}} ./.trellis/scripts/get_context.py --mode phase
```

The active task may have its own `workflow.md`; otherwise the guide is `.trellis/workflow.md`. If session identity is unavailable but the task path is known, add `--task <task-path>` to phase commands.

## Step 3: Guideline indexes
Discover packages + spec layers, then read each relevant index file.

```bash
{{PYTHON_CMD}} ./.trellis/scripts/get_context.py --mode packages
```

Read `.trellis/spec/guides/index.md` and relevant layer indexes only if they exist. Missing or empty specs are valid; do not recreate them automatically. Existing indexes list the guideline docs to read before coding.

## Step 4: Decide next action
Use the current task, status, artifacts, and loaded Phase Index to select the next step. Load its detail with `get_context.py --mode phase --step <X.Y> --platform {{CLI_FLAG}}`. When there is no active task, follow the project's workflow for request triage.

---

## Skill routing (quick reference)

| User intent | Skill |
|---|---|
| New feature / unclear requirements | `trellis-brainstorm` |
| About to write code | `trellis-before-dev` |
| Done coding / quality check | `trellis-check` |
| Stuck / fixed same bug multiple times | `trellis-break-loop` |
| Learned something worth capturing | `trellis-update-spec` |

Read the active workflow for its full routing rules.
