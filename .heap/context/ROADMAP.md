# Heap roadmap

These are candidate directions for discussion. Each feature needs a separate scope and approval before implementation.

## P0 — Initialization and parity

- Review Shared and Private together. Share workflow selection, Spec setup and applicable monorepo behavior. Explain differences that protect repository isolation, ownership and host consent.
- Keep first use short for new and existing projects. Allow deferred Context writing, reuse existing documents and support agent-assisted drafting. Evaluate whether selecting empty categories serves any purpose.
- Avoid empty files, repeated reminders and loading unused context.

## P1 — Discoverable project defaults

- Expose task modes, test scope, delegation, journal and archive commit settings through a consistent way to inspect, change and reset defaults.
- Clarify approval boundaries. Preserve native host rules and distinguish preferences from authorization.

## P2 — Engineering practices

- Explore planning depth, development methods, delegation and independent review.
- Cover branches and worktrees, commits and merges, regression scope, quality gates, documentation, environments, builds and release practices.

## P3 — Combining preferences

- Define how project and personal preferences interact with Workflow, Spec, Context and Pack. Explore reusable presets with transparent precedence.
- Keep independent decisions configurable after initialization. Ask up front only when the choice affects setup, needs consent or is expensive to reverse.

## P4 — Declarative extensions

- P4.0 introduces the [personal Pack catalog](../spec/cli/backend/commands-pack.md#8-personal-catalog). Register a local pack once, then select it offline across projects. Applied copies remain independent.
- P4.1 adds [content extensions](../../docs/creating-an-extension.md) for workflows, specs, Channel roles, read-only context rules and Packs. Register a collection once and apply individual entries offline.
- P4.2 explores host integrations, project detection, workspaces and registries.
- P4.3–P4.5 cover capabilities, policy, lifecycle hooks, worker providers, session readers and contributor guidance. Coordinate with P1–P3 on preferences. Preserve native instructions and Private isolation. Require separate authorization for executable adapters, dependency installation and host changes.
