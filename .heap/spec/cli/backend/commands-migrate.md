# Project migration

## Scope
Convert a trusted Trellis 0.6.17 or pre-rename fork checkout with a v2 receipt.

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
| Current local reference with a verified target | Update the path in supported live documents, including user guidance in AGENTS. | Preserve unrelated prose, examples, external links, historical notes, journals and archived task evidence. Report uncertain references separately. |
| Changed file or occupied destination during recovery | Preflight the entire transaction and preserve the backup on conflict. | Never overwrite later edits or remove directories containing foreign files. |

Verify a mixed Codex and OpenCode installation, user customization, interrupted publication, replay, earlier backups and a rollback comparison of bytes, permissions, names and Git index entries. Exercise the project launcher and a fresh agent session. Check a Private control for unintended Shared repairs.

## Migration followed by Private conversion

The migration receipt for `AGENTS.md` records the managed template baseline,
not the entire mixed document. Replacement keeps the template's own final
newline separate from the text after the old closing marker. Migration may
update verified live references in that text. A later conversion removes only
the verified template and preserves the resulting prefix and suffix bytes.
Before replacing an AGENTS block, migration must recognize its exact installed
or pinned legacy template and require a receipt. If outside edits make an old
whole-document receipt stale, an independently verified known legacy block
still qualifies for migration. A forged receipt cannot authorize a modified or
unknown block. This legacy migration fallback does not weaken conversion's
stricter proof for stale post-migration receipts.

The installed converter catalogs both Codex and OpenCode templates. A
receipted integration is removable only when its exact bytes match the
installed template and its receipt matches that template, or its exact bytes
match an independently pinned historical digest and its receipt matches those
bytes. Historical paths come from the shipped catalog, never from receipt
keys. Unknown paths, modified integrations, missing files and ambiguous or
modified guidance blocks stop conversion before publication. The compatibility
catalog is based on the actual installed `f9809fae91aa-u9lAL2` build, not a
Git snapshot: all 57 OpenCode, eight Codex and 46 shared-skill entries were
checked against that build's rendered files and migration receipt. Durable
test evidence includes its receipt and the rendered Codex/OpenCode check
agents.

Earlier migration and update paths hashed the complete customized `AGENTS.md`.
Recognize a whole-document receipt when it matches the complete current
document and the exact managed block independently matches the installed or
pinned historical template. An older migration could hash the document before
its live-document pass rewrote a `.trellis/` path. Accept that stale receipt
only when the private applied migration backup is checksum-verified, belongs
to the same canonical checkout and records the exact current document and
receipt. Reconstruct the old planner's exact preimage from its saved original
and the pinned historical block; require its normalized hash to match the
receipt and permit only the recorded `.trellis/` to `.heap/` byte transformation.
Missing, altered or ambiguous evidence fails closed without logging project
content. Remove only the verified marker span and preserve all prefix and
suffix bytes. A matching receipt alone does not authorize a modified block.

Shared re-export uses the fingerprinted original backup and verifies historical
integrations again. It retains validated `packageSpecRoots` and ordinary
baselines; a proven stale AGENTS receipt is replaced with the exact restored
document hash, so subsequent update and conversion do not depend on a stale
receipt or discard user text.

When migration changed one tracked Trellis journal rule to the corresponding
Heap rule, restore the exact HEAD `.gitattributes` only if the stage-zero index
still equals HEAD and the working file is precisely the recognized
single-rule transformation. Reject staged, sparse or further modified rules;
do not infer ownership from a matching substring. Other existing attributes
retain the normal conversion rules.

A tracked root `AGENTS.md` is eligible only when the same checkout has one
private, checksummed applied migration record for its exact current document
and receipt. Verify the known pre-migration managed block, saved original
bytes, and permitted live-path rewrites independently; then run the ordinary
managed-block and receipt checks. The normal stage-zero Git index entry must
equal HEAD, and that blob's bytes must equal the saved original. Reject sparse
checkouts, skip-worktree, assume-unchanged, staging, a different original,
later edits and missing, altered or ambiguous evidence. This exception does
not apply to other tracked integrations.

Record the HEAD commit and index/blob baseline in the conversion plan. Check
it before moving files and again before publishing the registry, including
resume and rollback. Shared re-export carries that baseline and preserves the
verified prefix and suffix. A subsequent conversion may accept its generated
receipt only when the document and `.heap` tree still match the checksummed
re-export plan; it must still verify the migration and managed block. Older
conversion plans without this baseline retain their original tracked-path
protections. Neither conversion nor recovery changes HEAD or the index.

Timestamped `.heap/.backup-YYYY-MM-DDTHH-MM-SS` update backups, including the
optional six-character private-update suffix, remain in the fingerprinted
Shared transaction backup. They are restored from that backup on Shared
re-export after rechecking the tree. Validate every contained path as before;
links, hard links, special files and unrelated hidden roots remain refusals.
The conversion result identifies the transaction backup location.

Regression coverage includes both hosts, custom guidance and a prior whole-file
receipt; forged receipt entries, altered blocks and integrations; tracked,
staged and sparse attributes; and valid and unsafe update backups. Verify the
reported prior receipt against the real project's bytes; its digest alone does
not provide the customized document.

## Required tests
Exercise both old layouts, an inherited default ACL, a large integer beside a path, malformed input, concurrent invocation, failed publication, interruptions, rollback conflicts and a byte comparison after restoration.

Use an independent 0.6.17 inventory for the original layout. Verify that the five `context_*.py` modules and `startup_context.py` are supplied and then removed on rollback. A fixture populated solely from current templates hides additions.

## Wrong and correct
Wrong — predict permissions from umask or serialize parsed task JSON back to disk. Correct — fingerprint the staged file and replace only the relevant string tokens.
