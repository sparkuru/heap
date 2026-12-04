# Task workflow runtime inventory

On 2026-12-04, upstream [issue #666](https://github.com/mindfold-ai/Trellis/issues/666) remained open without a linked PR. It requests reusable definitions selected when creating a task, preserved on continuation, with different tasks coexisting without replacing the project workflow. Heap's archived `05-15-workflow-marketplace-feature-flag` task implemented a project-wide marketplace resolver and switcher, not per-task bindings; current source confirms those boundaries.

Generated runtime consumers that currently read the project workflow directly:

| Consumer | Identity and lookup |
| --- | --- |
| `trellis/scripts/common/workflow_phase.py` via `get_context.py --mode phase` | No task argument today; public `active_task.resolve_active_task` uses exact session identity by default. |
| `shared-hooks/session-start.py`, `shared-hooks/inject-workflow-state.py` | Resolve the current task with hook input, platform and common Python resolver. Shared across many hook-based platforms. |
| `codex/hooks/session-start.py`, `copilot/hooks/session-start.py` | Dedicated SessionStart scripts use platform-specific identity and the common resolver. |
| `opencode/lib/session-utils.js`, `opencode/plugins/inject-workflow-state.js` | Plugin event identity feeds `TrellisContext`; its existing general-purpose task lookup can borrow the sole session record even after an identity miss. |
| `pi/extensions/trellis/index.ts.txt` | Breadcrumb reads project file; task is resolved from the session key. Overview already runs phase extraction. |
| `omp/extensions/trellis/index.ts.txt` | Breadcrumb reads project file; exact key is used when present, with a single-session fallback when identity is absent. |
| `snow/hooks/write-trellis-context.py` | Noncompact overview reads project file; task shell lookup and hook-input identity have distinct paths. |
| `kiro/agents/trellis.json` | Static agent resource attaches the project workflow independently of the active task. |

Static instructions in shared and platform agent templates also reference `.trellis/workflow.md` directly and must not contradict a selected task workflow. The inventory is source-based; it does not establish behavior in live platform hosts. Python scripts in `.trellis/scripts/` and the CLI template tree are required byte-identical by repository regression tests.
