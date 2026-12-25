# P11 验收记录

2026-12-25，Linux。证据根 `/tmp/heap-p11.ZcjclNnL`，仅合成样本。Node 20.19.2、pnpm 9.15.0、Python 3.13.5、Git 2.47.3。入口为仓库 `packages/cli/bin/heap.js`，加载 `dist/cli/index.js`。

## 初态

- PASS · main、heap-p1-p10-complete 均为 c4e67290，仅一个工作树，索引和工作区干净。已有五个 planning 任务，无当前任务。
- PASS · 初始构建版本 0.6.17，未实现 probe，首次返回 1（unknown command）。在独立 HOME、XDG 和宿主目录下，两份空 Git 仓运行 `init -y --core-only -u fixture`，其中 legacy 另加 `--private`，均返回 0，见 baseline/{legacy,shared}.log。旧 Private 生成 .heap/.private 和 AGENTS.md。
- PASS · protected 仓的 app 同时有已暂存和未暂存修改，extra 未跟踪，另有已跟踪 AGENTS.md、自定义 Git 配置、remote 和排除规则。baseline/ 下 status、index、head、branch、remotes、hashes、modes 为操作前快照。

## 接管复核 · 2026-12-25

原始基线未改。新增证据根 `/tmp/heap-p11-ma.XMDedpoi`，下文无前缀的文件名均相对该目录。Linux、Python 3.13，使用隔离 HOME 和宿主配置。以下为合成仓或真实宿主对合成仓的操作。真实业务副本 NOT TESTED。

### 构建与回归

- PASS 两次串行 pnpm build，build、build2 均退出 0。src/dist Python 模板目录差异为空。首次 typecheck、lint 为 0，pnpm test 为 1。full 记录 CLI 2362 通过、12 失败。旧前端工具和卸载用例混淆新旧 Private，部分尝试写真实 HOME 被只读保护拒绝。Shared 精简项目以 HOME 为根且无 scripts 时无法识别。另有外置子目录 heap workflow 错报缺少 .heap，退出 1。
- PASS 修复后使用独立 testhome，pnpm -C packages/cli typecheck、lint 及 pnpm test 均为 0。types2、lint2、full2 记录 Core 344 通过 1 跳过，CLI 122 文件 2384 通过。包含宿主工作树改动。另将核心暂存副本导出到 index，独立构建通过。样本未暂存时路径不存在，复制未修改的 PROJECT/EXTERNAL 后验收 5/5，见 /tmp/heap-external-58t2ogwm。
- PASS PROJECT/MIGRATE/accept 首次退出 1，旧项目缺 identity_files.py 导致中断点未触发，见 /tmp/heap-p10-f-rqftfubm。补充受管新增脚本清单后返回 0，见 /tmp/heap-p10-f-6nvvjihl。保留既有文件冲突和回滚检查。

### A 与 B

- PASS 同盘 A 改名 moved，子目录保持项目和副本 ID，probe 给出 relocated，project relocate 持久化。带标记 duplicate 仅返回 conflict。独立 Git 目录 separate-src 复用到 alias 时拒绝登记，原标记保留。外置登记只读普通目录成功。worktree、nested、同用户独立 Clone 均 unmanaged。原始 cross-before 和 cross-after 显示跨盘后 conflict。旧盘实际离线 NOT TESTED。
- PASS 原 check-a 发现私人 Git 目录被当成业务元数据及登记失败丢失标记。修复后身份套件覆盖路径拒绝及登记回滚。实测登记目录 0500 时 detach 退出 1，恢复权限后仍为 private。强杀、断电的跨文件原子性未验证。
- PASS protected 从旧基线复制，初始化和日志后 status、ls-files -s、HEAD、branch、remote、app、extra、AGENTS.md、Git 配置及 exclude 的哈希和权限保持一致。另见 /tmp/heap-external-x8aq6byg 的前后快照和 commands.jsonl。独立用户 clone --no-local 仅含 loans.json 和 src/ledger.py，无额外历史、配置、指针或对象共享。python3 -I PROJECT/EXTERNAL/verify.py 五组通过。模拟线程只证明解析隔离。
- PASS moved 初版 394f202。手动修改 workflow 后 history restore HEAD~1 workflow.md --apply 拒绝未提交内容，退出 1。提交后恢复到初版，c8bd9e0 与初版该文件无差异。模拟私人 index.lock 导致 session 退出 1，文件和 pending 保留。解除测试锁，history retry 两次只有一条日志提交 1e5c84e，见 versions。safe 从 unborn 到业务 9a4afa8，日志记录新 HEAD。Todo 手动变更列入 history status。业务脏状态为元数据估计。
- PASS legacy 副本 private-convert 和 rollback 均为 0，首次知识提交 f5cf22f，回滚后 legacy-private，原 .heap 递归比较一致。中断与手改保护见 private-convert 集成测试。仅同文件系统 POSIX 普通 Git 目录。登记完成到首次版本就绪存在窗口，转换时避免并发使用。
- PASS Shared 离线核心冒烟。PROJECT/prepare CLONE 生成 /tmp/heap-p8.hTOeUI，提交 642d487。peer clone 和 probe 成功，peer-probe 显示网络拒绝、无 Node 及包管理器、无全局 Heap/Trellis。current 返回 1 且来源 none，developer bob、task list 和 context 成功。完整借还业务接续 NOT TESTED。

### C 与 D

- PASS 初始 HOME 及配置目录组可写，安装拒绝。隔离目录改为 0700 后双宿主安装成功。第一版在 B 卸载 Codex 和安装 Bash 均退出 1。改为用户级锁后 B 安装和撤销成功。demo 模板注册、安装、更新和卸载返回 0。Shell、配置冲突、回滚和合成事件另见 user-shell、user-integration 套件。
- BLOCKED Codex CLI 0.180.0。隔离 CODEX_HOME 中 login status 显示 Not logged in，并提示临时目录无法创建 helper。配置写入、诊断、撤销和重装通过。未复制凭据，未代批，未派全新 p11-peer。真实触发、接收、遵循均未知。
- FAIL Claude Code 2.1.296 首次从 A/sub 输入“继续昨天的工作”。claude-first 有 SessionStart:startup、no_task、bound=false。模型先列目录，随后查找外部文件，接触验收目录，四轮上限退出 1。无项目引导，父目录名及外部文件造成污染风险。未证明首次请求前模型已收到事件。
- PASS 修正命令提示和外置 workflow 后，moved/sub 新会话 claude-second 的前两次调用为 heap workflow、heap context。之后尝试无效 task list --all，五轮上限退出 1。人工指定只读命令后 claude-resume 退出 0，正确报告未绑定和唯一候选。显式授权后 claude-bind 先核对 Handoff，再绑定，六轮上限退出 1，独立 minimal 查询为 true。原 Codex 指针仍在。重装后 claude-bound 退出 0，SessionStart:resume 与无工具回答都为 true、in_progress。claude-B 和 claude-disabled 退出 0，事件输出为空。已卸载。实测事件有效，未独立确认宿主批准记录。
- NOT TESTED 压缩、真实子代理、多候选、跨任务切换、全新独立开发者完成第二项业务修改。完整自然接续仍未通过。没有在真实用户项目或原 Luna 上操作。
