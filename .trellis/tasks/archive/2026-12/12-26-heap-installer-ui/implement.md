# Checks
- Reproduced with f2d25783aa4a at 72 columns. Input /tmp/badx then DEL redraws as > /tmp/bad.
- Catrice installer-ui-main owns installer UI and regression tests. Review output and scope independently.
- Test actual packed installer under isolated HOME with PTY, narrow terminal, plain output, pipe, JSON. Check lint, typecheck, root build, current and version.
- 777a6c8d。Catrice installer-ui-main 两轮 Codex gpt-6.3-astra medium。16 项回归通过（5 项 PTY），lint、typecheck、diff 和根构建通过。主控在 /tmp/heap-ui.oV0jSbcm 隔离 HOME 的 52 列 tmux 实测解压包，中文长路径退格、左移删除、确认页结果、默认取消无写入、管道及 JSON 验收通过。TERM=dumb 使用系统行编辑。
