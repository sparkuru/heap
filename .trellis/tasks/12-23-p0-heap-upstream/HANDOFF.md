# 01 暂停 · 2026-12-24

基线 162665eb，仓库仅配置 origin。README 未注明 URL 与触发操作。检索 CLI 源码未找到 openUrl、xdg-open、window.open 或 webbrowser 入口。等待复现及候选范围，不能据此排除插件或外部应用。恢复时先记录平台版本、具体 URL、操作和次数。

本地已合入的相关候选（不重复移植）：
- fee195f0 (#563) 保留 messages.transform 注入，避免污染 TUI 历史。
- 2d2780f0 保留 v1/v2 事件选择与 TRELLIS_OPENCODE_MAJOR，适用于六平台中的 OpenCode。
- 1f3c1270 保留研究材料随当前任务存放，支持后续交接。

在 packages/cli 运行 vitest run test/templates/opencode-v2.test.ts test/templates/research-guidance.integration.test.ts，22 项通过。仅为当前版本兼容基线，URL 验收未完成。12-02 已归档批次保持关闭。
