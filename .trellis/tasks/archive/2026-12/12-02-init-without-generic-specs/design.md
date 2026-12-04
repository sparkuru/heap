# Empty spec initialization design

Use a single `emptySpec` decision initialized from `--empty-spec` and selectable in the single-repo template picker or a monorepo-wide picker. Keep the current default for plain `--yes`, “from scratch”, and choosing per-package sources. An explicit empty request conflicts with `--template`, `--append`, or `--overwrite`; reject it before project mutation. A supplied registry is ignored in empty mode, including its network lookup and persistence.

In single-repo interactive flows, include empty mode alongside default and remote choices. A custom marketplace, direct registry without an index, or unavailable registry must still offer a way to choose empty mode; preserve existing remote/direct/abort defaults. In monorepo interactive mode, first choose between existing per-package selection and an entirely empty spec tree. When empty is selected, skip per-package and global remote resolution.

Propagate the final decision through full re-init and `createWorkflowStructure` using the existing `skipAllSpecTemplates` option. Do not create a new spec directory or modify an existing one. Bootstrap metadata must not reference invented backend/frontend paths; its PRD should offer project-specific conventions as an optional later step. Startup and before-development entry templates should read spec indexes only when present, without recreating a deliberately empty tree.

No persistent empty-spec setting is added: `update` already excludes generic specs, and explicit later initialization or a separately configured registry can still add them. Existing registry data is not removed by the empty option. Retain the recent remote installation safety and receipt ownership contracts.

## Risks and validation

Exercise `--empty-spec` with force/re-init, monorepo, no registry access, inconsistent flags, and normal defaults. Mock remote index/download only at the network boundary for interactive tests. Run the built CLI and generated context scripts in disposable projects, then run init, update, platform-template and full regressions. Do not claim native Windows/macOS or live-registry verification without running them.
