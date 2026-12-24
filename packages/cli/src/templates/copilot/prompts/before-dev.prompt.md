---
description: "heap Copilot prompt: before-dev.prompt"
---

Read the relevant development guidelines before starting your task.

## Testing policy

Before writing or running tests, use `python3 .heap/scripts/task.py testing` for the effective policy, source and recent evidence. For a dispatched task append `--task <task-directory-name>` to every call. Never bind a task for testing. Honor explicit user and custom project requirements, including TDD. Keep review, lint, type-check and external CI intact.

- `normal` checks relevant behavior. `focused` minimizes test generation and execution by risk. Avoid mirror tests for reversible low-impact edits. Broaden only for shared changes, changed inputs, failures or new risks.
- Reuse passed evidence across agents only for covered scope with unchanged relevant inputs, including dirty files. Matching HEAD alone is insufficient.
- `skip` suppresses automatic test generation and execution. Record intentional omissions as `skipped` with a reason. Check task `testing.json` history for unresolved failures across scopes. Never mask a failure with a skip or treat missing evidence as success.

For new outcomes on a known task use `task.py testing --record passed|failed|skipped --reason "scope, command and reason"`. Report actual results, reused evidence and unverified gaps to the main session. Without a task or on older installs lacking this command, report manually. For a missing command use normal project checks. Surface resolver errors and never infer skip.

## Development guidelines

Execute these steps:

1. **Read current task artifacts**:
   - `prd.md` for requirements and acceptance criteria
   - `design.md` if present for technical design
   - `implement.md` if present for execution order and validation plan

2. **Discover packages and their spec layers**:
   ```bash
   python3 ./.heap/scripts/get_context.py --mode packages
   ```

3. **Identify which specs apply** to your task based on:
   - Which package you're modifying (e.g., `cli/`, `docs-site/`)
   - What type of work (backend, frontend, unit-test, docs, etc.)
   - Any spec/research paths referenced by the task artifacts

4. **Read each relevant spec index if present** at `.heap/spec/<package>/<layer>/index.md`. Follow its **"Pre-Development Checklist"**.

5. **Read the specific guideline files** listed in any available Pre-Development Checklist that are relevant to your task. The index points to the actual coding standards and patterns.

6. **Read shared guides if present**: read `.heap/spec/guides/index.md` only if it exists. Missing or empty specs are valid; do not recreate them automatically.

7. Understand the coding standards and patterns you need to follow, then proceed with your development plan.

This step is **mandatory** before writing any code.
