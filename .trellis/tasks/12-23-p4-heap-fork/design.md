# Local fork review

Use an opt-in .heap/fork/ ledger of readable local files. No remote access, model call, package, daemon or automatic merge. Read local Git object IDs and already available refs only. Use argv and literal paths, reject option-like refs, record complete resolved revisions. Keep any upstream locator local, never persist credentials. The product must work with two local branches. Do not initialize this repository.

## Baselines and facts

Keep the original fork point immutable. Distinguish last confirmed synchronization (local and upstream commits) from inspected tips. If ancestry is uncertain or history has diverged from a recorded point, stop and report. Leave the synchronized pair unset until confirmed. First compare both branches against the fork point. Never move baselines on inspection or partial decisions.

Derive per-commit facts and changed paths from Git, including renames and removals. Make repeated capture idempotent. Link explicit task rationale and decisions, distinguish missing evidence from facts, retain annotations. Separate dirty worktree/index paths from committed history. Provide a local command for catch-up and wire opt-in incremental capture into normal task completion guidance. Do not depend on Git hooks or a particular agent.

## Review

Generate a persistent, resumable report of upstream-only, local-only, shared paths and local deletions. Preserve prior unresolved entries even across baseline advances. Include interfaces, call sites and tests for cross-path analysis. Surface possible independently implemented features and behavioral conflicts as candidates with evidence and uncertainty. The agent must compare the original purposes and current applicability before proposing changes. Use the PRD table and seven recommendation categories. A path match or absence of one cannot establish equivalence or safety.

Retain separate proposed, authorized and verified facts. Each decision cites the relevant revisions, task, evidence, rationale and any expiry condition. Rejected features must remain visible to future reviewers. Require explicit user scope for a batch. The agent only changes the approved subset and records results with verification, failures, deferrals or dropped work. The CLI never executes a merge, applies a patch or modifies the index. For confirmed synchronization, check that the report still applies and that open items remain addressable. Resume from recorded evidence after interruption. Do not imply that an editable file grants permission.

## Command contract

- heap fork init --base <ref> --upstream <local-ref> records original commits for the selected line of work. Keep the upstream ref for later resolution. Never fetch.
- heap fork capture [--task <dir>] [--reason <text>] catches up committed changes. A task attribution must not be blindly applied to unrelated historical commits. Preserve earlier decisions.
- heap fork review creates or resumes comparison against the current local and upstream tips. Report stable IDs, evidence and pending decisions. Repeat runs preserve local notes.
- heap fork decide <id> --action <merge|keep|adapt|replace|rewrite|drop|defer> --reason <text> records an explicit decision. Allow recording a scope-limited approval and the outcome with verification separately. No command performs the underlying integration.
- heap fork sync-point records a confirmed pair only after review and explicit confirmation. Do not clear or forget pending items.
