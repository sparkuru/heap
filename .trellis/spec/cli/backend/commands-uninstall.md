# `trellis uninstall` Command

## Scope and signatures

`trellis uninstall [-y|--yes] [--dry-run]` removes the project's framework directory identified by `DIR_NAMES.WORKFLOW` and removes Trellis-managed blocks from root `AGENTS.md`. The current framework directory is `.trellis/`. A future directory rename or migration is a separate decision.

## Contract

- Leave every platform and user-added directory, file, and empty directory untouched, regardless of receipt entries or whether Trellis originally wrote it. The receipt is not needed to uninstall.
- In `AGENTS.md`, remove complete `<!-- TRELLIS:START -->` through `<!-- TRELLIS:END -->` blocks. Preserve every byte outside those blocks and retain the file even when it becomes empty. An absent or unmarked file requires no change.
- Print the removal plan before execution. `--dry-run` must not modify files; `--yes` skips the interactive confirmation. Missing framework directory is a successful no-op.
- Continue to warn about uncommitted spec/task/workspace data. Scripted `--yes` fails closed when such data exists unless `TRELLIS_ALLOW_DIRTY_UNINSTALL=1` is set; an interactive confirmation can proceed.
- Preserve the home-directory guard. Remove only the selected framework directory, not the user's home directory or platform roots.
- Reversible `trellis ablate` uses its own ownership-aware removal plan and is not an alias for uninstall.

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

Run real init/uninstall integration tests covering built-in and user-added platform files, a retired platform directory, an empty platform directory, an unmarked or block-only `AGENTS.md`, a missing receipt, dry-run, declined confirmation, malformed markers, and concurrent `AGENTS.md` edits. Keep the Git-backed dirty-data guard tests. Verify platform files remain byte-identical, not just present.

Wrong: derive platform files to delete from `.template-hashes.json`. Correct: the uninstall plan contains only the framework directory and the managed `AGENTS.md` block.

## Heap inbox

For Heap, use the product root `.heap/`. Treat `.heap/todo/` as user data, including completion records. Report permanent deletion before removing the root. Reject unattended uninstall when the inbox has ignored or uncommitted data or Git status cannot be verified. Respect the existing explicit dirty-data override and interactive confirmation. Recommend a separate backup, especially for private projects. Update must never claim inbox paths as template files, migration destinations or backup contents.

Private installs ignore the whole Heap root. A private marker or a failed marker check must enter the existing dirty-data guard even when Git reports no changes. Report only the root, never task names. Verify that unattended removal refuses and preserves an ignored task PRD. Keep interactive confirmation and the explicit dirty-data override.
