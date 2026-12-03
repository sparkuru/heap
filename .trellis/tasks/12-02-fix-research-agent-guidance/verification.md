# Research guidance verification

## Baseline

A project initialized by the previous built CLI at `/tmp/heap-research-before-fvm9CW` reproduced the conflicting write instructions and Exa-specific guidance in both the generated Claude hook and OpenCode plugin. The synthetic task was created with the actual Trellis task script. See `research/baseline.md` and the temporary `baseline-claude.json`.

## Final results

- Rebuilt the CLI and initialized `/tmp/heap-research-final-4zP7mh` with Claude, Codex and OpenCode. With a real task pointer and synthetic platform events, the generated Claude hook and native Codex hook injected the task-local `research/` scope. A Claude event from an unmatched session did not borrow the other session's task. The generated OpenCode v1 plugin injected the same scope and provider-neutral search guidance; unrelated Chrome DevTools permission remained. `acceptance.log` records the checks; no real model or provider was invoked.
- Eleven focused integration tests cover exact and missing session contexts, sole foreign-session refusal, native Codex, aliases, stale and escaping task refs, control characters, symlinked `.trellis`, unsafe research symlinks, OpenCode task hints, the live local v2 adapter, and unchanged non-Exa permissions. The earlier combined focused run passed 93 tests; the final 11-test suite covers the last control-character change.
- The final complete suite passed in a network- and PID-isolated temporary checkout without the user's home: core 399 passed and 1 skipped; CLI 2100 passed across 90 files (`/tmp/heap-research-tests-final.log`). `pnpm build`, `pnpm lint`, `pnpm typecheck`, Python compilation, shared-hook/local parity and `git diff --check` passed.

## Limits and follow-up

Prompt guidance is not an operating-system sandbox and cannot enforce write isolation or prevent later symlink changes. An identity-less research call no longer infers a task from a sole session; the caller must establish or explicitly authorize a destination. User-configured permission denials remain authoritative; a live MCP provider was not tested.

The locally installed OpenCode is v2.2.6, but the freshly generated plugin remains a V1 factory. [OpenCode's migration guide](https://opencode.ai/docs/build/plugins/migrate-v1/) states V1 plugins do not run in V2. The repository's separate live plugin already has a V2 adapter, and its event handling was tested synthetically, but that does not prove generated V2 compatibility. A standalone OpenCode server failed to start in this sandbox with `EPERM` on `listen`; a network-isolated loopback setup was also denied by the kernel. A dedicated follow-up must address generated plugin compatibility and the older V1 support boundary.
