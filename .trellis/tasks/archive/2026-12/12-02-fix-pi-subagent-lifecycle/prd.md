# 修复 Pi 子代理结束状态与进程生命周期

## 目标与优先级

P1：Pi 子代理异常退出时不能误报成功或倾倒原始事件流；进程、管道或后代进程不退出时调用需可控地结束。

## 来源与本地证据

- 上游：[issue #625](https://github.com/mindfold-ai/Trellis/issues/625)、[#626](https://github.com/mindfold-ai/Trellis/issues/626)、[#636](https://github.com/mindfold-ai/Trellis/issues/636)、[PR #652](https://github.com/mindfold-ai/Trellis/pull/652)；另外 [issue #662](https://github.com/mindfold-ai/Trellis/issues/662) 报告完成后长期等待。
- `packages/cli/src/templates/pi/extensions/trellis/index.ts.txt:1330` 把 assistant 文本记录为 finalText，`:1404` 有回退输出，`:1594` 在 child close 时处理退出码；本地尚未用真实子进程复现上游完整场景。
- #662 明确指出新版 Pi 的 `agent_end` 之后仍可能 retry，不能仅凭它提早认定彻底结束；需明确旧版兼容策略。

## 验收标准

- [x] 缺少终结事件、assistant error/abort 但退出码为零时报告失败；正常终结仅返回最终结果，错误输出有界且保留诊断。
- [x] 完成后子进程不退出、子进程退出而后代持有管道、取消及超时都有可验证的有界结束和清理策略，不把取消或失败伪装成成功。
- [x] 覆盖 retry/continuation、正常运行、旧版 Pi 兼容策略及 Windows 与 POSIX 平台差异；与 #652 的终态语义协调。Windows 清理后代仍无原生保证。
- [x] 使用不调用模型和网络的真实子进程测试，再以 `/tmp` 初始化项目执行可行的 Pi 回归；同步对应 dogfood 和模板。环境没有 Pi 命令，未进行真实提供商会话。
