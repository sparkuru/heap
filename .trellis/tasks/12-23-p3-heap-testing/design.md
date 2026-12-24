# Test policy and evidence

The product workflow instructs agents. It does not own a CI runner. Keep the existing task.py interface and config reader as the single source of policy for all six integrations. Prefer a flat testing_policy key in .heap/config.yaml and a task-local override. Provide a small task.py testing interface to show effective policy and source, set or clear an override, and record verification evidence. Resolve explicit tasks safely or use only the current session. No activation. Invalid input must not silently disable checks.

- normal is the existing workflow. Check relevant behavior and broaden only when warranted. Do not repeat an unchanged, adequate successful check just because responsibility changed hands.
- focused minimizes both test generation and execution. Avoid low-value mirror tests, use scoped coverage and reuse valid evidence. Shared changes, new risk, failure or changed inputs can require broader checks.
- skip suppresses automatic test generation and execution. Require a stated reason for the skipped result. Do not infer success from a setting. Continue review, lint and type checks. User instructions and external CI retain authority.

Record the command or scope, result and reason, with known task and revision context. Keep failed and skipped outcomes distinct from missing evidence. Preserve history when policy changes. No automatic inference that matching HEAD covers dirty changes. Agent compares changes, scope and evidence before reuse. Keep the record task-local and human-readable with safe writes and no automatic commits. No additional service or model. Do not store full command output or environment data.
