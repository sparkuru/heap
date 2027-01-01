# 宿主侧只读 startup 与真实 Codex 验证

## Goal

隔离验证真实 Hook 获取会话上下文的可靠性和开销，比较轻量提示与完整查询，提出集成建议。

## Requirements

- 仅研究和隔离原型。关联 12-25-codex-subdir，保留原批次阻塞。不修改产品、真实配置或业务仓库。
- 宿主按本轮事件目录和会话查询，核验前后身份，不扩大权限。保留原生信任审批，不把历史提示作为凭证。

## Acceptance Criteria

- [x] 比较模拟事件与真实 Codex 收到的内容，区分绑定提示、完整规则和命令时身份。
- [x] 对照两种模式、无绑定、跨会话、真实 Git 边界和失效指针，记录未覆盖场景。
- [x] 量化开销，提出按需加载、降级、跨宿主及正式实施建议。

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
