# 01 上游修复与提交筛选 · 2026-12-24 历史交接

> 早期暂停已解除。当前恢复条件与执行进度见文末和[父任务](../12-23-p0-p5-heap-roadmap/prd.md)。

用户正在调整 Agent 协作模式，明确要求暂停新增开发、保留工作区、不提交、不归档、不启动下一项。等待用户恢复授权并先读届时的 AGENTS.md 和协作指令。暂停前的持续推进授权不能覆盖本次暂停。

## 现场

- 当前任务 `.trellis/tasks/12-23-p0-heap-upstream`，状态 in_progress，目标见 [PRD](prd.md)、[设计](design.md)、[实施步骤](implement.md)。一次操作只打开一次 URL，第二次主动操作仍生效。逐项筛选上游改动，保留 TRELLIS_OPENCODE_MAJOR。两项均未完成验收。
- 开发者 wkyuu。当前 Codex 会话 `codex_01a2a5d2-3f59-7841-b38e-7ba685446905`。由 main 的 162665eb 切出本地分支 `heap/roadmap-p0`，HEAD 264a1f79，仅有 origin，未 push、未开 PR。暂停时 index 为空。所有子代理已结束，测试进程均已收尾。
- 启动时已有的用户修改仍在工作区：`readme.md`（含 URL 待办、项目阶段说明等），未跟踪的 `packages/cli/test/commands/init-project-stages.integration.test.ts` 和 `packages/cli/test/fixtures/project.ts`（与 P2 有关）。此前仅分离提交了 README 中本轮的卸载和隔离说明。勿整文件暂存或清理用户修改。
- 本轮尚未提交的任务文件为本交接、`task.json`（记录当前分支）和未跟踪的 [候选分析](research/fork-review.md)。新工作区不会从 HEAD 自动获得这些内容。无未提交的本轮产品代码。不要把旧版已提交的交接当成最新现场。

## 调查和证据

1. [架构评估](../12-23-p0-p5-heap-roadmap/research/architecture.md) 覆盖 P0 至 P5 的依赖。Git 版本提交为 833a5846，首次 Heap 定制 f5832c4a 的实际父提交为 f089cb32，已含 PR 629。上次完整同步位置未知。不能把查看过的 PR 当成已同步。
2. URL 问题最早见 253780ef 的旧任务，1dc9b20c 调整路径。旧 PRD 已缺具体入口。查过 README 历史、任务、日志、上游清单、OpenCode 兼容材料和 GitHub issues。CLI 源码没有定位到 openUrl、xdg-open、window.open 或 webbrowser 调用。Pi 双注入和 OpenCode 命令重名均不能证明重复打开 URL。没有复现、未改打开逻辑，不能宣称修复。
3. [旧筛选清单](../archive/2026-12/12-02-upstream-issue-pr-triage/research/upstream-inventory.md) 覆盖当时 74 个 issue 和 22 个 PR。本轮选取其中四项复核 GitHub PR 说明、当前 fork 代码及 PR 674 补丁。具体 head、来源、冲突和成本见候选分析。尚未拉取合并或运行上游分支，没有更新同步基线。
4. 已有 fee195f0 (PR 563) 通过 messages.transform 注入，2d2780f0 支持 OpenCode v1/v2，1f3c1270 限定研究输出到活动任务。不要重复移植。12 月 2 日的旧批次已关闭，不重新打开。

## 暂停前已提交的修改和检查

| 提交 | 内容与验收证据 |
| --- | --- |
| 14f260a4 | 架构评估和 01 初始记录。OpenCode v2 与 research-guidance 两套测试 22 项通过，只证明兼容基线。 |
| 4be0599b、c0555047 | 15 已实现并归档。CLI 帮助、uninstall.ts 和测试修正文件占位、确认期间替换目录及孤立 END 标记。安装更新 130 项、卸载 32 项通过。临时项目六平台及自定义文件哈希、AGENTS.md 块外字节保持一致。最后一次目录检查后仍有并发窗口。见 [15 验证](../archive/2026-12/12-23-p0-heap-platforms/verification.md)。 |
| a4a3a052、47ad569d | 16 已实现隔离并归档。修改 Python active_task.py、共享钩子、OpenCode、OMP 模板、仓库副本和测试。旧接口保留但不借用唯一会话。临时六平台项目中 alpha/beta 交错 create/current/finish，无身份不能读写唯一旧会话。见 [16 验证](../archive/2026-12/12-23-p0-heap-sessions/verification.md)。 |
| 264a1f79 | 记录 [迁移范围](../archive/2026-12/12-23-p1-heap-migration/prd.md) 和 [Fork Mode 意图及验收](../archive/2026-12/12-23-p4-heap-fork/prd.md)。仅需求确认，尚未实施 P1 或 P4。 |

16 定向测试、ESLint、tsc、差异检查通过。完整 pnpm test 在中文 Git 环境下 3 项失败，涉及 template-fetcher 的 missing ref 分类与 regression 中两项 gitignore 英文提示。切换 C locale 后三项通过。补旧插件兼容方法后执行 `LC_ALL=C LANGUAGE=C pnpm test`，core 342 通过、1 跳过，CLI 1993 通过。中文诊断差异仍在。临时日志 /tmp/heap16-suite.log、/tmp/heap16-final.log 可能被系统清理。当前 Codex 为真实会话，其他宿主采用历史证据和测试，Copilot、dsh、omp 本机缺少原生 CLI。未声称六宿主都实测。

