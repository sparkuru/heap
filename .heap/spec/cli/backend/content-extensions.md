# Local content extensions

## Scope and ownership

Use the installed CLI for catalog operations. A bundle is a versioned collection
of content. Registration reads an explicit local directory and publishes a
personal snapshot under `~/.heap/extensions/bundles`. Keep the existing
[personal Pack catalog](commands-pack.md) and its `user:` namespace independent.
Never write project files, install tools, run a worker or edit host settings
as part of registration or discovery.

## Commands

- `heap extension register ./heap-rust` validates the entire bundle before publication.
- `heap extension list` lists available entries outside or inside a project.
- `heap extension register ./heap-rust --replace` explicitly changes the registered version.
- `heap extension unregister heap-rust` removes only the owned personal registration.

## Format and lookup

The root manifest.yaml declares schema 1, id, version, description and entries.
An entry declares kind, id and a contained relative path. Resolve a typed
reference such as `ext:heap-rust/review` within the requested kind. Reject
ambiguous identities, unsupported kinds and invalid paths. Qualified references
must never silently fall back to bundled, remote, project or personal Pack data.

Read metadata for discovery and verify selected material before use. Keep
catalog enumeration out of ordinary startup. Do not copy unrelated files,
follow links or store personal absolute paths in applied content. Store project
copies in the selected knowledge root. Preserve native project rules, existing
edits and the Private business checkout.

## Errors and regression checks

| Scenario | Required behavior |
| --- | --- |
| Source removed after registration | Registered entries remain usable offline |
| Same version, different content | Refuse replacement even with explicit replacement consent |
| New version, broken input or interrupted publication | Preserve the last complete registration |
| Unknown or edited managed files | Protect them from removal or replacement |
| Selection changes during preview | Stop before publishing changed content |
| Personal registration replaced or removed | Applied project copies and existing task snapshots remain unchanged |

Use isolated homes, temporary Git projects and the installed distribution.
Check no-registration defaults, id collisions, stale sources, re-entry,
team clones and Private file and index isolation.
