# Fix Trellis migration to External Private

## Goal

Validate mixed Codex/OpenCode and custom AGENTS migrations, verify on 31-mikufans and a temporary project.

## Requirements

Support heap migrate followed by heap convert --to private on mixed Codex/OpenCode Trellis 0.6.17 with custom AGENTS. Preserve project guidance, knowledge and unrelated files. Reject unknown or modified integrations.
## Acceptance
- [x] Build and verify 31-mikufans first, then independently reproduce in /tmp.
- [x] Check regressions and document command outcomes. Commit only Heap changes and archive.
