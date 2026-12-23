# 隔离会话和活动任务

候选维护工作。验证六平台真实会话标识，防止并行会话串用任务。

## 建议实现路径（待定）

核对 OpenCode shell.env、OMP、Codex 主会话和子进程，清理无依据变量，检查仓库与模板脚本一致性。

## 验收草案

- [ ] 同一工作区两个会话互不覆盖，显式上下文优先，未知身份不改写其他会话。
- [ ] 验证无身份、单一旧会话与显式继承三种场景，记录 CLI 和钩子的行为差异。

## 待决策 16

建议 CLI 和钩子都要求显式继承，代价是旧版单会话自动回退失效。是否保留 CLI 回退？

[集中决策](../12-23-heap-roadmap/decisions.md) · 来源 [08-05-opencode-shell-env](../archive/2026-12/08-05-opencode-shell-env/prd.md)、[08-05-purge-fake-env-names](../archive/2026-12/08-05-purge-fake-env-names/prd.md)、[08-05-session-identity-hardening](../archive/2026-12/08-05-session-identity-hardening/prd.md)、[08-05-session-identity-propagation](../archive/2026-12/08-05-session-identity-propagation/prd.md)、[09-09-codex-session-fallback-isolation](../archive/2026-12/09-09-codex-session-fallback-isolation/prd.md)
