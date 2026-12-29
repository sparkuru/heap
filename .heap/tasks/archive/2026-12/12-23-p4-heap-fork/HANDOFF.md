# Fork review checkpoint

2026-12-24 · P4 · p4-heap-fork. Deliver the local CLI, preserve user decisions across review cycles and keep the native workflow mirror aligned. Continue in roadmap order without switching this repository away from its Trellis framework. See the parent PRD and decisions for the full history. No open product decisions.

## Earlier work

P0 platforms and sessions archived. URL pending reproduction remains under 01. P1 and P2 archived. P3 inbox, handoff and testing archived. Most recent management commit at this checkpoint is 25c2dc55 on heap/roadmap-p0. User README modifications, test/commands/init-project-stages.integration.test.ts and test/fixtures/project.ts remain outside commits. Stage only our README sections via HEAD-based patches.

## Current work

catrice p4-fork-workflow (two rounds) and p4-fork-preserve (one round) reviewed. p4-fork-ledger implements commands/fork.ts, utils/fork-git.ts, utils/fork-store.ts and integration tests. Preserve notes separately from append-only records. CLI must never fetch, merge or infer authority. Compare local changes and the upstream ref from the last confirmed pair. Keep unresolved IDs pending.

MA verification in /tmp/heap-p2-ma.pvIw4a uses fork for dirty worktree and partial approval, fork-extra for equivalent functions, interface conflict and PNG, cycles for second review after confirmed removal. First two cases passed after in-flight fixes for duplicate records and binary handling. Second-cycle deletion incorrectly appeared as upstream-only. Round two requested original-session repair and linkage to historical decisions.

## Recovery

Check actual catrice status and Git diff before resuming. Verify second-cycle classification and previous IDs, then complete checks, stage reviewed files, commit and archive only after independent acceptance. Next tasks are modes, unattended and blueprint. The latest verification record supersedes this checkpoint. Keep user-provided environment and config keys, local-only decisions and no external writes.

## Checkpoint resolved

The original session repaired historical deletion detection. The second report now carries prior decisions and a new pending ID. Restoring the local feature removed the deletion classification. See verification.md for final status and remaining limitations.
