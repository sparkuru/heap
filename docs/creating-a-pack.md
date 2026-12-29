# Creating a Heap Pack

A Heap pack is a small, on-demand bundle of workflow guidance and capability declarations. Packs are discovered from the marketplace catalog automatically (no index file) and can also be installed from a local directory.

## Pack layout

```text
my-pack/
├── pack.yaml        # required manifest
├── workflow.md      # required workflow guidance (or manifest.workflow)
├── README.md        # optional human-facing notes (not installed unless listed)
└── docs/            # optional extra markdown docs
    └── sources.md
```

## Manifest (`pack.yaml`)

```yaml
schema: 1
id: my-pack
version: 0.1.0
description: Short description of what this pack is for.
workflow: workflow.md
capabilities:
  - awesome-design-md
  - ui-ux-pro-max
files:
  - docs/sources.md
```

Rules (enforced by the pack loader):

- `schema`: must be `1`.
- `id`: safe identifier (`[A-Za-z0-9][A-Za-z0-9._-]*`), no path traversal.
- `version`, `description`: non-empty strings.
- `workflow`: markdown file path relative to the pack root (default `workflow.md`).
- `capabilities`: optional list of known capability ids. Unknown ids fail validation.
- `files`: optional list of extra markdown files to install. Paths must be relative, `.md`, and contain no traversal/symlink escapes.
- No unknown manifest fields.
- No symlinked pack files/directories.

Current capability ids: `awesome-design-md`, `ui-ux-pro-max`, `impeccable`, `gstack`.

## Authoring guidance

- Keep workflow guidance task-scoped and on-demand. Do not duplicate Trellis top-level workflow.
- Make steps actionable: when to use the pack, which capability to use, what to verify, and what evidence to report.
- Prefer "read on demand" references over embedding large tool bodies.
- State missing prerequisites and unverified steps explicitly.
- For browser/QA packs, record action, expected result, actual result, and recheck.

## Install and verify

Bare ids resolve to official bundled packs (auto-discovered catalog); local directories must be explicit `./path` (or absolute path).

```bash
# Save pack config only (non-interactive): no dependency install
heap init --pack frontend-design -y
heap pack add frontend-design
heap pack add ./path/to/my-pack

# Save config and install declared isolated dependencies (explicit authorization)
heap init --pack frontend-design --install-deps
heap pack add frontend-design --install-deps
heap pack add ./path/to/my-pack --install-deps
```

`--install-deps` explicitly authorizes isolated dependency installs declared by capabilities (including Linux x64 Bun bootstrap when missing). Without `--install-deps`, non-interactive `init --pack` / `pack add` saves config only.

Check installed packs and capability readiness:

```bash
heap pack status
```

Capability notes:

- `awesome-design-md`, `ui-ux-pro-max`, and `impeccable` are reference/content capabilities (read on demand); `ui-ux-pro-max` search scripts need `python3`.
- `gstack` is an executable browser/QA capability. Real browser runs require an existing Chromium/Chrome binary (`GSTACK_CHROMIUM_PATH` when not auto-detected) and `tar` for archive extraction. Heap uses isolated installs; no global hooks.

## Official example

See `marketplace/packs/frontend-design/` for a complete example. To create your own pack, copy that directory, change `id`/`version`/`description`, update capabilities and docs, then install it with `heap pack add ./path`.

## Packs inside content extensions

A content extension bundle can include a Pack entry (`kind: pack`) that points to a contained `pack.yaml`. Register the bundle with `heap extension register ./my-extension`, then apply only that Pack in a project with `heap pack add ext:my-extension/my-pack` or `heap init --pack ext:my-extension/my-pack`. The entry id must match the nested Pack id; see [Creating a Heap Extension](creating-an-extension.md) and the [Rust example](../examples/extensions/heap-rust/) for a working docs-only Pack (`capabilities: []`).
