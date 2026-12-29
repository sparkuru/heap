# P4.2c 工作区发现规则 · 实施计划

1. 核对审批、任务绑定、依赖、相关规范和测试策略。由 MA 按 catrice 当前配置派工，SA 负责实现、测试代码和修复，MA 独立验收。
2. 先归一化包候选与来源，接入受限读取和冲突检查，再复用初始化确认与逐包模板。对照 project-detector.test.ts、private-init-plan.test.ts、init-extension-specs.test.ts。实测包目录变更、内置来源同时命中、退出及注销后的包上下文。
3. 在隔离用户目录及临时 Git 仓库准备 prd.md，验证首次、重入、取消和失败路径。检查 Private 外部知识、业务文件、暂存与忽略项。涉及宿主行为时按需用真实 CLI 验证。拒绝加载未知代码，不操作远端。
4. 同步修改的规范和涉及的生成模板，运行相关定向测试、pnpm lint 和 pnpm typecheck。仅共享模块改动时复用提交钩子的全套测试。失败保留旧快照与用户资料，由原作业返工。记录验收证据，按审批范围提交、归档。

## 按需读取

实施和审查前直接完整读取 .heap/spec/cli/backend/ 下的 platform-integration.md、script-conventions.md，避免自动注入截断。
