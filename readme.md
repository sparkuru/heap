# Heap

Heap is a CLI for coding agents to share project rules, track tasks and resume work across sessions.

It supports Codex, Claude Code, GitHub Copilot, OpenCode, DeepSeek Harness and Oh My Pi.

## guide

[Install Heap on Linux](debug/README.md) or [build it from source](#build).

For a new shared project, run these commands at the project root.

```sh
heap init --codex
heap
heap todo add "Review keyboard shortcuts"
heap todo list
```

Heap stores project rules, workflows, tasks and journals in `.heap/`.

You can ask your agent about project progress or code without creating a task.
Heap guides the agent to check project rules at startup and verify the current
task and permissions before making changes.

If your checkout already includes Heap, review its scripts and hooks, then run `./.heap/bin/heap task list` without initializing again.

To keep your work outside the checkout, start with `heap init --private`. Run `heap probe` to locate your private workspace and back it up separately.

For an existing Trellis project, read the [migration guide](MIGRATION.md) first.

## features

```markdown
Heap
├── Project setup
│   ├── `heap`                             Show the current project and suggested commands
│   ├── `heap init`                        Choose tools, workflow, guidelines and an optional pack
│   ├── `heap init --codex`                Set up a shared project for Codex
│   ├── `heap platforms`                   List configured agents
│   └── `heap setup`                       Configure agent hooks
├── Private workspace
│   ├── `heap init --private`              Keep project knowledge outside the checkout
│   ├── `heap probe`                       Show project and knowledge roots
│   ├── `heap project list`                Find existing private projects
│   ├── `heap project attach <id>`         Connect this copy to a private project
│   ├── `heap history status`              Review changes to private knowledge
│   ├── `heap history log`                 List private commits
│   └── `heap project detach`              Disconnect this copy and keep its history
├── Project context
│   ├── `heap context --mode startup`      Summarize project rules, scope and current task
│   ├── `heap context list`                List context files and their sources
│   ├── `heap context add project`         Describe the project across checkouts
│   ├── `heap context add workspace`       Set guidance for this checkout only
│   ├── `heap context show agents`         Read agent instructions
│   ├── `heap context doctor`              Find missing, duplicate or unreadable files
│   └── `heap context remember --help`     See how to save an archived task conclusion
├── Project settings
│   ├── `heap config explain <key>`        Inspect a supported setting and its scope
│   ├── `heap config --user list`          List personal preference candidates
│   └── `heap config explain <key> --compare-user`  Compare a candidate with the project
├── Tasks and sessions
│   ├── `heap todo add "<idea>"`           Save an idea without switching tasks
│   ├── `heap todo list`                   List pending ideas
│   ├── `heap task list`                   List active tasks
│   ├── `heap task current`                Show the task selected for this session
│   ├── `heap task start <task-dir>`       Select a task for this session
│   ├── `heap session --help`              See how to record a session in the journal
│   ├── `heap handoff`                     Prepare HANDOFF.md for the current task
│   └── `heap continue --task <task-dir>`  Review a handoff without switching tasks
├── Workflows
│   ├── `heap context --mode phase`        Show the selected workflow phases
│   ├── `heap workflow --save-as <name>`   Save a reusable workflow
│   ├── `heap extension register ./bundle` Save a local collection for offline reuse
│   ├── `heap extension list`              Find registered entries and their references
│   ├── `heap init --workflow ext:heap-rust/review`  Select a registered workflow
│   ├── `heap extension apply --help`      Add a spec, role, context rule or project platform
│   ├── `heap init --pack frontend-design`  Set up a project with a pack (`--install-deps` for deps)
│   ├── `heap pack register ./my-pack`     Save a personal copy for reuse across projects
│   ├── `heap pack list`                   List official, personal and extension packs
│   ├── `heap pack add user:my-pack`       Apply a personal pack, official id or local path
│   ├── `heap pack status`                 Show installed packs and capability readiness
│   ├── `heap task mode`                   Show the mode and completion criteria
│   ├── `heap task testing`                Show test policy and the last result
│   ├── `heap unattended next`             Show the next approved step
│   └── `heap blueprint status <name>`     Check milestone progress
├── Collaboration
│   ├── `heap channel --help`              Explore commands for coordinating agents
│   └── `heap mem --help`                  See how to search local AI conversations
├── Recovery
│   ├── `heap ablate`                      Temporarily remove project Heap files and settings
│   └── `heap restore`                     Restore the state saved by heap ablate
└── Maintenance
    ├── `heap status`                      Check the active runtime and current project
    ├── `heap doctor`                      Diagnose environment problems
    ├── `heap integration doctor codex`    Check whether Codex hooks are current
    ├── `heap fork review`                 Compare local and upstream changes
    ├── `heap migrate`                     Back up and migrate a Trellis 0.6.17 project
    ├── `heap update`                      Refresh project files
    ├── `heap uninstall`                   Delete shared .heap/ or detach a private copy
    └── `heap uninstall --global`          Remove the installed CLI and keep user data
```

See [startup troubleshooting](docs/startup-troubleshooting.md).

See the [configuration inspection guide](docs/configuration-inspection.md) for
supported keys, personal preferences, task comparisons, JSON output, and value sources.

See [approved task batches](docs/unattended.md) for running and resuming work in Shared and External Private projects.

Use the [Rust example](examples/extensions/heap-rust/) for the original five entry types and the [adapter example](examples/extensions/heap-tools/) for platform, detector, workspace, and offline registry entries.
The [author guide](docs/creating-an-extension.md) explains how to combine and apply entries independently.

## roadmap

See [broader roadmap proposals](.heap/context/ROADMAP.md).

Private workspace support

- [x] Install user hooks for Codex, Claude Code and OpenCode
- [ ] Detect projects from writable Codex subdirectories
- [ ] Require a task choice in unbound sessions
- [ ] Verify Trellis and Heap hooks together
- [ ] Verify remaining compaction and subagent events
- [ ] Verify project identity when the original drive is offline

## build

Build and check the CLI from the Heap repository root.

```sh
pnpm install
pnpm build
node packages/cli/bin/heap.js --version
```

To make `heap` follow the latest successful local build, see the [development setup](debug/README.md#本机构建后自动切换).

## more

- [Project scenarios](PROJECT/README.md)
- [External Private walkthrough](PROJECT/EXTERNAL/README.md)
- [Installation, upgrades and diagnostics](debug/README.md)
- [Trellis migration and rollback](MIGRATION.md)
- [Milestones and acceptance records](.heap/tasks/archive/2026-12/12-25-heap-close/HANDOFF.md)

Heap is a fork of [Trellis v0.6.17](trellis-v0.6.17-readme.md) from [mindfold-ai/Trellis](https://github.com/mindfold-ai/Trellis).

## license

[AGPL-3.0](LICENSE) and [Copyright](COPYRIGHT)
