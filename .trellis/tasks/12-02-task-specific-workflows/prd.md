# 按任务选择可复用 workflow

## 目标与优先级

P3：探索在同一项目中为不同任务选用并持久化各自 workflow，使 feature、bugfix 等任务可以并存，不必反复替换项目级 workflow。

## 来源与本地证据

- 上游：[issue #666](https://github.com/mindfold-ai/Trellis/issues/666)，截至 2026-12-02 没有链接的 PR。
- `packages/cli/src/commands/workflow.ts` 管理项目级 workflow 文件；`packages/cli/src/templates/trellis/scripts/common/workflow_phase.py` 读取项目 workflow。当前 `task.py create --help` 没有 task workflow 选择参数。
- 已归档的 `.trellis/tasks/archive/2026-05/05-15-workflow-marketplace-feature-flag` 研究过 workflow 模板，后续设计必须先复用并核对该任务的实际完成范围。

## 验收标准

- [x] 先形成设计与产品选择：workflow 选择入口、任务绑定与版本、继承项目默认、已有任务回退、更新和删除行为，见 [design.md](design.md)。
- [x] 可通过可复用本地定义选择任务 workflow，也可将 marketplace workflow 保存为定义而不改项目默认；来源更新或删除后，已有任务继续使用自己的快照。
- [x] 同项目的两个任务可选择不同 workflow，切换、续接、phase/context 读取和重启仍遵循各自绑定；旧项目及旧任务保留现有行为。不得在会话不匹配时借用其他任务。
- [x] 缺失、损坏或不安全的定义和绑定有可见错误，拒绝覆盖既有任务内容；适当覆盖路径、符号链接和其他无效参数。
- [x] 在 `/tmp` 初始化项目验证创建、切换、重启及更新；覆盖 hook、脚本和平台上下文的兼容性，记录未实测的平台。

## 待细化

此功能跨任务元数据、workflow 解析与平台上下文，工作量和迁移风险均高；设计选择和验证边界须与实现一起保留，遵循用户已授权的持续实施流程。
