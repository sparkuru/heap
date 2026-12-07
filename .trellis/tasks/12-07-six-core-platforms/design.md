# Design: six bundled integrations

## Boundaries

The built-in registry and shipped templates contain Claude Code, Codex, GitHub Copilot, OpenCode, DeepSeek Harness and Oh My Pi. The corresponding flags, configuration routines, generated platform assets and platform-specific runtime branches remain. Remove the other integrations' dedicated implementation and bundled assets; retain genuinely shared infrastructure, including assets currently stored under a retired platform's directory but consumed by a retained platform. Relocate Copilot's reused Cursor agent sources without changing their generated content.

The framework's `AGENTS.md` instructions and scripts remain independent of built-in choices. A core-only init can create those shared files without generating a built-in platform's files. Users maintain additional platform-specific configuration themselves; heap does not need an adapter registry or plugin system to manage it. The scripts' existing explicit context mechanism may be used where needed; do not promise automatic hooks or subagent integration for an unknown tool.

## Existing projects

An update recognizes retained integrations as before. A small compatibility list identifies paths associated with retired integrations solely to preserve existing receipt entries and report that those integrations are no longer maintained. Such entries must not authorize removal or modification of those files. Shared entries are handled by their actual retained owner. Avoid applying retired-platform migrations that would change preserved files; keep necessary historical migration data without advertising retired platforms as supported.

Test both a mixed old project and a project initialized only with a retired integration, using artifacts produced by the previous CLI rather than newly fabricated platform files. Continue to prevent poisoned receipt entries from deleting or taking ownership of arbitrary project or session data.

The revised uninstall removes the framework directory and the managed block in root `AGENTS.md`, leaving all platform files and unrelated `AGENTS.md` content untouched. Keep unrelated uses of the shared managed-removal machinery, especially `ablate`, unchanged. The existing on-disk framework directory is `.trellis/`; its intended name is awaiting the user's answer, so any directory rename or migration is outside the current plan unless explicitly requested.

## Tests and documentation

Verify generated output for all six integrations, their shared paths, removal of retired assets from the built package, a core-only project with a hand-written integration, existing-project upgrades, and the narrow uninstall contract. Update current CLI and project guidance; retain historical task records, stored conversations and the frozen documentation snapshot. Do not claim host-specific behavior without running that host.
