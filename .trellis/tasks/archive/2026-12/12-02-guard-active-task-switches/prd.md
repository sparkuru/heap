# 防止静默切换当前任务

## 目标与优先级

P1：同一会话已有未完成任务时，新建或启动其他任务不得无声替换当前任务指针。

## 来源与本地证据

- 上游：[issue #511](https://github.com/mindfold-ai/Trellis/issues/511)、[PR #654](https://github.com/mindfold-ai/Trellis/pull/654)。
- `.trellis/scripts/common/task_store.py:631` 默认自动激活新任务；`.trellis/scripts/task.py:257` 直接写活动任务。隔离会话中先启动 A 再默认创建 B，指针由 A 变为 B。
- 已归档的 `.trellis/tasks/archive/2026-08/08-01-pi-concurrent-session-isolation/prd.md:43` 明确把平台无关的 #511 保护排除在外；本任务不是 Pi session 隔离的重复。

## 验收标准

- [x] 已有 planning、in-progress 或其他约定的未终结任务时，创建另一任务默认保留原指针；明确的切换操作可正常切换。
- [x] 启动不同任务发生冲突时不改变旧指针或两个任务状态，显式切换与重新启动同一任务的行为清晰可见。
- [x] 覆盖无会话标识、无当前任务、旧指针无效、多会话隔离和原有 `--no-start`；同步生成模板和本地运行脚本。
- [x] 使用 `/tmp` 项目和实际 `trellis init` 验证报告中的 create/start 场景，并运行 session 和 task 回归测试。

## 待细化

使用 `task.py start <dir> --switch` 显式切换；仅 `completed` 和 `done` 是终结状态，未知或损坏状态保守保护。独立会话不互相影响，同一会话的并发写入仍有竞争窗口，详见 [design.md](design.md) 和 [verification.md](verification.md)。
