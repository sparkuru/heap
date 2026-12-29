# `heap platforms` Command

Machine-readable report of which AI platforms are configured (active) in the
current project. Downstream tooling (docs, dashboards, other CLIs) can read
this instead of hand-maintaining a per-platform marker-file table that drifts
as the platform count grows or a `configDir` is renamed.

---

## User-facing contract

```text
heap platforms [--json]
```

Behavior:

- Reads `getConfiguredPlatforms(cwd)` (`configurators/index.ts`) to find every
  platform with at least one Heap-owned template recorded under its private
  `configDir`. Native platform directories alone do not count. Template
  ownership comes from `.heap/.template-hashes.json`, while each platform's
  distinct file layout comes from its `collectTemplates()` registry entry.
  The command then looks up `displayName` (`AI_TOOLS[id].name`) and `configDir`
  (`AI_TOOLS[id].configDir`) from `types/ai-tools.ts`.
- `--json` prints `{"platforms": [{id, displayName, configDir}, ...]}` via
  `JSON.stringify(..., null, 2)`.
- Without `--json`, prints a human list: `  <displayName> (<id>) — <configDir>`
  per line, or `No platforms configured in this project.` when none are
  configured.
- Both output modes exit 0, including the empty-list case — an empty result
  is not an error.

## Failure behavior

- On any thrown error, print `Error: <message>` and exit 1.
- When `DEBUG` or `TRELLIS_DEBUG` is set, also print the error stack.
- No special-casing per platform: this command is a thin read over the same
  registry data `init`/`update` already use, so a new platform only needs its
  Step 1 registry entry (see
  [platform-integration.md](./platform-integration.md)) to show up here.

## Test requirements

- `--json` reports `id`/`displayName`/`configDir` for each configured
  platform, sourced from the real `AI_TOOLS` registry (not hardcoded).
- `--json` reports an empty `platforms` array (not an error) when no platform
  is configured.
- Human output (no `--json`) lists `displayName` and `configDir` per
  configured platform.
- See `test/commands/platforms.integration.test.ts` (#396) — spawns the built
  CLI binary because `src/cli/index.ts` has import-time side effects that
  make direct unit import brittle.

## Project instruction adapters

Use `heap platforms --available [--json]` for discovery. Append qualified
platform IDs with version and description from personal snapshot metadata.
Keep built-in order. A directory or catalog entry alone cannot establish
ownership. For the configured report, append only verified project guidance
using the original id, displayName and configDir fields. This report must
work on a clone with no personal registrations.

Register a schema 1 platform entry pointing to a JSON document such as
`{"schema":1,"displayName":"Demo","configDir":".demo","instructions":"RULES.md"}`.
Limit the destination to a dedicated top-level host directory and a single
Markdown file. Reject links, ambiguous names, reserved roots, built-in
integrations and executable settings. Use `heap init --platform ext:tools/demo`
or `heap extension apply platform ext:tools/demo` for Shared projects.
Private projects cannot grant write access to these business files.
Keep worker selection, session discovery, user integrations and hooks
independent of these entries.

Verify the selected snapshot and paths before publication. Check multiple
selections together. Preserve native bytes outside the owned section, including
line endings. Treat a changed section or version as a conflict on reapply.
Test removal, exact restore, update and uninstall without the catalog.
Protect edits and refuse ambiguous ownership before removing guidance.
