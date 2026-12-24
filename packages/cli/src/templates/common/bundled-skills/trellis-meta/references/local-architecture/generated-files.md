# Local Files Generated After Init

`heap init` writes the Heap runtime into the user project. Later, `heap update` tries to update Heap-managed template files, but it uses `.heap/.template-hashes.json` to determine which files have already been modified by the user.

This page only describes files that are visible and editable inside the user project.

## `.heap/`

```text
.heap/
├── workflow.md
├── config.yaml
├── .developer
├── .version
├── .template-hashes.json
├── .runtime/
├── scripts/
├── spec/
├── tasks/
└── workspace/
```

| Path | Usually editable? | Notes |
| --- | --- | --- |
| `.heap/workflow.md` | Yes | Local workflow documentation and AI routing rules. |
| `.heap/config.yaml` | Yes | Project configuration, hooks, packages, journal line limits, and related settings. |
| `.heap/spec/` | Yes | Project specs, intended to be updated regularly by users and AI. |
| `.heap/tasks/` | Yes | Task material and research artifacts, maintained by the task workflow. |
| `.heap/workspace/` | Yes | Session records, usually written by `add_session.py`. |
| `.heap/scripts/` | Carefully | Local runtime. It can be customized, but only after understanding the call chain. |
| `.heap/.runtime/` | No | Runtime state, usually written automatically by hooks/scripts. |
| `.heap/.developer` | Carefully | Current developer identity. |
| `.heap/.version` | No | Heap version record used by update/migration logic. |
| `.heap/.template-hashes.json` | No | Template hash record. Do not hand-write business rules here. |

## Platform Directories

Different platforms generate different directories. Common categories:

| Category | Example paths | Purpose |
| --- | --- | --- |
| hooks | `.claude/hooks/`, `.codex/hooks/`, `.omp/extensions/` | Inject session context, workflow-state, and sub-agent context. |
| settings | `.claude/settings.json`, `.codex/hooks.json`, `.github/copilot/hooks.json` | Tell the platform when to run hooks or plugins. |
| agents | `.claude/agents/`, `.codex/agents/`, `.omp/agents/` | Define agents such as `trellis-research`, `trellis-implement`, and `trellis-check`. |
| skills | `.claude/skills/`, `.agents/skills/`, `.omp/skills/` | Skills that auto-trigger or can be read by AI. |
| commands/prompts/workflows | `.claude/commands/`, `.github/prompts/`, `.omp/commands/` | Explicit user-invoked command or workflow entry points. |

When modifying a platform directory, also confirm whether `.heap/workflow.md` still describes the same flow.

## Meaning Of Template Hashes

`.heap/.template-hashes.json` records the content hash from the last time Heap wrote a template file. `heap update` uses it to distinguish three cases:

| Case | Update behavior |
| --- | --- |
| File was not modified by the user | It can be updated automatically. |
| File was modified by the user | Prompt the user to overwrite, keep, or generate `.new`. |
| File is no longer a current template | It may be deleted, renamed, or preserved according to migration rules. |

When an AI customizes local Heap files, it does not need to maintain hashes manually. It is normal for Heap update to recognize the result as "modified by the user."

## Local Customization Boundaries

Editable by default:

- `.heap/workflow.md`
- `.heap/config.yaml`
- `.heap/spec/**`
- `.heap/scripts/**`
- Platform hooks, settings, agents, skills, commands, prompts, and workflows

Do not edit by default:

- Global npm install directory
- `node_modules/@sparkuru/heap`
- Heap GitHub repository source code
- Concrete state files under `.heap/.runtime/**`
- Hash contents inside `.heap/.template-hashes.json`

Switch to the Heap CLI source-code perspective only when the user explicitly wants to contribute upstream.
