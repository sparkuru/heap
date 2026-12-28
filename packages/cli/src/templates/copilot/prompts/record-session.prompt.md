---
description: "heap Copilot prompt: Method 1: Simple parameters"
---

**Before bookkeeping** verify archive and journal permissions separately. Check hook effects and staged ownership. In interactive Shared projects, an explicit same-task authorization to commit and archive covers that task's archive and routine journal commits when config allows and Git safety checks pass. Judge by semantics (no magic phrase). Do not infer from single-step consent. Explicit exclusions win. Handle archive and journal as separate operations. Skip an operation that is not authorized. If an operation may write but may not commit, run only that operation with `--no-commit`. Do not block another authorized operation because a different one lacks commit permission. For private projects, unattended batches, or `session_auto_commit: false`, use `--no-commit` for both and never stage/commit private metadata. Block unsafe operations. Report actual written/committed/blocked results.

**Approved batches** follow Unattended execution and `heap unattended next`. Verify original scope, testing evidence, mode and task ownership. Claim only the authorized archive. Skip extra cleanup and journal unless explicitly covered. Block unresolved checks or outstanding required work commits, then continue independent work without another routine prompt.

**Interactive defaults**

[!] **Prerequisite**: This command should only be used after required verification and any required work commits. Check `task.py testing` and `task.py mode`. Preserve MODE.md and omit `--commit` when no work commits apply.

**Do NOT run `git commit` directly** — the scripts below handle their own commits for `.heap/` metadata. You only need to read git history (`git log`, `git status`, `git diff`) and run the Python scripts.

---

## Record Work Progress

### Step 1: Get Context & Check Tasks

```bash
python3 ./.heap/scripts/get_context.py --mode record
```

[!] Archive tasks whose work is **actually done** — judge by work status, not the `status` field in task.json:
- Check actual work commits when required.
- Archive only with permission and verified acceptance criteria.
- Don't skip archiving just because `status` still says `planning` or `in_progress`

```bash
python3 ./.heap/scripts/task.py archive <task-name>
```

### Step 2: One-Click Add Session

```bash
# Method 1: Simple parameters
python3 ./.heap/scripts/add_session.py \
  --title "Session Title" \
  --commit "hash1,hash2" \
  --summary "Brief summary of what was done"

# Method 2: Pass detailed content via stdin
cat << 'EOF' | python3 ./.heap/scripts/add_session.py --stdin --title "Title" --commit "hash"
| Feature | Description |
|---------|-------------|
| New API | Added user authentication endpoint |
| Frontend | Updated login form |

**Updated Files**:
- `packages/api/modules/auth/router.ts`
- `apps/web/modules/auth/components/login-form.tsx`
EOF
```

**Auto-completes**:
- [OK] Appends session to journal-N.md
- [OK] Auto-detects line count, creates new file if >2000 lines
- [OK] Auto-detects Branch context (`--branch` override; otherwise Branch = task.json -> current git branch; missing values are omitted gracefully)
- [OK] Updates index.md (Total Sessions +1, Last Active, line stats, history)
- [OK] When enabled and authorized, auto-commits .heap/workspace and .heap/tasks changes

---

## Script Command Reference

| Command | Purpose |
|---------|---------|
| `python3 ./.heap/scripts/get_context.py --mode record` | Get context for record-session |
| `python3 ./.heap/scripts/add_session.py --title "..." --commit "..."` | **One-click add session (recommended, branch auto-complete)** |
| `python3 ./.heap/scripts/task.py archive <name>` | Archive completed task (auto-commits) |
| `python3 ./.heap/scripts/task.py list` | List active tasks |
