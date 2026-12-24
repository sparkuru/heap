
engineering an engineering project like a heap management.

fork from [mindfold-ai/Trellis](https://github.com/mindfold-ai/Trellis.git) v0.6.17.

## architecture

`trellis init` uses the CLI templates to set up a project. Coding agents
read the project workflow and specs, then record progress in the same project.

```text
packages/cli/src/             # Heap source
├── cli/                      # register commands and flags
├── commands/                 # run init, update and uninstall
├── configurators/            # set up the workflow and selected platforms
└── templates/                # files shipped with the CLI

your-project/                 # after init, with Codex as an example
├── .codex/                   # platform-specific instructions and hooks
└── .trellis/                 # shared across agents
    ├── workflow.md           # how to work on a task
    ├── spec/                 # project conventions
    ├── scripts/              # manage tasks and session context
    ├── tasks/                # requirements, plans and archived tasks
    └── workspace/            # developer journals
```

## Workflows for individual tasks

Save a marketplace workflow as a reusable definition without changing the project default, then choose it when creating a task:

```sh
trellis workflow --template tdd --save-as test-driven
python3 ./.trellis/scripts/task.py create "Add feature" --description "Implement the feature" --workflow test-driven
```

Definitions can also be authored as `.trellis/workflows/<name>.md`.

A task gets its own `workflow.md` copy, so editing or deleting the definition affects new tasks only.

Tasks created without `--workflow` use `.trellis/workflow.md`.

When a shell has no Trellis session identity, 
select the task explicitly with `python3 ./.trellis/scripts/get_context.py --mode phase --task <task-path>`.

Task workflows use Trellis's existing task statuses and phase-heading syntax;
they provide guidance rather than a separate executable state machine.

## todo

- [ ] fix upstream PRs and BUGs.
    - [x] OpenCode compatibility. see `TRELLIS_OPENCODE_MAJOR`
- [ ] pick some useful commits to impl.
- [ ] my changes
    - [x] `.trellis/` -> `.heap/`
    - [ ] a migration tool to upgrade existing `.trellis/`
    - [ ] trimmed the platform list down to a few built-in platforms: `codex`, `claude code`, `github copilot`, `opencode`, `deepseek harness`, `oh my pi`
- [ ] my designs
    - [ ] impl `trellis todo` to quick append/show some ideas while a task is in progress.
    - [ ] impl `trellis plus` [procedure](https://github.com/sparkuru/genshin/tree/main/tsuki/21-agent-skills/share/trellis-plus) into `trellis init`
    - [ ] better `trellis init` UX
      - [ ] keep project history local with `heap init --private` and disable automatic commits
      - [ ] the anonying `00-bootstrap-guidelines/`
    - [ ] use `heap handoff` and `heap continue` to resume work across agents through a task-local `handoff.md`
- [ ] impl `workflow mode`: learning, discussion, and creative work. each with its own process and completion criteria.

## refers

- [upstream](https://github.com/mindfold-ai/Trellis.git), see trellis v0.6.17 [readme](./trellis-v0.6.17-readme.md)

## license

[AGPL-3.0](./LICENSE) and [COPYRIGHT](./COPYRIGHT),
same as upstream.
