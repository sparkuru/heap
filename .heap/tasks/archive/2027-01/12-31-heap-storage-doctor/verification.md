# Verification

Date: 2026-12-31

Task: 12-31-heap-storage-doctor

Testing policy: normal (project policy)

All commands below ran from the repository root. Fixtures are isolated under
/tmp. The task remains in_progress; no session binding or phase was changed.

## Latest checks

- pnpm --filter @sparkuru/heap exec vitest run test/commands/storage-doctor.integration.test.ts
  — 20 passed, 1 skipped (21 total). The skipped test performs a real
  wrong-owner chown fixture and requires effective UID 0; this process is UID
  1000. The mode-root regression invokes _private_checks with a controlled
  euid mismatch and verifies identity.private UNKNOWN for the actual registered
  fixture.
- pnpm --filter @sparkuru/heap exec vitest run test/commands/storage-doctor.integration.test.ts -t 'classifies missing registered roots consistently without trusting unsafe parents'
  — 1 passed. Direct and recursive scans produce identical project findings
  for the same missing exact registration (identity.private WARN, discovered 1,
  checked 1, exit 2). A missing ancestor in a recursive scope also yields WARN.
  An unregistered missing input and a damaged registry stay UNKNOWN. A linked
  parent and a mode-000 parent yield UNKNOWN with no WARN; the link target
  snapshot is unchanged.
- pnpm --filter @sparkuru/heap exec vitest run test/commands/storage-doctor.integration.test.ts -t 'keeps a registration path race UNKNOWN instead of reporting WARN'
  — 1 passed. A controlled parent-directory mutation during a missing-leaf
  probe changes its directory metadata; the report remains UNKNOWN with zero
  registered projects and zero WARN findings.
- pnpm --filter @sparkuru/heap exec vitest run test/commands/storage-doctor.integration.test.ts -t 'does not expose contents, execute target code or hooks, persist output or contact a configured remote' --silent=false
  — 1 passed. The checker identified one Shared project and returned
  workspace.shared UNKNOWN from the unsafe Git config; no coverage.runtime
  finding was accepted as evidence. Loopback listening succeeded and observed
  zero connections. Root and isolated HOME snapshots matched; no fixture
  contents, paths, effect markers, or report file appeared.
- pnpm lint — passed.
- pnpm typecheck — passed.
- pnpm --filter @sparkuru/heap exec vitest run test/commands/environment.test.ts
  — 10/10 passed; existing status and doctor behavior remains covered.
- pnpm build — passed. debug/dist/current resolved to
  debug/dist/2ed6d2aeb4f0-4axJxE; ~/.local/bin/heap resolves through current
  and prints 0.6.17.
- The packed-CLI fixture ran real heap init in child processes with Shared and
  Private fixture directories as cwd, after creating its PRD under /tmp.
  Post-init doctor reports were clean. Project trees, Git status, and isolated
  HOME snapshots were equal before and after inspection; no report was saved.
  It also creates a real External Private registration, removes that project,
  runs the packed CLI against the missing path and its recursive parent, and
  confirms identical WARN project results and unchanged scope/HOME snapshots.
- Reproduction command for the packed-CLI init fixture:

      pnpm --filter @sparkuru/heap exec vitest run test/commands/storage-doctor.integration.test.ts -t 'initializes isolated Shared and External Private projects and verifies the packed CLI without mutations'

  Result: 1 passed, including direct/recursive missing-root agreement.
- The original preference suites were rerun twice with unchanged source and
  tests, UID 1000, umask 022, the same isolated HOME and TMPDIR:

      sh -c 'umask 022; HOME=/tmp/heap-pref-compare-1231/home TMPDIR=/tmp/heap-pref-compare-1231/tmp XDG_CONFIG_HOME=/tmp/heap-pref-compare-1231/home/.config GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null pnpm --filter @sparkuru/heap exec vitest run test/commands/user-preferences-store.test.ts test/commands/user-preferences.test.ts'

  Both runs passed 65/65. A third run with the same isolated HOME and TMPDIR
  set directly to /tmp also passed 65/65:

      sh -c 'umask 022; HOME=/tmp/heap-pref-compare-1231/home TMPDIR=/tmp XDG_CONFIG_HOME=/tmp/heap-pref-compare-1231/home/.config GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null pnpm --filter @sparkuru/heap exec vitest run test/commands/user-preferences-store.test.ts test/commands/user-preferences.test.ts'
