# Execution plan

1. Reproduce nested-directory and dangling-leaf escapes against the current downloader in isolated fixtures; retain the existing real-CLI evidence in the PRD.
2. Add a shared installer for HTTP/giget and Git sources, with source validation, a trusted workflow root, destination checks, exclusive append, and staged overwrite with rollback.
3. Feed exact installed paths into initialization receipts; preserve independent package and registry ownership and existing skip behavior.
4. Add adversarial source and destination tests for both backends, symlinked workflow roots, partial failures, destination replacement, and receipts.
5. Run focused tests, build, lint, typecheck, full regressions, and the built CLI in a temporary initialized project with controlled remote input. Update the filesystem spec, verification, and parent handoff, then commit and archive only after validation.
