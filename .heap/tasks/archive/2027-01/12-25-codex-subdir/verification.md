# Verification — Codex subdirectory discovery

Status: **blocked; acceptance is not yet established**. No product code or
identity guard was changed. This SA did not claim or switch the task, and
performed verification only in disposable `/tmp` directories.

The checkout was at `713dcfa79a122792ca83e52e2938acd28727e16c` with existing
task changes. The already-installed local Heap build reported 0.6.17 and
Codex reported 0.180.0. The task testing policy was `normal`; no test-policy
record was written because the authorized repository write scope is this file
and any necessary task fix or tests.

## First isolated attempt

The fixture had a new Git repository, an untracked business file, a separate
scenario PRD, and an isolated HOME. `heap init --private --core-only
--no-monorepo --empty-spec --user fixture --yes` exited 1 with
`Error: spawnSync /usr/bin/python3 EPERM`. Python itself ran directly and
reported 3.13.5. A minimal Node `spawnSync` of that interpreter produced its
version and child status 0 but still reported `EPERM`; this is an observed
process error, not a missing interpreter. After the failed initialization,
root and subdirectory `heap probe` both returned `unmanaged` with exit 0.
These are **uninitialized baseline results**, not successful Private checks.

An independent attempt to start `codex sandbox` with an empty, temporary named
permission profile exited 1 before executing `pwd`: `error building bubblewrap
command: app-server socket directory must be a user-owned directory with mode
0700`. This diagnostic profile is not evidence for either requested Codex
sandbox mode. No native Hook was installed or observed in this attempt. No real
Codex model session, session pointer, or bound-pointer preservation was tested.

The initial Git porcelain output compared equal before and after the failed
init, and the untracked fixture file retained its expected SHA-256. These
checks cover that fixture only; they are not a complete filesystem snapshot.

First-attempt evidence is retained under
`/tmp/heap-codex-subdir-t3zLxb/evidence/`, particularly `init.stderr`,
`node-spawn.json`, `codex-umask.stderr`, `root-probe.json`, `src-probe.json`,
and `git-before.txt` / `git-after-init.txt`.

## MA reproduction fixture

`/tmp/heap-codex-subdir-t3zLxb/ma/README.md` provides the exact commands and
`field.sh` supplies a clean environment with HOME, Codex configuration, and
temporary directories inside the fixture. The prepared project contains a
real nested Git repository and a separate empty `0555` `.git` negative
control. The latter does not stand in for a Codex-generated marker. The README
also describes creating a copied-marker conflict after initialization and
comparing sanitized pointer digests without claiming a task. No credentials or
remote profile were supplied. The shell syntax, executable versions, nested
Git root, permissions, and uninitialized pointer guard were checked locally;
the Private initialization and acceptance matrix remain for an environment
that can run them.

The concurrently added [MA evidence](ma-evidence.md) reports an independent
root/read-only/writable comparison and boundary checks. It did not include a
temporary evidence path in the note, so this SA did not independently verify
or reuse those reported outcomes as passes. The note was left untouched.

## Remaining acceptance

- Observe real Codex Hook delivery and the command exit codes, Private probe,
  startup, and exact-session pointer state for root workspace-write,
  subdirectory read-only, and subdirectory workspace-write.
- Verify that real nested Git, an empty read-only `.git`, a copied project,
  and a conflict cannot expose the parent Private identity or records; compare
  business state and pointers before and after.
- Establish reliable evidence of a Codex-created boundary before considering
  any discovery change. File permissions, an empty directory, or a claimed
  process environment alone are insufficient. Until then, retain the existing
  nearest-boundary behavior and mark the original goal unverified.

No root build or full test suite was run, as directed. No behavior change is
claimed, and no regression suite result is inferred from the fixture checks.
