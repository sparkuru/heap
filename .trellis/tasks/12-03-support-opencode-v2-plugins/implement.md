# Execution plan

1. Reproduce v2 incompatibility and inventory all shipped/local plugin and library differences.
2. Inspect authoritative v1/v2 plugin discovery and loading contracts, including OpenCode 1.2.x.
3. Choose a compatibility mechanism with safe init/update and no reliance on untrusted version output; document any remaining user decision.
4. Implement and test actual generated artifacts with representative loader and event contracts; preserve intentional local changes.
5. Run relevant regressions, full checks and initialized-project smoke tests; record real-runtime limitations and handoff.
