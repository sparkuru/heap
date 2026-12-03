# Execution plan

1. Reproduce the per-package-only receipt gap using the existing registry/marketplace integration fixtures and, where feasible, the real built CLI.
2. Trace per-package destinations, strategy, write outcomes and later update consumers; identify whether current registry metadata can represent the selected sources.
3. Finalize a narrow ownership contract that tracks only actual writes and preserves existing user files.
4. Implement and test the per-package branch without changing project-wide registry behavior unless separately designed.
5. Run monorepo init, update and uninstall ownership regressions in a temporary heap-initialized project.
