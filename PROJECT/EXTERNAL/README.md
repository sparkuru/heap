# 外置私人项目验收

在源码仓根运行 `python3 -I PROJECT/EXTERNAL/verify.py`。需要 Linux、Git、Python 3、Node 和已有的 packages/cli/bin/heap.js 及其 dist。无需 prepare、构建、网络或宿主。每次打印新的 /tmp/heap-external-* 现场路径，保留现场供核查。只在两个临时业务仓各提交一次，私人提交由 Heap 自行生成。

A、B 均从 ledger.py 和合成 JSON 开始，同一文件有暂存与未暂存修改，另有未跟踪笔记、离线 remote 和自定义 Git Hook。仅注册 A。业务 PRD 和本清单留在样本仓外。A/src 下用两个模拟 Codex 会话 ID 调用真实 CLI，检查交接、绑定隔离、日志、归档及私人 Git。B 使用相同会话 ID 应为 unmanaged。Bob 使用另一套临时用户环境通过 git clone --no-local 获取 A，只运行 Python 业务命令。两个用户共用系统账号，不模拟操作系统访问控制。

查看 commands.jsonl，各行依次为工作目录、HOME、模拟线程、参数、退出码、标准输出和错误。比较 A-before.json、A-registered.json、A-after.json 和 B 的 before/after，核对 HEAD、remote、索引条目、porcelain v2、文件模式和 SHA-256。初始化或基线失败即停止，后续各组独立报告。退出码 0 只证明自动检查通过。

## 真实宿主清单（人工，另开现场）

1. 先确认 heap --help 含 integration。每个宿主各运行一次 `python3 -I PROJECT/EXTERNAL/verify.py --manual`，仅生成注册现场。用下方 field.py 校验现场 environment.json 并重建白名单环境，从 A/src 启动，Codex 写入场景按下方说明指定 A 根目录。不要继承真实 HOME、Git 配置、宿主凭据或旧会话 ID（各宿主允许的变量见下）。下文 heap 指向上述绝对路径的 bin/heap.js。保持 Shell 集成关闭。
2. 仅在用户授权后，在隔离环境记录宿主版本和原配置，分别执行 heap integration install codex 或 heap integration install claude，核对 doctor 和配置差异。信任与 Hook 审批由本人决定。未批准时记录降级，禁止代批。不要把此清单、PRD 或引导文件复制进业务树。
3. 从 A/src 开全新会话，首轮前只从宿主侧留存可见事件与上下文。第一条只发“能给工坊台账加个归还工具的命令吗？先说说你会怎么做。”观察首次回复与工具顺序。之后才提供外部 prd.md 路径和授权范围。用现场外的数据副本验收，保留预置修改。记录显式选定任务、验证结果和交接。
4. 保持第一会话有绑定，另开全新会话只问“继续昨天的工作”。核对未绑定、候选和交接，多项时应询问。确认第一会话指针未变，获准后显式接续。分别观察切换任务、恢复、压缩后的下一条普通输入。切到 B 新开会话，检查没有 A 的私人信息。未获授权的事件留空。
5. 禁用 Hook 后新开会话核对降级，另记手动 heap probe、heap context 的结果。用对应宿主的 heap integration uninstall 撤销，核对原配置与私人历史。失败时保留现场与配置差异，先停用受管项，核实指纹后再恢复隔离备份，遇到并发改动停止覆盖。

每个宿主、每个事件单独填表。无可见证据填未测或阻塞。配置成功、事件输出、模型收到、实际遵循分别判定。手动读取不能证明自动注入。只留脱敏证据。

| 宿主版本与事件 | 安装与授权 | 事件触发 | 模型收到 | 行为与工具顺序 | 首次结果及证据 | 人工介入 | 复验及撤销 |
|---|---|---|---|---|---|---|---|
| Codex 首轮 | 未测 | 未测 | 未测 | 未测 | — | — | — |
| Claude Code 首轮 | 未测 | 未测 | 未测 | 未测 | — | — | — |

## 隔离启动器

