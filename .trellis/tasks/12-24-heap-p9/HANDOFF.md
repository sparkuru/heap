# Objective
共享项目克隆后无全局 CLI 和 Node 仍能接续工程。开发仓库继续使用 .trellis。
## Current phase / Current task
P9 已完成 6/7。父任务保持 in_progress。仅剩 12-24-p9-host，关联 12-24-p8-field。未自动批准任何宿主能力。
## Completed work
c91381d5 Hook 配置提示，b3ca5173 私有失败和 Channel 反馈，0e89ef4d 分发、纯 Python 运行时和 Git 环境，bfa34356 CLONE、README 与规范。子任务和验收材料在 ../archive/2026-12/12-24-p9-*。
## Architecture decisions / User decisions
用户明确沿用原版分层。发行端 Node，项目端 Python 3.9+ 标准库。共享实现，安装端隔离，显式本地执行前审查来源。技术研究的混合 JS 建议已否决。无 Lite、完整 IAC 或 MCP。
## Pending work / Blockers
p9-host 真实 Codex 在 /tmp/p9-ma.pENBHI/codex 报告项目配置不受信任，首次输入未观察到自动工作流状态。P8、P9 均未完成宿主验证。不能以手工读取、生成配置或合成事件替代。
## Relevant files / Git state
分支 heap/roadmap-p0。保留用户 readme.md 原差异、两个未跟踪测试文件及原有未跟踪 PROJECT。新 CLONE 单独提交。原样本中的 prepare、start、README、COMMON、FULL/COVERAGE、HANDOFF、CHANNEL、PRIVATE 增量保留在工作树，仍未跟踪。发布整套样本时需由所有者一并纳管。未推送。
## Catrice jobs
catrice.tsv 记录 20 个作业、26 轮，全为指定 Codex 模型 low。p9-host 在临时项目，其余在开发仓库。各轮已结束并验收。SA 未缓存输入 775981、缓存读取 13846558、输出 129065。MA 同一 p9 时段，独立计量。
## Verification
CLI 2288 通过，Core 344 通过 1 跳过，Git 集成 7 通过。build、lint、类型检查通过。16 个样本可准备。双会话证据见归档 p9-clone/evidence，A 5424e58、B eed6fee 仅存在于临时测试仓。最终构建另离线复核。真实只读元数据、同版本升级和特殊路径均复核。没有重做 FULL 的业务验收。
## Known risks
未在 Windows、macOS、Python 3.9 实机验证。CLONE 隔离助手依赖 Linux bubblewrap 与 seccomp。首次无批次时 unattended next 错误笼统。版本清单只检查一致性。原有已发布旧 CLI 不受新版隔离策略约束。
## Recommended next steps
在用户已审查并批准的独立项目，以同一 Catrice 配置重新验证首次输入、任务切换和新会话。SubagentStart 另需用户允许的匹配宿主角色触发路径，本轮禁止原生与递归派工。保留 P8 原证据，确认真实宿主事件后再归档。