- sh -c 'umask 022; HOME=/tmp/heap-pref-compare-1231/home TMPDIR=/tmp/heap-pref-compare-1231/tmp XDG_CONFIG_HOME=/tmp/heap-pref-compare-1231/home/.config pnpm --filter @sparkuru/heap exec vitest run test/platforms/project.test.ts'
  — 21/21 passed with isolated HOME/TMPDIR and permitted child processes.

## Seven acceptance criteria

The reproducible command for rows 1–6 is:

    pnpm --filter @sparkuru/heap exec vitest run test/commands/storage-doctor.integration.test.ts

| # | Evidence and observed result |
|---|---|
| 1. Discovery, identity and deduplication | discovers nested Shared, Legacy Private, unmarked External Private and separate worktrees returns discovered=5, checked=5, code 0. keeps registered descendants out of a nonrecursive scan reports discovered=0, checked=0, code 2 in single mode and discovered=1, checked=1, code 0 recursively. counts a coexisting team and External Private copy once and keeps both boundaries reports one physical project with both boundary kinds. A same-name ordinary directory is excluded. |
| 2. Coverage gaps and continuation | keeps healthy findings when links, unreadable directories or a corrupt registry create gaps returns code 2 with one healthy checked project, five PASS findings and at least three UNKNOWN coverage gaps; the outside link is not traversed. does not probe a runtime receipt through linked .heap/scripts parents compares absent and present external runtime.json cases: both return the same code, findings and summary, and the outside snapshot is identical before and after each scan. keeps a registration path race UNKNOWN instead of reporting WARN injects a directory mutation during a missing-leaf probe and returns UNKNOWN, no project and no WARN. |
| 3. WORKSPACE ignore and index evidence | keeps ignore and index evidence independent across clean, changed, staged and deleted WORKSPACE states reports clean PASS and FAIL for removed ignore, force-staged, committed-then-ignored, and worktree-deleted-but-indexed cases. fails when the absent Shared WORKSPACE slot is not ignored returns FAIL/code 1. uses a validated XDG global ignore file as effective ignore evidence returns PASS/code 0 after real Git check-ignore confirms the path is ignored. keeps ignore failures visible beside split-index unknowns for Shared, Legacy and developer paths keeps each proven ignore FAIL beside index UNKNOWN; aggregate exit remains 1. |
| 4. Explicit placement rules | fails a recognized misplaced Private WORKSPACE while allowing Shared specs and local files returns FAIL/code 1 for the ignored Private knowledge path; allowed Shared specs, developer state and local files do not trigger that placement failure. The fictional misplaced body is absent from output. |
| 5. Registration, Private permissions and version scope | checks selected External Private owner and mode roots without scanning siblings passes for unsafe modes on projects, project, knowledge, state parent and state copy; the actual probe returns unavailable and doctor returns identity.private UNKNOWN. A direct _private_checks regression overrides the expected euid and observes identity.private UNKNOWN for an owner mismatch. It also proves missing uninitialized roots remain accepted and an unsafe unselected sibling is not scanned. reports missing, unverifiable and conflicting registrations without warning on zero-copy projects distinguishes a confirmed missing business root WARN, missing Git objects UNKNOWN, unverifiable registration UNKNOWN, proven boundary conflict FAIL and legal zero-copy registration. classifies missing registered roots consistently without trusting unsafe parents reports a missing root and safely missing ancestor as WARN, while unregistered, damaged, linked-parent and unreadable-parent cases have no WARN and remain UNKNOWN. does not apply current storage rules to unsupported older Heap versions returns UNKNOWN without a guessed FAIL. Only the separate real chown fixture is skipped at UID 1000. |
| 6. Scope and counts | uses the same evaluator for single and recursive scans and keeps mixed and empty scopes incomplete confirms matching rule/status/observation tuples for an existing project; mixed scope retains a known FAIL; empty scope is discovered=0, checked=0, pass=0, fail=0, unknown=1 and exits 2. The missing-registration test separately confirms matching project details and summary counts for one direct missing target and the same target found from its recursive parent. |
| 7. Isolation and read-only behavior | does not expose contents, execute target code or hooks, persist output or contact a configured remote returns one identified Shared project with workspace.shared UNKNOWN and no coverage.runtime substitute, then exits 2. Fictional contents and absolute fixture paths are absent; effect marker and report file do not exist; root and HOME snapshots match; the bound loopback observer sees zero connections. The packed CLI init test also compares full fixture/HOME snapshots and Git status before and after doctor. |

