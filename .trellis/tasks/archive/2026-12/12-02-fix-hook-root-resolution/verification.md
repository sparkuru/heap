# Hook root resolution verification

## Baseline

The built CLI initialized `/tmp/heap-hook-root-before-u3hKzKHZ` with Codex. Both generated commands failed from a nested Git checkout; running the shared hook directly injected a task canary at the project root but not for a nested Git payload. Its `baseline.log` records the evidence. The subsequent update test changed that temporary project in place, leaving the baseline log intact.

## Final results

- Rebuilt the CLI and initialized a Trellis installation inside a larger Git checkout at `/tmp/heap hook root final-AxgEgJqO/packages/inner project`. Both actual generated Codex commands produced the expected workflow or task context from the install root and a nested Git checkout containing spaces. `hook-acceptance.log` records the output. A real `trellis uninstall --yes` removed managed hooks and `.trellis`, preserved an added user hook and preserved the PRD.
- Ran the built `trellis update --force` in the old initialized project, updating the shared hook and hook declaration. Both updated commands injected the existing task context from the previously failing nested Git directory (`update-after.log`). Temporary projects and logs may be removed by the environment.
- Ten subprocess integration tests cover both events, exact Codex session isolation, nearest nested installations, the explicitly accepted nested-executable behavior, missing roots/hooks, symlinks, polyrepos, a real Git worktree, space-containing paths, and forwarding stdin, stdout, stderr and a nonzero exit code. Another test checks rendered Windows `python` and `py -3` launch commands. The shared hook is identical in the template, Claude, Codex and Cursor copies.
- The complete final suite passed in a network-isolated temporary checkout without the user's home mounted: core 399 passed and 1 skipped; CLI 2056 passed across 87 files (`/tmp/heap-hook-root-tests-final.log`). The direct sandbox blocks subprocess pipes used by some tests, so the isolated run was used. `pnpm build`, `pnpm lint`, `pnpm typecheck`, Python compilation and `git diff --check` passed.

## Limits and trust decision

Native Windows and macOS execution was not available; Windows command generation is tested but real Windows shell behavior is not. Hooks were exercised with actual generated commands and representative Codex/Claude event payloads, not through a live interactive Codex/Claude session or its trust dialog.

The command declaration change can require a new Codex hook trust review. As shown by the canaries in `research/upstream-comparison.md`, nearest-root discovery can execute a nested hook even when only its parent has an approved configuration; the shared hook can also import Python from a root selected by the event cwd. After this was explained, the user explicitly chose to continue using the nearest installation. The selected nested project and its runtime must therefore be trusted; this change does not provide execution trust isolation.
