# Verification: retire docs-site maintenance

## Results

- `docs-site/` has no worktree or index changes; the preserved snapshot is outside routine CI, release checks, and contribution requirements.
- `pnpm build`, `pnpm lint`, and `pnpm typecheck` passed. The CI Python type check (`pnpm --filter @mindfoldhq/trellis lint:py`) passed with zero errors and 68 existing unused-import warnings.
- The full `pnpm test` suite passed in a temporary HOME with a clean environment and `LC_ALL=C`: core 399 passed and 1 skipped; CLI 2018 passed. The first run with the host's Chinese locale had three failures because existing tests expected English Git messages; the isolated rerun resolved those environment-dependent failures.
- Focused release, staging, hook, and registry suites passed all 33 tests. The release harness runs each of the six release types without a docs-site directory and intercepts Git, Node, and pnpm with an isolated temporary PATH; it cannot fall back to the real Git executable or inherit Git redirection variables. It also verifies branch and manifest failures stop before release writes.
- Independent review confirmed the remaining release protections and site exclusion; its test-environment isolation finding was fixed and retested.
- A task-specific PRD and fresh Git project under `/tmp/heap-docs-retire-smoke-rjlANJ` were initialized using the locally built CLI with `--yes --user smoke --codex --no-monorepo`; Trellis phase context loaded with no docs-site directory.
- The Python syntax command from CI passed using the available local interpreter, with the site excluded. Python 3.9 is not installed locally, so the exact CI interpreter was not reproduced.
- Both modified skill files passed `quick_validate.py`; `sh -n` on the root hook, `node --check` on release.js, Prettier on changed tests, and `git diff --check` passed.

## Boundaries

- The imported site's own files, configuration, and scripts remain as a potentially stale snapshot; no external hosting or publishing configuration was inspected or changed.
- The release integration harness uses POSIX shell stubs and is skipped on Windows; no Windows runtime was tested in this task.
- No release, tag, remote push, or package publish was performed.
