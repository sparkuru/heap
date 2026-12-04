# 上游候选筛查与本地对照

## 范围与方法

2026-12-02（Asia/Singapore）检查 [mindfold-ai/Trellis 开放 issue](https://github.com/mindfold-ai/Trellis/issues?q=is%3Aissue+state%3Aopen) 共 74 项、[开放 PR](https://github.com/mindfold-ai/Trellis/pulls?q=is%3Apr+state%3Aopen) 共 22 项，逐项浏览标题并深入读取所选 issue、部分对应 PR 及相关讨论。也查看了近期合并 PR 的列表，但没有逐一审计全部 214 个已合并 PR。

本地对照包括现有 12 个未归档任务、231 个归档 task.json 及其任务文档。历史归档中 10 个 2026-01 task.json 无效，未据此推断任务内容；任务状态或提及 issue 只代表有记录，不自动证明当前代码已修复。以下未进入候选的条目标记为标题筛查，不宣称已逐一运行复现或证明本地不受影响。创建本次任务之后新增的条目不属于以上基数。

优先级依据：可能覆盖用户配置的风险优先；其次为错误提交、任务状态损坏、主要平台工作流可靠性以及功能收益和实现成本。所选项目的验收和未决设计选择见各子任务。

## 已核对的关键证据

- #620：`packages/cli/src/commands/init.ts:909` 添加平台时调用 `initializeHashes`，`packages/cli/src/utils/template-hash.ts:358` 仍重新计算 `.trellis/` 下未排除文件；`packages/cli/src/commands/update.ts:966` 依据哈希分类。后续已使用本仓库构建的 CLI 在临时项目中复现添加平台及完整 reinit 路径；前者在非强制 `update --skip-all` 后实际丢失自定义配置。证据见 `12-02-preserve-init-hash-baselines/research/baseline-reproduction.md`。
- #630：`.trellis/scripts/common/safe_commit.py:144` 在指定任务时返回整个 archive。隔离临时目录中调用 helper 得到 `.trellis/tasks/archive`；尚未复现完整自动提交。已有 `.trellis/tasks/archive/2026-05/05-13-fix-auto-commit-gitignore-bleed-273/prd.md`，这是其他归档任务受影响的剩余范围。
- #511：`.trellis/scripts/common/task_store.py:631` 默认自动激活；隔离会话中先启动 A、再创建 B，当前指针被替换。Pi 归档任务 `.trellis/tasks/archive/2026-08/08-01-pi-concurrent-session-isolation/prd.md:43` 明确不包含平台无关的 #511。
- #631/#632：在隔离临时 Git 项目执行真实 `task.py`，`list --mine` 文本不显示符合条件的子任务但 JSON 显示；用错误父任务执行 `remove-subtask` 返回成功并让子任务丢失 parent，而原父任务仍列出它。
- #667：从本仓库的 `packages/cli` 执行模板形式的相对路径 hook 命令，Python 找不到脚本；#635 的共享 hook 仍查最近的 `.git`。#677 审查指出简单 Git 根解析可能不适用于 Trellis 安装在大仓库子目录的场景，需在实现时核对。
- #633：当前仓库根 `.gitignore:151` 已忽略本地 hook 配置，`packages/cli/src/templates/trellis/gitignore.txt` 没有；新项目和既有项目更新是否受保护应分别验证。
- #634/#672：共享 hook 禁止所有文件修改而 Claude 研究代理要求任务 research 输出；OpenCode 模板仍包含 Exa 专有引用。这是静态证据，尚未启动真实 agent。
- #625/#626/#636/#662：Pi 模板存在未限定条件记录 finalText、close 驱动结束等对应代码；尚未在本次运行上游进程夹具。#662 的 completion 问题与 #652 的失败/输出问题需协调。
- #517 已有 `.trellis/tasks/08-05-session-identity-propagation/prd.md`；#442 部分已有 `.trellis/tasks/07-23-codex-inline-default-agent-model/prd.md`；Codex fallback 另有 `.trellis/tasks/09-09-codex-session-fallback-isolation/prd.md`，含尚未决定的兼容性问题。
- `.trellis/tasks/08-05-opencode-shell-env/prd.md:83` 写明 ABANDONED，虽然 task.json 仍是 in_progress；不应直接按状态重复实现。
- #525 指出的 hook 命令执行与完整环境在 `.trellis/spec/cli/backend/script-conventions.md:1432` 中是已记录的信任边界和既有契约。已建评估任务；是否增加保护涉及已有用户行为与安全权衡，未将某个具体解决方案当成已获批准的缺陷修复。

## 结果边界

子任务均为 planning，记录的是候选与验收方向，不表示实现方案、交互设计或兼容性已经获得批准。上游 PR 为参考资料，实际移植前仍需审查 diff、兼容性、测试和当前分支；不得因上游 PR 存在而假定其已合并或已验证。完整清单如下。

## 开放 issue：74 项

- [test: Vitest suites fail under Bun runtime and strict safe.bareRepository git config](https://github.com/mindfold-ai/Trellis/issues/679) — 标题筛查；本轮未深入验证
- [feat(channel): support Antigravity CLI (agy) as a channel worker provider](https://github.com/mindfold-ai/Trellis/issues/678) — 标题筛查；本轮未深入验证
- [OpenCode templates still reference mcp__exa__* MCP tools (follow-up to #302)](https://github.com/mindfold-ai/Trellis/issues/672) — 已建任务：P2 · 研究代理
- [希望支持 PI-Desktop 平台（pi Agent Harness 桌面宿主）](https://github.com/mindfold-ai/Trellis/issues/670) — 标题筛查；本轮未深入验证
- [Codex hooks fail when a session starts in a subdirectory (relative .codex/hooks paths)](https://github.com/mindfold-ai/Trellis/issues/667) — 已建任务：P1 · hook 根目录
- [Support selecting a task-specific workflow when creating tasks](https://github.com/mindfold-ai/Trellis/issues/666) — 已建任务：P3 · 任务级 workflow
- [[Feature Request] 支持 OpenCode v2 适配与兼容](https://github.com/mindfold-ai/Trellis/issues/628) — OpenCode v2 兼容，待确认使用版本及具体缺口
- [feat(spec): optional code anchors on spec entries, surfaced for review when a change touches them](https://github.com/mindfold-ai/Trellis/issues/665) — 标题筛查；本轮未深入验证
- [feat(check): optional runnable acceptance items in prd.md, run by trellis-check](https://github.com/mindfold-ai/Trellis/issues/664) — 标题筛查；本轮未深入验证
- [fix(pi): trellis_subagent can wait indefinitely after child completion or during shutdown](https://github.com/mindfold-ai/Trellis/issues/662) — 已建任务：P1 · Pi 生命周期
- [Add keyless web search and page fetching for Pi research agents](https://github.com/mindfold-ai/Trellis/issues/661) — 标题筛查；本轮未深入验证
- [feat(init): add an option to skip built-in spec scaffolding](https://github.com/mindfold-ai/Trellis/issues/658) — 已建任务：P2 · 空白 spec
- [期望原子化，编排，任务追踪，spec契约拆分](https://github.com/mindfold-ai/Trellis/issues/643) — 标题筛查；本轮未深入验证
- [Trellis prd to implementation without asking for permission](https://github.com/mindfold-ai/Trellis/issues/641) — 标题筛查；本轮未深入验证
- [对于gpt-6-astra的适配](https://github.com/mindfold-ai/Trellis/issues/605) — 标题筛查；本轮未深入验证
- [Support update-safe project task triage for read-only and small requests](https://github.com/mindfold-ai/Trellis/issues/638) — 标题筛查；本轮未深入验证
- [Pi subagent errors can inject the entire JSON event stream into the parent context](https://github.com/mindfold-ai/Trellis/issues/636) — 已建任务：P1 · Pi 生命周期
- [inject-subagent-context hook finds the nearest .git instead of the Trellis root](https://github.com/mindfold-ai/Trellis/issues/635) — 已建任务：P1 · hook 根目录
- [Claude research dispatch prompt forbids writes that the trellis-research agent requires](https://github.com/mindfold-ai/Trellis/issues/634) — 已建任务：P2 · 研究代理
- [.trellis/hooks.local.json is documented as gitignored but is not ignored](https://github.com/mindfold-ai/Trellis/issues/633) — 已建任务：P2 · 本地 hook 配置
- [task.py remove-subtask clears a child's parent even when linked to a different parent](https://github.com/mindfold-ai/Trellis/issues/632) — 已建任务：P1 · 任务树
- [task.py list --mine / --status hides matching children of non-matching parents](https://github.com/mindfold-ai/Trellis/issues/631) — 已建任务：P1 · 任务树
- [task.py archive commit sweeps unrelated edits from other archived tasks](https://github.com/mindfold-ai/Trellis/issues/630) — 已建任务：P1 · 归档提交
- [咨询：Pi 子代理默认不开放搜索工具的设计意图及配置方式](https://github.com/mindfold-ai/Trellis/issues/627) — 标题筛查；本轮未深入验证
- [Pi 子代理最终报错或中止，但退出码为 0 时被误判为成功](https://github.com/mindfold-ai/Trellis/issues/626) — 已建任务：P1 · Pi 生命周期
- [pi `trellis_subagent`: child that exits without `agent_end` is reported as success and the raw JSON event stream is returned as the tool result](https://github.com/mindfold-ai/Trellis/issues/625) — 已建任务：P1 · Pi 生命周期
- [minimax-code 适配](https://github.com/mindfold-ai/Trellis/issues/624) — 标题筛查；本轮未深入验证
- [[Feature] 支持按需派发子代理：简单任务主代理直接完成，必要时派发并选择相称的推理强度](https://github.com/mindfold-ai/Trellis/issues/623) — 与当前项目的自适应编排相关，产品模板是否需要需另行评估
- [[Enhancement] 让 trellis-start 和 trellis-continue 委托当前 workflow 的统一 continuation 合同](https://github.com/mindfold-ai/Trellis/issues/621) — 标题筛查；本轮未深入验证
- [`trellis init` corrupts the manifest hash of mixed-ownership files under `.trellis/` (e.g. `config.yaml`), causing the next `trellis update` to silently overwrite user customizations](https://github.com/mindfold-ai/Trellis/issues/620) — 已建任务：P0 · 哈希基线
- [Retire developer identity and workspace mechanisms for parallel Agent Farm workflows](https://github.com/mindfold-ai/Trellis/issues/617) — 删除开发者身份机制属于广泛兼容变更，暂缓
- [Antigravity 2.0 Custom Subagents not surfaced — `templateContext.agentCapable` still false in 0.7.0-beta.4](https://github.com/mindfold-ai/Trellis/issues/616) — 标题筛查；本轮未深入验证
- [feat(workflow): add ELI5 review views at the plan and finish gates](https://github.com/mindfold-ai/Trellis/issues/571) — 标题筛查；本轮未深入验证
- [项目级产品与架构文档 —— 任务归档后仍可持续沉淀与同步](https://github.com/mindfold-ai/Trellis/issues/597) — 标题筛查；本轮未深入验证
- [支持.worktree创建，多任务代码修改不冲突](https://github.com/mindfold-ai/Trellis/issues/606) — 标题筛查；本轮未深入验证
- [希望有TDD的工作流模板](https://github.com/mindfold-ai/Trellis/issues/603) — 标题筛查；本轮未深入验证
- [[OMP] Late-bound task context breaks prompt-cache prefix stability in 0.6.16](https://github.com/mindfold-ai/Trellis/issues/595) — 标题筛查；本轮未深入验证
- [[Workflow] 自定义工作流需要支持结果驱动的条件跳转与自动重入](https://github.com/mindfold-ai/Trellis/issues/602) — 标题筛查；本轮未深入验证
- [feat(antigravity): 为 Antigravity 平台提供 hooks.json 支持，实现工作流状态注入与收尾守卫](https://github.com/mindfold-ai/Trellis/issues/599) — 标题筛查；本轮未深入验证
- [feat(cli): add Baidu Comate support (trellis init --comate)](https://github.com/mindfold-ai/Trellis/issues/598) — 标题筛查；本轮未深入验证
- [[Feature] Package Trellis Codex integration as a plugin to avoid per-repository hook trust](https://github.com/mindfold-ai/Trellis/issues/593) — 标题筛查；本轮未深入验证
- [对 Antigravity CLI 的完全支持](https://github.com/mindfold-ai/Trellis/issues/592) — 标题筛查；本轮未深入验证
- [#356's guarded stdin read was never ported to the other three shared hooks — session-start.py hangs until EOF on hosts that keep stdin open](https://github.com/mindfold-ai/Trellis/issues/590) — 未深入核对当前 hook 及平台行为，后续再筛选
- [用户工作区的index文件的任务序号建议雪花id](https://github.com/mindfold-ai/Trellis/issues/588) — 标题筛查；本轮未深入验证
- [关于本地.developer 文件信息在 worktree 下失效的问题](https://github.com/mindfold-ai/Trellis/issues/587) — 标题筛查；本轮未深入验证
- [cursor使用子代理, 点进去看不到具体进程, 一直在loading](https://github.com/mindfold-ai/Trellis/issues/583) — 标题筛查；本轮未深入验证
- [跨OS共享项目时 Python 命令不兼容：init 时探测结果写死进相关文件](https://github.com/mindfold-ai/Trellis/issues/503) — 标题筛查；本轮未深入验证
- [多开worktree进行开发的话，合并时 Session 会有冲突](https://github.com/mindfold-ai/Trellis/issues/415) — 标题筛查；本轮未深入验证
- [支持用户级全局配置与项目级覆盖](https://github.com/mindfold-ai/Trellis/issues/559) — 标题筛查；本轮未深入验证
- [Hook registration still uses relative paths in 0.6.5 — hard-blocks prompts under Claude Code native worktrees](https://github.com/mindfold-ai/Trellis/issues/546) — 标题筛查；本轮未深入验证
- [ZCode 等子代理分发平台容易误用 Skill 而非 Agent 执行 implement/check](https://github.com/mindfold-ai/Trellis/issues/537) — 标题筛查；本轮未深入验证
- [TRELLIS_CONTEXT_ID is inherited across nested platform sessions, so the inner session adopts the outer session's active task](https://github.com/mindfold-ai/Trellis/issues/549) — 标题筛查；本轮未深入验证
- [Make inline dispatch mode selectable on Claude Code (dispatch_mode is Codex-only)](https://github.com/mindfold-ai/Trellis/issues/531) — 标题筛查；本轮未深入验证
- [[Tracking] 多平台支持 / Platform support](https://github.com/mindfold-ai/Trellis/issues/349) — 标题筛查；本轮未深入验证
- [Agent-writable .trellis/config.yaml lifecycle hooks execute shell commands with the user's full environment](https://github.com/mindfold-ai/Trellis/issues/525) — 已建 P1 信任边界评估任务；已有契约需一并权衡，不预设方案
- [希望在脚本以及skill/agent里面添加对jujutsu的原生支持](https://github.com/mindfold-ai/Trellis/issues/523) — 标题筛查；本轮未深入验证
- [[Enhancement] 为 trellis-before-dev 增加最小改动范围确认](https://github.com/mindfold-ai/Trellis/issues/522) — 标题筛查；本轮未深入验证
- [OMP extension does not propagate session identity to bash tools — task.py start always runs in degraded mode](https://github.com/mindfold-ai/Trellis/issues/517) — 已有在途 session identity 任务；不重复建档
- [Agent不推荐创建任务时跳过询问](https://github.com/mindfold-ai/Trellis/issues/514) — 标题筛查；本轮未深入验证
- [parallel trelis tasks working improvement](https://github.com/mindfold-ai/Trellis/issues/446) — 部分相关；已有 Pi/Codex 任务明确未覆盖全部平台，暂不宣称完成
- [[Bug] task.py create and start silently replace an in-progress active task](https://github.com/mindfold-ai/Trellis/issues/511) — 已建任务：P1 · 当前任务切换
- [希望支持devin cli 的支持](https://github.com/mindfold-ai/Trellis/issues/508) — 标题筛查；本轮未深入验证
- [希望支持 Claude Desktop](https://github.com/mindfold-ai/Trellis/issues/507) — 标题筛查；本轮未深入验证
- [kiro v3版本支持](https://github.com/mindfold-ai/Trellis/issues/462) — 标题筛查；本轮未深入验证
- [希望增加创建skill的功能](https://github.com/mindfold-ai/Trellis/issues/490) — 标题筛查；本轮未深入验证
- [项目比较多 希望可以增加trellis update的中控](https://github.com/mindfold-ai/Trellis/issues/473) — 标题筛查；本轮未深入验证
- [功能建议：支持按指定平台执行 trellis update](https://github.com/mindfold-ai/Trellis/issues/475) — 标题筛查；本轮未深入验证
- [[功能请求][Codex] 完善 Sub-agent 分发、模型配置、运行诊断与可调度 Plan](https://github.com/mindfold-ai/Trellis/issues/442) — 已有在途 Codex 模型配置任务，部分覆盖
- [Codex Multi-Agent V2 ignores `agents.max_depth`, so Trellis auto dispatch lacks a cross-version structural recursion guard](https://github.com/mindfold-ai/Trellis/issues/461) — 标题筛查；本轮未深入验证
- [建议加个前后端接口变动通知的md文件](https://github.com/mindfold-ai/Trellis/issues/379) — 标题筛查；本轮未深入验证
- [[Feature Request] 支持配置驱动可扩展 子 Agent 上下文注入机制](https://github.com/mindfold-ai/Trellis/issues/370) — 标题筛查；本轮未深入验证
- [.trellis中文支持](https://github.com/mindfold-ai/Trellis/issues/193) — 标题筛查；本轮未深入验证
- [希望增加对Agent工具支持如Hermes](https://github.com/mindfold-ai/Trellis/issues/334) — 标题筛查；本轮未深入验证
- [task中提供记录相关Agent会话Id的文件](https://github.com/mindfold-ai/Trellis/issues/339) — 标题筛查；本轮未深入验证

## 开放 PR：22 项

- [feat(channel): add Antigravity CLI (agy) worker adapter](https://github.com/mindfold-ai/Trellis/pull/680) — 标题筛查；本轮未深入验证
- [test: make Vitest suites compatible with Bun runtime](https://github.com/mindfold-ai/Trellis/pull/681) — 标题筛查；本轮未深入验证
- [fix(codex): resolve hook scripts from the worktree root](https://github.com/mindfold-ai/Trellis/pull/677) — 已建任务：hook 根目录
- [fix(opencode): normalize directory context paths across platforms](https://github.com/mindfold-ai/Trellis/pull/674) — 标题筛查；本轮未深入验证
- [fix(opencode): use configured research tools in the templates](https://github.com/mindfold-ai/Trellis/pull/673) — 已建任务：研究代理
- [fix: retire developer identity and workspace mechanisms](https://github.com/mindfold-ai/Trellis/pull/618) — 标题筛查；本轮未深入验证
- [feat(init): add an option to skip built-in spec scaffolding](https://github.com/mindfold-ai/Trellis/pull/659) — 已建任务：空白 spec
- [test(hooks): replay Claude Code payloads in CI](https://github.com/mindfold-ai/Trellis/pull/644) — 标题筛查；本轮未深入验证
- [feat(workflow): add finish review artifact at finish-work](https://github.com/mindfold-ai/Trellis/pull/647) — 标题筛查；本轮未深入验证
- [fix(task): preserve matching descendants in filtered lists](https://github.com/mindfold-ai/Trellis/pull/646) — 已建任务：任务树
- [fix(templates): ignore local hook config across init and update](https://github.com/mindfold-ai/Trellis/pull/648) — 已建任务：本地 hook 配置
- [fix(task): require explicit switches from unfinished tasks](https://github.com/mindfold-ai/Trellis/pull/654) — 已建任务：当前任务切换
- [fix(hooks): preserve task-local research outputs](https://github.com/mindfold-ai/Trellis/pull/651) — 已建任务：研究代理
- [fix(pi): preserve subagent failures and bound final results](https://github.com/mindfold-ai/Trellis/pull/652) — 已建任务：Pi 生命周期
- [fix(init): preserve workflow hash baselines when adding platforms](https://github.com/mindfold-ai/Trellis/pull/653) — 已建任务：哈希基线
- [fix(hooks): resolve subagent context from the Trellis root](https://github.com/mindfold-ai/Trellis/pull/650) — 已建任务：hook 根目录
- [fix(scripts): scope archive commits to the moved task](https://github.com/mindfold-ai/Trellis/pull/649) — 已建任务：归档提交
- [feat(codex): package Trellis hooks as an optional plugin](https://github.com/mindfold-ai/Trellis/pull/594) — 标题筛查；本轮未深入验证
- [feat(workflow): add human plan and finish review views](https://github.com/mindfold-ai/Trellis/pull/609) — 标题筛查；本轮未深入验证
- [fix(task): guard remove-subtask parent relationship](https://github.com/mindfold-ai/Trellis/pull/640) — 已建任务：任务树
- [fix(omp): keep task context append-only for provider prefix caching (#595)](https://github.com/mindfold-ai/Trellis/pull/604) — 标题筛查；本轮未深入验证
- [Migrate Trellis workflow to YAML manifest](https://github.com/mindfold-ai/Trellis/pull/337) — 标题筛查；本轮未深入验证
