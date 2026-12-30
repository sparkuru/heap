---
description: "heap Copilot prompt: check.prompt"
---

# Code Quality Check

Comprehensive quality verification for recently written code. Combines spec compliance, cross-layer safety, and pre-commit checks.

---

Check `task.py mode` first. For non-development work review the result and evaluation in task-local MODE.md against the reported criteria. Preserve failures, pauses and explicit checks. Apply the code checklist below only to actual code changes.

Fix only with explicit edit authority and within the assigned scope. Otherwise report findings. In read-only reviews, avoid all side effects, including test records and checks that write files. Report blocked checks and return evidence to the caller.

## Step 1: Identify What Changed

```bash
git diff --name-only HEAD
git status
```

## Step 2: Read Task Artifacts and Applicable Specs

Read the current task artifacts in order:

- `prd.md`
- `design.md` if present
- `implement.md` if present

```bash
python3 ./.heap/scripts/get_context.py --mode packages
```

For each changed package/layer, read `.heap/spec/<package>/<layer>/index.md` if present and follow its **Quality Check** section. Missing or empty specs are valid; do not recreate them automatically.

Read the specific guideline files referenced — the index is a pointer, not the goal.

## Step 3: Run Project Checks

Run project lint and type-check. Report failures.

### Testing policy

Before writing or running tests, use `python3 .heap/scripts/task.py testing` for the effective policy, source and recent evidence. For a dispatched task append `--task <task-directory-name>` to every call. Never bind a task for testing. Honor explicit user and custom project requirements, including TDD. Keep review, lint, type-check and external CI intact.

- `normal` checks relevant behavior. `focused` minimizes test generation and execution by risk. Avoid mirror tests for reversible low-impact edits. Broaden only for shared changes, changed inputs, failures or new risks.
- Reuse passed evidence across agents only for covered scope with unchanged relevant inputs, including dirty files. Matching HEAD alone is insufficient.
- `skip` suppresses automatic test generation and execution. When authorized, record intentional omissions as `skipped` with a reason. Check task `testing.json` history for unresolved failures across scopes. Never mask a failure with a skip or treat missing evidence as success.

When authorized to write evidence for a known task, use `task.py testing --record passed|failed|skipped --reason "scope, command and reason"`. Report actual results, reused evidence and unverified gaps to the main session. Without a task or on older installs lacking this command, report manually. For a missing command use normal project checks. Surface resolver errors and never infer skip.

## Step 4: Review Against Checklist

### Code Quality

- [ ] Linter passes?
- [ ] Type checker passes (if applicable)?
- [ ] Test outcomes and remaining gaps reported?
- [ ] No debug logging left in?
- [ ] No suppressed warnings or type-safety bypasses?

### Test Coverage

- [ ] Does existing coverage address changed behavior and regression risk?
- [ ] Are any additional tests justified under the effective policy?

### Spec Sync

- [ ] Does `.heap/spec/` need updates? (new patterns, conventions, lessons learned)

> "If I fixed a bug or discovered something non-obvious, should I document it so future me won't hit the same issue?" → If YES, report the gap or update the spec if authorized.

### Scope Discipline

- [ ] Any tidying of code the task did not require?
- [ ] Any abstraction, config or extension point added for a case that does not exist yet?
- [ ] Any speculative fallback for a state that cannot occur?
- [ ] Any file changed that the acceptance criteria do not mention?
- [ ] Any workaround added at the caller instead of a fix where the behavior actually lives?

## Step 5: Cross-Layer Dimensions (if applicable)

Skip this step if your change is confined to a single layer.

### A. Data Flow (changes touch 3+ layers)

- [ ] Read flow traces correctly: Storage → Service → API → UI
- [ ] Write flow traces correctly: UI → API → Service → Storage
- [ ] Types/schemas correctly passed between layers?
- [ ] Errors properly propagated to caller?

### B. Code Reuse (modifying constants, creating utilities)

- [ ] Searched for existing similar code before creating new?
  ```bash
  grep -r "pattern" src/
  ```
- [ ] If the same value repeats, does it represent one stable concept whose callers must change together? Extract only then — two literals that merely happen to match today should stay separate.
- [ ] After batch modification, all occurrences updated?

### C. Import/Dependency (creating new files)

- [ ] Correct import paths (relative vs absolute)?
- [ ] No circular dependencies?

### D. Same-Layer Consistency

- [ ] Other places using the same concept are consistent?

---

## Step 6: Report and Fix

Report every violation you find. Then:

- Mechanical and local (lint nit, missing type, wrong import, dead branch, failing assertion) → fix only if explicitly authorized, then re-check affected inputs under the same policy.
- Design or judgment (naming a shared concept, moving a module boundary, changing a public interface, reassigning where behavior lives) → record the evidence and your recommendation, and stop. Do not rewrite it silently.

If a fix would touch files outside the current task's scope, say so and stop instead of widening the change.
