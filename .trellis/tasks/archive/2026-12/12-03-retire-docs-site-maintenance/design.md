# Design

Treat `docs-site/` as an unchanged, potentially stale snapshot. Remove active automation that treats it as a release deliverable while retaining the root release commit exclusion as a safety boundary. The npm migration manifest and all package-level release checks remain authoritative.

The CI workflow drops its docs-only job and explicit path trigger. The root registry and context checks must not require the snapshot, while the pre-commit isolation test should still exercise a generic nested package. Release orchestration removes the docs changelog guard and its now-unused script and dedicated tests; a behavior-level test must exercise release orchestration without a documentation directory and without real publishing.

Project release and contribution instructions must stop mandating synchronization with the snapshot. Retain site-specific source, historical task records, and site-specific guidance as reference for an explicitly requested future edit. Do not change the actual `docs-site/` tree or the root release exclusion for that tree.

The separate `docs-site/` package's own historical scripts and configuration remain in the preserved snapshot and are not called by root CI or release operations. No external Mintlify settings are queried or changed.

Rollback is a scoped Git revert of this task's changes; no site data or external deployment is removed.
