# OpenCode v1/v2 plugin verification

## Discovery and design

The [v1.2 loader](https://raw.githubusercontent.com/anomalyco/opencode/v1.2.0/packages/opencode/src/plugin/index.ts) invokes every module export as a function. The [v2 migration guide](https://opencode.ai/docs/build/plugins/migrate-v1/) requires a definition object, and v2 discovers both direct plugin files and child plugin directories. On the installed OpenCode 2.2.6, real loader probes confirmed that callable exports (even functions with `id` and `setup`), direct-file symlinks, and name-based exclusions did not avoid failed plugin entries. A separate nested v2 plugin loaded but did not suppress its legacy direct-file peer.

The selected solution probes the running executable once with bounded `--version`, no shell, and strict v1/v2 version parsing. It exports the v1 factory or v2 definition accordingly; `TRELLIS_OPENCODE_MAJOR=1|2` is an explicit override. See [design.md](design.md) for fallback and user-file boundaries. The v2 event adapters are based on the former repository-local implementation; generated and repository-local files now match.

## Validation

- Initialized `/tmp/heap-opencode-smoke/project` with the rebuilt CLI, then updated it after the final build. In an isolated bubblewrap environment with Landlock limited to two temporary loopback ports and empty XDG directories, the installed OpenCode **2.2.6** loaded all three generated plugins as active. No user credentials or external model were used.
- A local simulated OpenAI-compatible provider drove real OpenCode model requests. The provider observed both `<session-context>` and `<workflow-state>`. A real shell tool returned `TRELLIS_CONTEXT_ID=opencode_<session-id>`; its command and response are recorded in `/tmp/heap-opencode-smoke/shell-{server.log,cli.out,requests.json}`. SQLite `session_message`, `session_part`, and `session_inbox` contained the ordinary prompt without the injected context markers.
- A separate local-provider run dispatched a fixture subagent. Its request contained the task PRD and `trellis-hook-injected` marker, but did not contain the main session's injected context or breadcrumb. Evidence: `/tmp/heap-opencode-smoke/subagent-{server.log,cli.out,requests.json}`. All paths under `/tmp` are disposable and may be cleaned.
- Updated a copy of the earlier initialized project at `/tmp/heap-opencode-upgrade`: `trellis update --skip-all` added the entrypoint helper and auto-updated unmodified plugins and libraries while reporting and retaining a plugin with a custom marker.
- Focused tests: 95 passed across the existing OpenCode and research integration suites plus 11 new v2 tests. New cases cover a v1.2-style loader invoking every export, v2 request order and session isolation, shell and subagent event adaptation, disabled hooks, supported/invalid version output, caching, and explicit override.
- Full suite in a network- and PID-isolated temporary checkout: core **399 passed, 1 skipped**; CLI **2111 passed** across 91 files (`/tmp/heap-opencode-v2-tests-final.log`). `pnpm build`, `pnpm typecheck`, `pnpm lint`, template/local parity, and `git diff --check` passed.

## Limits

OpenCode 1.2 was verified using its published loader contract and actual generated exports, not an installed v1 binary. Native macOS and Windows were not exercised. Unknown or future major versions, a failed/timed-out probe, and source-hosted Bun/Node launches fall back to the v1 entrypoint unless explicitly overridden; the v2 source-hosted user must set the override. A customized legacy plugin retained by update still needs user reconciliation before v2 can load it. No real external model or provider was contacted.
