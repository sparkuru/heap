# Verification: empty spec initialization

Verified 2026-12-04 on Linux; implementation commit `241e6e3e`. The implementation adds `trellis init --empty-spec` and an interactive choice; existing from-scratch and unattended defaults continue to install their usual generic specs. Explicit empty mode bypasses registry parsing and downloads, preserves existing specs and an existing registry configuration, and rejects incompatible template strategies before project writes. It does not change the independent behavior of a registry already configured for later updates.

## Checks

- `pnpm build`, `pnpm --filter @mindfoldhq/trellis lint`, `pnpm typecheck`, and `git diff --check` passed.
- Core regression: 21 files, 399 passed and 1 skipped. CLI regression: 93 files, 2,183 passed; after adding a further existing-monorepo preservation case, the focused init suite passed all 122 tests. The suites ran in a network-disabled bubblewrap copy of this checkout because the normal execution sandbox does not permit the child processes required by the tests. Logs were `/tmp/heap-remote-spec-verify-XpM6Qz/empty-core.log`, `empty-cli.log`, and `empty-init-final.log`; temporary files may be removed by the environment.
- CLI integration tests cover explicit and interactive empty initialization, normal and unavailable marketplace/direct registry selection, a user-entered registry, monorepo selection, preserved configuration, conflicting flags, and later update. Template tests inspect generated shared, Codex, and Copilot guidance for absent specs.
- A task-specific `prd.md` was written before using the locally built CLI in `/tmp/heap-remote-spec-verify-XpM6Qz/empty-spec-e2e/`. In a network-disabled process and with `fetch` instrumented, single-repo initialization with an invalid ignored registry succeeded without fetching or creating `.trellis/spec`; generated context and Codex session-start scripts ran successfully. A later hand-authored spec was discovered and preserved by update and force re-init; the existing registry setting survived force re-init without a fetch. A fresh monorepo and all three contradictory CLI flags were also checked. The fixture and logs are temporary.

## Limits

This verifies generated guidance and hook scripts, not the behavior of a live AI agent. Remote registry paths were simulated, not tested against a live registry, and Windows and macOS were not tested on native hosts. Existing filesystem and remote-installer limitations remain unchanged.
