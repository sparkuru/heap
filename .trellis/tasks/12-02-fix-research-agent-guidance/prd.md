# 对齐研究代理的输出与工具指引

## 目标与优先级

P2：研究代理能够把结果持久化到任务目录，并基于当前平台可用工具检索，而不是受到相互矛盾或指定不存在工具的指引。

## 来源与本地证据

- 上游：[issue #634](https://github.com/mindfold-ai/Trellis/issues/634)、[PR #651](https://github.com/mindfold-ai/Trellis/pull/651)；[issue #672](https://github.com/mindfold-ai/Trellis/issues/672)、[PR #673](https://github.com/mindfold-ai/Trellis/pull/673)。
- `packages/cli/src/templates/shared-hooks/inject-subagent-context.py:808` 禁止修改任何文件，但 `packages/cli/src/templates/claude/agents/trellis-research.md:15` 要求把研究写入任务的 research 目录。
- OpenCode 的三个 agent 模板及 `packages/cli/src/templates/opencode/plugins/inject-subagent-context.js:207` 仍引用 Exa；上游报告说明这会造成无效工具指引，但不等同于 OpenCode agent 注册失败。

## 验收标准

- [x] 有有效任务时研究提示允许写入该任务的 research 目录并禁止其他写入；无任务时不猜测输出位置。提示是约定，实际隔离依赖平台权限。
- [x] 未配置 Exa 时 OpenCode 研究提示和权限不依赖该服务；保留其他既有权限并遵守用户策略。未进行真实 MCP 提供商端到端调用。
- [x] 覆盖共享 hook、Claude 与 OpenCode 的模板及生成结果；仓库本地 OpenCode v2 适配与生成模板的既有差异已保留。
- [x] 在 `/tmp` 初始化项目，使用真实 hook 与模拟平台事件验证 research 分发和生成文本，并执行回归。生成的 OpenCode v1 插件不支持 v2，另行跟进；本机 v2 服务在沙箱内因监听 `EPERM` 无法启动。
