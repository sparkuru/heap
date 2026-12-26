# Heap

Heap is a CLI for coding agents to share project rules, track tasks and pick up work across sessions.

It supports Codex, Claude Code, GitHub Copilot, OpenCode, DeepSeek Harness and Oh My Pi.

For a Linux offline distribution, verify the archive and extract it into an
empty directory. Run `./install.sh` inside the extracted `heap/` directory or
ask an agent there to follow `AGENTS.md`. The archive's top-level `README.md`
covers custom paths, user integrations and unattended installation.

Heap is a fork of [Trellis v0.6.17](trellis-v0.6.17-readme.md) from [mindfold-ai/Trellis](https://github.com/mindfold-ai/Trellis).

## Find your way around

Run `heap` for an overview or `heap --help` for the full command list.
Use `heap --help --user` for the user environment and `heap --help --project`
for project operations. `heap help project` describes registration commands.

- `heap status` shows the installation and current project separately.
- `heap doctor` checks the environment and suggests fixes.
- `heap setup` manages user integrations without the distribution archive.

If you previously detached a private copy, run `heap project list` to find
its project ID and `heap project attach <project_id>` to reconnect before
starting a new project. Heap does not guess from the directory name.

Use `--json` with status or doctor for automation. `heap probe` remains the
read-only project identity command.

### Confirm changes

For updates, project removal, ablation, restoration, channel cleanup and task
renaming, review the proposed changes in a terminal. Press Enter to cancel.
In scripts, pass `--yes` only after deciding to apply the operation.
`heap update --yes` preserves locally modified files. Its explicit conflict
options also authorize changes. Use `--force` only to overwrite local edits.

### Stop using Heap in a project

Run `heap uninstall` at the project root. Heap detects the project mode and
shows what will change. Press Enter to cancel or type `y` to continue.

- **Shared** removes the local `.heap/` directory and managed guidance
  blocks. Back up any local tasks or notes you want to keep.
- **External Private** disconnects only this copy. External knowledge,
  history and copy state stay on disk. Other copies remain attached.
  To reconnect, use `heap project list` and `heap project attach <project_id>`.
  Reattaching creates fresh copy state.
- **Unmanaged** leaves the directory unchanged.

User integrations and the CLI stay installed. To remove an installer-managed
CLI, use the distribution's `uninstall.sh`.

## features

```markdown
Heap
├── Project setup
│   ├── `heap init --codex`; create .heap/ and configure Codex
│   ├── `heap init --frontend-tools impeccable,playwright`; write a frontend guide
│   └── `heap platforms`; list configured coding agents
├── Private workspace
│   ├── `heap init --private -u <name>`; keep knowledge outside the checkout
│   ├── `heap probe`; show project and knowledge roots
│   ├── `heap history log`; list private commits
│   └── `heap project detach`; disconnect the checkout and keep its history
├── Tasks and sessions
│   ├── `heap todo add "<idea>"`; save an idea without switching tasks
│   ├── `heap task list`; list active tasks
│   ├── `heap task start <task-dir>`; select a task for this session
│   ├── `heap handoff`; prepare HANDOFF.md in the current task
│   └── `heap continue --task <task-dir>`; review the handoff without switching tasks
├── Workflows
│   ├── `heap workflow --save-as <name>`; save a reusable workflow
│   ├── `heap task mode`; show the current mode and completion criteria
│   ├── `heap task testing`; show test policy and the last recorded result
│   ├── `heap unattended next`; show the next approved step
│   ├── `heap blueprint draft --task <task-dir> --out draft.json`; draft a plan for review
│   └── `heap blueprint status <name>`; show progress on imported milestones
└── Maintenance
    ├── `heap fork review`; compare local and upstream changes
    ├── `heap migrate`; back up a Trellis 0.6.17 project and migrate it to .heap/
    ├── `heap update`; refresh project files from the installed CLI
    └── `heap uninstall`; remove local Heap files or detach an External Private copy
```

### Private workspace status

- [x] Install user hooks for Codex, Claude Code and OpenCode
- [ ] Detect projects from writable Codex subdirectories
- [ ] Require a task choice in unbound sessions
- [ ] Verify Trellis and Heap hooks together
- [ ] Verify remaining compaction and subagent events
- [ ] Verify project identity when the original drive is offline

## Heap names and upgrades

New shared projects use `<!-- HEAP:START -->` and `<!-- HEAP:END -->`
in AGENTS.md. Use the names your host exposes, such as `/heap:continue`
in Claude Code or `heap-continue` in Codex. The project CLI remains
`./.heap/bin/heap`. For an explicit session override, set `HEAP_CONTEXT_ID`.

In an existing Heap checkout, run `heap update` and review the changes.
An existing Trellis checkout requires a separate decision about
[migration or private coexistence](MIGRATION.md). See the
[upgrade walkthrough](debug/README.md#已有项目如何升级).

## Build and initialize

From the Heap repository root, build the CLI. Use `heap.js` for `heap` in the tree above.

```sh
pnpm install
pnpm build
export PATH="$PWD/packages/cli/bin:$PATH"
```

For a new shared project, run the following in the target directory.

For an existing Trellis project, read the [migration and rollback guide](MIGRATION.md) first.

```sh
heap.js init --codex
./.heap/bin/heap task list
```

Heap stores the workflow, specs, tasks and journals in `.heap/`.

It keeps an existing `prd.md` in place.

Run `heap.js init --help` for other platforms and options.

## Continue in a shared project

If the checkout includes the Heap runtime, review its scripts and hooks first.

With Python 3.9+ and Git, you can use the project launcher without installing npm packages or running init again.

On Windows, use `.heap\bin\heap.cmd`.

```sh
./.heap/bin/heap developer alice
./.heap/bin/heap task list
./.heap/bin/heap todo add "Review keyboard shortcuts"
```

Run `./.heap/bin/heap handoff` in the current task and fill in `HANDOFF.md`.

In a new session, run `./.heap/bin/heap continue --task <task-dir>` to review the handoff, then `./.heap/bin/heap task start <task-dir>` to select the task.

## Keep a private workspace

Run `heap.js init --private` at the project root. On first use in a terminal,
choose a developer, user-level integrations, a spec and a workflow. The
bundled defaults work offline. Review remote sources before selecting them.

For unattended setup, use `heap.js init --private -y -u alice`. This keeps
the built-in workflow and specs and leaves host configuration alone.
Add `--empty-spec` to start with no spec files. Project evidence and any
optional review task belong to your private knowledge repository.

This also works alongside a team's regular `.trellis/` directory when no `.heap` entry exists.

Team instructions and hooks still apply. User integrations affect the
host across projects. Review host approvals separately. To check or remove
a Codex installation, run `heap.js integration doctor codex` or
`heap.js integration uninstall codex`.

Use `heap.js probe` to locate your workspace.

Back up `~/.heap/projects/<uuid>/knowledge` separately. It has no remote by default.

Run `heap.js project detach` to disconnect the checkout and keep your history.

## Switch between Shared and External Private

Run the installed `heap` at the Git checkout root. Check the current mode with
`heap probe`. Back up your work and pause other Heap sessions before switching.

- `heap convert --to private` moves local Shared knowledge into user storage.
- `heap convert --to shared --yes` writes knowledge into the checkout. Review
  specs, tasks, journals, configuration and developer identity for sensitive
  information before confirming. Check `git status` before sharing anything.

Conversion does not stage or commit business files. It cannot remove material
from existing Git history. Use `heap private-convert` for legacy private projects.

After an interruption, use `heap convert --resume`. To undo the latest switch,
use `heap convert --rollback`. Add `--yes` when recovery writes Shared data.
If files have changed, preserve your edits before resolving the conflict.
Keep the transaction directory reported by the command for recovery.

This requires a POSIX Git checkout on the same filesystem as Heap storage.
Use it for local core or Codex installations. Tracked Heap files, unsupported
integrations and ambiguous edits can block conversion. A tracked
`.gitattributes` can be restored when the only change is the exact journal
rule appended by init. Older untracked rules without receipts stay in place.
Each switch into Private starts a new private history. Earlier histories
remain in user storage. Use rollback to undo an unchanged export.

## Uninstall

**Back up shared work before running `heap.js uninstall`.** 

It deletes the entire `.heap/` directory. Check remaining platform hooks for stale paths.

## Further reading

- [Project scenarios](PROJECT/README.md) and [External Private walkthrough](PROJECT/EXTERNAL/README.md)
- [Offline setup and diagnostics](debug/README.md)
- [Milestones and acceptance records](.trellis/tasks/archive/2026-12/12-25-heap-close/HANDOFF.md)

## License

[AGPL-3.0](LICENSE) and [Copyright](COPYRIGHT)
