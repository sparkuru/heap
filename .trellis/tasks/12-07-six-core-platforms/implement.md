# Implementation plan

1. Capture previous-release fixtures for a project with the former 22 integrations and one with only a retired integration. Fixtures created under `/tmp/heap-six-platform-before-tx3oJH` and `/tmp/heap-legacy-only-before-Ug7TgH` on 2026-12-07.
2. Preserve the Copilot agent source content under a retained or shared location. Reduce platform types, flags, configurator registration, dedicated templates and other product-facing integration code to the six agreed platforms. Keep shared workflow/runtime logic that those six use.
3. Add a core-only initialization path. Preserve ordinary explicit flags and interactive defaults; user-provided platform configuration remains user-managed.
4. Adapt update and receipt handling to retain and report retired-platform records and files without granting new ownership. Disable migrations that would change those files, and keep existing protections against poisoned receipts.
5. Narrow uninstall to the configured framework directory and the managed `AGENTS.md` block; directory naming remains a separate question. Do not change `ablate` behavior as a side effect.
6. Remove retired-only session readers and other runtime code only after verifying they are not shared by the retained platforms. Preserve stored user conversations.
7. Update current documentation, specs, and meaningful tests. Build the CLI; exercise all six integrations, core-only init, both old-project fixtures, uninstall and regression tests. Record any real-host testing limits.

## Context and validation

Read the PRD, design, inventory and curated `implement.jsonl`/`check.jsonl` contexts. Run the repository's lint, type checking and relevant test suites, plus isolated-project checks with the built CLI. Check the final package template tree for retired integration assets. No current host-specific behavior should be assumed from generated files alone.

## Progress (2026-12-07)

- Registry, bundled assets, shared hooks/scripts, core-only init, retired session-reader removal and current documentation have been updated. Copilot's reused agent sources were moved to its own template directory.
- Update retains retired-platform files and records without using those records to authorize removals. Mixed and retired-only old CLI fixtures passed the checks in `research/platform-cutover-inventory.md`. Independent review corrected ambiguous legacy Codex detection for former shared-skill writers and added iFlow to the protection list after enumerating historical registries and migrations. A genuine iFlow file whose digest appears in a historical safe-delete migration survives update and ablate/restore in regression tests.
- Uninstall now uses `DIR_NAMES.WORKFLOW` and removes only that directory and managed `AGENTS.md` blocks, preserving outside bytes and all platform files. The on-disk constant currently points at `.trellis/`; the user has not yet resolved whether `.heap/` requires a directory rename. Metadata-preserving replacement of a marked `AGENTS.md` currently fails closed outside supported Linux ext-family/tmpfs filesystems; Windows and macOS need a separately verified implementation.
- Final `pnpm build`, `pnpm lint`, `pnpm typecheck`, `git diff --check`, and `LC_ALL=C pnpm test` passed. Full suite: 342 core tests passed, 1 skipped; 1,984 CLI tests passed. A dry-run npm package contained all six retained platform template trees and no retired platform template tree. Real CLI smoke tests under `/tmp/heap-six-smoke-_kdsvdqk` covered six built-ins and core-only init/update/uninstall, without launching native AI hosts.
- Current packaged skill guidance and its tracked repository-local counterpart were synchronized while preserving local differences. Some older, unreferenced project-local skill files remain outside the packaged templates; project-local files are not deleted by this cutover.
