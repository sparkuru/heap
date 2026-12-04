# Portfolio execution plan

1. Preserve historical tasks and record the evidence-backed inheritance decision in `research/task-inheritance.md`; do not infer completion solely from task metadata.
2. Complete the P0 init-baseline task first. Test the add-platform and full-reinitialization paths independently, then run user-data ownership regressions.
3. Fix archive staging before using Trellis archive for historical cleanup. Analyze the hook trust boundary as a separate, conditional security design.
4. Address task switches and tree integrity while preserving existing session isolation; then address platform hook roots and Pi process lifecycle.
5. Implement the smaller template/configuration items and the empty-spec feature after the safety fixes. Treat task-specific workflows as a separate design and compatibility project.
6. For every child, confirm its PRD and technical decisions, curate context manifests, run the repository's required `/tmp` init verification and focused regressions, then record results before moving to the next child.
7. Review the portfolio against the source requirements, including inherited-task references, cross-child interactions, actual test results, and remaining risks. Preserve unrelated work and avoid incidental archival commits.
