# Pi subagent lifecycle verification

## Baseline

The generated extension from the built CLI was exercised with local synthetic children in `/tmp/heap-pi-baseline-Zatrrz`. Incomplete and assistant-error streams exited zero yet returned success and raw JSON; an `agent_settled` child that ignored SIGTERM remained pending until the test cancelled it. `baseline.log` records these results. Two added regression cases were separately run against the unchanged template and failed as expected (`/tmp/heap-pi-regression-before.log`).

## Final results

- The CLI was rebuilt and initialized `/tmp/heap-pi-final-Q3Qyfr` with Pi assets. The generated extension was loaded with test-only exports and run against real local synthetic subprocesses without a provider or network. Incomplete and error cases returned failures without raw events; modern and legacy success and a retry returned the expected answers; a settled child ignoring SIGTERM was cleaned up and returned its answer in 6.6 seconds with the production grace settings (`acceptance.log`). Temporary projects and logs may be removed by the environment.
- Eighteen subprocess tests cover current and legacy completion, retry recovery and an unfinished retry, missing completion and answer, zero-exit error and abort, aborted settlement, nonzero exit, bounded Unicode and large stderr, a settled hung child, a leader with a pipe-holding descendant, timeout, cancellation, pre-cancellation, and chain failure propagation including the registered `tool_result` error patch. Test-only grace constants accelerate the cleanup tests; the initialized-project smoke uses production values.
- The complete suite passed in a network- and PID-isolated temporary checkout without the user's home: core 399 passed and 1 skipped; CLI 2075 passed across 88 files (`/tmp/heap-pi-tests-final.log`). The later added `tool_result` assertion also passed in the focused 18-test run (`/tmp/heap-pi-focused-final.log`). `pnpm build`, `pnpm lint`, `pnpm typecheck`, standalone dogfood TypeScript compilation, template/dogfood parity and `git diff --check` passed.
- The large-output tests exposed a pre-existing Pi UTF-8 truncation defect: a complete multibyte character immediately before the cap could be split. Boundary tests now cover that case, and stderr tail decoding also discards incomplete leading continuation bytes.

## Limits

The environment has no Pi executable, so no live Pi extension reload, provider call, real retry or version-specific session was run. Synthetic children exercise the actual generated runner and documented event shapes. Native Windows and macOS were not tested. POSIX process-group cleanup was tested on Linux; a descendant that leaves the owned group cannot be guaranteed to be killed. Windows is guaranteed only a bounded local result and direct-child termination attempt, not descendant-tree cleanup. The 5-second settlement grace and default 2-hour execution timeout may terminate unusually slow shutdowns or long-running work; the overall timeout can be changed using `TRELLIS_PI_SUBAGENT_TIMEOUT_MS`.

Standalone strict TypeScript checking reports three existing nullability diagnostics in `piTui`/`resolveRunCfg`. The same three diagnostics were reproduced against the pre-change dogfood extension; the non-strict standalone compilation and repository `pnpm typecheck` pass.
