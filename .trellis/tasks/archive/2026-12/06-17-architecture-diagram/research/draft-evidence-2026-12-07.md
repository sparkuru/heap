# Architecture draft evidence — 2026-12-07

The draft is at `tmp/architecture/architecture.md`; the platform-list helper is `tmp/architecture/scripts/dump-platforms.mjs`. Both are intentionally ignored by `.gitignore:189`. The helper reads the current TypeScript source using the already installed TypeScript development dependency and executes with Node 20; this replaces the proposed `tsx` command, which is not installed in this checkout.

## Evidence used

- `packages/cli/src/types/ai-tools.ts` and `configurators/index.ts` expose exactly `claude-code`, `opencode`, `codex`, `copilot`, `dsh` and `omp` as bundled integrations. `node tmp/architecture/scripts/dump-platforms.mjs` printed these six on 2026-12-07.
- `packages/cli/src/commands/channel/adapters/index.ts` registers `claude` and `codex` as worker providers. The six integration list and the Channel provider list are separate.
- `packages/core/src/channel/internal/store/paths.ts` and `packages/cli/src/commands/channel/store/paths.ts` derive the default event path under `~/.trellis/channels/<project-bucket>/<channel>/events.jsonl`. `TRELLIS_CHANNEL_ROOT` overrides the root; global scope uses `_global` (defined in core's `schema.ts`). The earlier design's project-local `.trellis/channels/` location is incorrect.
- `packages/cli/src/commands/channel/send.ts` calls core `sendMessage`. The CLI `spawn.ts` launches a detached `__supervisor` directly; the diagram does not assert that this path uses the separate core `spawnWorker` API. The supervisor watches inbox events and handles provider stdout using CLI runtime modules, with reusable event writes/reducers in core.
- Current project framework files use `.trellis/`. A possible `.heap/` rename is an unanswered separate decision and was not depicted as implemented.

## Verification and remaining work

- Confirmed three Mermaid blocks, 75 repository-relative links with no missing targets, all six registry entries in the configurator diagram, and the draft artifacts ignored by Git.
- The reviewer recovered Mermaid 11.12.0 from the existing npm cache and rendered all three blocks offline in BrowserOS neo using a local HTML page with a 900px content width. The original horizontal platform and Channel diagrams scaled too small, so they were rearranged vertically and the platform list compacted. The resulting default/light and dark renders were visually inspected and saved as `tmp/architecture/screenshots/light.png` and `dark.png`. These are local Mermaid screenshots, not GitHub screenshots; GitHub's preview remains unverified. No project content was sent to an external site and no remote PR was opened.
- The earlier internal benchmark and community-governance work were declined/archived. No glossary handoff was created. The old design's claim of an OpenCode Channel worker adapter is also superseded by the current two-provider registry.
- The two-week iteration period and any promotion decision are future work. No promotion task was created, and this task was not archived.
