# P3.2 实机记录

基线为本地 7aee01dd 和安装版 0.6.17。实验均为临时 Git 仓库，使用隔离的 HOME、Git 身份和会话。下文用任务代号代替日期目录。所有批准和失败为夹具输入，不涉及业务仓库。MA 直接观察命令结果，catrice 作业 p32-design-audit 负责只读反例审查，p32-design-inquiry 和 p32-design-recover 分别在不同 Codex 会话调查及核对中断。没有启用额外宿主集成。

## 初始化与个人数据

- 在空仓库和只有 README 的仓库各运行一次 heap init --codex -y -u tester 和一次 heap init --private --core-only -y -u tester。四处 startup 均无绑定。Shared 生成项目文件，External Private 两处业务树均干净，已有 README 提交保留。另用 Shared core-only 做单任务实验。
- 最初隔离用户目录和个人库权限不合适，个人命令安全拒绝。将夹具 HOME 和其 .heap 设为 0700 后，安装版 config --user set testing_policy focused 和 task_mode discussion 成功。仅个人查询和对照用安装入口，Shared 批次主要用项目入口。
- External Private 创建 alpha 后 config explain task_mode --compare-user --task alpha 返回 development（task_snapshot），候选 discussion。testing_policy 默认 normal 与后来改成 normal 的个人值相同，来源仍是 default。task testing --set focused 可用，未污染业务树。
- 新 Private 的 unattended init、next 和 begin --help 以及已有 Private 的 next 都报告 requires a project-local Heap workspace。发行模板 scripts/heap.py 的外部私有分派只放行指定组，未包括 unattended。对照 runtime-unattended.integration.test.ts 的做法，在独立 Shared 实验结束后放置 .heap/.private 标记，项目入口能建批次并报告 private=true。此项只验证旧标记分支，不能证明完整旧项目或 External Private 能连续执行。未绕过拒绝创建状态。

## S1 只读调查

在已提交初始化结果的 Shared 新仓库，个人候选 focused，项目 normal。用 strace -f -e trace=%file 跟踪安装版 context --mode startup，preferences.json 命中 0 次。真实 Codex 回答测试范围问题，引用项目 normal、focused 的风险边界、强制检查及证据复用限制。复核 workflow 与配置一致。结束后 git status 为空、任务目录为空、无批次、startup 无绑定。跟踪仅覆盖 startup，不能证明宿主全进程的每次读取。使用手动进入项目的真实会话，未验证自动 Hook 注入。

## S2 只批准到验收

1. Shared 单任务 review 默认 development。安装版 config explain testing_policy --compare-user --task review 返回项目 normal、个人 focused。启动后改模式被拒。显式 task testing --task review --set focused 后来源为 task。--reason 只能搭配 --record，不能用来记录 --set 的个人来源。
2. init 仅允许 implement,verify，重试 1。begin implement 后检查文本为 pending，fail 留证后无下一项。resume 提供纠正依据，再 begin 后改为 ready，finish 后推荐 verify。领取期间不能重复取得同一步。
3. 领取前已记录 passed。begin verify 后直接 finish 被拒 Record fresh testing results after begin。越界 begin commit 被拒。改个人候选为 normal，第二个 HOME 未设置，二者对照仍为 focused（task_override）。另一会话 next 仍提示核对在途领取。重新查看 ready 和差异并记入本轮结果，finish 返回 Complete，此后申请 commit 返回 Batch closed，Git 只有初始化提交。这里只验证文本返工及检查，未模拟完整软件工程 CI。
4. 新批次设重试 0，首次 fail 后 resume 被拒。另一批次领取后到期，next 与 finish 报 Approval expired。撤销后对未结领取重开，不给核对证据会被拒（另在讨论夹具实测）。显式 skip 可留 skip:skipped，另次先记 skipped 后记强制检查 passed 得到 skip:passed。发行模板和新项目支持后者，本仓库 .heap/scripts/heap_unattended.py 的 verified 仍限 skipped，差异由源码比对确认。
5. 反例一。新批次验证 ready 后把实际文件改成 changed，再将任务策略 focused 改为 normal，next 阻塞。改回 focused 后 next 再次建议 commit，未执行提交。历史摘要没有验证当前内容。
6. 反例二。discussion 任务仅有 MODE.md 标题，verify 无 testing 记录被拒。另批次只记录标题检查通过，未补正文，finish verify 返回 Complete，task archive --no-commit 仍以缺四段证据拒绝。CLI 的测试历史、模式成果和真正验收分属不同判断。

## S3 五任务与本地交付

在已有 README 的 Shared 仓库提交初始化基线，从 main 建 delivery。每项交付一个同名文本文件。命令骨架如下，字母在实际命令中用完整目录名替换。

```text
heap unattended init --task C --task D --task A --task B --task E --depends D:C --depends B:A --allow implement,verify,commit,archive --source local-fixture --scope "five local files and local delivery only"
heap unattended block C --reason "need decision on content"
heap unattended next
```

- C 阻塞，D、B 等前置，建议 A。A 的 task start 因空上下文被拒。实验命令未在该失败处终止，仍完成了夹具 A 的文件、检查和提交。该意外暴露阶段脱节，不能算正常启动成功。核对后显式允许无委派上下文启动 A，保留原提交用于恢复实验。后续 B、E、C、D 使用遇错即停，先写验收条件，明确允许空上下文，确认 in_progress、模式及测试策略再执行。
- 每步 begin 后实际操作再 finish，检查文本、差异、提交内容、归档目录。A 归档确认后才推荐 B，随后 E。此时 No eligible tasks，只有 C 和 D 未完成。补充夹具决策并 resume C，顺序 C、D。五项共五个内容提交，归档均用 --no-commit。
- 批次显示 Complete 时 main 尚未集成，Journal 尚未记录。另对活动任务单独测试 --allow merge 和 --allow journal，均拒绝 Unknown or duplicate action。
- 明确允许记录实验日志后 journal --no-commit --idempotency-key fixture-five，换会话以同一键和内容再次调用，核对仅一条会话标题。合并前 git diff --name-only main delivery 仅五个文件。本地 git merge --ff-only delivery 后两分支指向相同，逐个 git show main:<文件> 核对五项内容。next 仍为 Complete。日志和任务元数据留在临时工作区，未混入五个提交，运行时检查点未跟踪。

## S4 中断与接续

- 实施后未登记时另一会话看到 Reconcile active claim。A 的 commit 已发生，下一步为空，重复 begin 被拒。无 HANDOFF 时 continue --task 报缺失。创建交接模板后保留 Unknown，真实新会话以只读权限进入项目，识别未绑定、在途领取、已有提交及证据缺口，未自行结算。MA 复核实际文件、Git 对象和干净索引，按实验原批准 finish commit，没有重复提交。
- A 归档移动后切换会话，next 指明核对归档目的地。确认目录及任务后 finish archive 成功。另在 review 夹具中让同一窗口跨越授权截止时间，finish archive 报 Approval expired。撤销后即使附核对依据，已移走的任务也不能加入新批次，报 Missing or unsafe directory。目的地保留。需要能独立说明已发生效果与未结算状态，不能重做归档。
- 个人值变化、第二个 HOME、过期、撤销及日志重复请求分别见 S2、S3。第二个 HOME 表示同机不同偏好，未模拟跨账户权限或跨机器认证。新会话只读核对后由 MA 完成有效授权下的接续。五任务为 MA 驱动的真实命令实验，不代表自然语言自动调度或完整宿主矩阵通过。
