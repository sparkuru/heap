# Verification: integrate submodules into heap

## Source preservation

- `marketplace` source: `06d61db353f76bcb37c1b55c0fade6884489b5bb`; `docs-site` source: `587a1c8d5c3f77d0c97f47c7882f598c5f4002cb`.
- Before intentional edits, every one of the 160 marketplace and 645 docs files matched its source Git blob ID and executable mode, both in the worktree and in the parent index. Thirteen docs-site Trellis task/journal files were then moved byte-for-byte to `.trellis-history/` to prevent an incorrect nested project root.
- Final index comparison retained all 645 docs files (12 deliberate edits, one new pnpm workspace file) and all 160 marketplace files without mode changes; the 13 historic records are mapped to their new paths.
- Source manifests and rollback copies are in `/tmp/heap-submodule-migration-QCHD6s5x` for this session; original URLs and commit IDs are recorded in [research/sources.md](research/sources.md). Temporary paths may be cleaned by the environment.
- `git ls-files --stage` reports no mode-160000 entries, and `git submodule status --recursive` returns no entries. Neither directory contains imported `.git` metadata.

## Checks

| Check | Result |
| --- | --- |
| `pnpm build`, `pnpm lint`, `pnpm typecheck` | Passed. |
| `pnpm test` with a temporary HOME and empty environment outside the sandbox | Core: 399 passed, 1 skipped. CLI: 2020 passed. The sandbox has a previously reproduced Node subprocess pipe `EPERM`; the sanitized rerun avoids it. |
| Docs-site install and lint | A temporary copy installed the exact docs lockfile with `pnpm install --frozen-lockfile --ignore-scripts`; `pnpm run lint` passed, including 572 Markdown files and the navigation consistency check. |
| Docs-site package boundary | `pnpm --dir docs-site install --offline --frozen-lockfile --lockfile-only --ignore-scripts` passed with the new nested workspace declaration. An isolated full offline install failed because the local package store lacked a locked tarball; a network-enabled install in `/tmp` then passed. |
| Release and root-hook regressions | Thirteen focused tests passed after formatting. Real temporary Git repos cover root-anchored staging, previously staged and unstaged excluded files, the version commit, changelog file types, hidden Git index flags, root lint-staged configuration, and hook failure propagation. |
| Docs-site Trellis context | From `docs-site`, the main task and phase context commands resolve the heap task and workflow after moving the historical directory. |
| Real CLI smoke | Local built CLI successfully initialized `/tmp/heap-integrated-e2e-rqwQEI/project` from a task-specific PRD without submodule initialization. |
| Static and shell checks | `node --check` passed for modified release scripts, and Prettier passed for the changed JS/TS files; root hook passed `sh -n`, ShellCheck and shfmt. Three docs lifecycle scripts passed `bash -n`; ShellCheck reports the same two pre-existing findings in the unmodified source snapshot (SC2016 and SC2115). Both changed skill files passed `quick_validate.py`. |
| Python syntax | `git ls-files -z '*.py'` compiled successfully with the available Python. Python 3.9 is not installed here, so the CI minimum-interpreter check was not reproduced locally. |
| Diff whitespace | `git diff --check` for intentional unstaged edits passed. The source snapshot itself contains pre-existing trailing whitespace, including Markdown hard breaks, so an unqualified `git diff --cached --check` reports inherited lines from imported files; those bytes were retained rather than silently rewriting source content. |
| Clean clone | Exported the complete staged index to a temporary Git repository and cloned it without submodule operations. After work commit `6ecafcd7`, also cloned the actual heap repository to `/tmp/heap-committed-clone-9gclxePW/project`: all 3482 index entries matched, no gitlinks, `.gitmodules`, or nested Git metadata existed, and Trellis phase context loaded successfully from `docs-site`. |

## Remaining boundaries

- This converts repository ownership; the CLI's default marketplace registry still uses its existing remote source.
- Mintlify's external repository/branch/docs-directory integration has not been checked or changed. Do not assume the hosted site deploys from heap until that integration is verified separately.
- Docs-site's former nested `commit-msg` hook is no longer automatically active in heap. CI runs the docs content lint, but adopting the former commitlint policy repository-wide is a separate decision.
- The docs snapshot's MIT license is preserved. The selected marketplace tree has no separate LICENSE/COPYING/NOTICE file; its provenance is recorded, but licensing has not been determined.
- Historical heap commits retain their old gitlinks and can still require old submodule objects; the integrated tree does not.
