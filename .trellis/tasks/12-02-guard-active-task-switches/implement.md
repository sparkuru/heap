# Execution plan

1. Inspect create/start, argument parsing, callers and session resolution.
2. Reproduce #511 with actual task commands, retaining the reported flags.
3. Finalize status and switch semantics; implement the smallest guard in the live and generated scripts.
4. Add real-command tests for switches, stale/no identity and session isolation.
5. Run task/session regressions and update the workflow-state contract.
