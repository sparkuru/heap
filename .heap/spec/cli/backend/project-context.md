# Heap project context

## Scope

The installed Python runtime and the Shared project scripts serve the same
document commands. Resolve the business root and current copy before selecting
any file. Do not scan siblings or infer a task from a document.

## Commands

- `heap context --mode startup` is the bounded text entry for a fresh
  session. Refresh after compaction, a task or checkout switch, or signs of
  stale state. Keep `--json` on the existing session schema. Use the reviewed
  local launcher in Shared projects and the trusted installed CLI in Private.
- Only validated private AGENTS sources may supply inline guidance in
  the startup report. Preserve the native instruction order. Show source
  labels and how to read truncated documents. Do not copy arbitrary
  repository instructions into the host event.
- `heap context` includes a bounded project and workspace summary and trusted
  instruction lookup commands. Keep the existing JSON, record, packages,
  phase and Private minimal protocols independent of this presentation.
- `heap context list [KIND]` and `heap context doctor [KIND]` show provenance
  and diagnostics. `heap context show KIND [--source SOURCE]` reads on demand.
- `heap context add KIND [--source SOURCE] [--text TEXT]` creates exclusively.
  `heap context edit KIND [--source SOURCE]` requires a trusted editor and
  affirmative confirmation. Recheck identity and the original snapshot.
- `heap context remember --task YYYY-MM/name --target MEMORY --text TEXT`
  also accepts DECISIONS. Require a completed archive and explicit confirmation.
  Keep archive commits separate from changes to the target document.

## Questions and transitions to action

Require a current startup result before answering. Reuse it only within the
same session and working copy while its binding, phase and instruction
sources remain applicable. A configured hook, a phase hint, a pasted report
or a task list cannot establish this. Read missing or truncated rules from
their verified sources. Report unavailable context and pause work that
depends on it. Never assume a failed lookup means there are no restrictions.

For ordinary questions and read-only inspection, consult relevant evidence
without proposing a task or loading the full workflow by default. Asking
about a task does not select or resume it. Before moving from analysis to
action, even within one turn, verify the current binding, applicable rules,
selected workflow, task artifacts and authorization. A brief acknowledgement
cannot authorize an unspecified change. Respect existing approval within
its scope. Preserve the explicit task choice requirement for unbound resume.

## Data and ownership

First-time Shared and Private setup point to `heap context list`. Leave
document creation to an explicit request after setup. Never prompt for
categories or document bodies, create placeholders, copy existing notes or
queue writing tasks during init. With both `ROADMAP.md` and
`docs/ROADMAP.md` present, verify that discovery still lists both sources
and that setup leaves their bytes intact.

Use logical paths in instructions. Repository root and docs files are
read-only sources. Heap project documents live in the knowledge root under
`context/`. Keep an existing private `AGENTS.md` at its original location.
Workspace rules live under `runtime(root)/context/WORKSPACE.md` for exactly
one copy. Shared workspace writes require an ignored, untracked destination.
Private history covers named project documents only. Keep the legacy migration
allowlist separate. Require an exact export selection for Private to Shared.

## Validation

| Input | Outcome |
| --- | --- |
| Absent project purpose | Report missing information. Never infer intent from Git history. |
| Multiple physical sources | Label equal and different content. Require an explicit source for ambiguous writes. |
| PLAN, SPEC or TASKS | Default to a read-only index. Allow explicit physical selection. |
| Unsafe link, oversized file or changed snapshot | Refuse unsafe access or publication. Preserve the original. |
| Cancelled edit or repeated memory entry | Leave the target unchanged. |
| User context present during Shared uninstall | Stop before deletion and explain how to preserve it. |

## Examples and regression checks

Use a sparse docs checkout and a full checkout attached to the same
Private identity. Both should see the same PROJECT. Only the docs copy should
see its workspace restriction. Copying WORKSPACE into knowledge would leak
that restriction into the other checkout. Verify Git status, index, sparse
patterns and exclude file before and after operations.

Exercise source collisions, legacy history restore, explicit exports, editor
failure, stale writes and archived task deduplication. Compare original
machine outputs and test human prompts with a PTY. Hook tests must distinguish
static lookup guidance from actual host delivery. Avoid injecting document
bodies into persistent event payloads.

## Extension documents

[Read-only context rules](content-extensions.md#read-only-context-rules)
may add repository documents to explicit queries. Preserve the original
source path, require disambiguation and keep these documents out of
automatic context and trusted instructions. Verify discovery with zero,
one and multiple matches, broken descriptors, limits and a Private copy.
