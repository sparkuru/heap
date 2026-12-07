# Core Systems Overview

These file-based systems are shared by the six built-in integrations: Claude Code, Codex, GitHub Copilot, OpenCode, DeepSeek Harness, and Oh My Pi. Other platforms can use the files through project-local instructions.

---

## What's in Core?

| System    | Purpose                         | Files                             |
| --------- | ------------------------------- | --------------------------------- |
| Workspace | Session tracking, journals      | `.trellis/workspace/`             |
| Tasks     | Work items, subtasks, hooks     | `.trellis/tasks/`                 |
| Specs     | Coding guidelines (per-package) | `.trellis/spec/`                  |
| Config    | Packages, hooks, skip rules     | `.trellis/config.yaml`            |
| Commands  | Slash command prompts           | `.claude/commands/`               |
| Scripts   | Automation utilities            | `.trellis/scripts/` (core subset) |

---

## Why These Are Portable

All core systems are **file-based**:

- No special runtime required
- Read/write with any tool
- Works in any AI coding environment

```
┌─────────────────────────────────────────────────────────────┐
│                    CORE SYSTEMS (File-Based)                 │
│                                                              │
│  .trellis/                                                   │
│  ├── workspace/     → Journals, session history              │
│  ├── tasks/         → Task directories, PRDs, subtasks       │
│  ├── spec/          → Coding guidelines (monorepo support)   │
│  ├── config.yaml    → Packages, hooks, update.skip           │
│  └── scripts/       → Python utilities (core subset)         │
│                                                              │
│  .claude/                                                    │
│  └── commands/      → Slash command prompts                  │
│                                                              │
│  .agents/                                                    │
│  └── skills/        → Shared agent skills (agentskills.io)   │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

---

## Platform Usage

### Claude Code

All core systems work automatically with hook integration.

### Codex

Core systems work with shared skills, TOML agents, and optional hooks. See `meta/platform-compatibility.md`.

### GitHub Copilot, OpenCode, DeepSeek Harness, and Oh My Pi

Use the installed prompts, commands, skills, or agents for the selected integration. If automatic context loading is unavailable, read these files at session start:

1. Read `.trellis/workflow.md`
2. Read relevant specs from `.trellis/spec/`
3. Check `.trellis/.current-task` for active work
4. Read JSONL files for context

---

## Documents in This Directory

| Document       | Content                                        |
| -------------- | ---------------------------------------------- |
| `files.md`     | All files in `.trellis/` with purposes         |
| `workspace.md` | Workspace system, journals, developer identity |
| `tasks.md`     | Task system, subtasks, lifecycle hooks, JSONL   |
| `specs.md`     | Spec system, monorepo layout, guidelines       |
| `scripts.md`   | Core scripts (platform-independent)            |
| `config.md`    | config.yaml full schema reference              |
