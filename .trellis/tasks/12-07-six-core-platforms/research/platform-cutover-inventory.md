# Platform cutover inventory

Investigated 2026-12-07 against heap `a1c3d3b5`. The user clarified that heap should bundle six integrations, remove the other platform-specific product content, and let people add their own platforms in their projects. Existing retired-platform files and tracking records should be preserved during updates while retained platforms continue to update with a notice.

## Existing registration and ownership

- `packages/cli/src/types/ai-tools.ts` defines the 22 platform identities, CLI flags, config directories and template context. `packages/cli/src/configurators/index.ts` statically imports and registers their configure/collect functions.
- `packages/cli/src/cli/index.ts` declares the init flags. `--template` is a spec-template selector and `--workflow-source` selects workflow templates; neither is a third-party platform adapter API.
- `packages/cli/scripts/copy-templates.js` copies the template tree into the shipped `dist/` directory. Removing a platform from the selection UI alone would therefore leave its implementation and assets bundled.
- Generated runtime and workflow files also contain platform-specific routing and identity handling. These must be traced separately from the TypeScript registry; the current code is not governed solely by `AI_TOOLS`.
- `packages/cli/src/commands/init.ts` currently stops when no built-in platform is selected; noninteractive `--yes` chooses defaults. A project using only its own platform integration therefore needs a core-only initialization path.

## Retained-platform dependencies

- `packages/cli/src/configurators/copilot.ts` imports agent templates from `templates/cursor/index.ts`; removing the Cursor integration and its assets without relocating or preserving the shared content would break the retained Copilot integration. Any relocation must preserve init/update output and existing user modifications.
- Codex and DeepSeek Harness both write shared `.agents/skills/` content. Shared paths can also appear in projects initialized with a retired platform, so ownership and migration need mixed-platform tests.
- Oh My Pi uses its own `.omp/` configurator and extension; Pi Agent is a separate `.pi/` integration. Removal of Pi Agent must not be inferred to remove Oh My Pi.

## Existing-project risk

`getConfiguredPlatforms()` detects platforms using currently registered template maps and stored hashes. `pruneOrphanManifestKeys()` then keeps keys belonging to the detected platform maps and known migrations. A read-only simulation using `persist: false` retained a synthetic `.codebuddy/settings.json` receipt when CodeBuddy was configured but pruned it when only Codex was configured. This demonstrates loss of receipt ownership if a platform is simply removed; it does not itself show file deletion.

Both `update` and `uninstall` consume this detection/pruning flow. Existing safe-file-delete and other migrations also need review: removing a platform from the current template set can affect which historic migration entries are considered obsolete. Validate behavior with old CLI-generated projects, not only mock receipts.

Uninstall currently prunes unrecognized receipt entries before using the remaining entries to plan removals, specifically to avoid treating previously over-hashed user files as Trellis-owned. The user has changed the desired uninstall contract: remove only the framework directory and its managed `AGENTS.md` content, leaving platform files alone. The current directory is `.trellis/`; whether `.heap/` is an intended rename is still pending.

## Separate capability lists

`packages/core/src/mem/types.ts` defines session-reader sources independently from `trellis init` platforms; Channel worker providers are independently registered and currently include Claude and Codex. Identify which reader code is specific to removed platforms and whether any shared reader is needed by Oh My Pi before removing it. Removing reader code must not delete users' stored sessions.

## Previous-CLI fixtures

Before any platform removal, built CLI `trellis init` successfully generated a 22-platform mixed project at `/tmp/heap-six-platform-before-tx3oJH` and a Kiro-only project at `/tmp/heap-legacy-only-before-Ug7TgH`. A SHA-256 snapshot of the mixed project's 1,003 non-Git files is stored at `/tmp/heap-six-platform-before-baseline.json`. Both include fixture PRDs. Use these temporary fixtures for upgrade checks; they are local test artifacts, not committed source. The sandbox blocked the CLI's Python subprocess version check, which init reported as skipped; initialization otherwise completed.

The generic `AGENTS.md` points at shared `.trellis` instructions, and `active_task.py` accepts an explicit context key (`TRELLIS_CONTEXT_ID`) without a built-in platform name. Some generated helpers still auto-detect a finite list and default to Claude, so a core-only project must be tested as a shared-framework setup rather than advertised as automatic native integration for an arbitrary tool.

### Update versus ablation safety

`ablate` calls `pruneOrphanManifestKeys` before passing its output to `buildManagedRemovalPlan`; changing that helper globally to retain all retired-platform paths could make poisoned historical entries actionable deletion targets. If retaining records for update, separate inert receipt preservation from the trusted manifest used by destructive planners. Historical safe-file-delete and rename migrations must also be prevented from operating on retired files. The `needsCodexUpgrade()` heuristic reads shared `.agents/skills/` entries and may otherwise misidentify a retired-platform-only project as legacy Codex; verify against old fixtures before changing it.

Additional previous-CLI projects were initialized for Pi alone (`/tmp/heap-pi-only-before-IGfeLk`) and Gemini alone (`/tmp/heap-gemini-only-before-LMVEX6`) to exercise the shared-skills ambiguity. The old CLI's same-version `update --dry-run` reported both projects up to date without creating Codex files. Repeat the check after the cutover.

The repository's `readme.md` marks `.trellis/` → `.heap/` as a completed design item and separately lists migration as unfinished, while the CLI and generated runtime still use `.trellis/` and the workspace itself has no `.heap/`. This discrepancy reinforces that the uninstall target must follow the user's pending naming decision, rather than a guessed rename.

## Pi session reader versus Oh My Pi

Oh My Pi's [session documentation](https://github.com/can1357/oh-my-pi/blob/main/docs/session.md) describes its current JSONL layout, including a title record before the session header, and its [session discovery documentation](https://github.com/can1357/oh-my-pi/blob/main/docs/session-switching-and-recent-listing.md) places files under `~/.omp/agent/sessions/` by default. The existing Pi reader defaults to `~/.pi/agent/sessions/` and rejects a file whose first record is not `type: session`. It therefore is not a verified implementation of OMP's normal session reader; do not keep Pi Agent as a seventh built-in memory source on the assumption that it provides OMP support. Removing the reader does not delete any stored sessions. Supporting OMP's distinct memory format would be a separate feature, not a prerequisite for its existing built-in integration.

## Post-cutover upgrade verification

On 2026-12-07, rebuilt the CLI and ran `trellis update --skip-all` in the four previous-CLI fixtures. The mixed 22-platform project printed a retired-integration notice and auto-updated 87 retained/shared files; all 683 files under retired platform roots remained byte-identical and every retired-root receipt entry was unchanged. Kiro-only, Pi-only, and Gemini-only projects each updated their shared framework while preserving respectively 53, 51, and 52 retired/shared files and receipt entries; none gained a `.codex/` directory. These checks used generated filesystem fixtures, not live native AI hosts.

## Built-CLI platform and uninstall smoke test

Using the rebuilt CLI in `/tmp/heap-six-smoke-v7qlodvr`, initialized separate projects for Claude Code, Codex, GitHub Copilot, OpenCode, DeepSeek Harness, Oh My Pi, and `--core-only`. Each project contained a fixture PRD and a user-created `.my-agent/instructions.md`. For every case, the expected integration marker and `trellis platforms --json` result matched, `trellis update --dry-run` reported up to date, and `trellis uninstall --yes` removed the configured framework directory and managed `AGENTS.md` block while all platform and user-owned file hashes stayed unchanged. The uninstall tests used the explicit dirty-uninstall override in disposable projects. These checks do not establish behavior inside live AI hosts.
