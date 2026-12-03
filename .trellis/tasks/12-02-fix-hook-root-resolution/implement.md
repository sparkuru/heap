# Execution plan

1. Reproduce #667 and #635 in initialized temporary layouts and compare the upstream proposals with the Codex hook contract.
2. Implement a portable nearest-installation launcher and shared `.trellis` root resolver with generated/dogfood parity and existing session isolation.
3. Test both hook events across nested paths, spaces, polyrepos, worktrees, absent installations and stdin/output/error behavior; verify uninstall and update compatibility.
4. Run hook/configurator/uninstall regressions, full checks and a built-CLI initialized-project smoke test; report Windows and trust-review limits.
