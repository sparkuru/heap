# Rust Review Workflow

Use this workflow for small, reviewable Rust changes. Ask for explicit approval when a phase calls for it.

## Phase Index

| Step | Purpose | Approval |
| --- | --- | --- |
| 1.1 Plan | Inspect the crate and agree on the change | Approve before editing |
| 2.1 Implement | Make the smallest coherent change and add tests | Ask again if scope changes |
| 3.1 Verify | Run formatting, checks, tests, and review the diff | None |
| 4.1 Finish | Summarize evidence and commit only when asked | Approve before commit |

## Phase 1: Plan

#### 1.1 Inspect and agree

1. Read `Cargo.toml`, the affected modules, and nearby tests.
2. State the goal, files to touch, and verification commands.
3. Ask for approval before editing when the scope is not already approved.

## Phase 2: Implement

#### 2.1 Make the smallest coherent change

1. Keep the change small and idiomatic. Avoid unrelated refactors.
2. Handle errors explicitly and add or update focused tests.
3. Stop and ask if the change needs a new dependency, public API, or data migration.

## Phase 3: Verify

#### 3.1 Verify and review the diff

1. Run `cargo fmt --check`, `cargo check`, and the relevant tests (or `cargo test` when practical).
2. Review the diff for panics, blocking calls in async code, and untested branches.
3. Report the exact commands and results. Mark anything not run as unverified.

## Phase 4: Finish

#### 4.1 Summarize and request approval

1. Summarize files changed, behavior, verification, and remaining risks.
2. Ask for approval before committing, pushing, or changing unrelated files.
