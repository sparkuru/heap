
engineering an engineering project like a heap management.

forked from [mindfold-ai/Trellis](https://github.com/mindfold-ai/Trellis.git) v0.6.17.

## Heap P1–P11

See the [milestone and acceptance record](.trellis/tasks/archive/2026-12/12-25-heap-close/HANDOFF.md)
and [reusable project scenarios](PROJECT/README.md). For External Private, see the
[P11 acceptance and known limits](.trellis/tasks/archive/2026-12/12-25-heap-p11/HANDOFF.md)
and the [offline kit, walkthrough and diagnostic guide](debug/README.md).

To use this checkout, run `pnpm install` and `pnpm build` at the repository root.
Add `packages/cli/bin` to your PATH using its absolute path and use
`heap.js init --codex` in the target directory, or expose that executable as
`heap` for the examples below. For Trellis 0.6.17, review the
[Linux migration and rollback requirements](MIGRATION.md) before running
`heap migrate`. Resolve distribution warnings before sharing a commit.

## features

These features are available in the local Heap build. See the
[Heap roadmap](.trellis/tasks/archive/2026-12/12-23-p0-p5-heap-roadmap/prd.md).

```text
Heap
├── Set up a project
│   ├── Init             Generate project rules and configure coding agents
│   ├── Platforms        Codex, Claude Code, GitHub Copilot, OpenCode,
│   │                    DeepSeek Harness and Oh My Pi
│   ├── Setup            Record PRD sources and available checks
│   ├── Private          Keep knowledge in a separate local Git repository
│   └── Frontend         Choose design tools and browser checks
├── Manage work
│   ├── Tasks            Create subtasks, attach context and archive work
│   ├── Journals         Record progress across sessions
│   ├── Sessions         Keep parallel agents on separate tasks
│   ├── Todo             Capture and close ideas without switching tasks
│   └── Handoff          Resume with another agent using HANDOFF.md
├── Run a workflow
│   ├── Templates        Reuse a saved workflow for a new task
│   ├── Testing          Choose test scope and record results
│   ├── Modes            Define when learning, discussion or creative work is done
│   ├── Unattended       Continue approved work across tasks
│   └── Blueprint        Turn verified tasks into a reusable plan
│       └── Import       Set milestones and track progress in another project
└── Maintain a project
    ├── Update           Refresh installed templates
    ├── Cleanup          Keep platform files during uninstall
    ├── Migrate          Move a 0.6.17 project to .heap/ or roll back
    └── Fork             Track local changes across upstream syncs
        ├── Review       Choose what to keep, adapt or drop
        └── Record       List unresolved changes for the next sync
```

## architecture

New projects use `heap` and `.heap/`. This repository still uses Trellis for its own development workflow. For existing projects, see the [migration and rollback guide](MIGRATION.md).
Use `heap update` to refresh project files from the installed CLI. Network version checks and self-upgrade are disabled.

`heap init` uses the CLI templates to set up a project. Coding agents
read the project workflow and specs, then record progress in the same project.

```text
packages/cli/src/             # Heap source
├── cli/                      # register commands and flags
├── commands/                 # implement CLI operations
├── configurators/            # set up the workflow and selected platforms
└── templates/                # files shipped with the CLI

your-project/                 # after init, with Codex as an example
├── .codex/                   # platform-specific instructions and hooks
└── .heap/                    # shared across agents
    ├── bin/                  # heap and heap.cmd project launchers
    ├── workflow.md           # how to work on a task
    ├── spec/                 # project conventions
    ├── scripts/              # manage tasks and session context
    ├── tasks/                # requirements, plans and archived tasks
    ├── todo/                 # ideas and completion records
    ├── fork/                 # optional local decisions and sync history
    ├── blueprints/           # imported plans and local progress
    ├── .runtime/             # local sessions and batch checkpoints
    └── workspace/            # developer journals
```

## Clone and continue

Review the checkout, scripts and hooks before running project code. For shared
projects with a committed runtime, use Python 3.9+ and Git for history. From
the project root, use `.heap\bin\heap.cmd` on Windows or run these commands
on Linux and macOS. Replace the example identity and task directory.

```sh
./.heap/bin/heap --version
./.heap/bin/heap developer bob
./.heap/bin/heap task list
./.heap/bin/heap todo
./.heap/bin/heap continue --task 12-24-ledger
```

Read the task PRD, decisions and specs. Set a unique `TRELLIS_CONTEXT_ID`
in shells without a host session ID, then run `./.heap/bin/heap task start <task-dir>`.
Identity and session pointers stay local. No npm installation or second init
is needed. The original Python scripts still work.

The installed Node.js CLI handles setup, migration, updates and host services.
Its task, todo, handoff, continue, fork, blueprint and unattended commands run
the installed copy of the Python runtime. Project lifecycle hooks require the
reviewed local entry. Host hook approval and actual injection are separate.

For an older Heap checkout, review local edits before running `heap update`
with a trusted installation. If a version or checksum check fails, preserve
local changes and restore a consistent set of launchers, scripts and
`scripts/runtime.json` under `.heap/`. The manifest detects drift. Trust
still depends on reviewing the source and its provenance.

## Initialization

Run `heap init` in the project root. A root `prd.md` stays in place. When Heap finds project evidence it records paths and recognized package scripts in `.heap/mainline.md`. It does not run those scripts. If multiple PRDs or package managers disagree, an optional `00-bootstrap-guidelines` task lists what to clarify. You can start other work immediately.

### External Private (P11)

Run `heap init --private -u alice` in the business checkout. Keep the installed CLI available as `heap`. This uses the native workflow and bundled specs. It leaves project instructions and Git settings alone. Shared continues to use the local `.heap/` tree and project Git. See [legacy Private conversion](MIGRATION.md#legacy-private).

If your team uses Trellis, run the same command at the checkout root with the team's `.trellis/` directory in place. Heap creates your own history under `~/.heap` without importing team tasks, modifying project instructions or installing files in the checkout. Use `heap probe` to confirm `private` and `heap task list` for your personal tasks. Continue to follow team rules. Existing Trellis hooks can still run independently.

This applies to a regular `.trellis/` directory with no `.heap` entry. Resolve mixed roots or links before setup. Plain `heap init` still requires explicit migration of Trellis projects. To stop using the private workspace, run `heap project detach` at the root. The private history remains on disk.

Run `heap probe` from a subdirectory to check the business root, knowledge root and copy-specific state. Read `heap workflow` and `heap context`. Resolve logical `.heap/` task paths under the reported knowledge root. Developer identity and session pointers live outside knowledge. After a confirmed same-device rename use `heap project relocate` to save the new path. For a copy or uncertain move, verify the original with `heap project list` before deliberately sharing its history via `heap project attach UUID` and running `heap init --private` to initialize copy state. A Git marker is optional (`heap project register --git-marker`). Detaching with `heap project detach` retains history.

Knowledge lives in `~/.heap/projects/<uuid>/knowledge` with no default remote. Back up this directory independently. Journal and archive operations normally create private commits. Review `heap history status`, `heap history log` and `heap history diff`. Record manual changes with `heap history commit -m "Review" spec`. After a failed commit, preserve pending files, resolve the reported cause and run `heap history retry`. Review `heap history restore HEAD~1 workflow.md` before repeating with `--apply`. Resolve overlapping edits first. Business HEAD metadata does not capture uncommitted source.

On POSIX, use `heap integration install codex`, `heap integration install claude` or `heap integration install opencode` for user hooks. Substitute `doctor`, `update` or `uninstall` for `install`. Keep CODEX_HOME and CLAUDE_CONFIG_DIR inside a user-owned HOME without group or other write access. Review approvals yourself. Installation does not demonstrate event delivery or model behavior. Set `HEAP_INTEGRATION_DISABLE=1` to suspend output. Start a new session when changing projects. Optional Bash or Zsh hints use `heap shell install --shell bash` and `heap shell uninstall --shell bash`. Custom ZDOTDIR is unsupported. See the [isolated acceptance exercise](PROJECT/EXTERNAL/README.md).

For Codex sessions that edit files, start at the registered business root with `codex -C /path/to/project`. On Linux, Codex CLI 0.180.0 in workspace-write mode can expose an empty read-only `.git` in a subdirectory. Heap stops discovery at that boundary. If a hook reports Private but a shell command reports unmanaged, check `heap probe` at the registered root before doing any work. Do not register the subdirectory again.

For OpenCode v2 on POSIX, run `heap integration install opencode` and restart the host. Heap owns one file at `$XDG_CONFIG_HOME/opencode/plugins/heap-private.js` (default `~/.config/opencode/plugins/heap-private.js`). Keep that directory inside HOME. Use `heap integration doctor opencode` to check ownership and freshness. After moving or upgrading Heap, run `heap integration update opencode`. A conflicting file or local edit stops replacement and removal. Save your edits separately and restore the exact managed file before retrying. Set `HEAP_INTEGRATION_DISABLE=1` before launch to suspend it, or run `heap integration uninstall opencode` and restart. Both leave private history intact.

In an external Private project the plugin gives the model a temporary phase and binding hint. Shell commands use the native session ID. Keep `heap` on PATH and verify `heap task current --source` before continuing. A new session needs an explicit task choice. Shared projects keep their project plugins. The user plugin targets the v2 session and tool APIs tested on 2.6.7. Use the CLI directly if hooks are unavailable.

Outside Git, review the listed files and run init again immediately after `git init`, before staging anything. Verify the exclusions with `git status -uall`. Ignore rules do not erase Git history or prevent forced staging. Review `.git/info/exclude` after uninstall before reusing these paths.

Use `heap init --frontend-tools impeccable,playwright` to generate `.heap/frontend-tools.md` with guidance, local evidence and gaps for selected tools. See `heap init --help` for all six choices. This option uses local specs and the native workflow. It installs nothing and leaves browser access for the agent to verify. If the guide already differs, Heap prints the new text for manual review.

## Project ideas

Use `heap todo add "Review keyboard shortcuts"` to record an idea without switching tasks. `heap todo` lists pending ideas. `heap todo done <id>` uses the full ID and keeps the entry in `heap todo list --all`. Handled ideas can include proposals you declined. Files in `.heap/todo/` can be shared through Git in ordinary projects. Heap never stages them during capture.

## Agent handoff

Run `heap handoff` to create `HANDOFF.md` in the current task. Fill in the progress, blockers, decisions, checks and next action. Update an existing note directly. Run `heap continue` to compare it with the current task and Git state. In a new session use `heap continue --task <directory-name>`. Neither command switches tasks. Verify the evidence before acting on any notes.

## Test scope

Set `testing_policy` in `.heap/config.yaml` to `normal`, `focused` or `skip`. For one task, use `python3 .heap/scripts/task.py testing --set focused`. Use `--set inherit` to restore project defaults. Run `python3 .heap/scripts/task.py testing` to inspect the effective choice and evidence. Add `--task <directory-name>` for an explicit task.

`focused` limits test writing and execution to the risks of the change. Reuse earlier results only while their scope and inputs still match. `skip` stops automatic test generation and execution. Record the reason with `python3 .heap/scripts/task.py testing --record skipped --reason "Documentation only"`. Use `passed` or `failed` for actual runs. The command records agent-reported results. Review, lint, type checks and external CI remain in effect.

## Fork review

From a complete Git checkout, run `heap fork init --base <fork-point> --upstream <local-ref>`. This uses refs already available locally. It does not fetch or merge. In an enabled project, the agent captures work at commit time. Use `heap fork capture --task <dir> --reason "Why this change matters"` to associate the current HEAD with a task. Earlier commits remain available for review.

`heap fork review` compares both sides and shows open items, local deletions and possible cross-file overlaps. Check callers, contracts and tests before deciding. Use `heap fork decide --help` to record proposals, approvals and outcomes separately. `heap fork sync-point --confirm` requires a current review with every item resolved. Inspection alone never advances the baseline. Keep manual notes separate from the numbered records in `.heap/fork/`.

## Task modes

Set `task_mode` in `.heap/config.yaml` or pass `--mode learning`, `--mode discussion` or `--mode creative` when creating a task. Development is the default. During planning use `python3 .heap/scripts/task.py mode --set discussion` to change the current task. Starting the task fixes its mode.

Use `python3 .heap/scripts/task.py mode` to see the steps. Keep exercises and mastery evidence, conclusions and disagreements, or creative iterations and review in the task’s `MODE.md`. The agent evaluates the content. Archive checks that required sections have been filled.

## Approved batches

An active agent can continue through a list of approved tasks. For example, replace these directory names and the approval reference with your own.

```sh
heap unattended init --task 12-24-api --task 12-24-docs --task 12-24-client \
  --depends 12-24-client:12-24-api --allow plan,implement,verify \
  --source "approved project brief, section 2" --scope "local changes only"
heap unattended next
```

Check the original approval, target and host permissions before acting. Use `begin` to claim a step and `finish` to record its evidence. These commands track work performed by the agent. They never run the steps or wake a stopped session. For verification, record the current outcome with `task.py testing`. A skipped check requires the skip policy and stays skipped.

Use `block` with a recovery condition to continue independent work. After interruption check actual effects before finishing a claim or recording a confirmed failure with `fail`. Use `resume` for a resolved blocker and `revoke` to end an approval. Keep credentials out of arguments, local checkpoints in `.heap/.runtime/unattended/` and handoffs. Local commit and archive require separate explicit approval. Use `--no-commit` for archive and journal scripts.

## Reuse a verified task

Run `heap blueprint draft --task 12-24-delivery --out draft.json` in the source project, substituting the archived task directory name. Repeat `--task` for more sources. Keep the draft local and outside version control. It contains source references.

Heap looks for list items under Workflow, Milestones, Acceptance, Architecture and Rationale headings in the task PRD, design and implementation notes. Private projects require explicit headings such as `## Blueprint Architecture`. Fill the gaps, check the suggested dependency order and enter independent delivery evidence in each `sources[].evidence`. Review every field for confidential information.

```sh
heap blueprint export draft.json --out bundle.json --reviewed
```

Copy only the reviewed bundle to the new project. There, run `heap blueprint import bundle.json --name orders`. Edit `.heap/blueprints/orders/plan.json` to match the new business. All milestones start incomplete. Plan changes invalidate earlier progress, so adjust the plan before recording results.

```sh
heap blueprint status orders
heap blueprint done orders m1 --evidence "Confirmed one receipt per order"
```

## uninstall

`heap uninstall` deletes the entire `.heap/` directory, including specs,
tasks, the todo inbox, fork decisions, blueprints, batch checkpoints, journals and memory. Back up anything you want to keep first.
It removes managed blocks from the root `AGENTS.md` and keeps platform files.
Review any remaining hooks that refer to scripts under `.heap/`.

## project fixtures

A fresh tmp dir for each [fixture](packages/cli/test/fixtures/project.ts).
Stage here means what's in the project before install, regardless of Heap task status.

| Stage | Starting state | Required outcome |
| --- | --- | --- |
| New | Empty directory | init creates a readable workflow and task directory |
| Planning | Only a PRD | keep the original requirements intact across both runs |
| In progress | Git commit, staged and unstaged edits to the same source file, untracked notes | keep `HEAD`, index entries and all original file contents intact |

## todo

The original ideas below have a narrower scope in some shipped commands.
Test policy controls verification scope, batches need an active agent,
and fork review and blueprint export require human decisions.

- [ ] fix upstream PRs and BUGs.
    - [x] OpenCode compatibility. see `TRELLIS_OPENCODE_MAJOR`
- [ ] pick some useful commits to impl.
- [ ] my changes
    - [x] switch the CLI to `heap` only
    - [x] `.trellis/` -> `.heap/`
    - [x] later, provide a migration guide and tool for existing Trellis projects
    - [x] trimmed the platform list down to a few built-in platforms: `codex`, `claude code`, `github copilot`, `opencode`, `deepseek harness`, `oh my pi`
- [ ] my designs
    - [x] impl `heap todo` to quick append/show some ideas while a task is in progress.
    - [ ] impl `trellis plus` [procedure](https://github.com/sparkuru/genshin/tree/main/tsuki/21-agent-skills/share/trellis-plus) into `heap init`
    - [x] better `heap init` UX
      - [x] keep legacy project-local Private installations free of automatic commits
      - [ ] the anonying `00-bootstrap-guidelines/`
      - [ ] `fronend` init: `awesome-design-md` + `impeccable` + `uiux-pro-max` + `gstack` + `browseros-neo` / `playwright`
    - [x] use `heap handoff` and `heap continue` to resume work across agents through a task-local `HANDOFF.md`
    - [ ] disable test process.
    - [ ] `unattended mode`
    - [ ] `fork mode`; keep a changelog of my changes automatically, when asked to sync upstream, use the changelog to decide what to keep, adapt or drop, and track what's left to do
    - [ ] blueprint; package a completed heap project into a reusable, distributable workflow template that other heap projects can use to define milestones, plan development, and track progress against a proven workflow.
- [x] impl `workflow mode`: learning, discussion, and creative work. each with its own process and completion criteria.

## refers

1. [upstream](https://github.com/mindfold-ai/Trellis.git), see [trellis v0.6.17 readme](./trellis-v0.6.17-readme.md)

## license

[AGPL-3.0](./LICENSE) and [COPYRIGHT](./COPYRIGHT), same as upstream.
