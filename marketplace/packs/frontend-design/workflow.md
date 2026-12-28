# Frontend Design Pack

Use this pack when implementing or reviewing frontend UI work that benefits from design references, design-system decisions, critique, or browser QA. Do not invoke it for plain Q&A or unrelated tasks.

## Capability map

- `awesome-design-md`: read one `design-md/<site>/DESIGN.md` reference on demand when the project has no design system.
- `ui-ux-pro-max`: run a non-persistent design-system query to supplement decisions; avoid `--persist` and avoid creating a second design-system source.
- `impeccable`: use for UI critique and polish. Avoid implicit init/document/hook flows that write unexpected files.
- `gstack`: use only for real browser/QA checks when requested or needed; request browser/QA capability only and do not overwrite saved tool choices.

Run global `heap pack status` to confirm installed pack docs and capability readiness before relying on a capability.

## Workflow

1. **Read project rules first.** Check the project's existing design system/specs/components before adding new patterns. If they exist, follow them.
2. **Choose one design basis when missing.** If the project has no design system, pick one relevant `awesome-design-md` reference and record the source/license context. Use `ui-ux-pro-max` non-persistent queries to fill decision gaps (palette, typography, layout, states). Save the resulting decision in normal project rules/specs as the single source of truth.
3. **Implement narrowly.** Reuse existing components/tokens. For small UI changes, make the smallest coherent change and run only relevant verification.
4. **Critique and polish.** Use `impeccable` guidance to review hierarchy, spacing, states, accessibility, and responsiveness. If existing specs conflict, report the conflict and keep the original spec unchanged.
5. **Verify in a real browser when needed.** For browser QA, target a temporary/local project URL. Record action, expected result, actual result, and recheck. If a tool is missing, needs restart, or was not actually run, state the reason explicitly.
6. **Report evidence.** Summarize files changed, commands/checks run, browser actions/results, and any missing capability or unverified step.

## Guardrails

- Do not load tool bodies at startup; read pack docs/capability targets on demand.
- Do not create duplicate design-system files or competing sources of truth.
- Do not run browser automation for ordinary questions.
- Do not claim a check passed unless it actually ran.
