# Rust Guide Pack

Use this pack for on-demand Rust project conventions. It declares no capabilities and installs no dependencies.

## Workflow

1. Read the project's `Cargo.toml`, existing module conventions, and nearby tests before proposing changes.
2. Prefer small, explicit error types and keep public APIs documented.
3. Run `cargo fmt --check`, `cargo check`, and focused tests. Report commands and unverified steps.
4. Review the diff for panics, unnecessary dependencies, and missing regression tests.

## Guardrails

- This pack needs no capability installation.
- Do not change host configuration or start agents while applying the pack.
- Treat this pack as project guidance. The project workflow and roles stay independent.
