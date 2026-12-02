# Preserve filesystem metadata during atomic replacement

## Goal and priority

P1: prevent atomic replacement of existing state files from unintentionally changing who can read or write them, while preserving crash safety and the intended behavior of links and access controls.

## Evidence

The current `packages/cli/src/utils/atomic-write.ts` creates a new same-directory file using default creation permissions and renames it over the target. In `/tmp/heap-atomic-acl-before-en6wsddq`, the unchanged HEAD algorithm replaced a `0640` file with no named ACL entries by a `0640` file inheriting an effective named-user ACL from its parent. The sandbox mapped only the current user, so this demonstrates ACL mutation; with a different named user in a real parent default ACL, that entry can grant additional access. New inode creation also changes link identity and may change ownership/group. Review the actual affected call sites rather than assuming every file contains secrets or requires identical semantics.

During #620, changing monorepo config writing to this helper introduced these metadata and link regressions, so that call was restored to its original in-place behavior. That choice retains its existing interruption/truncation risk until this task provides a safe cross-platform replacement.

## Acceptance criteria

- [x] Reproduce and enumerate affected existing callers, including their behavior with mode, named/default ACLs, owner/group, symlinks, read-only targets and hard links where the platform supports them. See `research/caller-inventory.md` and `verification.md`; cross-user/group ownership was not exercised.
- [x] Specify a feasible, fail-safe contract for metadata and crash safety on supported platforms; do not claim that rename can preserve hard-link identity. If full compatibility is unavailable, define an explicit conservative behavior and its impact before implementing it. See `design.md`; replacement remains fail-closed on unverified platforms, while new-file creation and fresh init remain available.
- [x] Verify that temporary files cannot expose contents through inherited ACLs or permissive modes before or after replacement, and that failures preserve the original contents and metadata. The private-directory replacement race is covered by regression tests; `/proc/self/fd` binding is used on Linux.
- [x] Cover portable supported behavior in automated tests; use real ACL/owner tests where the system supports them, and document unavailable Windows/platform coverage rather than assuming it passed. See `verification.md` limits.
- [x] Once the contract is implemented, migrate monorepo config writing only when its existing link, access and metadata behavior is accounted for; exercise real `trellis init` in a `/tmp` project with its own PRD, then run filesystem, init and update regressions. See the real CLI results in `verification.md`.

## Out of scope

Do not silently change file ownership, ACL grants or hard-link relationships; do not assume optional `getfacl`, `setfacl` or a particular shell is present on user systems. Do not remove atomic-write safeguards for existing call sites as a substitute for designing a safe contract.