## 决策与恢复顺序

1. 先等用户确认协作模式和恢复时机。恢复后核对 `git status --short -uall`、`git diff --cached --stat`、`git log -6 --oneline`、`python3 .trellis/scripts/task.py current --source`。新会话不会自动继承旧指针，需要时显式绑定同一个 01，避免重建任务。检查用户是否已答复下列问题。
2. URL 仍需原始操作、平台版本、目标地址或日志。先定位发起者，再记录一次操作和第二次主动操作的实际打开次数。避免全局去重吞掉后续操作。不能复现时继续标记未验收。
3. 上游同步范围待用户确认。建议仅适配 PR 674 的 Windows 目录显示路径，PR 644 可选本地事件回放，PR 604 搁置待 OMP 实测，PR 594 本批不引入。用户尚未批准任何一项。确认后按批验证，记录每项处理、意图、依赖和未决事项。用户要求长期由 Heap 补充 Git 无法表达的决策与功能关系，换 Agent 后可接续。禁止凭检查快照推进同步基线。
4. P1 已确定只提供 heap 命令和 .heap/ 项目目录，迁移支持 v0.6.17 及当前 fork，备份可回滚。包名、环境变量、配置键是否一起改名仍待决定。初查 CLI 源码除历史迁移清单外有 144 个文件引用 .trellis，core 有 5 个，不能只改路径常量。本轮尚未激活 P1。

## 历史入口

- [父任务](../12-23-p0-p5-heap-roadmap/prd.md) 和 [决策表](../12-23-p0-p5-heap-roadmap/decisions.md)。父任务末尾为按时间追加的进度，当前以本交接和实际指针为准。
- [wkyuu 历史日志](../../workspace/wkyuu/journal-1.md) 的 Session 8–12 涵盖本地钩子、研究指引、OpenCode v2、包规范和上游收尾。当前会话未另写 journal。
- [旧批次最终交接](../archive/2026-12/12-02-upstream-issue-pr-triage/handoff-upstream-work.md) 和 [OpenCode v2 验证](../archive/2026-12/12-03-support-opencode-v2-plugins/verification.md)。

## 2026-12-24 恢复后状态（优先于上文暂停说明）

用户已恢复授权。分支 heap/roadmap-p0，28d16e4c 完成目录路径显示。catrice p0-context-paths 首轮通过，100 项定向测试、lint、typecheck 通过。在 /tmp/heap01-accept.pol2z4 用本地 CLI 和 OpenCode v2 初始化，生成模块与源码逐字节一致，11 字节截断标题和提示均为 docs/nested/a.md，忽略 txt。Windows 用 win32 模拟，未实机运行。仅平台模板改变，未跑全套。

旧任务和可用的本项目对话只指向原任务，无可操作的触发记录。URL 为 pending reproduction，需要平台、操作、目标或可区分两次打开的日志。收到证据后在入口验证两次独立操作。保持 01 未归档，不推进完整同步基线。用户 README 与两份测试仍未暂存。下一项为 P1 identity，包名和升级策略见父任务决策。

## 2026-12-24 集成验收后 · 以本节为准

当前会话已重新绑定 01。目标仍为定位一次操作重复打开 URL 的真实发起入口。四项候选已评估，无追加同步授权需求。唯一阻塞是缺少可复现的原始操作，不是方案待定。需要触发平台、版本、操作、目标或可区分两次调用的脱敏日志。取得其中的有效线索后先复现，再按入口处理，验证第二次主动操作仍生效。不添加全局去重，不重跑旧筛选，不推进同步基线。

[父任务进度](../12-23-p0-p5-heap-roadmap/prd.md) 保留每项提交、设计与 verification.md。P1 产品命名和迁移、P2 初始化、P3 日常流程、P4 Fork 和模式、P5 批次和蓝图均已归档。本仓库仍由原 Trellis 管理。产品只用 heap 和 .heap，旧配置键及全局频道和恢复路径保留，自升级和网络版本探测暂停。重大调整按[决策记录](../12-23-p0-p5-heap-roadmap/decisions.md)及用户新指示处理。

分支 heap/roadmap-p0，集成验收时代码至 15dce42f。仅本地提交。用户 readme.md 和两份初始化测试保持未提交，详见上文。父任务与 01 保持 in_progress。交接后重新核对分支、索引、会话身份和实时授权。

catrice 近一天本项目 worker 汇总为 29 个作业，51 轮已结束，最终 29 项通过，未遗留执行作业。最后两项为 p5-blue-runtime 和 p5-blue-preserve。P4 原会话 p4-mode-runtime 第三轮修正测试断言，发生在 P5 集成期间，未另开重叠 MA 计时间隔。继续时按用户规定使用 catrice 与显式 Codex 模型和强度，不递归派工。构建、lint、类型检查、C locale 套件及限制见[最终验收](../archive/2026-12/12-23-p5-heap-blueprint/verification.md)。中文 Git 诊断差异、六客户端实机覆盖与 Linux 迁移限制仍需注意。无需因等待复现重复执行回归。
