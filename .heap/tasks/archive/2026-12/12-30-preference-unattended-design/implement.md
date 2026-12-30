# 执行与验证计划

- [ ] 用户批准本版方案后复核 startup、任务模式、项目工作流和批准范围，完成 1.4 后启动。MA 主持研究，按 catrice 当时默认配置派 SA 独立反例审查及必要的临时测试代码，记录作业职责。MA 独立复核，偏差接续原作业。
- [ ] R1 对读 P5、路线决策、P3.0/3.1、工程实践、测试、质量门、Agent 审查和分支交付归档。核对 workflow、spec、发行与项目入口、Python 状态转换和 runtime-unattended 集成测试。用 heap unattended --help、init --help 与源码交叉定位。
- [ ] R2/R3 在 /tmp 用 git init、heap init 建 Shared 和外部 Private，各覆盖首次初始化和已有项目接入。使用隔离用户目录与安装版 heap config --user、heap config explain KEY --compare-user，对照项目本地 task mode、task testing。记录 git status、可见文件与批次检查点。两种模式均跑主路径，负例按边界抽样，发现差异再扩展。
- [ ] S1 真实 Agent 只读调查，前后核对 startup、任务绑定、个人库访问和批次状态。S2 批准到验收，触发一次普通失败、返工、复验，尝试越界领取。检查强制门、审查独立性、旧测试记录及 skip 与 passed 区别。比较有无个人偏好时的交互。
- [ ] S3 五任务设置依赖链、需决策阻塞项和独立项，比较用户委托排序与 init 实际输入。用 unattended init/next/begin/fail/block/resume/finish 验证顺序、重试耗尽和隔离。仅在夹具内分开模拟明确授权与缺少授权，实查本地交付效果及 Journal，区分 CLI 与外部步骤。
- [ ] S4 旧格式或现行未采用偏好的批次作为对照，标明版本。领取后、实际副作用后但 finish 前中断，换会话检查 continue --task、next 与 Git 历史、归档目录和 Journal。改偏好、换用户、缺原批准、过期、revoke 分组验证，确认无重复执行或错误放行。至少一次真实 Agent 新会话恢复，按宿主差异补 Hook 观察。必要能力不可用则报告缺口。
- [ ] R4 输出 research/decisions.md（职责矩阵、方案成本、兼容策略、后续取舍）、research/evidence.md（四场景证据与局限）及 MODE.md（问题、替代、结论、分歧）。MA 对照 R1–R4 复核关键正反例、隐私及 git diff --check。未解决的必验项不判通过。
- [ ] 仅交付研究材料，按项目规则完成本地提交、归档、Journal 和本地 main 集成，核对范围。无代码交付或分发改动，不主动触发无关构建或全量测试，保留必需检查。