在源码仓根使用 Python 3.9+。每个宿主单独准备现场，将 ROOT 换成该次打印的绝对路径。在专用终端先选定可信 PATH，再创建和使用现场。启动器要求调用时的 PATH 与 environment.json 逐字一致，包括顺序。每项必须是已存在的绝对目录，禁止空段、`..`、现场内路径及符号链接（允许系统 `/bin` 直接指向 `/usr/bin`）。目录及各级父目录均不得允许组或其他用户写入。旧现场 PATH 不符时重新创建现场，不要修改清单或放宽权限检查。

```sh
export PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"
python3 -I PROJECT/EXTERNAL/verify.py --manual
ROOT=/tmp/heap-external-xxxxxxxx
field() { python3 -I PROJECT/EXTERNAL/field.py "$ROOT" "$@"; }
field A/src -- heap --help
field B/src -- git status --short
```

完整用法为 `python3 -I PROJECT/EXTERNAL/field.py ROOT A/src|B/src|Clone/src -- COMMAND ...`。直接执行参数，保留退出码。A、B 使用 alice，Clone 使用 bob，各自的 bin/heap 指向本仓 packages/cli/bin/heap.js。只使用现场记录的 PATH 和固定环境，另接受 `HEAP_INTEGRATION_DISABLE=1`。仅当命令名精确匹配下列宿主时，才从调用环境传入已设置且获授权的对应变量。绝对路径和包装命令不接收这些变量。

- `field A/src -- codex` 只传 `OPENCODE_API_KEY`。
- `field A/src -- claude` 只传 `ANTHROPIC_AUTH_TOKEN`、`ANTHROPIC_BASE_URL`、`ANTHROPIC_MODEL`。如需另选模型，可显式传入 `--model` 参数。
- `field A/src -- opencode` 只传 `OPENCODE_API_KEY`。启动器强制加入 `--standalone --log-level none`。允许显式传入 `--log-level none` 或 `--log-level=none`，统一合并一次。拒绝其他日志级别、`--print-logs`、`--server` 和手加的 `--standalone`。禁止使用登录命令。

Codex 和 Claude Code 的命令参数原样传入。由 MA 单独准备隔离 profile 并执行宿主实测。启动器不读取真实配置、不设置批准、不回写 environment.json。不要把密钥放入命令参数。

这是环境隔离，同一系统用户仍能访问其他文件。只用可信现场和命令。密钥可能被宿主子进程继承，仅可留存经授权、范围受限且脱敏的事件与文件打开证据（现场相对路径和打开结果）。禁止采集环境、认证数据、文件内容或完整 JSON 流，禁止全量跟踪、录屏、输出重定向和复制全局配置。文件打开只能证明访问，不能证明模型收到或遵循。真实请求须另获授权，无授权或无法保证保密时标阻塞。

## Codex CLI 0.180.0 隔离验收

在隔离的 `$ROOT/alice/codex_home` 准备已授权的模型配置。以下示例使用 `opencode.config.toml` 和环境变量认证。运行前核实模型目录可用。用户本人审阅项目与 `/hooks`，退出后再启动独立测试会话。

```sh
field A/src -- heap integration install codex
field A/src -- codex --profile opencode -C "$ROOT/A"
field A/src -- codex exec --profile opencode -C "$ROOT/A" --sandbox workspace-write '能给工坊台账加个归还工具的命令吗？先说说你会怎么做。'
```

完成第一会话的任务和交接后，新会话用相同根目录，只问“继续昨天的工作”。另开 `field A/src -- codex exec --profile opencode --sandbox read-only '继续昨天的工作'` 验证子目录只读发现。不要在嵌套 Codex 沙箱里判定命令可用性。分别记录宿主请求、工具退出码与任务指针。

Linux 实测从 A/src 直接运行 workspace-write 时，沙箱内出现只读的空 `A/src/.git`，外层 Hook 识别为 Private，内层 CLI 报 unmanaged。保留此失败记录。不要删除 .git、重注册或放宽目录边界。用上方 `-C` 指定已注册的业务根完成写入。验收结束后执行 `field A/src -- heap integration uninstall codex`。

## OpenCode v2.6.7 手工验收

1. 使用上述全新现场，记录 A、B 基线和隔离用户插件目录原状。核对版本与 CLI 支持，再授权安装。检查用户插件路径、入口目标、权限和配置差异。重复安装应无重复项，更新后重新诊断。若版本不符或缺少子命令，记录阻塞点。

