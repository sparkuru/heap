Trace receipt generation and validation. Fix producer and consumer as needed, update scoped specs and targeted regression coverage. Build, convert 31, reproduce in temporary Git fixture, check and record. Preserve concurrent agreements work.

## Delivery
Commit 42592172. Catrice Director migrate-private-hosts implemented and reviewed the conversion. migrate-hosts-gate fixed false runtime warnings and the Jan 2 date fixture.
1. pnpm build and verify local CLI 0.6.17 through debug/dist/current.
2. Already migrated 31-mikufans. Relocated supplemental backup outside the migration record and preserved an archived .gradle cache separately. heap convert --to private succeeded with exact receipt checks. Verified 46 tasks, custom suffix, Git HEAD/index, hosts and update backup. Adjusted custom guidance to use heap probe and heap task after checking parity. No business commit.
3. Isolated Trellis 0.6.17 mixed-host fixture in /tmp/heap-release-fixture-uNcDCi. Migration reported unknown Git distribution inside sandbox. Conversion succeeded outside sandbox with isolated HOME. Verified private binding, guidance, PRD, backup and Git state.
4. Focused tests, lint, typechecks, Python checks and pre-commit suite passed. Prior failures from temporary Git ancestry, inode reuse, concurrent builds and timeout resolved by isolated tmpfs, refreshed build and limited concurrency. No hooks skipped.
