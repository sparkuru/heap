# Retire docs-site maintenance

## Goal

Keep the imported `docs-site/` files as a repository snapshot without requiring routine maintenance, validation, or release preparation for that site.

## Requirements

- Preserve every tracked file and mode under `docs-site/`.
- Remove dedicated documentation-site CI work and documentation-only triggers, and remove repository tests whose purpose is to require that site and its content to stay current.
- Allow beta, RC, and promotion releases to proceed without creating, updating, or committing documentation-site changelogs or navigation.
- Retain unrelated release safety gates and safeguards that prevent unrelated staged work from entering release commits.
- Remove routine documentation-site maintenance requirements from current project release and contribution instructions; retained site-specific guidance is historical or applies only to an explicit documentation request.
- Preserve unrelated root pre-commit behavior and regression coverage; use a generic nested-package fixture where a test is not inherently site-specific.

## Acceptance Criteria

- CI has no dedicated docs-site job or docs-site-only change trigger.
- The release orchestrator does not require docs-site pages or navigation for any release type; manifest continuity, package tests, version checks, release branch checks, and scoped staging still apply.
- Root test suites do not assert the presence, history, or currency of `docs-site/`.
- The active release and contribution instructions no longer mandate docs-site updates; retained docs-specific instructions identify their limited historical or explicit-request scope.
- Tracked `docs-site/` files remain byte-for-byte and mode-for-mode unchanged, and relevant release, hook, build, lint, type, and test checks pass or their blockers are reported.

## Out of Scope

- Deleting, editing, deploying, or publishing the docs-site snapshot; changing external services.
- Modifying the marketplace source, registry behavior, published package history, or unrelated project checks.
- Removing the docs-site exclusion that protects unrelated staged files from release commits.
