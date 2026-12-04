# Remote spec installation verification

## Reproduction

Before the changes, focused real-filesystem tests showed that giget append wrote through a nested directory symlink and a dangling leaf symlink, source symlinks were followed, and an unsafe overwrite source could cause the existing tree to be deleted. Four new tests failed against that behavior. The earlier built-CLI monorepo reproduction is recorded in the PRD.

A separate update integration reproduction configured a registry, pointed `.trellis/spec/nested` at a sibling directory, and supplied `nested/escaped.md` through a controlled giget fixture. `update({ force: true })` returned and created `escaped.md` outside the spec tree. The regression now requires update to reject the link and preserve the receipt.

## Results

- Final `pnpm build`, `pnpm lint`, `pnpm typecheck`, and `git diff --check` passed.
- The complete core suite passed **399 tests, 1 skipped**. The complete CLI suite passed **2161 tests across 92 files**. Both ran in a temporary repository copy under bubblewrap with network and PID namespaces isolated; the CLI run included real local Git subprocesses, registry, update, init, uninstall and archive regressions. Logs: `/tmp/heap-remote-spec-verify-XpM6Qz/{core-full,cli-final}.log`.
- The final built CLI was run in `/tmp/heap-remote-spec-verify-XpM6Qz/e2e-final2/project`, initialized from a task-specific `prd.md`. A controlled ESM fixture replaced the remote index, npm version response and giget download; the CLI and filesystem operations were real. It rejected nested links during monorepo append and registry update, did not write through a dangling leaf, preserved the receipt on rejection, and recorded the file it actually installed. Logs are under the parent `e2e-final2/` directory.
- Tests additionally cover direct Git checkout-root installation without `.git`, source symlinks and hard links, inside-project aliases, a symlinked `.trellis` workflow root, destination and workflow-root replacement, skip creation races, partial append, overwrite rollback and blocked rollback, generic monorepo guide generation, update leaf and `.new` links, a hard-link substitution, and `update.skip`.

## Boundaries

No live remote registry, native macOS, or native Windows host was tested. A symlinked `.trellis` workflow root is intentionally supported; directory symlinks under it are refused, even when they resolve inside the project. Append skips existing and dangling leaf entries. Source files with multiple hard links are rejected. A skipped or failed remote spec download no longer triggers blank-spec fallback for that scope.

Path checks, root identity checks, exclusive creation and no-follow leaf opens do not eliminate races with a hostile process that can replace directories between checks and filesystem operations. They do not sandbox giget's archive extractor or Git. Append failure can leave untracked partial files; an interrupted overwrite or failed rollback can retain the prior tree in the reported staging backup. Registry update still writes existing spec files in place, so an I/O failure after truncation can leave partial content. General non-registry update writes and migrations are outside the targeted guard.

The first CLI fixture run used an incorrect mock response for the npm version lookup and stopped before exercising update; the final fixture corrected that mock and passed. An earlier simultaneous build and test invocation also briefly removed the core build output during test startup; the final checks were run in dependency order.
