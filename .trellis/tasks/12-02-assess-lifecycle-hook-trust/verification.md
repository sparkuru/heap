# Verification: lifecycle hook trust assessment

## 2026-12-02

| Check | Result |
| --- | --- |
| `pnpm build` with temporary `HOME` and sanitized environment | Passed; core and CLI built and templates copied. |
| Local `trellis init --codex --yes --user canary --no-monorepo` in `/tmp/heap-hook-canary-WIixwEb0/project` | Passed; task-specific `prd.md` existed before initialization. The Python version probe emitted an EPERM/EACCES warning and assumed `python3`; subsequent Python task commands executed successfully. |
| Isolated lifecycle canary | Passed all assertions for create/start/finish/archive, shell `&&`, synthetic environment, cwd, actual `TASK_JSON_PATH`, unconfigured and read-only controls, repeated finish, malformed hook shape, removed hook, and `TRELLIS_HOOKS=0`. Full commands, script, evidence, and limitations: [research/hook-canary.md](research/hook-canary.md). |
| Documented reproduction | The Python runner embedded in the report exactly matches the executed runner and parses successfully; `bash -n` accepts the complete documented shell block. |
| Shipped Python parity | `cmp` passed for local `.trellis/scripts/common/task_utils.py`, `packages/cli/src/templates/trellis/scripts/common/task_utils.py`, and the generated temporary project copy. |
| `pnpm --filter @mindfoldhq/trellis exec vitest run test/regression.test.ts -t 'parse_simple_yaml Python execution'` | 11 passed, 494 skipped. This checks parser regressions, not a security guard. |
| `pnpm --filter @mindfoldhq/trellis exec vitest run test/scripts/task-archive.integration.test.ts` | 8 passed. This checks existing archive behavior, not a security guard. |
| `pnpm lint` and `pnpm typecheck` | Both passed after the documentation correction. |
| `pnpm build` and fresh local `trellis init --codex --yes --user verifier --no-monorepo` | Passed in `/tmp/heap-hook-docs-vOOf6p/project` with an isolated temporary HOME and task-specific PRD. The generated workflow is byte-identical to the bundled template and contains the corrected config location, trust warning, and platform-hook switch scope. The init's Python version probe emitted the same sandbox EPERM/EACCES warning. |
| `LC_ALL=C pnpm test` in the default sandbox | Failed in core with 28 Python fixture failures: Node reported `spawnSync python3 EPERM` when capturing output. A direct probe also returned `EPERM` with `stdio: pipe` despite child exit 0, while `stdio: ignore` and direct Python execution succeeded. The CLI suite did not run in this attempt. |
| `pnpm test` outside the sandbox with `env -i`, `LC_ALL=C`, and a temporary HOME | Passed: core 399 passed, 1 skipped; CLI 2007 passed. This rerun avoids the sandbox's pipe error and uses no user credentials. |
| Marketplace and native workflow parity | The marketplace submodule's native workflow is byte-identical to the bundled template and the repository workflow. Marketplace native and TDD hook sections are identical, and `test/templates/trellis.test.ts` passed 26 tests. |

The experiments did not read, print, or transmit actual credentials. Their `env -i` setup is environment scrubbing, not an OS-enforced sandbox. No product runtime or protection was changed by these observations. Windows, macOS, a real agent-driven injection, and actual network or sensitive-file access were not tested.
