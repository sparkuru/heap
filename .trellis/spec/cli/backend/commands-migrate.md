# Project migration

## Scope
Convert a trusted Trellis 0.6.17 or pre-rename fork checkout with a v2 receipt. The development repository remains on its original framework.

## Signatures
Run `heap migrate` or `heap migrate --rollback` at the project root. See [the operator guide](../../../../MIGRATION.md).

## Contracts
Use a private, per-project transaction under ~/.heap/migrations. Lock the canonical project identity. Before changing managed content, persist a verified backup, the plan and expected fingerprints. Capture the actual access metadata of newly staged files. Publish new files without replacing existing destinations. Preserve the receipt's package roots, customized settings, archived text, modes, user blocks, Git index and HEAD. Rewrite only operational path strings.

## Validation and errors
Missing or mixed roots, links, bad receipts, unsupported platforms, unresolved ablations and conflicting managed scripts must fail safely. Preserve an unresolved transaction for recovery. Check the entire write set before rolling back. Refuse to overwrite intervening edits.

## Cases
Compare the current managed runtime catalog against the fixed script inventory from a clean Trellis 0.6.17 installation. Use the same classification when planning and validating recovery.

| Source state | Required behavior |
| --- | --- |
| New Heap runtime script absent from both disk and receipt | Create it and record its access metadata for rollback. |
| Original required script missing, or missing script listed in the receipt | Stop with `Missing managed file`. |
| Script exists without a receipt entry | Stop with `Untracked script`. |
| Recovery entry has no original file | Accept only a supported runtime addition with matching creation metadata. |

Keep platform templates and operational documents outside the script rule. An already converted project needs no second import. Never run legacy project scripts to discover the task.

## Required tests
Exercise both old layouts, an inherited default ACL, a large integer beside a path, malformed input, concurrent invocation, failed publication, interruptions, rollback conflicts and a byte comparison after restoration.

Use an independent 0.6.17 inventory for the original layout. Verify that the five `context_*.py` modules and `startup_context.py` are supplied and then removed on rollback. A fixture populated solely from current templates hides additions.

## Wrong and correct
Wrong — predict permissions from umask or serialize parsed task JSON back to disk. Correct — fingerprint the staged file and replace only the relevant string tokens.
