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

## Project context

Run `heap context` to see the purpose of this project and the scope of the
current checkout, even when there is no active task. For example, two copies
of one project can share a purpose while only one is used to edit docs.

For a short startup report, run `heap context --mode startup`. It includes
the current task binding and applicable private instructions when available.
Follow the source links for truncated rules. For implementation, check the
selected workflow with `heap context --mode phase`.

```sh
heap context list
heap context add project --text "MyTerm is a terminal application."
heap context add workspace --text "Maintain English docs only. Preserve sparse checkout."
heap context show workspace
heap context doctor
```

Use `add` for a missing document and `heap context edit project` to revise
an existing Heap document. When sources differ, review each one using its
logical path, for example `heap context show agents --source AGENTS.md`.
Repository files are read-only through this interface. Native host rules
still apply. A file listed by Heap does not prove that a host read it.

Shared project documents live in `.heap/context/`. Private project documents
live in the external knowledge directory under `context/`. An existing
private `knowledge/AGENTS.md` stays in place. Use `heap history status` and
`heap history diff` to review private changes, then commit specific paths,
for example `heap history commit context/PROJECT.md -m "Record project purpose"`.
Back up the knowledge directory before the first such commit. Older versions
may reject history containing the new paths.

Workspace guidance stays in the current copy's runtime state and is excluded
from project history. Keep personal notes out of Shared project files.
Review all context documents before converting Private knowledge to Shared.
Conversion requires `--yes` and an explicit `--export-context PATH` for
each listed document. Resolve duplicate private AGENTS files first.

The catalog recognizes PROJECT, WORKSPACE, AGENTS, DESIGN, ARCHITECTURE,
REQUIREMENTS, SPEC, PLAN, TASKS, SECURITY, TESTING, CONTRIBUTING, DECISIONS,
MEMORY, GLOSSARY and ROADMAP. Use uppercase filenames with a `.md` extension.
For SPEC, PLAN and TASKS, `show` defaults to a live index. Pass
`--source` with a listed file path to read an existing document instead.

After archiving a task, choose a conclusion to keep and review it before
appending it to MEMORY or DECISIONS. For example, replace the task name
below with one from your archive.

```sh
heap context remember --task 12-27-docs --target DECISIONS --text "Use screenshots from the target release."
```

Use a trusted `VISUAL` or `EDITOR` for interactive editing. Avoid putting
sensitive information in command arguments or shell history. Before a
Shared uninstall, back up and move user context outside `.heap/`.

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
