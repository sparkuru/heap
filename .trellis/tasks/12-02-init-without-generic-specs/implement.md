# Execution plan

1. Inspect init option parsing, spec picker, monorepo scaffold and bootstrap/update consumers.
2. Review #659 and finalize an interface that preserves defaults and rejects contradictions.
3. Implement end to end without overwriting existing user specs.
4. Extend init/update integration tests for unattended, interactive, registry and monorepo cases.
5. Validate actual heap init in /tmp and document the output.
