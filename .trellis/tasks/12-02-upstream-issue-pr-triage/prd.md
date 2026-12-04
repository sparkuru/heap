# 上游 issue 与 PR 筛选

## 目标

检查 mindfold-ai/Trellis 的 issue 和 PR，与 heap 当前代码及已有 Trellis 任务对照，建立值得处理的修复和功能候选，并给出实施优先级。

## 背景与范围

2026-12-02 浏览上游 74 个开放 issue 和 22 个开放 PR 的标题，对所选候选及其关联 PR 深入核对；同时检索本地 12 个既有未归档任务及 231 个归档 task.json 和相关任务文档。完整筛查范围、代码证据、复现边界、非候选条目和上游原始链接记录在 [research/upstream-inventory.md](research/upstream-inventory.md)。

优先级综合考虑用户数据损失或误提交、任务状态损坏、主要平台工作流可靠性、适用范围与实现成本。P0 的添加平台和完整重新初始化问题已在隔离项目中复现，非强制更新实际覆盖了自定义配置；Pi 及部分生成模板问题仍需进一步运行验证。

## 子任务与建议顺序

| 顺序 | 优先级 | 子任务 | 理由与预估成本 |
| --- | --- | --- | --- |
| 1 | P0 | [重新初始化保护哈希基线](../12-02-preserve-init-hash-baselines/prd.md) | 可能导致自定义配置在 update 时遭覆盖；中 |
| 2 | P1 | [原子写入时保留文件元数据](../12-02-preserve-atomic-file-metadata/prd.md) | 已有 helper 可能继承不同 ACL、改变访问范围；大，需明确跨平台语义 |
| 3 | P1 | [限定归档自动提交范围](../12-02-scope-task-archive-commits/prd.md) | 其他已归档任务的改动可能被一起提交；中 |
| 4 | P1 | [评估生命周期 hook 信任边界](../archive/2026-12/12-02-assess-lifecycle-hook-trust/prd.md) | 评估、验证及文档修正已完成；运行时保护仍需独立设计 |
| 5 | P1 | [防止静默切换当前任务](../12-02-guard-active-task-switches/prd.md) | 错误会话指针可能使代理继续错误任务；中，涉及兼容性选择 |
| 6 | P1 | [修复任务树关联与过滤](../12-02-fix-task-tree-consistency/prd.md) | 已复现关系损坏及过滤遗漏；小至中 |
| 7 | P1 | [修复 hook 根目录解析](../12-02-fix-hook-root-resolution/prd.md) | Codex 子目录和 polyrepo 场景会丢失上下文；中 |
| 8 | P1 | [修复 Pi 子代理生命周期](../12-02-fix-pi-subagent-lifecycle/prd.md) | 失败误判、过量输出或长期等待；大，需协调终态和跨平台进程处理 |
| 新发现 | P1 | [支持生成的 OpenCode v2 插件](../archive/2026-12/12-03-support-opencode-v2-plugins/prd.md) | 已修复并归档，保留旧版 loader 支持 |
| 新发现 | P1 | [阻止远程规范追加穿越符号链接](../archive/2026-12/12-03-guard-remote-spec-symlinks/prd.md) | 已提交并归档；覆盖 init 和 registry update 的目标路径 |
| 9 | P2 | [忽略本地 hook 配置](../12-02-ignore-local-hook-config/prd.md) | 保护新项目中的机器本地配置；小，需兼顾升级 |
| 10 | P2 | [对齐研究代理指引](../12-02-fix-research-agent-guidance/prd.md) | 输出约束冲突及不可用的 Exa 引用；小至中 |
| 11 | P2 | [跟踪 monorepo 各包远程 spec 基线](../archive/2026-12/12-02-track-monorepo-spec-baselines/prd.md) | 已修复并归档；分别保护包级来源与全局 registry 更新 |
| 12 | P2 | [初始化时跳过通用 spec](../archive/2026-12/12-02-init-without-generic-specs/prd.md) | 已实现并归档，覆盖交互、非交互、重新初始化和更新 |
| 13 | P3 | [按任务选择 workflow](../12-02-task-specific-workflows/prd.md) | 满足不同工作流并行需求；大，涉及架构和兼容性决策 |

## 要求与验收

- [x] 记录可核验的上游链接、本地任务与代码证据、检查日期和范围。
- [x] 为独立候选建规划任务，说明问题、关联 issue/PR、已有任务边界、验收与待细化事项。
- [x] 给出按影响、风险及成本排序的建议，并指出未深入验证的内容。
- [x] 完成初始调研、任务建档与排序；初始筛查没有修改产品代码。
- [ ] 后续各子任务在实施前各自完成需要的产品决策、设计与执行计划；复杂任务需 `design.md`、`implement.md`，并遵守 Trellis 的实施审阅门槛。
- [ ] 每项修复使用 `/tmp` 的隔离项目、按问题设计的 `prd.md` 和 heap 的 `trellis init` 验证，再执行相关回归；按需使用 Codex、OpenCode 或 Claude Code。

## 不在本轮范围

不把上游 PR 直接视为已验证补丁，也不把全部未选 issue 标为已修复。用户已授权继承历史任务并按所选顺序参考上游推进工作；具体设计和验证归各子任务负责。
