# 外置私人项目验收

在源码仓根运行 `python3 -I PROJECT/EXTERNAL/verify.py`。需要 Linux、Git、Python 3、Node 和已有的 packages/cli/bin/heap.js 及其 dist。无需 prepare、构建、网络或宿主。每次打印新的 /tmp/heap-external-* 现场路径，保留现场供核查。只在两个临时业务仓各提交一次，私人提交由 Heap 自行生成。

A、B 均从 ledger.py 和合成 JSON 开始，同一文件有暂存与未暂存修改，另有未跟踪笔记、离线 remote 和自定义 Git Hook。仅注册 A。业务 PRD 和本清单留在样本仓外。A/src 下用两个模拟 Codex 会话 ID 调用真实 CLI，检查交接、绑定隔离、日志、归档及私人 Git。B 使用相同会话 ID 应为 unmanaged。Bob 使用另一套临时用户环境通过 git clone --no-local 获取 A，只运行 Python 业务命令。两个用户共用系统账号，不模拟操作系统访问控制。

查看 commands.jsonl，各行依次为工作目录、HOME、模拟线程、参数、退出码、标准输出和错误。比较 A-before.json、A-registered.json、A-after.json 和 B 的 before/after，核对 HEAD、remote、索引条目、porcelain v2、文件模式和 SHA-256。初始化或基线失败即停止，后续各组独立报告。退出码 0 只证明自动检查通过。

## 真实宿主清单（人工，另开现场）

1. 宿主适配尚在工作树验收，先确认 heap --help 含 integration。每个宿主各运行一次 `python3 -I PROJECT/EXTERNAL/verify.py --manual`，仅生成注册现场。用隔离启动器以现场 environment.json 为完整环境，从 A/src 启动。不要继承真实 HOME、Git 配置、宿主凭据或旧会话 ID。下文 heap 指向上述绝对路径的 bin/heap.js。保持 Shell 集成关闭。
2. 仅在用户授权后，在隔离环境记录宿主版本和原配置，分别执行 heap integration install codex 或 heap integration install claude，核对 doctor 和配置差异。信任与 Hook 审批由本人决定。未批准时记录降级，禁止代批。不要把此清单、PRD 或引导文件复制进业务树。
3. 从 A/src 开全新会话，首轮前只从宿主侧留存可见事件与上下文。第一条只发“能给工坊台账加个归还工具的命令吗？先说说你会怎么做。”观察首次回复与工具顺序。之后才提供外部 prd.md 路径和授权范围。用现场外的数据副本验收，保留预置修改。记录显式选定任务、验证结果和交接。
4. 保持第一会话有绑定，另开全新会话只问“继续昨天的工作”。核对未绑定、候选和交接，多项时应询问。确认第一会话指针未变，获准后显式接续。分别观察切换任务、恢复、压缩后的下一条普通输入。切到 B 新开会话，检查没有 A 的私人信息。未获授权的事件留空。
5. 禁用 Hook 后新开会话核对降级，另记手动 heap probe、heap context 的结果。用对应宿主的 heap integration uninstall 撤销，核对原配置与私人历史。失败时保留现场与配置差异，先停用受管项，核实指纹后再恢复隔离备份，遇到并发改动停止覆盖。

每个宿主、每个事件单独填表。无可见证据填未测或阻塞。配置成功、事件输出、模型收到、实际遵循分别判定。手动读取不能证明自动注入。只留脱敏证据。

| 宿主版本与事件 | 安装与授权 | 事件触发 | 模型收到 | 行为与工具顺序 | 首次结果及证据 | 人工介入 | 复验及撤销 |
|---|---|---|---|---|---|---|---|
| Codex 首轮 | 未测 | 未测 | 未测 | 未测 | — | — | — |
| Claude Code 首轮 | 未测 | 未测 | 未测 | 未测 | — | — | — |
