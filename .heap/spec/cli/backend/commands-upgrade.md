# Heap identity and CLI upgrade policy

## Scope
Applies to CLI startup, session notices and project maintenance. Distribution is paused until a trusted Heap release channel exists.

## Signatures
The only binary is `heap` from `@sparkuru/heap`. Its version-locked SDK is `@sparkuru/heap-core`. Keep `heap upgrade [--tag <tag>]` recognizable while unavailable.

## Contracts
Use `.heap/` for new projects. Retain configuration keys and legacy `TRELLIS_*` fallbacks (`HEAP_*` is primary), including `HEAP_CONTEXT_ID`/`TRELLIS_CONTEXT_ID` and `HEAP_OPENCODE_MAJOR`/`TRELLIS_OPENCODE_MAJOR`. Keep `~/.heap/channels` (falling back to an existing `~/.trellis/channels`) and the ablation default `~/.trellis/ablations/v1/` so existing state stays discoverable. The repository itself uses `.heap/scripts/`. Its Python mirror chooses the root from the installed script location. Retain agent IDs, skill names and managed block markers.

## Validation and errors
| Input | Expected result |
| --- | --- |
| upgrade with or without a tag | Exit 1 with an unavailable message, no install or network request |
| local version newer than project | Recommend heap update |
| project newer than CLI | Recommend manual CLI update |
| Regular .trellis directory, no .heap entry, explicit init --private | Initialize external knowledge using the installed runtime. Preserve the team's tree and Git state. |
| .trellis with ordinary init, update or uninstall | Refuse before writes and require explicit migration even with --force. |
| .trellis file or link, including dangling links, or mixed .trellis and .heap entries | Refuse even with init --private. Inspect entries without following links. |

## Cases
Fresh init creates .heap. A local update uses the installed CLI even offline. Explicitly configured spec registries may still need network access. A forced init cannot convert an old project.

## Required tests
Verify the bin map, local SDK resolution, no spawn or fetch on upgrade, no npm probe on update, isolated sessions, template parity and unchanged legacy and mixed trees. Cover repeat Private initialization in init-private.integration.test.ts and the ordinary maintenance guards in heap-root.integration.test.ts. Verify that team tasks never become private tasks through initialization.

## Wrong and correct
Wrong — derive the npm install target from the package name and run a global install.
Correct — fail before spawning npm. Preserve release preflight safeguards separately.
