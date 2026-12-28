# frontend-design pack

Official example Heap pack for frontend implementation work. It packages on-demand guidance for choosing a design reference, making design-system decisions, reviewing UI quality, and running real browser QA.

## What it contains

- `pack.yaml`: pack manifest (schema 1) and declared capabilities.
- `workflow.md`: task-scoped guidance read on demand during relevant frontend work.
- `docs/sources.md`: upstream source references and safety notes.

Declared capabilities:

- `awesome-design-md` (design reference collection)
- `ui-ux-pro-max` (design-system query)
- `impeccable` (UI critique/polish guidance)
- `gstack` (browser/QA capability)

## Install

Bare ids are official bundled packs; local directories must be explicit `./path` (or absolute path).

```bash
# Save pack config only (non-interactive): no dependency install
heap init --pack frontend-design -y
heap pack add frontend-design
heap pack add ./marketplace/packs/frontend-design

# Save config and install declared isolated dependencies (explicit authorization)
heap init --pack frontend-design --install-deps
heap pack add frontend-design --install-deps
heap pack add ./marketplace/packs/frontend-design --install-deps
```

`--install-deps` explicitly authorizes isolated dependency installs declared by capabilities (including Linux x64 Bun bootstrap when missing). Without `--install-deps`, non-interactive `init --pack` / `pack add` saves config only.

Check installed packs and capability readiness:

```bash
heap pack status
```

## Usage

1. Run `heap pack status` to locate installed pack guidance and see capability readiness.
2. Before frontend implementation/review, read `.heap/packs/frontend-design/workflow.md` (Shared) or the private knowledge-root `packs/frontend-design/workflow.md`.
3. Follow the project's existing design system first. If none exists, use the pack workflow to pick one reference and record one project design basis.
4. Use browser QA only for real UI verification, and record action/expected/actual/recheck.

## Notes

- This is an example/reference pack. Copy the directory, change `id`, and adjust docs/capabilities for your own pack.
- The pack does not duplicate Trellis top-level workflow and does not load tool bodies at startup.
- Capabilities are installed/probed by Heap capability adapters; missing or unverified tools must be reported as not ready.
- `awesome-design-md` / `ui-ux-pro-max` / `impeccable` are reference/content capabilities; `gstack` is executable browser/QA only (real browser actions require an existing Chromium/Chrome binary, e.g. `GSTACK_CHROMIUM_PATH`, and `tar` for extraction). `ui-ux-pro-max` scripts need `python3`. No global hooks.
