# Heap Workflow Marketplace

Workflow templates and packs shipped with this repository.

## Structure

```text
marketplace/
├── index.json   # Workflow/spec marketplace index (not used by packs)
├── workflows/   # Workflow templates (.heap/workflow.md variants)
└── packs/       # Pack catalog (auto-discovered by directory id, no index)
```

Packs are discovered automatically from `marketplace/packs/<id>/pack.yaml`; do not add pack entries to `index.json`.

## Contents

- `native` — default Heap workflow.
- `tdd` — TDD-oriented workflow variant.
- `channel-driven-subagent-dispatch` — channel-driven sub-agent dispatch workflow.

## Packs

- `frontend-design` — frontend design/QA guidance pack (example). Auto-discovered from `packs/`; no `index.json` entry.

## Usage

Heap bundles these workflows locally. No upstream marketplace access is required to list or select the bundled workflows.

For a custom workflow source, pass an explicit source:

```bash
heap workflow --list --marketplace gh:your-org/your-repo/path
heap workflow --template <id> --marketplace gh:your-org/your-repo/path
heap init --workflow <id> --workflow-source gh:your-org/your-repo/path
```

Custom spec registries remain explicit:

```bash
heap init --registry gh:your-org/your-repo/specs --template <id>
```
