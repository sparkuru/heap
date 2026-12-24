# Project migration

## Scope
Convert a trusted Trellis 0.6.17 or pre-rename fork checkout with a v2 receipt. The development repository remains on its original framework.

## Signatures
Run `heap migrate` or `heap migrate --rollback` at the project root. See [the operator guide](../../../../MIGRATION.md).

## Contracts
Use a private, per-project transaction under ~/.heap-migrations. Lock the canonical project identity. Before changing managed content, persist a verified backup, the plan and expected fingerprints. Capture the actual access metadata of newly staged files. Publish new files without replacing existing destinations. Preserve the receipt's package roots, customized settings, archived text, modes, user blocks, Git index and HEAD. Rewrite only operational path strings.

## Validation and errors
Missing or mixed roots, links, bad receipts, unsupported platforms, unresolved ablations and conflicting managed scripts must fail safely. Preserve an unresolved transaction for recovery. Check the entire write set before rolling back. Refuse to overwrite intervening edits.

## Cases
An original installation can lack task_workflow.py. Supply it when absent. An already converted project needs no second import. Never run legacy project scripts to discover the task.

## Required tests
Exercise both old layouts, an inherited default ACL, a large integer beside a path, malformed input, concurrent invocation, failed publication, interruptions, rollback conflicts and a byte comparison after restoration.

## Wrong and correct
Wrong — predict permissions from umask or serialize parsed task JSON back to disk. Correct — fingerprint the staged file and replace only the relevant string tokens.
