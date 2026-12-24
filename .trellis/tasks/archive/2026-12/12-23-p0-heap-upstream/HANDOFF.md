# 01 上游候选筛选 · 已归档

2026-12-24 用户确认重复打开 URL 来自上游，已从 Heap 移除。没有实施或验证该修复，不再等待复现。原始调查留在[研究记录](research/fork-review.md)。

四项候选已完成评估。仅适配目录路径展示，保留已有事件识别，暂缓缺少真实宿主验证的改动，不增加第二套插件入口。未推进完整同步基线。全路线图处置见[父任务](../12-23-p0-p5-heap-roadmap/prd.md)。

## 本轮验收记录

分支 heap/roadmap-p0，28d16e4c 完成目录路径显示。catrice p0-context-paths 首轮通过，100 项定向测试、lint、typecheck 通过。在 /tmp/heap01-accept.pol2z4 用本地 CLI 和 OpenCode v2 初始化，生成模块与源码逐字节一致，11 字节截断标题和提示均为 docs/nested/a.md，忽略 txt。Windows 用 win32 模拟，未实机运行。仅平台模板改变，未跑全套。
catrice 近一天本项目 worker 汇总为 29 个作业，51 轮已结束，最终 29 项通过，未遗留执行作业。最后两项为 p5-blue-runtime 和 p5-blue-preserve。P4 原会话 p4-mode-runtime 第三轮修正测试断言，发生在 P5 集成期间，未另开重叠 MA 计时间隔。继续时按用户规定使用 catrice 与显式 Codex 模型和强度，不递归派工。构建、lint、类型检查、C locale 套件及限制见[最终验收](../12-23-p5-heap-blueprint/verification.md)。中文 Git 诊断差异、六客户端实机覆盖与 Linux 迁移限制仍需注意。
