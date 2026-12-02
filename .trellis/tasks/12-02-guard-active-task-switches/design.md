# Guard active task switches

## Boundary and design

When creating a task, preserve a different existing nonterminal task's session pointer. Before starting a different task, check the active task before mutating either status or pointer. Same-task resume remains valid; a different nonterminal task requires an explicit switch. `start --switch` is a candidate interface to compare with [PR #654](https://github.com/mindfold-ai/Trellis/pull/654).

Preserve strict opt-in session fallback from commit `992b2ee4`, no-identity behavior and current hook semantics. Define terminal and unknown statuses explicitly. Align live and packaged scripts and the workflow/help text.

## Validation

Use isolated sessions for create, same-task resume, rejected and explicit switches, missing/stale pointers, no identity, different sessions and review-like statuses. Assert pointer and task status are unchanged on rejection.
