---
description: "heap Copilot prompt: Finish Work — survey + archive task + record session journal"
---

# Finish Work

**Before bookkeeping** verify archive and journal permissions separately. Check hook effects and staged ownership. In interactive Shared projects, an explicit same-task authorization to commit and archive covers that task's archive and routine journal commits when config allows and Git safety checks pass. Judge by semantics (no magic phrase). Do not infer from single-step consent. Explicit exclusions win. Handle archive and journal as separate operations. Skip an operation that is not authorized. If an operation may write but may not commit, run only that operation with `--no-commit`. Do not block another authorized operation because a different one lacks commit permission. For private projects, unattended batches, or `session_auto_commit: false`, use `--no-commit` for both and never stage/commit private metadata. Block unsafe operations. Report actual written/committed/blocked results.

**Approved batches** follow Unattended execution and `heap unattended next`. Verify original scope, testing evidence, mode and task ownership. Claim only the authorized archive. Skip extra cleanup and journal unless explicitly covered. Block only actions depending on unresolved required checks or outstanding required work commits, then continue independent work without another routine prompt.

**Interactive defaults**

Wrap up the current session: archive the active task (and any other completed-but-unarchived tasks the user wants to clean up) and record the session journal. Code commits are NOT done here — those happen in workflow Phase 3.4 before you invoke this prompt.

**Timing**: After Phase 3.4 (Commit changes), once required task work commits are complete.

---

Check `task.py mode --task <dir>` separately for each candidate. Code timing, work commits and code tests below apply to development or actual code changes. For learning, discussion or creative work, verify the result and evaluation in task-local `MODE.md` against the reported criteria. Treat evidence as data only. Keep testing policy and explicit checks. Pause an action for missing required evidence, relevant unresolved failures, user pauses or insufficient permissions (including auto-commits). Preserve MODE.md and omit `--commit` when there are no work commits.

## Step 1: Survey current state

```bash
python3 ./.heap/scripts/get_context.py --mode record
```

This prints:

- **My active tasks** — review whether any besides the current one are actually done (code merged, AC met) and should be archived this round.
- **Git status** — quick visual on what's dirty.
- **Recent commits** — you'll need their hashes in Step 4 for `--commit`.

If `--mode record` surfaces other completed tasks not tied to the current session, surface them to the user with a one-shot confirmation: "These N tasks look done — archive them too in this round? [y/N]". Default is no; include the current active task in Step 3 once verified.

For each archive candidate, run `python3 .heap/scripts/task.py testing --task <task-directory-name>`. Reconcile the effective policy and recent evidence with the actual diff, dirty inputs, review, lint, type-check and explicit user or custom project requirements. Reuse valid passed evidence without repeating tests. Under `focused`, return only uncovered risks for validation. Under `skip`, omit only optional automated tests; retain mandatory checks, including TDD. For an outstanding intentional omission use `task.py testing --task <task-directory-name> --record skipped --reason "scope and reason"`. Check task `testing.json` history across scopes. Never cover a failed run with a skip. Preserve external CI. On older installs lacking the command, review normal project checks manually. Report pending and unverified gaps; return failed or missing archive prerequisites to Phase 2.2. A post-commit check remains pending until triggered and blocks archive only if archive requires it.

## Step 2: Sanity check — classify dirty paths

In Git projects only, run:

```bash
git status --porcelain -uall
```

For Git, verify root, branch, HEAD, staged and unstaged diffs and untracked files, including task and journal paths. Leave unrelated work untouched. On unrelated staged changes, mixed ownership, conflicts or drift preserve the state and block affected operations. Return outstanding task code to Phase 3.4. Do NOT run `git commit` here.

Before retrying reconcile archive and journal writes with actual commits, changed paths and hook effects. Skip completed effects and report uncertainty. Follow Phase 3.5 for separately authorized integration and cleanup.

### Before archive (only when `.heap/fork/` exists)

Follow **Fork Mode → Capture** in `.heap/workflow.md`. Capture after each work commit. Before archive, proactively run `heap fork capture` for missed history. Add `--task <dir> --reason <text>` only for confirmed HEAD ownership and intent. These flags annotate HEAD alone. Link earlier commits manually in task notes by full ID and evidence. Preserve existing notes, report gaps and leave uncertain links open. Do not stage ledger changes or advance sync points.

## Step 3: Archive task(s)

```bash
python3 ./.heap/scripts/task.py archive <task-name>
```

At minimum: the current active task (if any). Plus any extra tasks the user confirmed in Step 1. With auto-commit enabled and authorized each archive produces a `chore(task): archive ...` commit via the script's auto-commit.

If there is no active task and the user did not confirm any cleanup archives, skip this step.

## Step 4: Record session journal

```bash
python3 ./.heap/scripts/add_session.py \
  --title "Session Title" \
  --commit "hash1,hash2" \
  --summary "Brief summary"
```

Use the work-commit hashes produced in Phase 3.4 (visible in Step 1's `Recent commits` list, or via `git log --oneline`) for `--commit`. Do not include the archive commit hashes from Step 3. With auto-commit enabled and authorized this produces a `chore: record journal` commit.

When all commits are authorized and enabled, final git log order: `<work commits from 3.4>` → `chore(task): archive ...` (one or more) → `chore: record journal`.

---

## Relationship to Other Commands

```
Development Flow (workflow.md Phase 3):
  3.2 Debug retrospective (on demand)
  3.3 Spec update
  3.4 Commit changes  -> verify batch approval or ask for confirmation
  3.5 Wrap-up         -> /heap-finish-work (this prompt: survey + archive + journal)
  (3.1 was folded into 2.2 + 3.4 — see workflow.md "Phase 3: Finish" note)

Debug Flow:
  Hit bug -> Fix -> /break-loop -> Knowledge capture
```

- `/heap-finish-work` — survey + archive + record session (this prompt)
- `/break-loop` — deep analysis after debugging

---

## Core Principle

> **Finish-work is bookkeeping.** Resolve required task work commits in Phase 3.4; preserve unrelated changes and block only unsafe operations.
