# Implementation

1. Capture the baseline and private backup. Exercise migrate, rollback and migrate again before editing.
2. Audit host integrations and current references. Adapt repository guidance and record the roadmap.
3. Check task continuity, archive coverage, ignored state and runtime permissions. Verify agents and a fresh local clone.
4. Commit locally, archive and record a journal, merge to main and verify the root build and launcher.

## Execution record

- Catrice jobs under 12-29-self-migrate covered audit (runtime parity), receipt (missing historical Linear entry), host (Codex, shared skills and OMP), custom (local commands), docs (live references) and opencode (fresh-session check).
- Migration correctly stopped on customized runtime files. Verified current templates include the later task, session and archive behavior. Used historical managed versions from 857a4dfa and 6d2008d4 for matching receipt entries. Verified the Linear hook against its original template before restoring its missing receipt entry. Kept the original checkout snapshot separate from the normalized migration input.
- Rollback restored the normalized tree content, permissions and Git index. Modification times changed. Reapplied migration and matched all 1,987 archived files and 23 workspace files to their previous Git blobs and modes. The 280 unresolved historical references were preserved. Three globally ignored archived skills were restored to the index by exact path. Verified the POSIX launcher mode and a successful migration recheck.
- Compared the runtime and supported hosts against fresh Shared initialization. Preserved retired platform trees, the existing absence of the optional OpenCode package manifest, local custom skills and all five plans. Private initialization with an isolated home left the fixture clean.
- OpenCode received session context. Fresh Codex sessions found the launcher and skill without taking the active binding. The prompt handler returned valid output when invoked directly. Native hook delivery depends on host trust after command changes.
- The first commit check exposed two stale live OpenCode fixture assumptions. The tests job covers the live adapter and permission checks while preserving legacy template coverage.
