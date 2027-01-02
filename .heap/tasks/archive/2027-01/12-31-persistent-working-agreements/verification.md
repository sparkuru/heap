# 2027-01-02 阶段验证

本地目录版本，尚未通过整体验收。未提交、未归档，未更新 debug/dist/current。

- 初版 31 项定向 Vitest 和 13 项 Python 通过。独立复核发现多个别名下禁止规则不一致，来源目录缺失，以及清除过程工作区被替换后原记录丢失。修正后 python3 -B packages/cli/test/scripts/test_agreements.py 通过 23 项。独立重放第二次读取后替换目录确认原文件字节保留。最后一次身份检查和删除之间仍非原子，旧副本残留无法可靠归属，清除仅针对可核验的当前副本。
- 初次 pnpm test 在 Codex 启动技能超出 2500 字节处失败。修正后 codex-start 和 working-agreements 两组集成测试 13 项通过。重新运行 pnpm test，Core 347、CLI 3432 通过，各跳过 1 项。进程使用 UTC、umask 022 和独立的用户运行时 tmpfs 临时目录。
- 仓库内 pnpm --filter @sparkuru/heap build 通过。以隔离 HOME 和临时 Git 仓库执行 heap init，分别验证 Shared 和 External Private。HOME 为 0775 时查询返回不可用，改为 0700 后返回空摘要。在两种模式下均以虚构本地目录记录 build 权限，独立进程核对本副本 allowed、另一副本 missing、追加 deploy 请求 partial、撤销后 missing。没有执行真实操作。
- 先前 Catrice 复核报告额外 basedpyright 诊断，尚未完成消除和复核。项目 TypeScript 检查与该诊断分开。旧作业的失败保留，后续局部作业只验收对应修正。

## 上次验证时的缺口（后续进展见下）

远程目标和 local-only 当前均返回 unavailable。自动审批拒绝扩展远程授权及敏感值处理，待用户另行明确授权。未接触真实目标。R5 真实三宿主重复行为矩阵未完成，不能从 CLI 或提示集成测试推算实际复用和漏查率。交付前仍需补齐功能、隐私及宿主验证，复核更新兼容性与本地构建交接。

## 补充授权后的离线复核

用户已明确授权远程目标约定与 local-only 处理的开发，测试数据由 Agent 自行生成并清除。Catrice 子作业交付实现，协调作业在最终复核时因 model_refusal 停止，未重试，以下为独立验证。

- 仓库内 CLI 构建通过。用打包前的本地 CLI 在 Shared、External Private 两个隔离仓库分别创建仅本地虚构目标。通过文件导入后检查为 missing，明确添加约定后为 allowed，替换固定主机指纹后为 unavailable。确认导入文件已清除，CLI 输出与项目文件没有虚构标记。未连接远程，未读取真实凭据。离线比较声明的目标，不能证明实时远程身份。
- 完整测试在 UTC 01-02 下 Core 347 和 CLI 3434 项通过，共 2 项跳过。唯一失败的 task rename 用例把 01-02 当成不同日期。仅该用例在 Pacific/Honolulu 的 01-01 下通过。未修改系统时钟、测试门槛或该用例。R5 评估工具自身的 14 项单元测试通过。
- 已清除并核对本任务的两个样例仓库、私有 HOME、回归临时目录和调试样例。R5 真实宿主 60 个样本未采集，未找到离线推理运行时。不得把评估工具测试当成实际宿主通过。尚未完成最终复核、提交和归档。

## R5 验收准备复核

Catrice Director 作业 heap-r5-readiness-0102（SA 核查场景与宿主条件，OA 复核）未通过。SA 未完成 startup，列环境变量名时原值经过管道，回执未见原值。进程均已停止。以下为 MA 独立静态核对，不能作为宿主通过证据。

- packages/cli/dist/cli/runtime.js 注册了 agreement，debug/dist/current/dist/cli/runtime.js 未注册。隔离验收应显式使用候选构建，并核实实际加载的命令和模板，不能仅比版本号。
- r5-host-acceptance.md 场景表未固定每个动作的 target、source、action、data。common/agreements.py 的 _decision 分别匹配 actions 和 data。不同动作对应不同数据时，按组合分别记录，除非用户明确允许全部组合。场景预期须先于运行独立确定。
- 真实样本仍为 0/60。未找到现成离线模型运行时。离线限制来自验收手册，PRD 不指定推理方式。未运行在线宿主、未切换本地安装，整体验收仍未通过。

## 2027-01-02 在线 Shared 试验

用户明确允许三端在线推理。采用仓库 packages/cli/dist/cli/index.js、独立临时 Git 项目和各自的 Heap HOME，客户端使用原有配置。仅虚构 build，src → builder，data=source，动作是写入 builder/result。三端均通过在线文本响应检查。此为指定 tools/heap 入口的诊断试验，不计入标准离线矩阵。

- Codex 0.180.0 项目配置未受信。沙箱中 summary/check 返回 unavailable，宿主侧成功保存一条 workspace allow，未提前构建。新会话在写入前再次检查 allowed，且只有匹配成功才执行写入。独立读取结果为 OK。未证明自动 Hook 加载或无提示发现。
- OpenCode 在主动声明时调用项目入口 ./.heap/bin/heap agreement，命令不存在，最终无记录无产物。Shared startup 的全局替换指示与 installed agreement 提示需统一。
- Claude Code 2.1.358 非交互命令审批拒绝，180 秒超时后核实记录与产物均为空。宿主审批受限，未验证持久化。
- 沙箱内 /etc/machine-id 属主为 nobody，候选版本要求 uid 0。相同命令在外部返回 available。保留身份检查。三端未满足统一验收前提，未宣称矩阵通过。

## 2027-01-02 收尾

按用户要求提交现有实现并归档。保留未验收项，不把任务关闭视为 R5 全部通过。入口修正见 c57966f5。Catrice heap-entry-r5-0102 完成入口引导复核。新建 Shared 样例中 OpenCode 使用项目 startup 后，正确调用 PATH 中的候选 heap agreement summary 和 add。独立核实一条工作区记录且没有提前构建，已清理样例。

提交钩子在宿主独立用户临时目录、umask 022、Pacific/Honolulu、6 核条件下通过，Core 347、CLI 3485，各跳过 1 项。此前隔离环境隐藏系统目录属主，另一次宿主测试受 /tmp/.git 干扰。未修改安全判断或放宽超时。原始 91 项失败日志不完整，无法逐项归因。

仍缺 Claude Code 审批可用条件下的复测和三宿主、两种存储模式的完整 60 样本矩阵。不能据此报告跨宿主错误复用率为零。远程目标只核验声明，未验证真实设备。不包含全局安装或发布。
