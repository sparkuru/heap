# 限定 task archive 自动提交范围

## 目标与优先级

P1：归档当前任务时，只暂存和提交本次归档实际涉及的任务文件，避免夹带其他已归档任务的修改。

## 来源与本地证据

- 上游：[issue #630](https://github.com/mindfold-ai/Trellis/issues/630)、[PR #649](https://github.com/mindfold-ai/Trellis/pull/649)，截至 2026-12-02 均开放。
- `.trellis/scripts/common/safe_commit.py:144` 和对应的 `packages/cli/src/templates/trellis/scripts/common/safe_commit.py` 在指定任务名时仍将整个 `.trellis/tasks/archive` 加入路径；隔离目录调用该 helper 已确认结果为整个 archive。
- 已有归档任务 `.trellis/tasks/archive/2026-05/05-13-fix-auto-commit-gitignore-bleed-273/prd.md` 曾处理类似问题；当前发现的是其他已归档任务仍被一并包含的剩余边界，不能当作全新历史问题。

## 验收标准

- [x] 临时 Git 仓库中保留其他已归档任务的未暂存及已暂存修改，归档指定任务后，自动提交只包含其源路径、实际归档目的地及必要的父子关系变更；无关修改和索引状态保留。
- [x] 覆盖跨月目录、父任务含子任务、忽略规则与已跟踪文件删除；禁止通过强制添加绕过忽略规则。
- [x] 仓库运行时脚本与生成模板保持一致；从 `/tmp` 的 `trellis init` 项目复现并回归，附自动化 Git 仓库测试。
