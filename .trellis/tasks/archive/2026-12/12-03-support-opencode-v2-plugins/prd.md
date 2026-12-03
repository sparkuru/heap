# Support OpenCode v2 generated plugins

## Goal

Restore the generated Trellis OpenCode plugins' session context, workflow breadcrumb, shell identity propagation and subagent context on OpenCode v2, while preserving the supported OpenCode v1 behavior and avoiding user configuration loss.

## Evidence and boundaries

- The built CLI generated three v1 function-export plugins in `/tmp/heap-research-final-4zP7mh`; the locally installed OpenCode reports v2.2.6. [OpenCode's migration guide](https://opencode.ai/docs/build/plugins/migrate-v1/) says V1 plugin implementations do not run in V2.
- This repository's live `.opencode/plugins/` files have separate v1/v2 adapters and related local library changes. They are evidence to evaluate, not proof that generated templates are compatible.
- Historical [#212 regression](../archive/2026-05/05-01-regression-test-for-opencode-plugin-export-shape/prd.md) records that OpenCode 1.2.x calls every module export as a function. Replacing a callable default with an object without a compatibility plan would regress that supported path.
- A v2 standalone server could not listen in the default sandbox. A later bubblewrap test restricted by Landlock to two loopback fixture ports did run the installed v2.2.6 server and simulated model; see [verification](verification.md).

## Acceptance criteria

- [x] Inventory each generated plugin and its v1/v2 event contracts, including session identity, persisted context, tool dispatch and disabled hooks.
- [x] Design and implement a compatibility path for both currently supported older v1 function loaders and v2 object loaders; never silently downgrade or overwrite user-customized plugin/config files.
- [x] Test the actual generated files against representative v1 and v2 loader/event behavior, including the 1.2.x callable-export regression and all existing OpenCode tests.
- [x] Initialize and update temporary projects with the built CLI; exercise the applicable generated plugins without external model/network access. Verify real local OpenCode v2 with a simulated provider and report sandbox/version limits.
- [x] Update platform contracts, decision records and task handoff; synchronize runtime and templates only where their intentional differences permit.
