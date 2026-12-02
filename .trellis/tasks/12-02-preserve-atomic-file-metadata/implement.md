# Execution plan

1. Inventory atomic write call sites and reproduce the existing default-ACL/ownership effects in disposable projects.
2. Compare metadata-preservation strategies across supported platforms and specify fail-safe behavior for symlinks, hard links, access denial and unsupported ACLs.
3. Agree on the contract and add regression tests that fail against the current helper, including partial failures and exposure during temporary-file creation.
4. Implement the narrowest safe approach and only then migrate compatible config writers.
5. Verify with a locally built heap CLI and task PRD in `/tmp`, then run focused and full regressions; record unsupported platform cases.
