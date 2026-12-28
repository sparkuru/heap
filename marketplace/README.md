# Heap Workflow Marketplace

Workflow templates shipped with this repository.

## Structure

```text
marketplace/
├── index.json
└── workflows/   # Workflow templates (.heap/workflow.md variants)
```

## Contents

- `native` — default Heap workflow.
- `tdd` — TDD-oriented workflow variant.
- `channel-driven-subagent-dispatch` — channel-driven sub-agent dispatch workflow.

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
