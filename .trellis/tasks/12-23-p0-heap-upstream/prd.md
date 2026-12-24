# [P0] 上游修复与提交筛选

解决 URL 重复打开问题，筛选对 Heap 有价值的上游变更。

## 建议实现路径（待定）

按触发入口记录一次操作的打开次数，区分重复注册和重复调用。按问题、依赖和六平台适用性评估候选提交。

## 验收草案

- [ ] 一次操作只打开一次，下一次主动操作仍有效。
- [x] 每个候选有来源、采纳或拒绝理由和回归证据，保留 TRELLIS_OPENCODE_MAJOR 兼容行为。

## 当前状态

URL pending reproduction。已按本地清单完成四项筛选，见 [结果](research/fork-review.md) 和 [验证](HANDOFF.md)。

[集中决策](../12-23-p0-p5-heap-roadmap/decisions.md) · 来源 [README](../../../readme.md)
