# Preserve init hash baselines

## Behavior and boundary

`initializeHashes` currently walks all non-excluded files under `.trellis/` even when merging a new platform's recorded writes. A user's existing customization is thereby recorded as its own baseline, after which update may classify it as safe to replace. The update-side repair in commit `5ba30a97` solves a different case and must remain intact.

The change belongs in `packages/cli/src/utils/template-hash.ts` and the full-init call in `packages/cli/src/commands/init.ts`, not in the update conflict prompt. Keep the on-disk v2 schema, LF-normalized hashing, POSIX keys, current exclusions and actual-write ownership rules.

## Entrypoints and receipt contract

| Invocation | Receipt source | Required result |
| --- | --- | --- |
| Fresh project, no pre-existing `.trellis/` | Replace mode and recursive workflow initialization, with the config baseline taken before project-specific augmentation. | Preserve fresh-init coverage without treating generated package metadata as stock template bytes. |
| Add a platform to an initialized project | Merge previous receipt with paths recorded for this invocation. | Preserve every untouched workflow baseline or its intentional absence; track genuinely written non-excluded files. |
| Existing project enters full init via `--skip-existing`, `--force`, custom template/registry, empty task recovery or interactive full reinit | Merge the old receipt with paths actually recorded during this invocation. | A skipped or appended user file is not rebaselined; an actually overwritten template can receive its new baseline. Preserve other platform entries. |
| Existing project has no valid v2 receipt | Merge from the existing conservative empty result and record only actual new writes. | Do not synthesize a baseline from an untouched file; update's existing known-pristine exceptions remain unchanged. |

The second row follows the intent of [upstream PR #653](https://github.com/mindfold-ai/Trellis/pull/653). The third row is an additional local finding: `isFirstInit` is captured at `init.ts:1121`, while `--skip-existing`, `--force`, template/registry requests, and incomplete-init recovery can reach the full call at `init.ts:1972`. PR #653 changes the merge branch but does not change that full call. Add regression coverage for these paths rather than assuming the PR alone closes the whole local gap.

The first row was refined after an independent real-CLI reproduction: `writeMonorepoConfig` appends project-specific package data before hashing, and the old scan records those bytes as a pristine baseline. A later non-forced update then removes the package configuration. The implementation records the clean template baseline before project-specific config augmentation and applies augmentation before bootstrap/joiner execution.

The initial atomic rewrite of monorepo configuration exposed compatibility regressions: a `0600` configuration could become more permissive, symlinks or hard links were replaced and read-only targets could be overwritten. Preserving POSIX mode alone was insufficient: inherited default ACLs can add access, and atomic replacement can alter ownership or link identity. This task therefore retains the original in-place writer and its existing interruption risk. Task `12-02-preserve-atomic-file-metadata` owns a cross-platform, metadata-aware solution; Windows has not been verified on an actual Windows host.

In merge mode, select recorded `.trellis/` paths and apply `shouldExcludeFromHash`; never walk untouched workflow files. Keep non-`.trellis/` paths driven by the existing write recorder. The recorder intentionally excludes byte-identical, skipped, and append-mode files; do not change that ownership contract. Direct writes to project configuration after recording require particular scrutiny: if a baseline is not demonstrably a clean template, retaining a mismatch or absence is safer than blessing it.

Remote specs have a separate receipt path: after a successful top-level remote template or registry download, `init.ts` collects the entire spec tree and records the current bytes. In append mode, the fetcher copies only missing files, so an already-existing edited spec can be blessed even after the workflow merge fix. The implementation snapshots existing paths only for append and accounts for directories created by an earlier per-package skip download; a later interactive selection of top-level append still tracks those new files. Skip/overwrite do not trigger a pre-download walk. The independent per-package-only case remains a separate task.

## Compatibility and limits

- Preserve deliberate lack of a `.trellis/workflow.md` hash for non-native workflows, remote-spec handling, and existing update/uninstall protection.
- Explicit force may overwrite a file when the user chose it; acceptance concerns how the baseline represents what was actually written, not protection against a deliberate overwrite.
- A receipt already poisoned by an older run does not contain the historical template bytes. Do not invent a restoration or claim that this fix repairs already-poisoned baselines; define recovery separately if evidence supports it.
- Keep missing/invalid legacy receipts conservative and retain platform/user data exclusions. Validate paths with spaces and Windows path normalization through existing tests; run Windows-specific tests when that environment is available. Registry-download integration fixtures mock the remote network and do not establish behavior against a live registry.

## Verification design

First reproduce with the old code in a disposable project. Add focused unit tests for merge selection and integration tests using the actual init/update entrypoints for add-platform and the full-init paths. After building this checkout, run the project's generated CLI in `/tmp`: create a PRD, initialize a project, customize config/workflow, reinitialize without force, check `update --dry-run`, and verify a non-forced update retains the customization. Run manifest ownership and uninstall regressions as well.

The repository currently has no `node_modules` or built `dist`; the `trellis` on PATH is a global upstream installation and cannot validate this checkout. Record any dependency or network limitation instead of substituting the global binary.
