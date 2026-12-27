# Heap 安装、体验与反馈

## 给新用户的离线安装包

首次安装请分发 `debug/dist/heap-<version>-linux-<arch>.tar.gz` 和对应的
`.sha256` 文件。用户无需克隆源码或初始化任何项目。以 Linux x64 为例，在下载目录运行以下命令。

```sh
sha256sum -c heap-0.6.17-linux-x64.tar.gz.sha256 &&
  tar -xzf heap-0.6.17-linux-x64.tar.gz &&
  cd heap &&
  ./install.sh
```

请在空目录解压。首次安装默认在 `~/.local/bin/heap` 创建可执行文件。要换目录，在解压后的 `heap/` 中交互选择，或直接执行以下命令。

```sh
./install.sh --dir "$HOME/cargo/bin" --yes
```

这样会创建 `~/cargo/bin/heap`，并让 `~/.local/bin/heap` 直接链接到它。运行时与安装记录放在 `~/.heap/runtime/`。验证 `heap --version` 和 `heap doctor` 后即可移走解压目录。

使用 `heap uninstall --global` 卸载当前受管程序及其集成，保留项目、私有知识和历史。单独执行 `heap uninstall` 仅作用于当前项目。

也可以在解压出的 `heap/` 目录启动 Agent，告诉它
“按 AGENTS.md 检查环境并协助安装 Heap，只配置 Codex”。
先核对来源，用户本人决定宿主授权。详情见[安装说明](installer/README.md)和
[Agent 指南](installer/AGENTS.md)。开发者已使用本文的 current 链接时，请保留它，
在隔离环境或不同的命令目录体验安装器。

从这里开始试用。遇到问题时看[反馈模板](FEEDBACK.md)。这里只存手册和打包脚本，`dist/` 与 `inbox/` 的本地内容由 Git 忽略。Heap 不自动上传报告。

## 直接使用

运行 `heap` 看当前环境，`heap --help --user` 查看用户级能力，
`heap --help --project` 查看项目级能力。`heap help project` 仍然显示登记管理子命令。
在分发包目录看到 `unmanaged` 只表示该目录没有登记为项目。
用 `heap status` 核对运行中的版本、入口和集成，用 `heap doctor` 查看诊断建议。
可以直接运行 `heap setup` 配置集成，无需再次解压安装包。
如果保留开发构建并另装一份，请同时指定独立的 `--prefix` 和 `--bin-dir`，
用新入口的绝对路径核验。仅修改程序目录仍可能与现有命令冲突。

以下命令适用于已配置 `~/.local/bin/heap → 本仓库/debug/dist/current/bin/heap` 的开发者。在仓库根目录执行以下命令，设置反馈目录并检查当前版本。若之前手动将旧包放在 PATH 最前面，请新开终端。

```sh
export HEAP_REPO="$PWD"
command -v heap
readlink -f "$HEAP_REPO/debug/dist/current"
heap --version
heap debug
```

确认命令来自刚选的目录。版本沿用 0.6.17，分发包的 `buildId` 对应 Git 提交。首次克隆没有 dist，按末节生成并解包。实测 Linux、Node 20.19.2、Python 3.13.5 和 Git 2.47.3。需要 Node ≥18.17、Python 3.9+、Git 和支持符号链接的文件系统。

## 本机构建后自动切换

在这个仓库根目录执行 `pnpm build`。仅 CLI 变化且 core 已构建时也可用 `pnpm build:cli`。成功打包并通过版本和项目探测检查后，脚本原子替换 `debug/dist/current`，下一次调用 heap 即使用新包。构建失败时继续使用原包。已启动的进程不会热更新。请串行构建，避免同时清理同一份编译输出。

新克隆默认不开启。首次按末节解包后，如需跟随此仓库，在根目录执行一次以下命令。已有同名文件时先核对，命令不会覆盖。确保 `~/.local/bin` 已在 PATH 中。

```sh
mkdir -p "$HOME/.local/bin"
ln -sT heap-p11 debug/dist/current
ln -sT "$PWD/debug/dist/current/bin/heap" "$HOME/.local/bin/heap"
```

每次切换保留旧目录。若需回退，在 debug/dist 下选定已验证的旧目录，用临时软链接配合 `mv -Tf` 替换 current。清理历史包前，确认不再有进程或宿主配置引用它们。不要删除整个 debug/dist。

### 已安装的开发版 Hook

旧版 Hook 可能仍指向某次构建的具体目录。先用 `heap integration doctor codex` 检查。确认旧绑定属于这个开发仓库后，用 `heap integration update codex` 迁移一次，再检查 `current`。命令变化后在 Codex 的 `/hooks` 检查授权，新开会话验证。构建不会改写个人配置或替你批准 Hook。

