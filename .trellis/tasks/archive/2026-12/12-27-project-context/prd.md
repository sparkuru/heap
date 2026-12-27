# Heap Project Context

## 目标与事实
让新会话即使没有活跃任务，也能说明项目目标、本副本职责、适用规则及其来源。MyTerm 文档副本需要保留稀疏检出，同项目开发副本不应继承文档限定。现有 mainline 仅记录阶段证据，无法代表用户意图（packages/cli/src/commands/project-stage.ts:82–113）。私有历史白名单遗漏 knowledge/AGENTS.md（packages/cli/src/templates/trellis/scripts/common/private_history_git.py:14–24）。其余现状和源码锚点见 research/storage.md 和 research/delivery.md。

## 需求与交付映射
- R1 · 12-27-context-storage · 统一上下文发现与私有历史。统一来源标识、安全读写、私有历史和旧文件兼容。
- R2 · 12-27-context-scope · 项目定位、工作副本与 Agent 指令。分离 PROJECT、WORKSPACE 和 AGENTS，支持无任务定位和副本隔离。
- R3 · 12-27-context-delivery · 上下文按需加载与宿主接入。让新会话和子代理发现适用指令，保留原有任务边界及机器接口。
- R4 · 12-27-context-catalog · 上下文文件目录与既有文档复用。覆盖 16 类上下文，共用已有 Spec、任务、规划和日志。
- R5 · 12-27-context-cli · Context 命令、初始化与诊断。提供来源可见的查询、维护和诊断入口，初始化可跳过。
- R6 · 12-27-context-memory · 决策、记忆与归档联动。提供可追溯的人工确认沉淀流程，避免静默写入及重复。

## 跨任务验收
1. R1–R2。Shared 复用原有文件，Private 不写业务树、索引、稀疏规则或 exclude。旧私有 AGENTS 可就地纳入历史并按路径恢复。两个副本共享项目知识，独立显示各自的工作边界。
2. R2–R3。无任务时能回答“这个工作区做什么”，缺资料则承认未知。切换任务、压缩恢复、子代理和禁用 Hook 均不误绑定。保持原 JSON、退出码和最小事件字段。
3. R4–R5。覆盖 AGENTS、DESIGN、ARCHITECTURE、REQUIREMENTS、SPEC、PLAN、TASKS、SECURITY、TESTING、CONTRIBUTING、DECISIONS、MEMORY、PROJECT、WORKSPACE、GLOSSARY、ROADMAP 共 16 类。能查询来源、按需查看、显式维护、诊断重复与不可读。跳过初始化引导不新增模板。
4. R5–R6。不能静默覆盖、公开或自动复制私有内容。归档后可由用户确认提炼记忆与决策，拒绝和重试安全。原任务、日志和规范各自保持权威。
5. 打包验收通过后更新本机 heap 并保留上一可用包。所有实施证据写回各任务。

## 不在范围
不改真实 MyTerm 文件，不强制迁移或自动导出私有文档，不改变宿主权限和原生指令优先级，不新建平行任务数据库，不要求每次注入全部正文，不推送远端。
