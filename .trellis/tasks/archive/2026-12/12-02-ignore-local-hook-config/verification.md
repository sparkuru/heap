# Machine-local hook ignore verification

## Baseline

The previous built CLI initialized a real Git project at `/tmp/heap-local-hook-before-3aYWwt`. Its synthetic `.trellis/hooks.local.json` was not ignored and appeared as untracked. A separate Git probe established that an effective negation can be overridden by a deeper `.trellis/.gitignore`; see `research/git-ignore-baseline.md`.

## Final results

- Rebuilt the CLI and exercised real new and upgraded Git projects in `/tmp/heap-local-hook-final-zrZnQP`. Fresh init ignored the root local config but left a nested same-name file trackable. Updating the old initialized project with `--force` retained custom ignore bytes, applied the new rule, did not add the mixed-ownership ignore file to the template receipt, and was idempotent on repeat. Separate projects preserved an effective parent negation, an already-tracked local config, and dry-run behavior, with warnings where applicable. `acceptance.log` contains the results; temporary projects may be removed.
- Thirteen integration tests exercise fresh Git and non-Git init, existing rules, parent/local/`.git/info/exclude` negation, a tracked config, repeat update, dry-run, `update.skip`, CRLF, missing and previously deleted ignore files, non-UTF-8 bytes, symlinks, and hard links. The atomic writer also has a regression for `requireMissing`, which refuses replacement if a target appears before creation starts. Focused ignore and atomic-write tests passed: 41 tests.
- The full suite passed in a network- and PID-isolated temporary checkout without the user's home: core 399 passed and 1 skipped; CLI 2089 passed across 89 files (`/tmp/heap-local-hook-tests-final.log`). `pnpm build`, `pnpm lint`, `pnpm typecheck`, and `git diff --check` passed.

## Limits

An existing project outside a Git worktree or one whose Git state cannot be queried is left unchanged with a warning, because effective negations and tracking cannot be reliably established. A fresh non-Git project gets the default ignore rule; if Git itself cannot be queried during fresh initialization, the rule is omitted with a warning to avoid overriding an unknown choice.

The existing metadata-preserving atomic replacement contract still refuses replacement on unverified filesystems and native Windows/macOS; such updates fail before replacing the ignore file. Only Linux tmpfs behavior was exercised here. The Git check and final write are not a transaction across parent ignore files, so concurrent changes to those files remain a race. The protected configuration itself is never read by this change.
