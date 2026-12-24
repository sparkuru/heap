# Heap identity and CLI upgrade policy

## Scope
Applies to CLI startup, session notices and project maintenance. Distribution is paused until a trusted Heap release channel exists.

## Signatures
The only binary is `heap` from `@sparkuru/heap`. Its version-locked SDK is `@sparkuru/heap-core`. Keep `heap upgrade [--tag <tag>] [--dry-run]` recognizable while unavailable.

## Contracts
Use `.heap/` for new projects. Retain configuration keys and TRELLIS_* variables, including TRELLIS_CONTEXT_ID and TRELLIS_OPENCODE_MAJOR. Keep the defaults `~/.trellis/channels/` and `~/.trellis/ablations/v1/` so existing state stays discoverable. The repository itself still uses `.trellis/scripts/`. Its Python mirror chooses the root from the installed script location. Retain agent IDs, skill names and managed block markers.

## Validation and errors
| Input | Expected result |
| --- | --- |
| upgrade with or without a tag | Exit 1 with an unavailable message, no install or network request |
| local version newer than project | Recommend heap update |
| project newer than CLI | Recommend manual CLI update |
| legacy project path, including a dangling link, alone or with .heap | Refuse init, update and uninstall before writes, require explicit migration |

## Cases
Fresh init creates .heap. A local update uses the installed CLI even offline. Explicitly configured spec registries may still need network access. A forced init cannot convert an old project.

## Required tests
Verify the bin map, local SDK resolution, no spawn or fetch on upgrade, no npm probe on update, isolated sessions, template parity and unchanged legacy and mixed trees.

## Wrong and correct
Wrong — derive the npm install target from the package name and run a global install.
Correct — fail before spawning npm. Preserve release preflight safeguards separately.
