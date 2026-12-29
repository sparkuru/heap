# Execution
Catrice integration-paths-runtime and integration-paths-installer in parallel. Master reviews, updates documentation and checks actual package and regressions.

# Acceptance
6c2b2167. Runtime round 2 addressed group-writable HOME. Installer round 1 passed. Lint, typecheck, build, 2926 tests passed and 1 skipped. Temporary HOME with 0775 directories, 0664 files, linked Bash/Zsh and Claude settings in Git. Both development setup and managed install, shell switch and uninstall preserved all four hashes, modes and three links. Real doctor passed read-only, integrations absent. No real hook delivery tested. Metadata preservation still requires filesystem support. Private uninstall UX tracked separately from this scope.
