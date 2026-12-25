# Heap 实机测试样本

在 Heap 仓库根目录执行。首次使用或改动源码后先运行 `pnpm build`。需要 Bash、Git、Node.js、Python 3 和已登录的 Codex CLI。仅 HANDOFF 默认需要支持 Codex Worker 的 Catrice。

```bash
./PROJECT/prepare                # 默认 FULL，打印临时路径及下一条命令
./PROJECT/prepare --list         # 列出样本
./PROJECT/prepare FORK           # 只准备 Fork 场景
```

按输出进入临时项目，执行 `./start`。也可直接运行：

```bash
project=$(./PROJECT/prepare FULL) && cd "$project" && ./start
```

在 Codex 界面选择模型后，输入：

> 读取 PROMPT.md，开始任务

启动器不指定模型，也不发送消息。参数会原样追加给 Codex，例如 `./start -m gpt-6.3-astra '读取 PROMPT.md，开始任务'`。如需改需求，在发送消息前修改临时副本。

## 两类测试

P11 外置 Private 单独运行 `python3 -I PROJECT/EXTERNAL/verify.py`。先构建，再按[外置样本说明](EXTERNAL/README.md)区分 CLI、独立 Clone 和真实宿主结果。旧 PRIVATE 仅用于已有项目内标记的兼容验收。

[完整体验 FULL](FULL/PROMPT.md) 使用原来的[《上次是什么时候？》](FULL/prd.md)。先让第一次使用 Heap 的开发者自主完成项目，记录自然发现的入口，再读取 [COVERAGE.md](FULL/COVERAGE.md) 补测。不要提前把清单发给模型。覆盖所有功能组不代表所有操作都能通过，依赖真实宿主、旧版工具或额外授权的项目要单列。

专项只运行所选场景。每个目录有独立的 prd.md 和 PROMPT.md。除 FULL、HANDOFF、CLONE 外，prepare 会在临时 Prompt 前拼入 [COMMON.md](COMMON.md) 的共同边界和验收要求。

| 样本 | 验收重点 |
| --- | --- |
| [CLONE](CLONE/PROMPT.md) | A 提交半成品，B 在独立离线仓库从项目入口接续 |
| [INIT](INIT/PROMPT.md) | 不同项目阶段、六平台、前端配置、重复初始化、更新与卸载 |
| [PRIVATE](PRIVATE/PROMPT.md) | 本地排除、已跟踪配置和私有数据保护 |
| [MIGRATE](MIGRATE/PROMPT.md) | 旧项目迁移、冲突与回滚 |
| [RESTORE](RESTORE/PROMPT.md) | 临时移除及完整恢复 |
| [TASK](TASK/PROMPT.md) | 父子任务、上下文、指针、重命名及归档 |
| [TODO](TODO/PROMPT.md) | 想法收件箱与活动任务隔离 |
| [HANDOFF](HANDOFF/PROMPT.md) | 借物登记、Hook、两个真实会话、交接和任务隔离 |
| [WORKFLOW](WORKFLOW/PROMPT.md) | 模板、模式、任务快照和各模式完成条件 |
| [TESTING](TESTING/PROMPT.md) | 证据复用、失败、修复和跳过 |
| [UNATTENDED](UNATTENDED/PROMPT.md) | 批次阻塞、领取、恢复、重试及撤销 |
| [FORK](FORK/PROMPT.md) | 本地分叉、审查、决策和同步点 |
| [BLUEPRINT](BLUEPRINT/PROMPT.md) | 草稿审阅、跨项目复用和依赖顺序 |
| [MEM](MEM/PROMPT.md) | 合成会话的检索、提取和消息计数 |
| [CHANNEL](CHANNEL/PROMPT.md) | 隔离的本地频道、消息及线程 |

## 现场与证据

每次 prepare 新建独立目录。start 初始化 Git，只有 HANDOFF 预装 Heap，让首次输入即可检查 UserPromptSubmit。该场景请先检查项目配置和 /hooks，自行决定是否信任和批准，必要时退出并再次运行 ./start。新窗口保留项目文件，初始提示与手工加载分别记录。HANDOFF 默认使用两个 Codex Astra Low 作业，会产生额外用量。

Heap 命令链接到当前仓库构建，测试期间不要重建。结果保存在临时项目的 HEAP-FEEDBACK.md 和 ACCEPTANCE.md。需要保留时请在系统清理 /tmp 前另存。再次测试请重新 prepare。

## 双开发者离线接续

执行 `project=$(./PROJECT/prepare CLONE) && cd "$project" && ./start`，自行选模型。仅 A 使用显式 ../bin/heap。提交后由 ../peer clone 建立同级 B，../peer probe 检查来源，../peer run 命令及参数在 B 内执行。B 的报告保留在同级 B 目录，汇总在 project。详见 [验收步骤](CLONE/COVERAGE.md)。

隔离助手面向 Debian Linux，需要 /usr/bin 下的 Git、Python 3、Bash、基础命令、ldd、Bubblewrap（允许挂载和 PID 命名空间）及 libseccomp.so.2。Node.js 仅供 A 使用。B 仅映射基础工具、所需动态库和 Python 标准库。probe 检查 node、nodejs、包管理器和 Node 运行库不可见，项目入口须在此环境以纯 Python 运行。禁止套接字，缺前提即阻塞。仅用于本轮合成项目，不能替代不可信代码安全审查。同会话模拟两个开发者，不能证明新模型自动恢复上下文。
