
engineering an engineering project like a heap management.

fork from [mindfold-ai/Trellis](https://github.com/mindfold-ai/Trellis.git) v0.6.17.

## OpenCode compatibility

The generated plugins support OpenCode v1 and v2. After updating Trellis in an
existing project, resolve any plugin files reported as modified by you; update
preserves those files. The plugins normally detect the running OpenCode version
automatically. If detection is unavailable, such as when running OpenCode from
source with Bun, set `TRELLIS_OPENCODE_MAJOR` to `1` or `2` in the environment
that starts OpenCode. Without a recognized version, Trellis uses the v1 entrypoint.

## todo

- [ ] fix upstream PRs and BUGs.
- [ ] pick some useful commits to impl.
- [ ] my changes
    - [ ] `.trellis/` -> `.heap/`; then a migration tool to upgrade existing `.trellis/`.
- [ ] my designs
    - [ ] impl `trellis todo` to quick append/show some ideas while a task is in progress.
    - [ ] impl `trellis plus` [procedure](https://github.com/sparkuru/genshin/tree/main/tsuki/21-agent-skills/share/trellis-plus) into `trellis init`
    - [ ] better `trellis init` UX
    - [ ] MCPs
    - [ ] IAC (Inter-Agent Communication), for example, some works codex wont do, then request codex design the handoff, another agent will continue.
- [ ] impl `workflow mode`: learning, discussion, and creative work. each with its own process and completion criteria.

## refers

1. upstream, https://github.com/mindfold-ai/Trellis.git, see trellis v0.6.17 [license](./0.6.17-readme.md).

## license

[AGPL-3.0](./LICENSE) and [COPYRIGHT](./COPYRIGHT), same as upstream.
