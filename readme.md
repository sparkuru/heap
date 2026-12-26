# Heap

Heap is a CLI for coding agents to share project rules, track tasks and resume work across sessions.

It supports Codex, Claude Code, GitHub Copilot, OpenCode, DeepSeek Harness and Oh My Pi.

## guide

[Install Heap on Linux](debug/README.md) or [build it from source](#build).

For a new shared project, run these commands at the project root.

```sh
heap init --codex
heap todo add "Review keyboard shortcuts"
heap task list
```

Heap stores project rules, workflows, tasks and journals in `.heap/`.

If your checkout already includes Heap, review its scripts and hooks, then run `./.heap/bin/heap task list` without initializing again.

To keep your work outside the checkout, start with `heap init --private`. Run `heap probe` to locate your private workspace and back it up separately.

For an existing Trellis project, read the [migration guide](MIGRATION.md) first.

## features

```markdown
Heap
├── Project setup
│   ├── heap init --codex                Set up a shared project for Codex
│   ├── heap platforms                   List configured agents
│   └── heap setup                       Manage user integrations
├── Private workspace
│   ├── heap init --private              Keep project knowledge outside the checkout
│   ├── heap probe                       Show project and knowledge roots
│   ├── heap history log                 List private commits
│   └── heap project detach              Disconnect this copy and keep its history
├── Tasks and sessions
│   ├── heap todo add "<idea>"           Save an idea without switching tasks
│   ├── heap task list                   List active tasks
│   ├── heap task start <task-dir>       Select a task for this session
│   ├── heap handoff                     Prepare HANDOFF.md for the current task
│   └── heap continue --task <task-dir>  Review a handoff without switching tasks
├── Workflows
│   ├── heap workflow --save-as <name>   Save a reusable workflow
│   ├── heap task mode                   Show the mode and completion criteria
│   ├── heap task testing                Show test policy and the last result
│   ├── heap unattended next             Show the next approved step
│   └── heap blueprint status <name>     Check milestone progress
└── Maintenance
    ├── heap status                      Check the installation and current project
    ├── heap doctor                      Diagnose environment problems
    ├── heap fork review                 Compare local and upstream changes
    ├── heap migrate                     Back up and migrate a Trellis 0.6.17 project
    ├── heap update                      Refresh project files
    └── heap uninstall                   Delete shared .heap/ or detach a private copy
```

## roadmap

Private workspace support

- [x] Install user hooks for Codex, Claude Code and OpenCode
- [ ] Detect projects from writable Codex subdirectories
- [ ] Require a task choice in unbound sessions
- [ ] Verify Trellis and Heap hooks together
- [ ] Verify remaining compaction and subagent events
- [ ] Verify project identity when the original drive is offline

## build

From the Heap repository root, build the CLI and make `heap` available in the current shell.

```sh
pnpm install
pnpm build
alias heap="node '$PWD/packages/cli/bin/heap.js'"
heap --version
```

## more

- [Project scenarios](PROJECT/README.md)
- [External Private walkthrough](PROJECT/EXTERNAL/README.md)
- [Installation, upgrades and diagnostics](debug/README.md)
- [Trellis migration and rollback](MIGRATION.md)
- [Milestones and acceptance records](.trellis/tasks/archive/2026-12/12-25-heap-close/HANDOFF.md)

Heap is a fork of [Trellis v0.6.17](trellis-v0.6.17-readme.md) from [mindfold-ai/Trellis](https://github.com/mindfold-ai/Trellis).

## license

[AGPL-3.0](LICENSE) and [Copyright](COPYRIGHT)
