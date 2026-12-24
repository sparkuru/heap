# 04 验收 · 9f65bcba

2026-12-24。catrice p2-stage-init 一轮，p2-private-guard 三轮，p2-private-integration 两轮，p2-private-review 一轮。独立审查发现参数错误后残留规则、错误认领、普通软链回归、附加目录冲突、主线发布顺序。返工后验证通过。

MA 使用 /tmp/heap-p2-ma.pvIw4a。空目录、根 PRD、冲突、已有脚本均重跑。仅冲突生成可选 planning 引导，不绑定，归档后不重开。PRD 字节与主线不变，未执行项目脚本。私有 Git 安装覆盖 Codex、Copilot、Claude 可选状态栏，重跑和本地更新、归档和日志均保持 HEAD、索引字节、用户文件及未跟踪状态。跟踪冲突、错误布局、Codex 目录占用及中断后强制重入均未认领用户文件。非 Git 转 Git 后验证仅原 PRD 可见。

构建、lint、typecheck、全量 core 343 通过 1 跳过，CLI 2066 通过（含用户未提交的 3 个 fixture 测试）。最后一次收据调整后重建 CLI 并复验 CLI 全套及脏仓库。未改用户 fixture，无对其新增依赖。

范围限本机 Linux。阶段校验命令只识别根 package.json 常见脚本。私有模式依赖 Git 本地规则和原子写入能力，拒绝共享 worktree 和无法预检的远程 spec，不清理历史或阻止强制暂存。卸载后应复核本地排除规则。
