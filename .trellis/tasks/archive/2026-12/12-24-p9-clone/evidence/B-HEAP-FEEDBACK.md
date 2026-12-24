# P9 独立 clone 反馈

## 来源和隔离

仅在 B 的 /work 操作，uid 1000。git status --short 初始为空，git ls-files -s 显示 .heap/bin/heap 为已跟踪 100755，未见跟踪的符号链接。检查 .git/hooks 仅有 sample，.heap/config.yaml 无启用的生命周期 hook。检查入口、脚本调用点及配置后使用项目入口，下列 heap 均代表 .heap/bin/heap。入口以 python3 -IS 加载同项目 scripts/heap.py。用 Python hashlib 比对 .heap/scripts/runtime.json 全部 36 项一致，脚本目录无符号链接，.heap/.version、回执和 heap --version 均为 0.6.17。回执与代码同源，只证明本地一致性。未做完整源码审计、独立签名验证、宿主隔离穿透测试或 hook 审批。B 无 .agents/skills/trellis-start/SKILL.md，按本地 workflow 手动读取上下文。id 命令缺失，用 os.getuid() 取得身份。

## 接续体验

- heap task list 仅有 alice 的 12-24-ledger，in_progress。heap task current --source 初始为 none。heap continue --task 12-24-ledger 后仍为 none。旧头为 main unborn dirty，当前为 main 5424e58 clean，任务元数据摘要一致。结合 git log、原交接说明和业务复现确认差异。建议 continue 直接标注首提交前生成的头，保留冲突提示。
- heap developer bob 创建本地身份和 bob 工作区。heap task start 12-24-ledger 后 current --source 为 session:bob-session。保留 alice 的归属。heap task validate 12-24-ledger 两份清单各 1 项通过。未探测其他会话，未验证自动注入。
- heap task testing 显示 normal，原末次结果 failed。用 heap task testing --record passed --reason 加入本次 6 项结果，仍提示历史失败，便于核对覆盖范围。建议另存被测文件摘要，区分同 HEAD 的工作树。详见 ACCEPTANCE.md。
- heap todo list --all 显示 pending，heap todo done 0b96b40011ce89f055310794 后显示 done，保留原文并新增 .done。heap handoff 对已有文件退出 1，提示手动追加，已按提示保留原头并追加结果。建议 continue 突出最新手写进度，避免旧 Next action 被误读。
- 无宿主阻塞。任务保留 in_progress，branch 与 base_branch 都是 main，归档风险来自原交接记录，未尝试验证。提交和归档由 MA 处理。
