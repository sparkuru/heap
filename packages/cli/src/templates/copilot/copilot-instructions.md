<!-- TRELLIS:COPILOT-GUIDANCE:START -->
# heap Review Guidance

When reviewing a heap-enabled repository:

- Treat heap-generated runtime and platform payloads as copied integration files in consumer repositories. Examples include `.heap/scripts/**`, `.heap/agents/**`, `.heap/workflow.md`, and platform heap files under `.agents/**`, `.claude/**`, `.codex/**`, `.github/**`, `.opencode/**`, `.dsh/**`, and `.omp/**`.
- Do not leave line-by-line style, wording, or local refactor comments on those copied files unless the PR explicitly changes heap integration, the copied file is the primary subject, it leaks secrets, it has syntax or wiring breakage, or it contradicts the PR goal.
- If a heap-generated file needs a behavior change, leave one handoff comment asking for an upstream heap fix. Include the affected path, expected behavior, observed evidence or reproduction steps, and why the fix belongs upstream.
- Continue reviewing repo-owned `.heap/spec/**`, `.heap/tasks/**`, application code, migrations, tests, docs, and non-heap scripts normally.
- Group duplicate root-cause findings into one comment and point to a deterministic local check when one already covers the issue class.
<!-- TRELLIS:COPILOT-GUIDANCE:END -->