开发期的稳定入口跟随 `debug/dist/current`。正式安装接管后，入口和所选集成跟随安装前缀下的 `current`。此时仓库内继续运行 `pnpm build` 只更新开发包。正式版接管的选项及备份步骤见[安装说明](installer/README.md)。

## 已有项目如何升级

先在业务项目根目录运行 `heap probe`，确认是 Shared、Private 还是未登记的项目。升级本机可执行文件不会自动改写项目。

- 已有 Shared 项目先备份未提交和忽略的内容，运行 `heap update`，再检查 `git status --short` 和 `git diff`。不要用全局替换修改旧名字。对提示保留的文件逐个核对，尤其是手工调整过的 Agent、技能和宿主配置。
- 新生成的 AGENTS.md 使用 `HEAP:START` 和 `HEAP:END`。Claude Code 里可用 `/heap:continue`，Codex 中查找 `heap-continue` 技能。宿主可能缓存旧命令，更新后新开会话检查。
- 现有外置 Private 项目继续使用已安装的 Heap。此前保存的私人知识及团队 Trellis 指引会保留。只为个人使用时，不要对团队目录执行迁移。
- 渠道数据默认在 `~/.heap/channels`。仅有旧渠道目录时沿用原位置，不会自动搬迁。可用 `HEAP_CHANNEL_ROOT` 指定位置。

## 第一次选择私人配置

在项目根目录的交互终端运行 `heap init --private`。首次设置按以下顺序进行。

1. 输入开发者名称，默认 local。可用 `-u alice` 预填。
2. 用空格选择 Claude Code、OpenCode 或 Codex，回车继续。可以都不选。安装到用户配置需要单独确认，默认拒绝。只想体验 CLI 可加 `--core-only`。
3. 选择内置规范、空规范、在线市场或自定义来源。只有选择在线来源才会拉取目录。Spec 仅接受普通 UTF-8 Markdown 文件。
4. 选择原生工作流、在线市场或自定义来源。自定义工作流按原文保存，请先核对命令是否适用于外置知识目录。`heap context --mode phase` 依赖工作流中的 `## Phase Index`。

完成后用 `heap probe`、`heap workflow` 和 `heap task list` 检查。项目证据写入私人 mainline.md。发现需求文件或包管理器冲突时，会新增可选的核对任务。不会执行项目脚本。

在脚本中用 `-y`，或在非交互环境中提供明确参数。默认使用本地模板且不安装宿主。以下是三种独立的首次设置示例。

```sh
heap init --private -y -u alice --empty-spec
heap init --private -y -u alice --codex --install-integrations
heap init --private -y --registry gh:org/market --template sample --workflow-source gh:org/market --workflow review
```

第二条会修改用户级 Codex 配置。第三条中的仓库名和模板 ID 需换成你信任的来源。执行前核对来源，宿主审批仍由你决定。

已初始化的项目再次执行不会重开选择或覆盖已有文件。可用 `heap init --private -y --append --template <id>` 补充缺失的规范。不支持覆盖旧规范、替换工作流或按包初始化。中断后在原副本执行 `heap init --private -y` 恢复待办。遇到内容冲突先保留现场并核对修改。

## 五分钟体验

在同一终端操作。用新的 Git 仓库模拟业务项目，保留真实 HOME 以便跨会话体验。下面会在用户目录创建私人知识和登记信息。需要完全隔离时，先在临时终端设置 `export HOME="$(mktemp -d)"`，不要在这个 HOME 下登录宿主。

```sh
demo=$(mktemp -d)
cd "$demo" && git init -q -b main
printf '# Demo\n\nTrack an idea without editing the checkout.\n' > prd.md
git add prd.md
git -c user.name=Demo -c user.email=demo@example.invalid commit -qm baseline
git switch -qc try-heap
heap init --private -y -u demo
heap probe
heap workflow
heap context
heap todo add "确认换会话后仍能看到这条想法"
heap todo list
heap journal --title "第一次体验" --commit - --summary "已查看 Todo"
heap history log
git status --short
```

预期 probe 显示 private，私人历史可见，最后一条命令无输出。知识在 `~/.heap/projects/<uuid>/knowledge`，无默认远程，请另外备份。团队普通 `.trellis/` 可保留，混合根、已有 `.heap` 或身份冲突先停下核对。不要把 probe 输出直接贴到反馈里。

**测试会话隔离**。只在演示仓执行，以下环境变量仅对单条命令生效。轻量演示允许空上下文。实际工作先补需求和上下文。

