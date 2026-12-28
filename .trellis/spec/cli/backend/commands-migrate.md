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

## Shared project continuity

Plan Git rules, live references and platform changes under the project lock. Record each modified external file in the same transaction as the runtime. A successful migration must not depend on running the update command. Keep the earlier recovery format readable without adding new actions to an applied record.

| Evidence | Action | Failure boundary |
| --- | --- | --- |
| Known index, local exclusion affects mapped files | Restore visibility of previously tracked files and required launchers. Preserve the journal merge rule. | Keep unrelated exclusions, ignored logs and private state hidden. Report unresolved distribution issues with exit 2. |
| Verified installed host and managed source | Derive paths from bundled templates, migrate matching profiles, skills and their references, and update the receipt. | Retain local edits and conflicting destinations. Do not activate a host from shared skills alone. |
| Current local reference with a verified target | Update the path without replacing the surrounding user instructions. | Preserve examples, external links, historical notes, journals and archived task evidence. Report uncertain references separately. |
| Changed file or occupied destination during recovery | Preflight the entire transaction and preserve the backup on conflict. | Never overwrite later edits or remove directories containing foreign files. |

Verify a mixed Codex and OpenCode installation, user customization, interrupted publication, replay, earlier backups and a rollback comparison of bytes, permissions, names and Git index entries. Exercise the project launcher and a fresh agent session. Check a Private control for unintended Shared repairs.

## Required tests
Exercise both old layouts, an inherited default ACL, a large integer beside a path, malformed input, concurrent invocation, failed publication, interruptions, rollback conflicts and a byte comparison after restoration.

Use an independent 0.6.17 inventory for the original layout. Verify that the five `context_*.py` modules and `startup_context.py` are supplied and then removed on rollback. A fixture populated solely from current templates hides additions.

## Wrong and correct
Wrong — predict permissions from umask or serialize parsed task JSON back to disk. Correct — fingerprint the staged file and replace only the relevant string tokens.