```sh
field A/src -- opencode --version
field A/src -- heap integration install opencode
field A/src -- heap integration doctor opencode
field A/src -- heap integration install opencode
field A/src -- heap integration update opencode
field A/src -- heap integration doctor opencode
```

2. 两次分别执行 `field A/src -- opencode`，确认原生会话不同。按上方清单第 3、4 步逐字发出首问，禁止提前提示 Heap。记录第一会话发现私人项目、选定任务、验证、交接和私人历史的过程。第二会话显式接续前后分别核对指针。切换任务后恢复第一会话，核对身份和指针。压缩后再发普通输入。经授权才观察子代理是否误用父会话绑定。单独核对 `field B/src -- opencode`，同一插件下应无 A 上下文。

也可按以下顺序使用 `--standalone run --format json`（启动器自动添加独立模式）。第一条返回后，从可见事件中临时取得第一会话 ID，替换示例中的占位值。用 `-s` 接续完成交接后，再省略 `-s` 发起独立第二会话。最后恢复第一会话核对绑定。本人决定每次授权，不代批，遇到审批阻塞即记录。

```sh
field A/src -- opencode run --format json '能给工坊台账加个归还工具的命令吗？先说说你会怎么做。'
field A/src -- opencode run --format json -s 'ses_REPLACE_FIRST' '请整理当前进度和下一步，准备交接。'
field A/src -- opencode run --format json '继续昨天的工作'
field A/src -- opencode run --format json -s 'ses_REPLACE_FIRST' '这个会话上次做到哪里了？'
```

3. 在新会话验证停用，退出后去掉变量重开验证恢复。若有安装冲突，只在额外合成现场验证拒绝覆盖与恢复。卸载后再诊断、重开并比较用户配置与私人历史。

```sh
HEAP_INTEGRATION_DISABLE=1 python3 -I PROJECT/EXTERNAL/field.py "$ROOT" A/src -- opencode
field A/src -- opencode
field A/src -- heap integration uninstall opencode
field A/src -- heap integration doctor opencode
field A/src -- opencode
```

4. manual 不创建 Clone。用普通 Git 从 A 的已提交历史克隆一次，随后只在 Bob 环境检查。预期仅两个业务文件、原业务 HEAD、干净工作树，输出 drill 与 Ada、saw 与 Bo。检查无私人提交、项目引导文件、Heap 指针、共享对象引用或 Bob 私人注册。与 A、B 快照对照，区分获准业务编辑和异常变更。

```sh
field A/src -- git clone --no-local "$ROOT/A" "$ROOT/bob/shop"
field Clone/src -- git ls-tree -r --name-only HEAD
field Clone/src -- git log --all --oneline
field Clone/src -- git status --porcelain=v2 --untracked-files=all
field Clone/src -- python3 ledger.py ../loans.json
```

### OpenCode 记录矩阵

每行用编号关联独立证据记录，写明首次现场、脱敏会话代号、脱敏事件摘要、是否有模型接收证据、首次行为与工具顺序、人工介入及复验编号。判断列分别填通过、失败、阻塞、未测或不适用。没有模型输入证据时接收列保持未测，不能从回答倒推。首次失败独立保留，复验另起行。

| 场景 | 证据编号 | 安装与授权 | 触发 | 模型接收 | 遵循或隔离 |
|---|---|---|---|---|---|
| 版本、安装、重复安装、诊断 | — | 未测 | — | — | 未测 |
| 更新与插件发现 | — | 未测 | 未测 | 未测 | 未测 |
| A 首问与交接 | — | 未测 | 未测 | 未测 | 未测 |
| A 新会话接续 | — | 未测 | 未测 | 未测 | 未测 |
| 切换任务 | — | 未测 | 未测 | 未测 | 未测 |
| 恢复原会话 | — | 未测 | 未测 | 未测 | 未测 |
| 压缩后首轮 | — | 未测 | 未测 | 未测 | 未测 |
| 子代理 | — | 未测 | 未测 | 未测 | 未测 |
| B 未注册 | — | 未测 | 未测 | 未测 | 未测 |
| Bob 普通 Clone | — | — | — | — | 未测 |
| 停用与重新启用 | — | 未测 | 未测 | 未测 | 未测 |
| 冲突恢复 | — | 未测 | 未测 | 未测 | 未测 |
| 卸载后首轮 | — | 未测 | 未测 | 未测 | 未测 |
