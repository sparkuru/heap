# Upstream work portfolio

## Scope and historical ownership

Keep inherited tasks in their original locations and statuses, and reuse their evidence and completed commits rather than assuming every historical `in_progress` entry needs new implementation. The per-task dispositions and commit evidence are in `research/task-inheritance.md`. Do not archive or reparent an inherited task solely to make the tree appear tidy; the current archive auto-commit behavior itself is a selected bug.

The original 11 children and the later per-package spec and filesystem metadata follow-ups cover independent outcomes. Parent/child membership is an inventory and review relationship, not a dependency scheduler. The ordering below expresses risk and operational sequencing; each child keeps its own requirements and must be checked against current code before implementation.

## Work item designs

| Order | Work item | Design boundary and observable result |
| --- | --- | --- |
| 1 | Init hash baselines (#620/#653) | Retain existing receipts on existing-project init paths; only actual non-excluded writes update baselines. Preserve fresh-init coverage without blessing generated monorepo metadata. Include the full-init paths omitted by the upstream PR. See the child's `design.md`. |
| 2 | Atomic-file metadata | Inventory affected callers and design a cross-platform contract for mode, ACL, ownership and links without silently expanding access. Do not assume atomic rename preserves inode identity. |
| 3 | Archive commit scope (#630/#649) | Pass the concrete archive destination through the staging and commit path; include only the source deletion and legitimately modified child metadata. Preserve other staged/unstaged changes, ignored files and archival failures. Finish this before using archive as a backlog-management tool. |
| 4 | Hook trust analysis (#525) | Model the existing repository-config-to-shell boundary and inherited environment, distinguish deliberate executable config from untrusted changes, and compare compatible protections. This is an evidence and design task, not authorization for an assumed new approval mechanism. |
| 5 | Active task switch (#511/#654) | Keep a nonterminal session task stable when a different task is created or started, and make a requested switch explicit. Preserve strict cross-session resolution, status atomicity and existing no-identity behavior; interface details belong in the child design. |
| 6 | Task tree integrity (#631/#632) | Validate the actual bidirectional parent relationship before unlinking, then recursively visit descendants even when an ancestor fails a list filter. Text and JSON filtering must agree without changing unfiltered tree presentation. |
| 7 | Hook root resolution (#635/#667) | Locate the actual Trellis installation from hook context rather than blindly assuming the nearest Git root. Cover nested installations, polyrepos, worktrees, Windows, shell quoting, stdin and hook trust hashes; align generated and dogfood hook behavior. |
| 8 | Pi child lifecycle (#625/#626/#636/#662) | Separate final agent outcome, process termination and cancellation. Bound diagnostic output and cleanup, preserve retry/continuation semantics, and define supported Pi versions before choosing terminal events. Test with local subprocess fixtures. |
| 9 | Local hook configuration ignore (#633/#648) | Add the documented ignore rule to fresh installs and safely update existing installs while retaining their custom ignore content. This must not create a new source of executable hooks. |
| 10 | Research agent consistency (#634/#672) | Allow task-local research output while preserving read-only boundaries elsewhere; replace hard-coded tool assumptions with actually available platform capabilities. Keep shared and OpenCode generation/runtime paths aligned. |
| 11 | Per-package remote spec baselines | Investigate the existing per-package-only download path, track actual writes without adopting user files, and determine whether update has enough source information. This is separate from the top-level registry append fix. |
| 12 | Empty spec initialization (#658/#659) | Offer an explicit empty-spec choice in interactive and noninteractive flows while preserving defaults, registries, monorepos and existing user files. Check bootstrap and later update behavior before adopting the upstream interface. |
| 13 | Task-specific workflows (#666) | Design per-task selection, persistence, phase resolution, resumption and migration without changing the project workflow for other tasks. Reuse the archived workflow-marketplace research and keep legacy tasks on the existing project workflow. |

## Integration and compatibility rules

- The task-archive fix precedes any optional archival of old work. The task-tree fix precedes any reparenting that would rely on the currently unsafe unlink command.
- Session-related work inherits `992b2ee4` strict fallback, the verified environment names, and the shell-ticket bridge. The abandoned OpenCode shell.env experiment is not reintroduced.
- Generated templates and this repository's runtime twins must be kept in sync where the relevant feature has both. Reuse the existing configurator collect/write registry.
- The init hash fix precedes relying on update during later generated-template changes. No automatic repair of already-poisoned receipts is assumed.
- Feature items and the hook trust study may require follow-up interface or compatibility decisions; their current descriptions are planning directions, not claims that all design choices have been settled.

## Verification and operational limits

For each behavioral change, create a temporary project with a task-specific PRD, run the locally built heap CLI's `trellis init`, reproduce the actual trigger, verify the fix, and run the relevant regressions. Use Codex, OpenCode, Claude Code or Pi when that platform is essential to the behavior. Never use the globally installed upstream `trellis` binary as proof for this checkout.

The checkout currently has no installed dependencies or built CLI. The root package pins pnpm 10.32.1 while the available pnpm reports 9.15.0; validation must establish a suitable local toolchain or explicitly report the limitation. The individual tasks include more detailed acceptance cases and inherited constraints.
