# `heap uninstall` Command

## Scope and signatures

`heap uninstall [-y|--yes]` selects the operation from project identity at the current root. Shared and legacy local projects use the local removal plan below. External Private projects use the registry detach operation. No mode flag is required.

### External Private

Use the distribution runtime for identity checks. Never run checkout scripts.
Cancellation and non-interactive refusal leave the registration and Git marker intact.
Revalidate the expected root, project and copy under the registry lock before
detaching. A changed binding must invalidate the plan. Remove only the current
registration and its optional local Git marker. Preserve business files,
external knowledge and history, copy state, other registrations and user
integrations. Reject ambiguous identity and attempts to detach an ancestor
from a subdirectory. Unmanaged roots succeed without changes.

Test two copies sharing one private project. Compare their identities, Git
markers and external files after refusal, cancellation and confirmed removal.
Verify the second copy stays attached and repeated uninstall is a no-op.
Checking for a missing local directory alone misclassifies External Private.
Use the verified identity to distinguish it from an unmanaged directory.

## Contract

- Leave platform files in place. Only the recognized guidance spans are eligible for removal. Verify ownership without relying on a receipt alone.
- Use findHeapBlock for HEAP:START/END, HEAP:COPILOT-GUIDANCE:START/END and known legacy Heap block hashes. Preserve foreign Trellis blocks and all bytes outside the selected span. A missing or unmarked file requires no change.
- Print the plan before execution. Default to No. Refuse non-interactive changes without explicit confirmation. `--yes` skips the interactive confirmation.
- Continue to warn about uncommitted spec/task/workspace data. Scripted `--yes` fails closed when such data exists unless `HEAP_ALLOW_DIRTY_UNINSTALL=1` is set (legacy fallback TRELLIS_ALLOW_DIRTY_UNINSTALL); an interactive confirmation can proceed.
- Preserve the home-directory guard. Remove only the selected framework directory, not the user's home directory or platform roots.
- Reversible `heap ablate` uses its own ownership-aware removal plan and is not an alias for uninstall.

## Validation and failure cases

| Condition | Result |
| --- | --- |
| Complete managed block with user text before or after it | Remove the block; preserve the user's exact bytes. |
| Missing/empty receipt | Uninstall still works. |
| Incomplete, nested or unmatched managed markers, including an isolated end marker | Fail before removing the framework directory. |
| Framework path is a symlink or ordinary file, or its device/inode changed during confirmation | Refuse before modifying AGENTS.md or deleting the directory. This check cannot prevent replacement after the last lookup. |
| `AGENTS.md` is a symlink or non-regular file | Refuse to edit it and leave the framework in place. |
| File changes after planning | Refuse replacement and leave the framework in place. |
| Uncommitted framework data with `--yes` | Refuse unless the explicit dirty-uninstall override is set. |
| Unsupported metadata-preserving replacement, hard link, or permissions | Fail before removing the framework directory. |

The existing metadata-preserving atomic writer captures the file identity and access fingerprint, checks that the planned bytes still match, and fails closed on unsupported replacement filesystems. `AGENTS.md` is changed before directory removal so a failed edit does not leave an incomplete uninstall.

## Tests required

Run real init/uninstall integration tests covering built-in and user-added platform files, a retired platform directory, an empty platform directory, an unmarked or block-only `AGENTS.md`, a missing receipt, non-interactive refusal, declined confirmation, malformed markers, and concurrent `AGENTS.md` edits. Keep the Git-backed dirty-data guard tests. Verify platform bytes outside managed guidance remain identical.

Never use the template receipt to authorize deletion of a platform directory. Check mixed, incomplete and duplicate markers before removing the framework.

## Heap inbox

For Heap, use the product root `.heap/`. Treat `.heap/todo/` as user data, including completion records. Report permanent deletion before removing the root. Reject unattended uninstall when the inbox has ignored or uncommitted data or Git status cannot be verified. Respect the existing explicit dirty-data override and interactive confirmation. Recommend a separate backup, especially for private projects. Update must never claim inbox paths as template files, migration destinations or backup contents.

Legacy local Private installs ignore the whole Heap root. A private marker or a failed marker check must enter the existing dirty-data guard even when Git reports no changes. Report only the root, never task names. Verify that unattended removal refuses and preserves an ignored task PRD. Keep interactive confirmation and the explicit dirty-data override.

## Project platform receipts

Shared projects may contain `.heap/project-platforms.json`.
Use the same validated removal plan for uninstall and ablation. Only remove
a whole instruction file when Heap created it and no other content remains.
Restore the original bytes of pre-existing files, including empty files.
Leave changed sections in place. Do not follow a substituted parent link
on restore. Use a CLI that supports project platforms to restore such a
transaction. Keep the existing uncommitted-data guard.

Verify the registered and unregistered cases with `heap ablate`,
`heap restore` and `heap uninstall`. Confirm the project receipt alone
cannot change the legacy Codex upgrade decision.
