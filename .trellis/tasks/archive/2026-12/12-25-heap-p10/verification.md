# P10 验收记录
证据根 /tmp/heap-p10.bfjpL7，Linux。原始现场 /tmp/luna-heap.EMh8ma 仅引用 REVIEW、RESULT 和反馈摘要。
- PASS 基线复现。moonlight 7e82ce9eb830c4317a11b4a4cdea4124865f9934 独立 git clone --no-local，未共享对象，tracked 和 full 移除临时 origin。full 仅额外复制回执列明的 54 个平台文件，不含私人状态、未跟踪日志。git ls-files -s 一致，1200 条，SHA256 8ff21068bd76e5deefe1b67365cc4ae26a5a7a0dcaf0b6a56fc75287d8ff54fb。旧构建在第三份 baseline 执行 migrate 退出 1，缺 trellis-continue/SKILL.md，未移动根。见 baseline.log。
- PASS 历史基线。jq 提取 archive 下 JSONL 的 file 字符串，1723 条旧根引用，和 git ls-files 精确比较 162 条缺失，逐项 stat 均不存在，全部属于 tasks。18 条活动引用均已跟踪。原归档 714 项、任务 69、spec 32、workspace 3。未判定历史移动原因。

## MA independent results
- PASS A/B/C。两份副本用 packages/cli/bin/heap.js migrate 均 2，预期落盘且阻止静默遗漏。见 full.log、tracked.log、repeat.log、最终构建 full-final.log 和 final.log。原规则下 git ls-files --others --exclude-standard 找到 0 个归档与入口。报告 714+2，workspace 3 另列，未建议强制暂存。tracked 缺失 54 个平台文件，保留删除状态，full 无缺失。定位 AGENTS、readme、mainline 和 policy。映射后缺 162，历史未改，活动清单 18/18 可定位。重复执行 2。两份首次迁移前后 .git/index 原始 SHA256 各自不变。未改 HEAD 和分支。
- PASS D。两份 migrate --rollback 均 0，sha256sum -c 对照 *.before、find 模式对照 *.mode 无差异。最终构建 full 只读 .git 和 index 重查 2，index 字节相同，备份目录 700 文件 600。只读 scripts 重试 1 EACCES，恢复权限后 rollback 0 显示无事务，文件、模式与 index 不变。见 readonly-git.log、restore-final.log、interrupt.log、interrupted-restore.log。实际发布中断另见 F。
- PASS E。无效 create-pr 和旧 continue 提示已移除，保留审批和独立阶段入口；同分支仅为已批准非 PR 归档指明例外。长文件提示人工阅读，帮助可发现。模板 cmp 0。Channel 建议未来分开返回持久化与投递结果。Continue 建议区分缺失、格式错误和冲突，冲突要求人工核对。未改默认退出码。
- PASS F。PROJECT/MIGRATE/accept 退出 0，/tmp/heap-p10-f-y4oh3jqs/commands.jsonl 和快照。双根 1，改名后 SIGKILL -9，重入 1，rollback 0，正常与重复 2，回滚两次 0，Private 标记迁移和回滚 0。人工窄规则后 0，独立 clone 接续 0。初版缺 description、check 清单和模式基准已返工。中间一次并行构建临时移除 dist 导致验收失败，最终串行实测通过。
- PASS G。仅 tracked 在 2 后人工追加 .heap/tasks/archive 例外与 .heap/bin 两个文件窄例外，未改产品诊断。重查 0 见 recheck.log。临时本地提交 c2bd18f4，git clone --no-local 到 peer，无远程。790/790 原项目条目和 12 项新增，全部 1212，714 归档、69 task.json、32 规范、3 既有工作区文件哈希保持，入口模式 100755/100644。未新增身份或指针。仅限本地副本，不能据此授权公开历史。
- PASS G 接续。独立 p10-peer 会话 01a2ab93-a055-7272-b9bf-f07a3033acba。审查启动器、manifest 36 项校验、无启用 Hook。env -i 仅 PATH Python/Git，独立 HOME，禁 Git 协议。current 初始 1，developer、start、validate 0，首次 continue 1 缺 HANDOFF，Todo 创建完成、README 四处操作路径修正和交接后 continue 0。MA 复查 current、continue.log、git diff --check 和 4 个目标存在。未改业务代码。
- PASS pnpm build、CLI typecheck 和 lint 均 0。FAIL 默认环境 pnpm test 1，core 344 通过 1 跳过，CLI 2307 通过 1 失败。仅 template-fetcher.test.ts:875 本地化 Git 返回 unknown，LC_ALL=C 定向重试通过。迁移、更新、Private、Runtime、流程相关测试通过。未改无关 registry 逻辑。
- BLOCKED unshare -n 权限不足，未证明内核断网。NOT TESTED Windows 执行、非 Linux 迁移、真实宿主事件、断电和所有特殊文件系统。NOT APPLICABLE 本轮无业务构建或发布。真实副本未带私人日志和真实本地身份。模拟身份、指针、只读和恢复使用合成或临时副本。
