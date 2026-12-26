# Heap P11 体验与反馈

从这里开始试用。遇到问题时看[反馈模板](FEEDBACK.md)。这里只存手册和打包脚本，`dist/` 与 `inbox/` 的本地内容由 Git 忽略。Heap 不自动上传报告。

## 直接使用

本机已配置 `~/.local/bin/heap → 本仓库/debug/dist/current/bin/heap`，在任意目录都可运行 `heap`。在仓库根目录执行以下命令，设置反馈目录并检查当前版本。若之前手动将旧包放在 PATH 最前面，请新开终端。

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

## 五分钟体验

在同一终端操作。用新的 Git 仓库模拟业务项目，保留真实 HOME 以便跨会话体验。下面会在用户目录创建私人知识和登记信息。需要完全隔离时，先在临时终端设置 `export HOME="$(mktemp -d)"`，不要在这个 HOME 下登录宿主。

```sh
demo=$(mktemp -d)
cd "$demo" && git init -q -b main
printf '# Demo\n\nTrack an idea without editing the checkout.\n' > prd.md
git add prd.md
git -c user.name=Demo -c user.email=demo@example.invalid commit -qm baseline
git switch -qc try-heap
heap init --private -u demo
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
TRELLIS_CONTEXT_ID=dev:1 heap task start "$task" --allow-empty-context
TRELLIS_CONTEXT_ID=dev:1 heap task current --source
TRELLIS_CONTEXT_ID=dev_1 heap task current --source
```

前者有任务，后者为空（预期退出码 1）。旧版本清洗或截断过的 ID 可能共用旧指针。升级后分别检查 current，确认归属后显式 start 正确任务，避免凭旧指针续做。使用宿主原生会话时取消手动的 TRELLIS_CONTEXT_ID。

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

## 离线分发与重建

交付时一起复制 `debug/dist/heap-p11.tar.gz` 和同名 `.sha256`。包内附运行依赖与两份手册，无需 npm 联网。仅从可信渠道接收。在两文件所在目录校验后解到新目录，保留整个目录结构。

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
