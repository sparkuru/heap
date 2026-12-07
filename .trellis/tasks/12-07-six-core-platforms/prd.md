# Six built-in platforms and user-managed integrations

## Goal

Make heap bundle six AI tool integrations while allowing users to add and maintain other platform integrations in their own projects.

## Confirmed scope

- Keep Claude Code (`--claude`), Codex (`--codex`), GitHub Copilot (`--copilot`), OpenCode (`--opencode`), DeepSeek Harness (`--dsh`), and Oh My Pi (`--omp`) as built-in integrations.
- Remove the other 16 platforms' dedicated bundled integrations and platform-specific product content, while preserving shared code required by the six retained platforms. Pi Agent and Oh My Pi are separate integrations; only Oh My Pi is in the retained set.
- Users can add their own platform configuration in a project and connect it to the shared framework without modifying heap source. Prefer the smallest necessary mechanism; a general plugin system is not a prerequisite.
- A project using only a user-added platform must be able to initialize the shared framework without also selecting a built-in platform.
- Treat historical user data and project-local platform files as user-owned. Removing a bundled integration must not delete those files.
- When updating an existing project, preserve retired-platform files and their tracking records, continue updating the six supported platforms, and display a notice explaining that the retired integrations are no longer maintained.
- Preserve user-owned project data. Existing receipt entries must not be promoted into authority to delete unrelated files.
- Uninstall removes only the framework directory and the framework-managed content inside `AGENTS.md`; platform-specific and user-added project files are left alone. The current directory is `.trellis/`; the user referred to `.heap/`, so its intended name remains to be confirmed.

## Background

The current CLI registers 22 platforms. Platform identities, configurators, generated templates and portions of the runtime are connected; removing entries from one list is not sufficient. In particular, Copilot currently reuses Cursor agent templates, and dropping an installed platform from the registry can cause `update` or `uninstall` to prune its template-receipt entries. See [the inventory](research/platform-cutover-inventory.md).

## Requirements

- Make the supported platform list and initialization interface consistently describe the six retained integrations.
- Preserve working retained-platform behavior and shared files when retiring platform-specific code or assets.
- Implement and verify the chosen migration contract for projects that already contain retired-platform Trellis files, including mixed projects, modified files, template receipts and the effects of update and uninstall.
- Allow project-local user integrations without modifying heap source and without implicitly managing or deleting their files.
- Remove retired-platform-specific product implementations, including history-reader code that is not needed by a retained platform; do not remove generic shared infrastructure or any stored conversation data.
- Keep existing historical migration data and unrelated user-owned files safe; do not present untested native hosts as verified.

## Acceptance criteria

- [x] Fresh CLI platform registration and `trellis init` choices expose the six retained integrations, with no retired-platform option advertised as supported.
- [x] Init and update for retained platforms have meaningful regression and isolated-project coverage, including shared assets used by more than one integration.
- [x] A user can initialize the shared framework without choosing a built-in platform and add an independent project-local platform configuration.
- [x] Updating an existing project preserves retired-platform files and their tracking records, warns about retired support, and continues updating any retained platforms; user edits and safe ownership boundaries remain protected.
- [ ] Uninstall removes only the framework directory and the framework-managed `AGENTS.md` block; all platform directories and unrelated `AGENTS.md` content remain untouched.
- [x] Retired platform-specific product code is removed without deleting stored user conversations or breaking retained platforms' shared functionality.
- [x] Architecture/spec references reflect the resulting supported platform set; historical archives and the frozen docs-site snapshot are not silently rewritten.

The uninstall acceptance item remains open: the current metadata-preserving writer fails closed when replacing a marked `AGENTS.md` outside verified Linux ext-family/tmpfs filesystems, and the framework directory name is awaiting the user's clarification.

## Open naming question

The current framework directory is `.trellis/`; the user called it `.heap/`. Confirm whether that is a shorthand or a requested directory rename before designing the uninstall target or any migration.
