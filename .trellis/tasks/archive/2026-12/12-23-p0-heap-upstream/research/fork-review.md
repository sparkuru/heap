# 2026-12-24 · 首次定制与四项候选

版本提交 833a5846 后还有 e77ae89f、36292d64 和合并 PR 629 的 f089cb3286071199e84118dee86b6d76aab032f1。后者是 Heap 首次定制 f5832c4a 的父提交，package.json 仍为 0.6.17。git log --first-parent --merges 在此后未显示合并，不能据此排除选择性移植。上次完整同步位置未知。本次只检查旧清单中的四项，不推进同步基线。

## 需要保留的意图

- f5832c4a 和 AGENTS.md 记载删除贡献指南与 CLAUDE.md 等上游资料，保留历史 README。上游后续维护同名文件时先核实是否仍适用。
- a716e51a、deafc45d、c5f174c5 分别保护 init 基线、替换元数据和归档提交范围。见 12-02-upstream-issue-pr-triage/handoff-upstream-work.md。PR 629 解决移走路径问题，不替代提交范围保护。
- 2d2780f0 保留 OpenCode 双版本和显式选择。d8f5fd13 保留 Codex 模型覆盖。f59332e5 将内置平台缩至六个，停用平台仍保护用户数据。
- [15](../../archive/2026-12/12-23-p0-heap-platforms/verification.md) 4be0599b 和 [16](../../archive/2026-12/12-23-p0-heap-sessions/verification.md) a4a3a052 分别限定卸载所有权和会话边界。任何上下文优化都要避免串用任务。

## 决策表

来源为 [12 月 2 日清单](../../archive/2026-12/12-02-upstream-issue-pr-triage/research/upstream-inventory.md) 中仅按标题筛选的四项。逐项核对 GitHub PR 说明与本地代码。成本包含验证，判断仅针对所列 head。未运行上游分支。

| 来源 | 上游目的 | 本地证据与冲突 | 备选、建议与成本 |
| --- | --- | --- | --- |
| PR 674 19266dae2 | 统一 Windows 展开目录后的显示路径 | 双方修改 opencode/lib/trellis-context.js。本地 materializeDirectory 用 join，测试要求 refdir/a.md。会话隔离逻辑独立 | 建议只适配展示路径，保留文件访问和本地隔离逻辑。维持原状会在 Windows 生成反斜杠。低，目录截断测试和 Windows 路径模拟 |
| PR 644 0d6e843a0 | 回放 Claude 不同版本 Task/Agent 事件，防止工具名变动导致静默失效 | shared-hooks 已识别两种名字，16 新增身份约束。上游外部 CI 与本地测试依赖不同 | 建议先保留现有测试，缺口可用脱敏本地事件补齐。直接引入可复用样本但需维护外部依赖。中，三版回放与负例 |
| PR 604 e9bc62192 | 保持 OMP 缓存前缀，减少任务更新后重复计费 | OMP context 会刷新原消息。若追加保留旧任务内容，切换任务后可能出现过期指令 | 建议搁置。保留刷新保障时效，代价是可能降低命中率。高，需真实宿主测缓存、切换和压缩 |
| PR 594 56f6e4540 | 通过可选插件减少每仓库重复审批 | 本地 Codex 配置器写入项目钩子，插件与现有入口可能重复注册。无证据表明它导致 URL 问题 | 建议本批不引入。保留本地安装会重复审批，但避免第二种安装和卸载契约。高，需验证权限、共存和迁移 |

## 历史调查（已排除，不再跟踪）

253780ef 的旧 12-23-heap-upstream/prd.md 首次记录时就缺入口，1dc9b20c 移至 P0。README 中对应行属于启动时未提交修改。回查任务、journal、12-02 清单及 12-03 OpenCode 兼容材料，未找到具体 URL 或操作。上游 issues 搜索 opens twice、打开两次、browser duplicate、URL twice 也未定位入口。447c8094 是 Pi 上下文重复，f968c5c8 是 OpenCode 命令重名。两者均不足以说明浏览器被打开两次。

## 本批结果

仅适配目录路径展示，验证见 HANDOFF.md。Claude 事件沿用现有双名称识别，未接入新 CI。OMP 暂缓至真实宿主能验证切换、压缩及缓存效果。Codex 不增加第二套插件安装入口。后三项无代码变更，也未运行候选分支。
