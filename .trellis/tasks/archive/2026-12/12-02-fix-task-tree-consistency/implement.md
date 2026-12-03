# Execution plan

1. Reproduce #631 and #632 in a temporary project.
2. Preserve existing normalization of a malformed or missing parent children list when the child points at that parent; remove duplicate references and reject mismatches before writes.
3. Implement independent matching and traversal with a visited set, including a fallback for disconnected or cyclic metadata, in both Python twins.
4. Extend task tree and relationship integration tests for mismatch, repeated unlink, legacy data, mixed descendants and malformed graph links.
5. Run Python syntax, lint/typecheck, the complete task/session regression suite and generated-project checks; update the task-system spec and handoff.
