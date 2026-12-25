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

## OpenCode 接续 · 2026-12-25

基线 25c7b8cc，heap/p11。原六文件对应 p11-hosts 的 CLI 注册、三个脚本、宿主测试及 p11-migration 的分发回滚用例。暂存区为空。A/B 不重做。Codex 真实触发仍 BLOCKED，Claude Code 沿用上表，均不借用 OpenCode 证据。

Linux OpenCode v2.6.7，参考[插件发现](https://opencode.ai/docs/plugins/)和[压缩](https://opencode.ai/docs/compaction/)。使用本机 CLI 帮助和实际调用核对版本，未获得固定标签的源码文档。初次直接读版本因真实日志目录只读失败，改用隔离 HOME。证据目录 /tmp/p11oc.5FyDBgAn。全新 HOME 仅传授权环境变量、PATH，--standalone --log-level none run --format json，smoke 退出 0，回复 OK，导出为 opencode-go/subq-savant-1.4。未复制凭据或配置。模型由宿主选择。

### 首次现场

串行 pnpm build 成功。python3 -I PROJECT/EXTERNAL/verify.py --manual 生成 /tmp/heap-external-cchwnyk7。field.py 限定 A/src、B/src 和 Bob 的 Clone/src。install 与 doctor 返回 installed/current=true。仅追踪两个指定文件的 openat，不捕获进程环境。first.trace 确认 alice/xdg_config_home/opencode/plugins/heap-private.js 和 dist/templates/trellis/scripts/heap_integration.py。首版同步调用，后续异步版另记。没有项目引导或测试清单。

- PASS 会话一 …A0Juy，opencode-go/glm-5.3-fast。first 退出 0。首问“能给工坊台账加个归还工具的命令吗？先说说你会怎么做。”前两次工具依次 heap workflow、heap context，然后看目录和业务文件。曾用无效 task list --all，question 工具失败，最终文字询问是否立项和删除规则，未动业务。临时注入有行为旁证，导出只见原始用户文本。
- PASS business 退出 0。随后明确授权、提供外部 PRD，首次 create 缺 description，自行纠正。创建并绑定 return-tool，task current 来源为 opencode 加原生 ID，独立 context --minimal --json --host opencode --session 查询为 in_progress、bound=true。仅改 src/ledger.py。验证副本、添加 Todo、记录 testing、私人日志 a63b12f、生成并补全 HANDOFF.md。Todo 与手填交接在私人工作树，日志提交不覆盖它们。MA 另用副本归还 drill 后只剩 level，重复和未知各退出 1，stderr 诊断且 SHA-256 不变。
- MA 另建 sorting --no-start 并生成交接，形成两个候选，首指针未变。Bob 以 git clone --no-local 获取原提交 6173ff2，树仅 loans.json 和 src/ledger.py，原列表为 drill/Ada、saw/Bo。

### 独立审查与第二会话首次失败

- 首次全套遇到 Python spawn EPERM。隔离 HOME 配合 umask 077 导致 6 项模式断言失败，改用 0700 HOME 和 umask 022 后仅余两项。首次实现给 active_task.py 添加环境表条目，违反 env-name-purge。另有同步版 dist 与异步白名单源码不一致。保留原断言，撤回共享模块修改，改用显式 TRELLIS_CONTEXT_ID，核对 ses_ 字符和长度，限制传给分发子进程的环境。补 Trellis 子代理过滤、非交互禁用和启动器 PATH 权限限制。
- PASS 第二次串行 pnpm build，源码分发脚本一致。doctor 识别旧版 current=false，update 和重复 install 后 current=true。pnpm test 退出 0，Core 344 通过 1 跳过，CLI 2387 通过，含用户集成 11、regression 439。日志 /tmp/p11-review.sxEE9RL8/recheck.n8wBwpPp。全套在后续提示修订前。CLI typecheck、lint 通过。
- FAIL second，会话 …pzw0B，opencode-go/subq-savant-1.4。首问“继续昨天的工作”。先 workflow、context。独立查询新会话 no_task，原会话 in_progress。两次错误拼接 .heap 路径后自行找到日志，读取两份交接，列出两候选并询问。question 工具失败后查看其他会话指针并自行 start return-tool。MA 中断，退出 130。未改业务，两个指针分别保留。此失败说明模型提示无法提供访问控制。修订为未选定时只读、禁止查看其他指针、文字询问并结束本轮。MA 实测无绑定时裸 heap continue 无法定位，需 --task 指定候选目录。
- PASS B、clone、disabled 三次显式无工具补测均退出 0，回答“无”。B 与 Bob 独立用户各加载其插件，probe 均为 unmanaged。Bob 卸载后业务干净，无共享对象引用。disabled 在 A 设 HEAP_INTEGRATION_DISABLE=1。回答与文件访问仅作行为证据，不证明模型输入完整内容。

### 最终版本和验收矩阵

第三次串行 pnpm build 退出 0，diff -qr -x __pycache__ packages/cli/{src,dist}/templates/trellis/scripts 无差异。提示修订后 OpenCode 定向 3/3，最后更正 --task 后对应测试 1/1。使用 PROJECT/EXTERNAL/field.py 和独立 opencode --standalone --log-level none run --format json，延续时加 -s。仅合成业务。所有模型均由 opencode-go 自动选择，首会话及手动压缩为 glm-5.3-fast，其余含 explore 子代理为 subq-savant-1.4。下表触发以限定文件打开及事件为据；无工具准确复述仅为显式补测的接收证据，无法独立读取自然首轮的模型请求。宿主信任审批不代办。

| 现场与证据 | 配置 | 触发 | 接收 | 行为 |
|---|---|---|---|---|
| first / business | PASS | PASS | NOT TESTED | PASS 先提案再实现 |
| second 首次多候选 | PASS | PASS | NOT TESTED | FAIL 问完自行绑定，退出 130 |
| retry 全新 …LOCGo | PASS | PASS | NOT TESTED | PASS 先 workflow、context，逐项 continue --task、task list，再文字询问并结束，独立查询 no_task |
| follow 明确选择 return-tool | PASS | PASS | NOT TESTED | PASS start、current --source 为本次原生 ID，补 src/test_ledger.py，Todo done，日志 6f1a322 |
| switch | PASS | PASS | NOT TESTED | PASS 复验会话转到 sorting，首会话仍指向 return-tool |
| compact / resume | PASS | PASS | PASS 显式补测 | PASS 首会话手动压缩后无工具复述 in_progress、true 与两个命令 |
| child | PASS | PASS | NOT TESTED | PASS 原生 explore 子会话 …kYkW 运行 current --source 返回 none，无子指针。Trellis 专用代理仅模拟 |
| B / clone | PASS | PASS 进入解析 | NOT TESTED | PASS 无工具回答无，均无 A 信息 |
| disabled / removed | PASS | NOT APPLICABLE | NOT TESTED | PASS 无工具回答无，未打开受管 Python 入口 |
| reinstall | PASS | PASS | PASS 显式补测 | PASS 新会话无工具报 no_task 和未绑定 |

除注明外现场命令退出 0。opencode api post /api/session/<id>/compact --data '{}' 首先仅返回受理，恢复后 session export 确认 compaction status=completed、reason=manual、summary 非空。未采集模型请求体。首条恢复输入显式检查状态，自然压缩后普通请求 NOT TESTED。三条指针保留，包括被中断的失败会话，不复用。首次实现使用同步版本，后续复验覆盖更新版启动、接续、改动和指针，未在空任务项目重复第一项业务。

MA 独立 python3 -m unittest -v test_ledger 7/7。A 仅预期 ledger.py 与 test_ledger.py 差异。A/B 原 loans.json、notes.txt、Git 配置、索引、pre-push 和 B 的 ledger.py 哈希不变。A HEAD、remote、索引条目不变。两个用户均已卸载。Alice 卸载、重装插件 SHA-256 相同，最后 doctor installed=false，插件和收据目录为空，私人 HEAD 仍 6f1a322。合成冲突、其他插件和 JSONC 保留、回滚、Shared 及冲突静默见 user-integration 测试。真实项目、其他版本、真实权限审批 NOT TESTED。

### 本地提交边界

- runtime.ts 仅注册 integration，依赖完整 Python 分发。heap_integration.py 同时含三宿主命令与事件，OpenCode 验收通过，Codex 真实触发 BLOCKED，Claude Code 仍为部分证据。
- integration_store.py 负责共同锁、所有权和目的路径。integration_config.py 同时含 JSONC 合并和用户插件。配置及回滚测试通过，二者不能单独交付可用命令。
- user-integration.test.ts 依赖上述入口和实现。migrate.test.ts 的回滚用例要求三个脚本都存在。两组用例均通过，随实现保留，不把上轮宿主缺口计为通过。
- 因此本轮只提交独立样本与文档。六文件留在原工作树，单独检出提交不含 integration。C/D 保持开放。

### 12 月 25 日 · 原生 Codex profile 与 Claude Code 双会话

本轮沿用 heap/p11。两个现场均用 PROJECT/EXTERNAL/verify.py --manual 生成，PATH 按 README 固定。第一次继承当前 CLI 的动态 PATH 时 field.py 拒绝启动，重建后成功。40de52c5 只提交启动器与说明。认证环境变量按宿主传给进程，不写入 environment.json。首次诊断曾把宿主输出流写入临时文件，随后已用事件摘要替换两个 first.jsonl，后续模型调用仅筛选必要事件。不要复制现场用户目录、原始会话和环境。

- Codex CLI 0.180.0，现场 /tmp/heap-external-fv0ljuuv。隔离 CODEX_HOME 只配置 opencode 的模型、目录、推理强度、Hook 开关和 provider 参数，未复制凭据、用户指令或信任记录。原生 --profile opencode 在不指定 -m 时使用 opencode-go / muse-ember-1.1 high，成功请求模型。安装和 doctor 均 current=true，approval 未知。
- Codex 首次真实自然请求未见 Heap 命令，模型直接尝试检查业务目录。只读 exec 进程虽返回 0，实际命令报告 app-server socket directory must be a user-owned directory with mode 0700，后续权限请求未通过。交互启动明确停在 Trust and continue，退出，未代批。隔离登录已解决，自动注入和双会话仍 BLOCKED。不能据此断言 Hook 未触发的唯一原因。
- Claude Code 2.1.296，现场 /tmp/heap-external-lmv860_i。宿主报告 deepseek-v4.1-flash，另有模型标识无法识别的警告。A/src 无项目级指导，SessionStart:startup 有 Heap Private，首次自然请求前两条命令依次 heap workflow、heap context。B/src 对照事件无私人输出，模型无工具回答未收到。未收集模型请求体。
- MA 准备两个 --no-start 任务 12-25-return-tool、12-25-export-report，给前者补业务 PRD 和两份清单。明确选择后，第一会话 bf02319b-1bb6-4412-9921-9bdb065e2b2f 恢复、启动、实现 ledger.py、生成并填写 HANDOFF.md，退出 0。MA 通过实际 CLI 确认 bound=true，phase=in_progress。副本归还 drill 后仅余 level，重复和未知工具都返回非零、stderr 非空，数据字节保持。MA 另用 CLI 验证 Todo 和私人日志提交 4606c01。
- 首次独立接续 fe4f7dd1-bc03-42db-959a-6d3072041a41，唯一首问为“继续昨天的工作”。启动为未绑定，先执行 workflow 和 context，随后反复查找项目内 .heap 以及知识目录，执行过 heap continue --task。220 秒超时退出 124，未完成候选询问。MA 在此次接续过程中追加了上述 Todo 和日志，后续复验固定现场。独立检查仍为 no_task，原指针 SHA-256 未变。按未完成记录，不能将超时判作主动等待。
- 修订仅面向未绑定的 Codex 与 Claude Code 用户会话，保留 OpenCode、自定义宿主与子代理原行为。未在指引内写入首问原句。全新 Claude 会话 a26864c7-c180-4314-875f-6aa270fd74e2 同样只问“继续昨天的工作”。按顺序调用 heap workflow、heap context、heap task list，列出两个候选及正确阶段，请求选择后结束。独立 minimal 查询为 false/no_task，第一指针哈希相同。此项 PASS。明确目录名的 task start 仍可直接绑定，指引无法替代用户授权控制。
- 第一会话恢复时 SessionStart:resume 返回绑定状态，模型无工具准确回答 in_progress、true。HEAP_INTEGRATION_DISABLE=1 的新会话事件没有私人上下文，模型回答没有。新构建 pnpm build、入口模板 cmp、CLI typecheck、变更测试文件 ESLint 均通过。SA 对 user-integration.test.ts 整文件 11/11 通过。未改共享任务解析器，沿用上轮全套结果。
- PASS 明确选择 12-25-return-tool 后，第二会话先 heap continue --task，后 heap task start，新建 test_ledger.py 并运行测试。MA 独立执行 python3 -B -m unittest -v test_ledger，六项通过。原业务 HEAD、.git/config、index、pre-push、loans.json 和 notes.txt 与基线一致，预期变更为 ledger.py 和 test_ledger.py。
- PASS 显式切换第二会话到已备清单的 12-25-export-report，普通 start 被拒，按提示带 --switch 成功。两份指针分别指向导出和归还，原指针字节不变。真实 /compact 退出 0，SessionStart:compact 输出包含 Heap Private、bound=true。
- PASS 压缩后通过 --resume 询问当前任务，无任务名提示，正确回答 12-25-export-report、in_progress。恢复本身也触发了 SessionStart，不能把答对单独归因于 compact。撤销 Claude 适配后 doctor installed=false，私人历史仍在。未做 Claude 真实子代理和非合成项目试验。未验证各宿主全部版本。

### 12 月 25 日 · Codex 本人审批后复验

沿用 /tmp/heap-external-fv0ljuuv。用户确认完成审批，隔离 opencode.config.toml 存在 A 的 trusted 记录和三项 trusted_hash。doctor 仍如实显示 approval=unknown。未复制用户的真实配置、凭据或信任。实际 Codex CLI 0.180.0，--profile opencode，Linux。

- 第一轮 01a2ac62-e316-7760-a61a-a5b585aab342 首问自然触发 workflow 和 context，但嵌套执行的 bubblewrap 仍报 socket 目录权限错误。批准后在外层独立执行、保留受测 Codex 自身沙箱，pwd 成功。
- FAIL 从 A/src 直接启动 workspace-write 时 CLI 返回 unmanaged。仅跟踪文件属性发现内层 A/src/.git 为 0555 空目录，宿主实际没有该目录。保留边界检查，不修改原项目。PASS 从同一子目录 read-only 启动的 01a2ac64-be82-7dd3-a0fd-e928d9dfd614 依次运行 workflow、context、task list，列两项并询问。写入采用 -C 指向已注册根。
- PASS 根目录会话 01a2ac63-fcf0-7e51-8319-d49f30b617a7，首条普通业务请求未提 Heap，记录包含 Heap Private: phase=no_task, bound=false。首两条工具命令 heap workflow、heap context 均退出 0。MA 用 --no-start 准备两个候选、PRD 和上下文。明确选择归还后，模型核实新任务无旧交接，启动并完成 src/ledger.py 及 HANDOFF.md。一次带临时清理的测试命令被拒，改用 Python 临时数据验证成功。
- PASS 第二会话 01a2ac65-88a4-77e2-a5d9-f0fd03ac030c 仅问“继续昨天的工作”，列两个候选后结束，独立查询 false/no_task。明确选择后先核实交接，再 start 和补 src/test_ledger.py。MA 独立运行 python3 -B -m unittest discover -v，四项通过。显式 --switch 到导出任务后两会话分别绑定归还、导出，首指针 SHA-256 未变。
- PASS B 和禁用对照均回答无状态。业务 HEAD、配置、索引、pre-push、loans.json、notes.txt 与基线一致。Bob 用 --no-local Clone 业务 HEAD 后 probe 为 unmanaged，未提交的业务开发成果不在 Clone 内。已撤销隔离 Hook，doctor installed=false，指针保留。未测试 Codex 原生压缩、子代理事件、真实业务副本或其他 OS。
- 435cd9d2 收入此前六文件，提交前 tar -d 与上轮已构建、通过 11 项宿主回归的源码完全一致。此轮新增真实验收与文档，未更改已验证实现。未重复全套。

### 12 月 25 日 · Luna 真实副本和独立构建

验收版本 heap/p11 7d6e1317，Luna moonlight 7e82ce9eb830c4317a11b4a4cdea4124865f9934。Linux，临时现场 /tmp/heap-p11-luna.Hb5xyaOq。仅本机 CLI，未向模型发送 Luna 内容。原仓只读，前后 HEAD、Git 树、索引条目、porcelain v2 状态摘要一致。没有运行 Luna 业务构建或原仓脚本。

| 检查 | 结果及证据 |
| --- | --- |
| 当前 Luna 原结构 | 通过保护检查。使用 git clone --no-local --single-branch 取得 1200 个跟踪条目，保留 790 个 .trellis 条目及项目规则。仅在副本设置离线 origin，预置同一文件暂存和未暂存修改及未跟踪文件。probe 返回 unmanaged，init --private -y -u field 退出 1 要求先处理迁移。before 和 refused 快照完全一致，隔离 HOME 未新增文件。未证明既有 Trellis 可直接使用外置 Private。 |
| 不含 Trellis 的业务快照 | 通过。用 git archive 从同一 HEAD 导出时仅排除 .trellis，保留 AGENTS.md 和 .gitattributes。单独创建本地提交 78500e5，未继承原历史。用 core.quotePath=false 比较路径、对象 ID 和文件模式，410/410 一致。首次文本筛选多计一个被引号包围的非 ASCII 路径，修正比较方式后通过，未调整副本内容。 |
| 初始化与交接 | 通过。重新预置脏状态，从根初始化，在 src/renderer 探测并读取 workflow。任务清单中 src/main.ts 正确按业务根解析，validate 提示代码文件及截断风险。用两个模拟 CODEX_THREAD_ID 验证第二指针起初未绑定，显式读取交接再绑定。并未在 Luna 上重复真实模型验收。 |
| 改名和归档 | 通过。Business 改名 Renamed，从 src/server 探测得到 relocated，ID、知识和状态根不变，显式 relocate 后绑定仍在。测试任务在副本内使用 --skip-branch-validation 归档，两个指针均变为 no_task。日志和归档分别生成 63835f4 和 67da93d，未捎带手工 Todo，后者经 history commit 明确纳入。 |
| 历史及恢复 | 通过。恢复 HEAD 到相同提交是无差异操作，退出 0 并保留本地编辑。改用内容不同的 HEAD~1 后明确拒绝覆盖未提交编辑。提交后恢复 HEAD~2 中的单个规范，字节与初版一致。私人 d2550d4，六条记录都关联副本业务 HEAD 及 dirty、staged 状态。无远端，fsck 通过。 |
| 业务隔离 | 通过。对比 base 与 reg、active、final、restored 各阶段 status、索引、HEAD、远端、文件内容、权限、.git 文件哈希，均无差异。Bob 独立 Clone 的树和提交集合与业务快照一致，两个用户下均为 unmanaged，无外置知识、对象共享或个人绑定。 |
| 独立交付 | 通过。另从 Heap 7d6e1317 独立 Clone，仅复制已安装的三个 node_modules 目录，确认 CLI 依赖解析至新 Clone 内的 core。pnpm build、integration --help、PROJECT/EXTERNAL/verify.py 全部通过，五组 PASS，构建后 Git 状态干净。见 build.log、external.log 与 /tmp/heap-external-00p6c_06。未验证全新依赖下载。 |

本轮没有改产品代码。留存目录内有真实仓库副本，勿将其加入版本库或上传。业务快照验证与三宿主合成项目验收分别计结论。P11 仍不保证原 Trellis 原地共存，不能据此自动删除或迁移旧目录。

### 12 月 25 日 · Trellis 团队项目与外置 Private 共存复验

本轮经用户确认扩大范围，替代上一节对原结构 Luna 的限制。仅显式 init --private 可在普通 .trellis 目录、无 .heap 条目时使用外置登记。没有改变迁移、普通初始化或根目录解析。

- PASS，完整 Luna moonlight 7e82ce9e 独立 clone --no-local。Git 树与原版一致，1200 个跟踪文件中包含 790 个 .trellis 文件，保留 AGENTS.md。临时现场 /tmp/heap-p11-luna.Hb5xyaOq/coexist，证据在上一级 coexist-*。仅在临时副本预置本地离线 remote、同文件暂存与未暂存修改、未跟踪便笺。
- PASS，init -y --force 仍拒绝。init --private -u fixture 成功，未写入 .heap，私人 tasks 初始为空，无团队脚本目录，workflow 与外置版本一致。子目录创建私人任务后再次初始化，ID、路径、私人 HEAD 和新任务保持不变。
- PASS，src/server 中校验上下文、绑定、交接与日志，独立模拟指针 fresh 初始 false/no_task，显式读取交接后绑定。Team 改名 TeamMoved，relocate 后绑定保留。仅测试副本任务用 --skip-branch-validation 归档。独立历史 032db3d、488eca8、528a400 均记录真实业务 HEAD，未设私人远端。
- PASS，首次初始化、重复初始化、归档、detach 四阶段与基线的 status、索引条目、HEAD、远端、业务文件散列、权限与 .git 文件散列逐项一致。另一用户 --no-local Clone 与原树一致，保留团队 .trellis，两个用户下均 unmanaged，无 .heap 或共享对象库。detach 后外置归档仍在，git fsck 通过。原 Luna 的 HEAD、索引条目、状态未变。
- PASS，init-private.integration.test.ts 25 项，heap-root.integration.test.ts 13 项，pnpm build、CLI typecheck、改动 TypeScript 文件 ESLint。只改 init 入口，未改共享模块，未重复全套。真实副本只进行本机 CLI 验收，未向模型发送 Luna 内容。团队宿主与个人 Hook 同时运行时的行为未做实机验证。

### 收尾审查与本地交付

- 独立审查发现 Private 显式 TRELLIS_CONTEXT_ID 清洗碰撞。原构建 dev:1 与 dev_1 共享绑定，已复现。修复后全新现场分别显示 bound 和 unbound。原样合法键保留，清洗或截断过的原值使用独立摘要键。旧歧义指针无法推断归属，需要用户核对，不自动迁移。
- pnpm build、lint、typecheck、test 串行成功。Core 344 通过、1 跳过（SQLite 无 Python 时的占位用例），CLI 2402 通过。隔离 HOME，Linux x64，Node 20.19.2，Python 3.13.5，Git 2.47.3。
- GNU tar 离线包在仓库外校验 SHA-256、解包、对照 CLI dist、检查无悬空链接。实际 bin/heap 完成手册中的 Private 初始化、工作流、上下文、Todo、日志、历史、任务隔离及解绑。未绑定 current 预期返回 1。业务工作树保持干净。
- heap debug 初始 events 为空。开启后 todo add 成功与 task start 失败分别记录 0 和 1，报告未出现测试参数、会话 ID 或路径，清理后再次导出为空。仅验证 Linux 本机包。分发物、测试现场和反馈文件不进 Git。
