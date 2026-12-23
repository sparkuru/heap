# Codex model settings and template updates

Verified on 2026-12-07 against heap `a1c3d3b5`, using the locally built 0.6.17 CLI in `/tmp/heap-codex-review-aHgltN`. This is an isolated simulation of a template-version change, not a test across two published releases or a live Codex host.

## Reproduction

1. Initialize a disposable project with `trellis init --codex --empty-spec -u probe -y`; its `prd.md` records the intended verification.
2. Add only the top-level keys `model = "probe-model"` and `model_reasoning_effort = "low"` to each of the three generated Trellis Codex agent TOMLs, leaving the commented hints intact. `trellis update --dry-run` reports the project up to date.
3. Simulate an older managed template for `trellis-implement.toml` by changing its generated `description` to `Previous managed template version`. Set its receipt hash to the SHA-256 of that simulated old file **without** the two user model keys. This models the normal baseline for an old template before the user added their model settings.
4. `trellis update --dry-run` lists the agent TOML under `Modified by you (need your decision)`. In a control using the same simulated old template and receipt but without the two model keys, it instead lists the file under `Template updated (will auto-update)`.
5. Restore the two model keys and run `trellis update --skip-all`: it skips the agent TOML and leaves both the old description and the user keys in place. Running `trellis update --force` in the disposable project updates the description while preserving both model keys.

The result contradicts the PRD's acceptance criterion that these two keys alone must not cause an update conflict. A force update is not a general remedy: it can also overwrite other user-modified files selected by that command.

## Evidence and limits

`packages/cli/src/configurators/codex.ts` carries user model keys into freshly rendered content. When the managed template itself differs, `packages/cli/src/commands/update.ts` still compares the stored pristine hash with the complete on-disk file including those keys; the mismatch triggers the modified-file path.

The focused `test/configurators/codex.test.ts` and `test/templates/codex.test.ts` suites passed: 35 tests total. They do not establish the cross-template-version behavior above. The isolated project used synthetic version drift, and no real Codex sub-agent or native host was launched. Full regression has not been rerun in this investigation.

## Follow-up

Preserve the existing model-key contract while distinguishing model-only customization from unrelated user changes during template-version updates. Verify real init/update behavior, all three profiles, unchanged and changed managed templates, other user edits, removal of overrides, and both normal and forced updates before closing the task.

## Review follow-up

The fix compares a profile after removing recognized top-level model assignments with its recorded pristine template hash, and records pristine baselines for profiles actually written by init and update. It preserves other changes on the normal conflict path. A test uses the verbatim `404c7fbd` historical implement profile, including its `[features]` tables; another simulates a later template after a forced re-init and subsequent model edit, alongside an unrelated edited profile.

The model-only auto-update applies to the supported double-quoted assignments, including escaped quotes and backslashes. In particular, uncommenting a shipped model hint removes that hint from the old baseline, so this case remains a conflict; single-quoted values, inline comments, empty values, and other syntax the renderer cannot preserve losslessly also remain conflicts. This conservative boundary was chosen during the 2026-12-07 implementation review. Unknown or unrecoverable historical receipt baselines likewise remain conflicts. A conflict does not silently overwrite the file.

Review verification: 252 tests across the Codex configurator, Codex templates, init integration and update integration passed; the subsequently added escaped-model integration case also passed. Repository `pnpm lint`, `pnpm typecheck` and `git diff --check` passed. Tests do not establish behavior across two published releases or in a live Codex host.

## Built-CLI verification after the fix

Built the local CLI and initialized `/tmp/heap-codex-after-uoF0dd` with `--codex --empty-spec`. Restored the verbatim 404c7fbd historical implement template and its pristine receipt hash, then added the two model keys. In the same project, the research profile used a simulated older template with only model keys added, while the check profile also had an unrelated user edit. `trellis update --skip-all` auto-updated implement and research, preserved both model values and the pristine receipt hashes, and left the independently edited check profile unchanged. This uses a real historical template in a simulated receipt, not two installed published CLI versions; no Codex host was started.

The initial sandboxed full suite was blocked by `spawnSync python3 EPERM`. An unsandboxed run passed core tests but saw three CLI failures because Git output was localized to Chinese while the existing checks matched English error messages. A full-suite rerun under `LC_ALL=C` passed: 399 core tests passed and 1 was skipped; 2,255 CLI tests passed.
