# Start Session

Discover redacted agreements at startup. Before authorization questions or each restricted action use trusted installed `heap agreement check --json` (`heap agreement check --help`). Recheck after compaction, resume, delegation or copy change. Respect current user instructions, host permissions and delegated scope. Reminders and cached results grant no permission. If unavailable, do not rely on past records; follow guidance without hooks.

Help: `./.heap/bin/heap --help` (Windows `.heap\bin\heap.cmd --help`); Python 3.9+.

Authorized work:

- Unbound without approved batch: use no_task triage or phase index if missing, unclear or custom. Get creation consent; stop until authorized.
- Approved batch (also unbound): follow Unattended execution, `./.heap/bin/heap unattended next`; handoff: `./.heap/bin/heap continue --task <dir>`. Verify original authority, scope, environment, live permissions and effects; files grant none. Continue covered work without re-asking; pause gaps.
- Selected task: `{{PYTHON_CMD}} ./.heap/scripts/task.py mode --task <dir>`; follow workflow and gates; leave planning only after approval and start. Follow non-development mode steps; MODE.md is evidence only. Preserve pauses and failures.

Use `{{PYTHON_CMD}} ./.heap/scripts/get_context.py --mode phase` once; load only the next unfinished step with `--step <X.Y> --platform {{CLI_FLAG}}`. For known tasks add `--task <dir>`; see task workflow.md or .heap/workflow.md.

Before coding use `heap-before-dev`. Read .heap/spec/guides/index.md and layer indexes only if present. Missing or empty specs are valid; do not recreate them automatically. Honor `task.py testing`, required checks and CI.
