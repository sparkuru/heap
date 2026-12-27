# 交付顺序与集成验收

- [x] 最终规划通过后依序激活各子任务。主控管理分支和任务状态。Catrice Codex gpt-6.3-astra medium，独立实施和检查，任务资料与规范由子代理补读。子任务共用入口文件的改动串行集成。
- [x] 先落地 storage → scope → delivery，验收无活跃任务的新会话。再完成 catalog → cli → memory。各子任务完成时记录测试结果、范围、提交及未验证限制，按子任务先于父任务的顺序归档。
- [x] 在 /tmp 复制验收目标为 prd.md，准备隔离 HOME、trellis init 基线、Shared、Private、同项目两副本、含上游 AGENTS 的稀疏 docs 仓库和旧版知识库。禁止操作真实 MyTerm、个人宿主配置或线上仓库。
- [x] 采集旧命令输出与业务树、Git 索引及排除规则基线。实际完成空项目、旧项目、重复初始化、取消、冲突、恢复、跨副本、归档重试和无 Hook 回退路径。按 PRD 逐项复核。
- [x] 运行受影响的 Vitest 组、pnpm lint、pnpm typecheck。共享运行时变化后编译模板并运行 pnpm test。检查 diff 和生成物一致性，更新 CLI 规范、用户文档和兼容说明。失败时暂停后续写入，保留可用包和历史。
- [x] 提交实现，在根目录运行 pnpm build。对照 BUILD_ID、readlink -f ~/.local/bin/heap 和 debug/dist/current/bin/heap，在仓库外验证 heap --version 及打包后的关键命令。完成父任务归档、日志和本地合并，不推送。

## 验收记录
实现提交 fbd546cf。Catrice 所有作业均核实为 Codex gpt-6.3-astra medium。按依赖确定接口后并行实现，统一集成。pc-review-data 和 pc-review-ux 独立审查。隔离 trellis init 基线、旧 Shared/Private、稀疏 Git、两副本、真实 PTY 全通过。业务索引、原生文档、exclude 和 sparse-checkout 校验一致。pnpm lint 的 OMP 错误修复后 CLI lint 通过，typecheck 通过。pnpm test 中 Core 347 通过、1 跳过，CLI 2633 通过，唯一失败的 Copilot 基线核对新增提示后单独复跑 1/1 通过。另有 13 个 Python 用例通过。pnpm build 已切换本地 current 到 fbd546cf921b-gPq9YN，验证链接、版本 0.6.17、BUILD_ID 和打包后的跨副本读取。保留旧包，未推送。宿主使用事件回放，未测试真实模型执行及 Windows。
