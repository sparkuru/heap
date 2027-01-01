# Storage doctor implementation record

Status: implementation and self-check complete; task remains in_progress for
the independent OA review.

## Start and scope record

- MA approved and started the task. The task record is in_progress. This
  delegated session reports bound=false, phase=no_task; no session binding or
  task phase was changed.
- The selected workflow is the project default, .heap/workflow.md. The
  effective testing policy is normal.
- Changes stayed within the storage-doctor CLI template, its focused
  integration test and this task's verification/testing records. Existing
  unrelated working-tree changes were preserved.

## Implementation and self-check

- Added heap doctor storage [directory] [--recursive] [--json] while
  preserving existing doctor behavior.
- Shared discovery and evaluation covers recursive and single-project scans,
  physical identity deduplication, separate worktrees, Shared, Legacy Private,
  External Private and coexisting boundaries.
- Registry records are selected by requested scope. A nonrecursive scan does
  not probe registered descendants. Unsafe links, permissions, registry
  metadata, versions and Git evidence retain coverage gaps or UNKNOWN while
  healthy siblings continue to be checked.
- Git ignore and raw index evidence remain independent. Unsafe Git config is
  rejected before Git runs. Validated global ignore input participates in
  effective ignore evidence. Known ignore failures remain visible beside
  split-index UNKNOWN.
- Retained regressions for the six previously reviewed defects and added
  coverage for the four latest reports: linked .heap/scripts runtime receipt
  lookup; selected Private storage ownership and mode checks; missing Git
  objects versus a missing business root; and safety-test proof that the
  checker ran, with explicit failure when loopback observation is unavailable.
- Also fixed the next two registration findings: a safely missing ancestor
  now establishes a missing registered business root, and a direct scan of a
  missing exact registered path loads only that registration so it matches the
  recursive parent's WARN result. A descriptor-based no-follow walk rechecks
  each real ancestor and leaf; links, permissions, replacements and detected
  races remain UNKNOWN. Unregistered missing inputs and damaged registries
  remain incomplete.
- The linked runtime test compares absent and present external runtime.json
  states and confirms identical findings and unchanged outside snapshots.
  The missing-registration regression covers missing roots and ancestors,
  direct/recursive agreement, unregistered input, damaged registry, linked and
  unreadable parents. A deterministic parent mutation proves a race does not
  become WARN. The packed CLI test verifies this behavior against the rebuilt
  installed distribution. Private checks validate selected storage ancestors
  without enumerating sibling project directories. Missing pre-initialization
  directories remain legal.
- Full review covered the source helper, template packaging boundary, CLI
  compatibility, focused tests and task evidence. Repository-owned
  .heap/scripts was not synchronized with product templates.

## Spec sync

- Reviewed the CLI filesystem-safety guidance. Its path-component and private
  ownership safeguards already inform the implementation; the storage doctor
  reporting and status rules are specific to this feature and are captured in
  the approved design and verification record. No broader spec was changed.

## Verification

Exact test names, commands, before/after state comparisons, limitations and
the seven acceptance results are in verification.md. testing.json retains all
prior failures and appends the latest actual results.

Latest applicable checks:

- Storage doctor integration: 20 passed, 1 skipped of 21. The skip is the
  real wrong-owner chown test, which requires UID 0; the current UID is 1000.
- Direct missing-registration and deterministic-race regressions each passed
  1/1. The packed CLI init test, including direct/recursive missing-root
  agreement and unchanged snapshots, passed 1/1 after root pnpm build.
- The selected-root regression calls _private_checks with a controlled euid
  mismatch and verifies the real checker emits identity.private UNKNOWN.
- Isolation regression: 1 passed; the checker identified the Shared boundary
  and workspace.shared UNKNOWN, the loopback listener bound, and zero
  connections were observed.
- Preference suites: 65/65 on two consecutive runs with the same isolated
  HOME, TMPDIR, umask 022 and UID 1000; another run with TMPDIR=/tmp also
  passed 65/65. The older 19/65 failure remains unexplained because its
  filesystem and umask snapshot was not recorded.
- platforms/project: 21/21 with umask 022, isolated HOME/TMPDIR and child
  process permission. The previous restricted EPERM run remains recorded.
- pnpm lint, pnpm typecheck and root pnpm build passed.
- The packed CLI test ran actual heap init in isolated /tmp fixture cwds and
  compared project, Git and HOME state before and after doctor. The existing
  ~/.local/bin/heap resolves through debug/dist/current and prints 0.6.17.
- On Windows the current dispatcher returns runtime-unavailable before scan;
  the result is unconditionally coverage.runtime UNKNOWN with zero discovered
  and checked projects. This is a known implementation limit, not merely a
  platform that was not exercised.

No commit, push, release, archive, new task, or phase transition was performed.