```sh
task=$(heap task create "Demo" --slug demo --base-branch main --description "验证私人任务隔离")
HEAP_CONTEXT_ID=dev:1 heap task start "$task" --allow-empty-context
HEAP_CONTEXT_ID=dev:1 heap task current --source
HEAP_CONTEXT_ID=dev_1 heap task current --source
```

前者有任务，后者为空（预期退出码 1）。旧版本清洗或截断过的 ID 可能共用旧指针。升级后分别检查 current，确认归属后显式 start 正确任务，避免凭旧指针续做。HEAP_CONTEXT_ID 优先，缺失或空白时回退到旧变量 TRELLIS_CONTEXT_ID。使用宿主原生会话时取消这两个手动设置。

## 可选的真实宿主体验

先选稳定安装路径，备份宿主配置。以下 install 修改用户级配置，由本人审阅 Hook 和授权。按需将 codex 换成 claude 或 opencode。首次体验建议用干净的演示项目。

```sh
heap integration install codex
heap integration doctor codex
codex -C "$demo"
```

先问「这个项目还有什么待办？先不要改文件。」再新开会话问「上次的工作能继续吗？」观察能否找到待办、是否先确认任务。doctor 只检查安装，无法证明事件送达或模型遵循。Codex 可写沙箱从业务根启动，子目录可能误判。团队与私人 Hook 同时启用仍待验证。不要将真实项目内容交给未经批准的服务。

临时停用注入可在启动宿主前设置 `export HEAP_INTEGRATION_DISABLE=1`。更新安装用 `heap integration update codex`。结束试用时仅撤销自己新增的适配，再在演示项目根执行解绑。解绑保留私人历史。

```sh
heap integration uninstall codex
cd "$demo" && heap project detach
```

## 遇到问题时

在出现问题的工作目录、同一会话环境中执行。先看现有报告，必要时保存，再复现一次。只给需要观察的命令打开记录。

```sh
HEAP_DEBUG=1 heap task current --source
heap debug
```

连续观察可用 `export HEAP_DEBUG=1`，结束用 `unset HEAP_DEBUG`。只覆盖继承该变量的 Node Heap CLI，默认关闭。不会捕获 Python 启动器、宿主内部事件、对话或命令输出。崩溃和强制终止可能没有退出记录。

报告包含当前环境和项目状态，以及该 HOME 跨项目最近 32 条退出事件。事件只含时间戳、耗时、退出码和白名单命令名，未识别项用 unknown 或 null。快照反映导出时的目录和绑定。缺少会话变量、系统 /usr/bin/python3 或 /usr/bin/git 时字段可能未知。storage 为 unavailable 时检查 HOME 及 ~/.heap/debug 的归属、权限和链接，勿放宽权限。事件存于 ~/.heap/debug，`heap debug --clear` 清理所有项目的记录，不删除已导出的文件。

```sh
report=$(mktemp "$HEAP_REPO/debug/inbox/report.XXXXXXXX")
heap debug > "$report" && cat "$report"
printf '%s\n' "$report"
```

按[反馈模板](FEEDBACK.md)贴出核对后的报告，或在本仓库新会话引用本地文件。时间、命令顺序和工具版本也可能敏感。按需删去无关事件，用完自行移除导出件。

## 旧版目录布局与开发者重建

为兼容已有脚本，仍会生成 `debug/dist/heap-p11.tar.gz` 和同名 `.sha256`。这个包使用直接运行的目录布局，不包含安装向导。仅从可信渠道接收。在两文件所在目录校验后解到新目录，保留整个目录结构。

```sh
mkdir -p "$HOME/.local/opt"
base=$(mktemp -d "$HOME/.local/opt/heap-p11.XXXXXXXX")
sha256sum -c heap-p11.tar.gz.sha256 &&
  tar -xzf heap-p11.tar.gz -C "$base" &&
  export PATH="$base/heap-p11/bin:$PATH"
command -v heap
cat "$base/heap-p11/BUILD_ID"
```

从干净的 heap-p11-complete 源码重建需 pnpm、GNU tar 和 gzip。在仓库根目录执行下列命令。打包只取当前构建和本机安装的生产依赖，BUILD_ID 只标识 HEAD。已有解包目录时另选新目录以免混版。

```sh
pnpm install --frozen-lockfile
pnpm build && { test -L debug/dist/current || node debug/pack.mjs; }
(cd debug/dist && test ! -e heap-p11 && sha256sum -c heap-p11.tar.gz.sha256 && tar -xzf heap-p11.tar.gz)
```
