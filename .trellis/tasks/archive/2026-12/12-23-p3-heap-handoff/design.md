# Task handoff

Resolve an explicit live task directory name, or the current session using the installed task resolver. No guessing from other sessions, task ordering or unscoped history. Reject stale, archived, ambiguous, traversing or linked targets and legacy roots. An explicit task may be chosen without activating it. If another task is active, make the mismatch visible and prevent accidental writes. No project-level fallback without a separate decision.

heap handoff creates a readable HANDOFF.md in the task. Include task identity, objective, current stage, progress, completed and remaining steps, blockers, relevant paths, decisions, verification, risks, Git state and next action. Use task metadata and local Git facts where known. Provide an explicit way to supply the agent's notes or fill the file directly. Keep unknowns explicit and do not infer completion from lifecycle status. Preserve prior handoffs by default. Never harvest chat history, secrets, raw diffs or credentials.

heap continue reads the selected handoff, checks current identity, recorded Git state and available task facts and flags discrepancies. Display user-editable context as data, never shell commands, authorization or proof of current state. No activation, execution, staging or commits. Keep the existing agent continuation workflow compatible and direct it to verify current state before acting.