## Remaining limits and prior failures

- The prior OA restricted run and all earlier failures remain in
  testing.json. The restricted runner's Python/Node child-process EPERM and
  loopback EPERM are not counted as successful execution or network evidence.
  This session's authorized isolated run could launch children and bind
  loopback; the test now fails with an explicit coverage limitation if bind
  is unavailable.
- The new missing-registration test first reproduced the product defect:
  direct scope returned an empty project list while recursive scope returned
  one registration WARN. That failed run remains recorded; the later focused
  and packed-CLI runs pass. The race-test harness also has a recorded first
  failure because its injected stat wrapper was not marked dir_fd-capable;
  after correcting the test harness, the deterministic race assertion passed.
- The earlier SA preference result of 19/65 failed is not reproducible. Its
  first reported failure was reads and resets an absent store without
  creating anything, at the readPreferences assertion, which surfaced the
  generic unsafe-store guard. The old record contains no contemporaneous
  filesystem ownership/mode snapshot or umask. With unchanged preference
  files, the controlled same-environment runs above passed 65/65. Therefore
  the historical discrepancy remains unexplained; it is not erased or
  attributed to a specific cause.
- The original full-suite record of 20 failures remains. The previously
  failing preference and platform suites were isolated and rechecked as
  recorded above; the full suite was not rerun because this task changes only
  the CLI template and its focused tests.
- On Windows, the CLI dispatcher immediately returns runtime-unavailable
  without invoking the checker. The current report is unconditionally
  coverage.runtime UNKNOWN with discovered=0, checked=0, unknown=1, exit 2.
  This is an explicit implementation limit, beyond the fact that native
  Windows was not exercised. The doctor does not inspect business-file bodies,
  historical commits, or past exfiltration.

## 2027-01-02 final review

All seven criteria above were reviewed against the integration suite. Commit
7d033f18 passed the normal pre-commit hook with 347 core and 3414 CLI tests
passing, one skipped in each package. The CLI skip requires root for chown.
ESLint, Prettier and typecheck passed for the fixture correction. No production
checks were relaxed. The Windows runtime limitation above still applies.

The original hook failed 20 checks. A writable /tmp/.git and the user's
.heap directory under HOME interfered with isolated
project discovery. The misplaced WORKSPACE fixture returned UNKNOWN under
umask 022 until it explicitly created both Private roots with mode 0700.
Using 077 globally broke a separate 0640 preservation assertion. The rename
test assumes 01-02 differs from today's date. A migration directory replacement
test failed on /var/tmp after immediate deletion and recreation, and passed on
tmpfs. No unrelated tests or user settings were changed. These environment
dependencies remain. The successful hook used the following process settings.

    umask 022
    export TZ=UTC
    export TMPDIR=$(mktemp -d "$XDG_RUNTIME_DIR/heapcheck.XXXXXXXX")

The UTC test date was January 1. Catrice packages doctor-check-0102 and
doctor-fixture-0102 were accepted after independent verification.
