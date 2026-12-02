# Design task-specific workflows

## Boundary and design

Current `trellis workflow` selects the project-wide workflow; phase readers and hooks consume that shared document. Per-task selection must bind a workflow to a task and have all phase/context consumers resolve it without replacing the project default or affecting other active tasks.

Start with archived workflow-marketplace research. Compare a task-local immutable snapshot with a stable identifier and versioned resolution across edits, portability, ownership, update, missing definitions and migration. Tasks without a selection continue using the existing project workflow. Validate task-local paths and avoid cross-session task fallback.

The CLI entry point, snapshot/reference policy, Python task script versus TypeScript workflow resolver and update policy remain design questions; this proposal is not yet implementation-ready.

## Validation

Model two simultaneous tasks using different workflows, resume each after restart/update, and verify platform-facing phase consumers. Cover legacy task metadata, project defaults and malformed or missing selections.
