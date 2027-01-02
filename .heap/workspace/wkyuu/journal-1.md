# Journal - wkyuu (Part 1)

> AI development session journal
> Started: 2026-12-02

---



## Session 1: Assess lifecycle hook trust boundary
<!-- trellis-session: v=2 fp=f408b0b24453143f -->

**Date**: 2026-12-02
**Task**: Assess lifecycle hook trust boundary
**Branch**: `main`

### Summary

Assessed lifecycle hook execution and corrected configuration and trust documentation; runtime protection remains a separate design decision.

### Main Changes

- Verified four hook events, corrected bundled and marketplace workflow guidance, and recorded threat model and migration options.

### Git Commits

| Hash | Message |
|------|---------|
| `8c037b05` | docs: assess lifecycle hook trust |

### Testing

- [OK] Canary, fresh init, lint, typecheck, build and full tests passed; core 399 passed and 1 skipped, CLI 2007 passed.

### Status

[OK] **Completed**

### Next Steps

- Start the active task switch protection task.


## Session 2: Integrate marketplace and docs-site into heap
<!-- trellis-session: v=2 fp=3e03beb3d90f7a85 -->

**Date**: 2026-12-02
**Task**: Integrate marketplace and docs-site into heap
**Branch**: `main`

### Summary

Converted both submodules into ordinary tracked directories and aligned CI, release safety and project guidance.

### Main Changes

- Preserved source snapshots, moved 13 historical docs task files to a non-runtime directory, and added a separate docs pnpm workspace.

### Git Commits

| Hash | Message |
|------|---------|
| `6ecafcd7` | refactor: integrate submodules into heap |

### Testing

- [OK] Fresh local clone, build, lint, typecheck and full tests passed; core 399 passed and 1 skipped, CLI 2020 passed; docs lint passed.

### Status

[OK] **Completed**

### Next Steps

- Verify external Mintlify integration and marketplace licensing before redistribution; resume active-task switch protection.


## Session 3: Retire docs-site maintenance
<!-- trellis-session: v=2 fp=57365fee645a716c -->

**Date**: 2026-12-03
**Task**: Retire docs-site maintenance
**Branch**: `main`

### Summary

Preserved docs-site as a snapshot, removed its CI and release maintenance requirements, and validated release and hook protections plus the full test suite.

### Git Commits

| Hash | Message |
|------|---------|
| `fcf31cf0` | chore: retire docs site maintenance |

### Status

[OK] **Completed**


## Session 4: Guard active task switches
<!-- trellis-session: v=2 fp=7eb9fbd7ea376caa -->

**Date**: 2026-12-03
**Task**: Guard active task switches
**Branch**: `main`

### Summary

Protect session task pointers from unintended switches.

### Main Changes

- Guard creation and require an explicit switch when another unfinished task is active.
- Preserve shell-ticket identity and synchronize generated scripts and workflow guidance.

### Git Commits

| Hash | Message |
|------|---------|
| `914e08c7` | fix(scripts): prevent silent active task switches |

### Testing

- [OK] Full isolated suite: core 399 passed and 1 skipped; CLI 2038 passed; build, lint, and typecheck passed.
- [OK] Verified create, start, switch, and session isolation in a real trellis init project.

### Status

[OK] **Completed**

### Next Steps

- Fix task tree unlink and filtered listing; preserve legacy children normalization.


## Session 5: Repair task tree consistency
<!-- trellis-session: v=2 fp=03985e70ecdf8ece -->

**Date**: 2026-12-03
**Task**: Repair task tree consistency
**Branch**: `main`

### Summary

Preserve parent-child links and expose all matching tasks.

### Main Changes

- Reject wrong-parent unlinks and preserve legacy or duplicate child records safely.
- Traverse task graphs iteratively so filters include descendants even in deep or cyclic trees.

### Git Commits

| Hash | Message |
|------|---------|
| `fa26e9f9` | fix(scripts): preserve task tree consistency |

### Testing

- [OK] Full isolated suite: core 399 passed and 1 skipped; CLI 2045 passed; build, lint, and typecheck passed.
- [OK] Verified real CLI initialization and task commands including a 1050-level tree.

### Status

[OK] **Completed**

### Next Steps

- Fix Codex hook launch paths and shared subagent root resolution.


## Session 6: Fix hook installation root resolution
<!-- trellis-session: v=2 fp=1260e510936a6613 -->

**Date**: 2026-12-03
**Task**: Fix hook installation root resolution
**Branch**: `main`

### Summary

Resolve generated Codex and shared subagent hooks from the nearest Trellis installation.

### Main Changes

- Preserved session isolation, streams, managed uninstall matching, and synchronized live shared hooks.
- Documented and recorded the user-approved nested-project trust tradeoff.

### Git Commits

| Hash | Message |
|------|---------|
| `b883d92d` | fix(hooks): resolve Trellis installation roots |
| `230d6ef1` | chore(task): archive 12-02-fix-hook-root-resolution |

### Testing

- [OK] Core 399 passed, 1 skipped; CLI 2056 passed; build, lint, typecheck, real init/update/uninstall passed.

### Status

[OK] **Completed**

### Next Steps

- Investigate Pi subagent completion and bounded process cleanup.


## Session 7: Fix Pi subagent lifecycle
<!-- trellis-session: v=2 fp=851aba23a8aee966 -->

**Date**: 2026-12-03
**Task**: Fix Pi subagent lifecycle
**Branch**: `main`

### Summary

Preserve Pi subagent failure and retry semantics and bound process cleanup.

### Main Changes

- Distinguished agent_end, agent_settled, process exit, and pipe closure; bounded UTF-8 output.
- Synchronized template and dogfood extension; documented Windows and legacy-Pi limits.

### Git Commits

| Hash | Message |
|------|---------|
| `074bce7b` | fix(pi): supervise subagent completion and cleanup |
| `5d6015ea` | chore(task): archive 12-02-fix-pi-subagent-lifecycle |

### Testing

- [OK] Core 399 passed, 1 skipped; CLI 2075 passed; build, lint, typecheck, synthetic initialized-project acceptance passed.

### Status

[OK] **Completed**

### Next Steps

- Handle machine-local hook ignore protection for init and update.


## Session 8: Protect local hook configuration
<!-- trellis-session: v=2 fp=9587983196c5d64f -->

**Date**: 2026-12-03
**Task**: Protect local hook configuration
**Branch**: `main`

### Summary

Ignore local hook configuration on init and preserve user Git choices during updates.

### Main Changes

- Append only an anchored ignore rule; preserve explicit effective negations, tracked files, custom rules and deletions.
- Added atomic requireMissing creation guard and documented Git and filesystem limits.

### Git Commits

| Hash | Message |
|------|---------|
| `b8f630c1` | fix(init): protect local hook configuration from Git |
| `ed3dd041` | chore(task): archive 12-02-ignore-local-hook-config |

### Testing

- [OK] Core 399 passed, 1 skipped; CLI 2089 passed; build, lint, typecheck, real init/update acceptance passed.

### Status

[OK] **Completed**

### Next Steps

- Align research agent output and available-tool guidance.


## Session 9: Align research agent guidance
<!-- trellis-session: v=2 fp=7ef0a5d627134156 -->

**Date**: 2026-12-03
**Task**: Align research agent guidance
**Branch**: `main`

### Summary

Scope research output to validated task context and use configured search tools.

### Main Changes

- Prevent research destination inference from another session; preserve local OpenCode v2 adapter.
- Removed stale Exa-specific instructions and permission entries without a blanket MCP grant.

### Git Commits

| Hash | Message |
|------|---------|
| `0728c072` | fix(agents): scope research output to active task |
| `0182db65` | chore(task): archive 12-02-fix-research-agent-guidance |

### Testing

- [OK] Core 399 passed, 1 skipped; CLI 2100 passed; build, lint, typecheck and initialized hook-event acceptance passed.

### Status

[OK] **Completed**

### Next Steps

- Track and address generated OpenCode v2 plugin compatibility while preserving supported v1 behavior.


## Session 10: Support generated OpenCode v2 plugins
<!-- trellis-session: v=2 fp=8fb5737369d06744 -->

**Date**: 2026-12-03
**Task**: Support generated OpenCode v2 plugins
**Branch**: `main`

### Summary

Support v1 callable loaders and v2 plugin events with safe host selection and preserve customized files.

### Main Changes

- Synchronize generated and local OpenCode adapters and document version fallback.

### Git Commits

| Hash | Message |
|------|---------|
| `2c55db50` | fix(opencode): support v2 plugin events alongside v1 |
| `769a4381` | chore(task): archive 12-03-support-opencode-v2-plugins |
| `cd426ab4` | docs(task): record OpenCode plugin completion |

### Testing

- [OK] Core 399 passed, 1 skipped; CLI 2111 passed; build, lint, typecheck and real isolated OpenCode 2.2.6 with simulated model passed.

### Status

[OK] **Completed**

### Next Steps

- Investigate per-package monorepo spec baselines.


## Session 11: Track monorepo package spec baselines
<!-- trellis-session: v=2 fp=294993f10451e10d -->

**Date**: 2026-12-03
**Task**: Track monorepo package spec baselines
**Branch**: `main`

### Summary

Track actual package-template writes and prevent global registry updates from crossing package source boundaries.

### Main Changes

- Preserve receipt source roots, skipped files, and direct-symlink safety; record nested-link P1 follow-up.

### Git Commits

| Hash | Message |
|------|---------|
| `bc0b5fbe` | fix(init): track package spec baselines by source scope |
| `13535ed1` | chore(task): archive 12-02-track-monorepo-spec-baselines |
| `df2bcae6` | docs(task): record monorepo baseline completion |

### Testing

- [OK] Core 399 passed, 1 skipped; CLI 2127 passed; build, lint, typecheck and built CLI fixture passed.

### Status

[OK] **Completed**

### Next Steps

- Fix remote-template nested symlink escape.


## Session 12: Complete upstream issue and PR backlog
<!-- trellis-session: v=2 fp=ec7bbb08ed66eee7 -->

**Date**: 2026-12-04
**Task**: Complete upstream issue and PR backlog
**Branch**: `main`

### Summary

Completed remote spec path protection, optional empty-spec initialization, and task-specific workflow snapshots; archived the backlog and preserved remaining risk evidence.

### Main Changes

- Guarded remote spec installation and registry updates against unsafe link traversal.
- Added empty-spec initialization and task-bound reusable workflow snapshots across generated platform contexts.

### Git Commits

| Hash | Message |
|------|---------|
| `122cf1ef` | fix(spec): guard remote template installation paths |
| `241e6e3e` | feat(init): support empty spec initialization |
| `657bf348` | feat(workflow): support task-specific workflow snapshots |

### Testing

- [OK] Built the CLI and verified isolated init, update, switching, and archive fixtures; CLI 2233 passed, core 399 passed and 1 skipped.

### Status

[OK] **Completed**

### Next Steps

- Handle lifecycle hook trust and other recorded limitations only as separately scoped work.


## Session 13: P9 offline runtime and clone acceptance
<!-- trellis-session: v=2 fp=bdf8d218d1f726d2 -->

**Date**: 2026-12-24
**Task**: P9 offline runtime and clone acceptance
**Branch**: `heap/roadmap-p0`

### Summary

Six P9 tasks accepted. Independent offline clone delivered the loan ledger. Host injection still requires project trust and approval. See the active P9 handoff.

### Git Commits

| Hash | Message |
|------|---------|
| `c91381d5` | fix(hooks): distinguish project configuration from observed injection |
| `b3ca5173` | fix(cli): report private exclusion failures and undeliverable messages |
| `0e89ef4d` | feat(runtime): distribute offline Python commands and protect Git operations |
| `bfa34356` | test(project): verify offline continuation in an isolated clone |

### Status

P9 in progress. Six tasks archived, host verification blocked.


## Session 14: P11 收尾、私人会话隔离与本地体验包
<!-- trellis-session: v=2 fp=efb219b9192f694e -->

**Date**: 2026-12-25
**Task**: P11 收尾、私人会话隔离与本地体验包
**Branch**: `heap/p11`

### Summary

修复显式 ID 碰撞。交付 debug/ 体验、诊断、反馈与离线打包。全套 2746 通过，1 跳过。归档 P11，保留五项后续任务。

### Git Commits

| Hash | Message |
|------|---------|
| `4fd5cbb8` | fix(private): isolate explicit session IDs changed by normalization |
| `4689f3cd` | feat(cli): ship opt-in local diagnostics and P11 offline trial kit with handoff |

### Status

[OK] **Completed**


## Session 15: P11.1 外置 Private 初始化能力统一
<!-- trellis-session: v=2 fp=a941d936a1a6c4f1 -->

**Date**: 2026-12-26
**Task**: P11.1 外置 Private 初始化能力统一
**Branch**: `heap/p11.1`

### Summary

本机构建成功后切换 current。恢复首次交互、模板及工作流选择、个人宿主配置与项目识别。验证离线、重入、隔离、恢复、团队共存与全套 2800 通过。

### Git Commits

| Hash | Message |
|------|---------|
| `d7ce4ad0` | build: promote verified local Heap packages through current |
| `4871a803` | feat(init): restore interactive setup and isolated template selection for external Private |

### Status

[OK] **Completed**


## Session 16: P11.2 Heap 命名空间与旧版升级
<!-- trellis-session: v=2 fp=31eca4c62ad14c76 -->

**Date**: 2026-12-26
**Task**: P11.2 Heap 命名空间与旧版升级
**Branch**: `heap/p11.2`

### Summary

统一托管标记、六平台入口、环境变量及历史兼容。复验旧 Heap 同版本升级、原 Trellis 显式迁移回滚及 Private 共存。2855 通过、1 跳过。

### Git Commits

| Hash | Message |
|------|---------|
| `519a7491` | feat(namespace): use Heap names across platforms and upgrade verified legacy assets |

### Status

[OK] **Completed**


## Session 17: P11.3 稀疏检出写入保护
<!-- trellis-session: v=2 fp=801d3e2c2afaa0cb -->

**Date**: 2026-12-26
**Task**: P11.3 稀疏检出写入保护
**Branch**: `main`

### Summary

保护共享 init/update 的未展开跟踪文件，覆盖可选属性、强制更新和动态迁移目标。278 项相关测试通过，隔离仓库验收完成。

### Git Commits

| Hash | Message |
|------|---------|
| `e3e81e93` | fix(cli): protect sparse checkout paths during init and update |

### Status

[OK] **Completed**


## Session 18: heap convert 双向转换
<!-- trellis-session: v=2 fp=646a23dc440eb441 -->

**Date**: 2026-12-26
**Task**: heap convert 双向转换
**Branch**: `feat/heap-convert`

### Summary

用户级 CLI 支持 Shared 与 External Private 互转、恢复与回滚。隔离 Git 和 sparse 验收、全套测试、更新幂等及旧版迁移验证通过。

### Git Commits

| Hash | Message |
|------|---------|
| `8de147cf` | feat(cli): convert between shared and external private projects |

### Status

[OK] **Completed**


## Session 19: Heap 离线安装与 Agent 辅助安装
<!-- trellis-session: v=2 fp=a54685de2eaa90df -->

**Date**: 2026-12-26
**Task**: Heap 离线安装与 Agent 辅助安装
**Branch**: `feat/heap-installer`

### Summary

分发包带安装向导、AGENTS.md 和无人值守 JSON 接口，支持检测平台、维护多版本和保留用户配置。隔离验收通过。

### Git Commits

| Hash | Message |
|------|---------|
| `e4141045` | feat(cli): ship offline installer and agent installation guide |

### Status

[OK] **Completed**


## Session 20: 安装器输入与排版
<!-- trellis-session: v=2 fp=784f7377744574e2 -->

**Date**: 2026-12-26
**Task**: 安装器输入与排版
**Branch**: `fix/heap-installer-ui`

### Summary

修复退格重绘丢失提示，按阶段呈现平台、菜单和变更。PTY 与真实分发包验收通过。

### Git Commits

| Hash | Message |
|------|---------|
| `777a6c8d` | fix(cli): preserve installer prompts and improve terminal layout |

### Status

[OK] **Completed**


## Session 21: Heap 用户环境与分组帮助
<!-- trellis-session: v=2 fp=e7ae8b3faa44742b -->

**Date**: 2026-12-26
**Task**: Heap 用户环境与分组帮助
**Branch**: `feat/heap-user-cli`

### Summary

完成安装来源发现与冲突保护、status、doctor、setup、首页和按用户与项目分组的帮助。验证开发版和托管版并行安装、隔离配置、会话任务与分发包。2916 项通过，1 项跳过。

### Git Commits

| Hash | Message |
|------|---------|
| `6218f504` | feat(cli): unify user environment commands and scoped help |

### Status

[OK] **Completed**


## Session 22: 放宽用户集成路径限制
<!-- trellis-session: v=2 fp=f59b9c94ed478298 -->

**Date**: 2026-12-27
**Task**: 放宽用户集成路径限制
**Branch**: `fix/integration-paths`

### Summary

支持软链接和组可写用户配置，保留私有凭据保护。开发版与离线包验收通过，2926 项通过，1 项跳过。本机只读诊断通过。

### Git Commits

| Hash | Message |
|------|---------|
| `6c2b2167` | fix(cli): support linked and group-writable user configurations |

### Status

[OK] **Completed**


## Session 23: 统一 heap uninstall 的项目模式识别
<!-- trellis-session: v=2 fp=aa9f3f3c2fbc64a5 -->

**Date**: 2026-12-27
**Task**: 统一 heap uninstall 的项目模式识别
**Branch**: `fix/uninstall-mode`

### Summary

External Private 仅解绑当前副本，Shared 保留本地卸载流程，Unmanaged 无操作。实测双副本、换绑、取消和预览，2929 项通过，1 项跳过。未改业务项目。

### Git Commits

| Hash | Message |
|------|---------|
| `0211e929` | fix(cli): detect project mode on uninstall |

### Status

[OK] **Completed**


## Session 24: Heap CLI 交互与视觉统一
<!-- trellis-session: v=2 fp=6f72cd4b90ac66dc -->

**Date**: 2026-12-27
**Task**: Heap CLI 交互与视觉统一
**Branch**: `feat/cli-ux`

### Summary

优化首页、用户和项目状态、重连引导与安装器，移除预演选项并统一操作确认。修复稀疏检出警告重复和构建产物偏差，维护、脚本一致性及终端专项复测通过。

### Git Commits

| Hash | Message |
|------|---------|
| `3fd2c045` | feat(cli): unify terminal guidance and change confirmations |

### Status

[OK] **Completed**


## Session 25: Heap CLI private setup and terminal guidance
<!-- trellis-session: v=2 fp=74e5132d78a103a3 -->

**Date**: 2026-12-27
**Task**: Heap CLI private setup and terminal guidance
**Branch**: `heap/cli-ux-polish`

### Summary

Improved private initialization, context-sensitive suggestions, hook checks and managed setup confirmation. Verified isolated PTYs, full CLI regression and local build 7bc12723a1c8.

### Git Commits

| Hash | Message |
|------|---------|
| `7bc12723` | feat(cli): guide private setup and explain terminal suggestions |

### Status

[OK] **Completed**


## Session 26: Project context for Shared and Private workspaces
<!-- trellis-session: v=2 fp=98a23fe533256ac0 -->

**Date**: 2026-12-27
**Task**: Project context for Shared and Private workspaces
**Branch**: `heap/project-context`

### Summary

Delivered scoped guidance, 16 context types, private history, host discovery, optional initialization and archive-backed memory. Verified isolated sparse and full copies, PTY and local build fbd546cf921b.

### Git Commits

| Hash | Message |
|------|---------|
| `fbd546cf` | feat(cli): manage shared and private project context across workspaces |

### Status

[OK] **Completed**


## Session 27: Heap 运行时接管与轻量启动
<!-- trellis-session: v=2 fp=705f6bbca53d712a -->

**Date**: 2026-12-27
**Task**: Heap 运行时接管与轻量启动
**Branch**: `heap/runtime-startup`

### Summary

开发和正式包稳定入口、接管与回滚、Private 指令及 Shared 启动。CLI 2653 通过，Core 347 通过、1 跳过。本机 Codex 已迁移，自动送达待用户审阅 /hooks 后复验。

### Git Commits

| Hash | Message |
|------|---------|
| `4f22af2d` | feat(cli): follow stable Heap runtimes and load scoped startup instructions |

### Status

[OK] **Completed**


## Session 28: 移除 Shell Hook
<!-- trellis-session: v=2 fp=a00dbe1effc5b4cc -->

**Date**: 2026-12-27
**Task**: 移除 Shell Hook
**Branch**: `heap/remove-shell-hook`

### Summary

清理目录提示和启动文件管理，CLI 按需发现项目。验证开发与正式包、宿主接管和回滚，已切换本机版本。

### Git Commits

| Hash | Message |
|------|---------|
| `45beaf10` | refactor(cli): remove shell hints and startup file management |

### Status

[OK] **Completed**


## Session 29: 自定义安装目录和全局卸载
<!-- trellis-session: v=2 fp=2fdff5bc58671687 -->

**Date**: 2026-12-27
**Task**: 自定义安装目录和全局卸载
**Branch**: `heap/user-executable`

### Summary

完成离线包双入口与无介质全局卸载，验证三个隔离 HOME、升级回滚和数据保留，更新本机开发构建。

### Git Commits

| Hash | Message |
|------|---------|
| `a44cd861` | feat(installer): support user-selected executables and media-free global uninstall |

### Status

[OK] **Completed**


## Session 30: 明确安装目录并提示重复文件名
<!-- trellis-session: v=2 fp=1f8efa197b876c25 -->

**Date**: 2026-12-27
**Task**: 明确安装目录并提示重复文件名
**Branch**: `heap/dir-input`

### Summary

交互安装允许更正或保留名为 heap 的目录。无人值守按原目录执行。安装器 65 项及三组实包验收通过。

### Git Commits

| Hash | Message |
|------|---------|
| `ce658e5c` | feat(installer): confirm ambiguous heap directory names interactively |

### Status

[OK] **Completed**


## Session 31: 普通问答与行动前核验
<!-- trellis-session: v=2 fp=627551a5efc4b016 -->

**Date**: 2026-12-27
**Task**: 普通问答与行动前核验
**Branch**: `heap/qa-context`

### Summary

区分只读问答和任务授权，保留可信启动与异常诊断。全套回归、升级和本地 Codex 只读会话完成，未代批宿主 Hook。

### Git Commits

| Hash | Message |
|------|---------|
| `8321f1ec` | fix(context): keep read-only questions task-free and verify bindings before action |

### Status

[OK] **Completed**


## Session 32: Heap Pack 与前端工作流示例
<!-- trellis-session: v=2 fp=3a0044e083581c37 -->

**Date**: 2026-12-28
**Task**: Heap Pack 与前端工作流示例
**Branch**: `feature/heap-frontend-pack`

### Summary

移除旧目录的默认发现，内置三种工作流，支持授权安装隔离依赖和本地包。完成 Shared、Private、真实 Codex、浏览器交互及本机打包验收。详见 12-27-heap-frontend-pack/acceptance.md。

### Git Commits

| Hash | Message |
|------|---------|
| `f8cdb706` | feat(marketplace): bundle workflows and require explicit registry sources |
| `267d4ad7` | feat(pack): add consent-based installs and frontend design workflow |

### Status

[OK] **Completed**


## Session 33: 修复 Trellis 0.6.17 迁移与回滚
<!-- trellis-session: v=2 fp=e0aef104e2eb8668 -->

**Date**: 2026-12-28
**Task**: 修复 Trellis 0.6.17 迁移与回滚
**Branch**: `fix/migrate-baseline`

### Summary

固定原版脚本基线，验证真实项目迁移、重复执行、冲突保护和完整恢复。

### Git Commits

| Hash | Message |
|------|---------|
| `99b9de69` | fix(migrate): classify runtime additions against Trellis 0.6.17 |

### Status

[OK] **Completed**


## Session 34: 统一 Shared 收尾提交授权
<!-- trellis-session: v=2 fp=624ea37c8982d6f4 -->

**Date**: 2026-12-28
**Task**: 统一 Shared 收尾提交授权
**Branch**: `fix/finish-permissions`

### Summary

同步三套工作流及宿主指引，实测交互式提交与归档、配置关闭和 Private 隔离。

### Git Commits

| Hash | Message |
|------|---------|
| `7a725583` | fix(workflow): honor scoped commit and archive authorization in Shared projects |

### Status

[OK] **Completed**


## Session 35: 完善 Shared 迁移后的 Git、宿主与项目文档衔接
<!-- trellis-session: v=2 fp=3ef1af00e73a1632 -->

**Date**: 2026-12-28
**Task**: 完善 Shared 迁移后的 Git、宿主与项目文档衔接
**Branch**: `fix/migrate-continuity`

### Summary

将 Git 可见性、宿主改名和现行路径修复纳入可恢复迁移。验证旧事务、冲突保护、Private 隔离和真实会话发现。授权项目重迁后保持原索引且无任务绑定，历史问题仅报告。

### Git Commits

| Hash | Message |
|------|---------|
| `96d7f711` | fix(migrate): preserve Git visibility, host entry points and current links across rollback |

### Status

[OK] **Completed**


## Session 36: Migrate Heap development to Shared
<!-- heap-session: v=2 fp=da64c7ffb7cb6aef -->

**Date**: 2026-12-29
**Task**: Migrate Heap development to Shared
**Branch**: `chore/self-migrate`

### Summary

Migrated the development checkout to Heap Shared with a verified rollback and fresh clone. Recorded the engineering roadmap and preserved the five planning tasks.

### Main Changes

- Aligned local host entries, guidance, and live OpenCode integration tests with the Heap launcher and paths.

### Git Commits

| Hash | Message |
|------|---------|
| `927d78c1` | chore: migrate the development repository to Heap Shared |

### Testing

- [OK] Full suite passed with 3149 passed and 1 skipped. Verified runtime, historical files, Shared and Private fixtures, agent startup and CLI typecheck.

### Status

[OK] **Completed**

### Next Steps

- Review changed Codex project hooks through the native trust interface before relying on automatic hints.


## Session 37: 对齐 Shared 和 Private 首次初始化
<!-- heap-session: v=2 fp=3a902cbcf4a7534a -->

**Date**: 2026-12-29
**Task**: 对齐 Shared 和 Private 首次初始化
**Branch**: `feature/init-parity`

### Summary

统一宿主、工作流、规范和 Pack 的选择顺序，初始化后按需发现项目资料。

### Main Changes

- 支持 Private 分包配置、逐包规范及事务恢复，复用包路径校验并同步受管脚本。

### Git Commits

| Hash | Message |
|------|---------|
| `001f5766` | feat: align Shared and Private init choices and defer project notes |

### Testing

- [OK] 临时 Git 仓库实测首次接入、取消、重入和团队加入，核对 Private 隔离。pnpm lint、pnpm typecheck 通过，全套 3212 通过、1 跳过。Python 存量类型错误从 212 降至 206。

### Status

[OK] **Completed**


## Session 38: P4.0 个人 Pack 离线注册与跨项目复用
<!-- heap-session: v=2 fp=c38a22fe60742efb -->

**Date**: 2026-12-29
**Task**: P4.0 个人 Pack 离线注册与跨项目复用
**Branch**: `feature/pack-registry`

### Summary

以 Pack 验证声明式注册。区分官方、个人和本地来源，保留现有项目副本及授权边界。

### Main Changes

- 新增 pack register、list、unregister，初始化与已有项目均可选择个人包。

### Git Commits

| Hash | Message |
|------|---------|
| `7f6e79a0` | feat: register personal packs for offline reuse across Heap projects |

### Testing

- [OK] 临时 Git 仓库及真实终端验证来源冲突、预览失效、替换、注销、Shared 克隆及 Private 隔离。lint 和 typecheck 通过，3250 项测试通过，1 项跳过。

### Status

[OK] **Completed**


## Session 39: P4.1 声明式内容扩展与离线复用
<!-- heap-session: v=2 fp=a533e4b5ec606467 -->

**Date**: 2026-12-29
**Task**: P4.1 声明式内容扩展与离线复用
**Branch**: `feature/content-extensions`

### Summary

一个本地清单组合 Workflow、Spec、Channel 角色、只读 Context 和 Pack，按条目应用并保留项目副本。

### Main Changes

- 共享注册快照、显式来源和版本校验，保留原个人 Pack。
- 支持首次与已有项目、分包选择、私有历史和按需资料发现。提供 Rust 示例及作者指南。

### Git Commits

| Hash | Message |
|------|---------|
| `880d074b` | feat: register local content extensions and reuse workflow snapshots |
| `e1707695` | feat: apply reusable spec trees and Channel roles in Shared and Private projects |
| `cb06eb59` | feat: discover read-only extension context sources on demand |
| `3fc6d6aa` | feat: select nested Packs and demonstrate a five-entry Rust extension |

### Testing

- [OK] pnpm lint、typecheck、build 通过。pnpm test 3399 项通过，1 项跳过。独立 Python 管道断言在基线也失败。
- [OK] 临时 Git 项目、TTY 版本变化、启动访问跟踪、Shared 新克隆、Private 隔离及安装器接管通过。

### Status

[OK] **Completed**


## Session 40: P4.2 声明式项目适配器
<!-- heap-session: v=2 fp=9b46cc97b3fde139 -->

**Date**: 2026-12-29
**Task**: P4.2 声明式项目适配器
**Branch**: `feature/declarative-adapters`

### Summary

支持注册项目指令平台、规范建议、工作区识别和离线资源目录，新增 heap-tools 作者示例。

### Main Changes

- 项目按选择应用内容，启动时不扫描个人资源，注销后保留项目副本。

### Git Commits

| Hash | Message |
|------|---------|
| `5ce8c681` | feat: register project instruction platforms with reversible ownership |
| `702a155e` | feat: suggest registered specs from bounded project evidence |
| `a3cb81b4` | fix: narrow unavailable evidence roots before reading files |
| `e8ad75ee` | feat: discover verified XML workspaces during project initialization |
| `35f5481a` | feat: resolve offline spec and workflow indexes from local extension bundles |

### Testing

- [OK] 3586 项通过，1 项跳过。发行包验证双模式、同名资源、版本漂移、团队克隆及安装接管。

### Status

[OK] **Completed**


## Session 41: P1.0 项目默认行为盘点
<!-- heap-session: v=2 fp=66107938a773db48 -->

**Date**: 2026-12-29
**Task**: P1.0 项目默认行为盘点
**Branch**: `docs/p1-defaults-inventory`

### Summary

核对任务、测试、委派、Journal 与归档行为。建议 P1.1 先解释实际值、来源和目标仓库。

### Git Commits

| Hash | Message |
|------|---------|
| `f67cae73` | docs: archive P1.0 defaults inventory and verification |

### Testing

- [OK] 四个临时 Git 仓库验证 Shared 与 Private，根目录构建与入口核对通过。

### Status

[OK] **Completed**


## Session 42: P1.1 查询项目配置与任务覆盖
<!-- heap-session: v=2 fp=f1cf3f7e3cc9a2e9 -->

**Date**: 2026-12-29
**Task**: P1.1 查询项目配置与任务覆盖
**Branch**: `feat/config-inspect`

### Summary

新增 heap config list/get/explain 和 JSON 输出，区分项目来源与显式任务覆盖。

### Git Commits

| Hash | Message |
|------|---------|
| `c62d059f` | feat: inspect project configuration and explain task overrides |

### Testing

- [OK] 3597 项通过，1 项跳过。lint、typecheck、构建及隔离发行包四仓验证通过。

### Status

[OK] **Completed**


## Session 43: P1.2 修改和重置项目配置
<!-- heap-session: v=2 fp=dad8bbaae1908e40 -->

**Date**: 2026-12-30
**Task**: P1.2 修改和重置项目配置
**Branch**: `feat/config-edit`

### Summary

六项项目默认值支持 set 和 reset，提供影响提示、安全确认与 Private 历史记录。

### Git Commits

| Hash | Message |
|------|---------|
| `085d151a` | feat: set and reset project defaults with impact confirmation |

### Testing

- [OK] 全套 3606 项通过，1 项跳过。构建、四仓发行包、TTY 并发和文件权限验收通过。

### Status

[OK] **Completed**


## Session 44: P2.0 工程实践分类与策略设计
<!-- heap-session: v=2 fp=811c90722f3d3ce8 -->

**Date**: 2026-12-30
**Task**: P2.0 工程实践分类与策略设计
**Branch**: `docs/engineering-practices`

### Summary

梳理六类工程决策和权限边界，建议 P2.1 先解释测试范围与工作流要求的关系。

### Git Commits

| Hash | Message |
|------|---------|
| `0343078b` | docs: archive P2.0 engineering practice decisions |

### Testing

- [OK] 隔离 Shared 和 Private 验证 TDD 阶段指引、任务快照和测试继承，构建与开发入口核对通过。

### Status

[OK] **Completed**


## Session 45: P2.1 测试策略与工作流协调
<!-- heap-session: v=2 fp=e6e6f357b67e4e31 -->

**Date**: 2026-12-30
**Task**: P2.1 测试策略与工作流协调
**Branch**: `feat/testing-workflow`

### Summary

在三个内置工作流的实施与验收步骤中说明测试范围、必要验证、冲突和证据复用。

### Git Commits

| Hash | Message |
|------|---------|
| `40e0cc98` | feat: clarify task testing policy and evidence in built-in workflows |

### Testing

- [OK] 3609 项通过，1 项跳过。12 个发行包阶段输出和两个 Codex 只读决策会话通过。

### Status

[OK] **Completed**


## Session 46: P2.2 Agent 协作与独立验收
<!-- heap-session: v=2 fp=067f236045d1cc1c -->

**Date**: 2026-12-30
**Task**: P2.2 Agent 协作与独立验收
**Branch**: `feat/agent-review`

### Summary

三个内置工作流明确委派权限、独立复核与中断返工。同步宿主只读审查指引，保留已有工作流与任务快照。

### Git Commits

| Hash | Message |
|------|---------|
| `a2c918b2` | feat: clarify agent ownership, independent review and recovery |

### Testing

- [OK] 全套 3609 通过、1 跳过。lint、typecheck、build、发行包 24 份阶段输出和 3 次真实 Codex 决策验证通过。

### Status

[OK] **Completed**


## Session 47: P2.3 分支管理与本地交付
<!-- heap-session: v=2 fp=0ff22314b03cce31 -->

**Date**: 2026-12-30
**Task**: P2.3 分支管理与本地交付
**Branch**: `feat/branch-delivery`

### Summary

三个工作流按实际工作树和归属选择分支，核对当前批次完整暂存差异，恢复前检查已完成操作，清理前确认目标实际内容。

### Git Commits

| Hash | Message |
|------|---------|
| `5c37827c` | feat: protect staged work and verify local branch delivery |

### Testing

- [OK] 3609 通过、1 跳过。lint、typecheck、build、隔离安装及五个真实 Codex 场景通过。

### Status

[OK] **Completed**


## Session 48: P2.4 质量门禁与交付验证
<!-- heap-session: v=2 fp=cadda3737a5628ac -->

**Date**: 2026-12-30
**Task**: P2.4 质量门禁与交付验证
**Branch**: `feat/quality-gates`

### Summary

三工作流区分各阶段强制检查、提交后 CI 和产物实际使用证据。修正 skip 下的强制检查提示和无人值守验证判定，保留通过与跳过的区别。

### Git Commits

| Hash | Message |
|------|---------|
| `4a3dec01` | feat: verify delivery gates and retain mandatory checks under skip |

### Testing

- [OK] 去重后 3618 通过、1 跳过。静态检查、构建、隔离发行包升级恢复、三次真实 Codex 场景通过。

### Status

[OK] **Completed**


## Session 49: P3.0 个人偏好与跨项目复用设计
<!-- heap-session: v=2 fp=5124bf84f6131005 -->

**Date**: 2026-12-30
**Task**: P3.0 个人偏好与跨项目复用设计
**Branch**: `docs/preference-design`

### Summary

核实六项配置来源与老项目兼容，建议按需对照并明确选用具体值。独立评审后补充目录重合、证据往返和复用收益限制。未实施个人配置。

### Git Commits

(No commits - planning session)

### Testing

- [OK] 临时双模式仓库、第二用户本地克隆、策略往返及构建核对通过。仅讨论资料，无代码回归。

### Status

[OK] **Completed**


## Session 50: P3.1 个人偏好管理与差异解释
<!-- heap-session: v=2 fp=d1039a4c76f5d84d -->

**Date**: 2026-12-30
**Task**: P3.1 个人偏好管理与差异解释
**Branch**: `feat/user-preferences`

### Summary

安装版新增个人测试策略与任务模式管理，按需解释项目及显式任务的值和来源。个人候选不自动应用。修复存储位置重合、调试写入和解释器隔离。

### Git Commits

| Hash | Message |
|------|---------|
| `c929e1ce` | feat: manage personal preferences and compare effective settings |

### Testing

- [OK] 3692 通过、1 跳过。lint、typecheck、根构建、隔离包升级、Shared 与 Private、真实 Codex 只读咨询通过。

### Status

[OK] **Completed**


## Session 51: P3.2 个人偏好与无人值守统一设计
<!-- heap-session: v=2 fp=724df941178a3a27 -->

**Date**: 2026-12-30
**Task**: P3.2 个人偏好与无人值守统一设计
**Branch**: `research/p32-preference-unattended`

### Summary

完成四场景研究和独立复核。保留个人候选与明确授权的边界。确认 External Private 批次入口、阶段与验收证据、过期归档及本地交付缺口。下一阶段建议先评估 Private 与验收衔接，暂缓新增个人键。

### Git Commits

(No commits - planning session)

### Status

[OK] **Completed**


## Session 52: P3.3 External Private 无人值守批次
<!-- heap-session: v=2 fp=f3022d9de8cd9a71 -->

**Date**: 2026-12-30
**Task**: P3.3 External Private 无人值守批次
**Branch**: `feat/private-unattended`

### Summary

复用现有批次机制，按私有项目隔离检查点并限定发起副本。保护转换、搬迁和未结领取。完成全量回归、正式包升级与接管、真实 Agent 接续及归档验证。

### Git Commits

| Hash | Message |
|------|---------|
| `ffa826e5` | feat: support approved unattended batches in External Private projects |

### Status

[OK] **Completed**


## Session 53: P3.4 无人值守阶段与验收核对
<!-- heap-session: v=2 fp=2a43e2c44183dcd5 -->

**Date**: 2026-12-30
**Task**: P3.4 无人值守阶段与验收核对
**Branch**: `feat/unattended-verification`

### Summary

核对任务启动、模式成果、测试来源及 Git 内容基线。保留历史和已完成动作，支持获准重验。隔离发行包、旧批次恢复和真实 Codex 验收通过。

### Git Commits

| Hash | Message |
|------|---------|
| `d840ae9a` | feat: recheck task readiness and verified inputs before unattended delivery |

### Status

[OK] **Completed**


## Session 54: 原生压缩与子代理实机验收
<!-- heap-session: v=2 fp=a55397532911b042 -->

**Date**: 2026-12-30
**Task**: 原生压缩与子代理实机验收
**Branch**: `work/p11-acceptance`

### Summary

真实 Codex 压缩后读到新绑定，Codex 和 Claude Code 各两组原生子代理接收及父指针摘要通过，详见 verification.md

### Git Commits

| Hash | Message |
|------|---------|
| `10344319` | test: verify native compaction and subagent isolation |

### Status

[OK] **Completed**


## Session 55: 双 Hook 共存与卸载验收
<!-- heap-session: v=2 fp=e56755e538d90617 -->

**Date**: 2026-12-30
**Task**: 双 Hook 共存与卸载验收
**Branch**: `work/p11-acceptance`

### Summary

原版 Trellis 和 Heap 在 Claude Code 四组实测通过，核对业务索引、两侧指针、独立历史和卸载恢复。

### Git Commits

| Hash | Message |
|------|---------|
| `ce9d415f` | test: verify Trellis and Heap hook coexistence |

### Status

[OK] **Completed**


## Session 56: 旧卷离线与恢复实机验收
<!-- heap-session: v=2 fp=79f1f779f81b916b -->

**Date**: 2026-12-30
**Task**: 旧卷离线与恢复实机验收
**Branch**: `work/p11-acceptance`

### Summary

两块临时卷真实卸载及重挂，复制和移动拒绝误绑，两份指针独立，19 项摘要一致。

### Git Commits

| Hash | Message |
|------|---------|
| `fbfb7769` | test: verify private identity across offline volumes |

### Status

[OK] **Completed**


## Session 57: 显式任务选择及自动化边界评估
<!-- heap-session: v=2 fp=e14ecd2e1fc065b3 -->

**Date**: 2026-12-30
**Task**: 显式任务选择及自动化边界评估
**Branch**: `work/p11-acceptance`

### Summary

选择保护评估完成。两种模式无误绑定，切换、降级和批次领取符合预期。Shared 历史提示曾绕读其他指针并超时，保留风险。

### Git Commits

| Hash | Message |
|------|---------|
| `346e56c3` | test: evaluate unbound task selection and automation boundaries |

### Status

[OK] **Completed**


## Session 58: 子目录项目发现诊断与单次只读恢复
<!-- heap-session: v=2 fp=dc35369773ecacbb -->

**Date**: 2026-12-30
**Task**: 子目录项目发现诊断与单次只读恢复
**Branch**: `fix/subdir-recovery`

### Summary

安装版 startup 在未托管目录给出有条件的恢复指引。核验用户指定根、会话与副本，保留 Git 边界。真实 Codex 和两种项目模式复核通过。原自动发现任务继续阻塞。

### Git Commits

| Hash | Message |
|------|---------|
| `51d46e32ea7097c53aa92ac7d891e79d831a9cee` | fix: guide read-only startup recovery from unmanaged subdirectories |

### Status

[OK] **Completed**


## Session 59: 宿主启动研究与任务复核
<!-- heap-session: v=2 fp=56fed49d1c2213f8 -->

**Date**: 2027-01-01
**Task**: 宿主启动研究与任务复核
**Branch**: `main`

### Summary

宿主事件可送达，但旧绑定可能被复述。保留显式根恢复，不接入实验 Hook。可写子目录原任务仍受阻。Storage Doctor 提交钩子 20 项失败，隔离后仍有失败，未提交。

### Git Commits

(No commits - planning session)

### Status

[OK] **Completed**


## Session 60: Storage Doctor 验收和归档
<!-- heap-session: v=2 fp=40fab6ce23995717 -->

**Date**: 2027-01-02
**Task**: Storage Doctor 验收和归档
**Branch**: `main`

### Summary

完成只读存储与 Git 跟踪检查，修正私有目录测试权限。独立 tmpfs、UTC、umask 022 下提交钩子通过 3761 项，跳过 2 项。Windows 返回 UNKNOWN。

### Git Commits

| Hash | Message |
|------|---------|
| `7d033f18` | feat: inspect Heap storage and Git tracking with doctor storage |

### Status

[OK] **Completed**


## Session 61: 关闭 Codex 可写子目录自动发现任务
<!-- heap-session: v=2 fp=16448ea6134e8ec5 -->

**Date**: 2027-01-02
**Task**: 关闭 Codex 可写子目录自动发现任务
**Branch**: `main`

### Summary

按设计取舍关闭旧批次最后一项。保留最近 Git 边界和失败证据。可写会话从注册根启动，只读查询使用显式根恢复。未变更产品。

### Git Commits

(No commits - planning session)

### Status

[OK] **Completed**


## Session 62: 自然讨论与需求探索
<!-- heap-session: v=2 fp=ebe5293f537aa3ca -->

**Date**: 2027-01-02
**Task**: 自然讨论与需求探索
**Branch**: `main`

### Summary

同步工作流和探索技能，区分讨论、记录、规划和实施。五宿主生成、对话回放和提交钩子通过。

### Git Commits

| Hash | Message |
|------|---------|
| `5daf7c5d` | feat: guide natural discussion into Heap planning with scoped consent |

### Status

[OK] **Completed**


## Session 63: Convert mixed Trellis installations to External Private
<!-- heap-session: v=2 fp=0c90bd262fca33d4 -->

**Date**: 2027-01-02
**Task**: Convert mixed Trellis installations to External Private
**Branch**: `main`

### Summary

Catrice Director verified both hosts, legacy receipts and tracked guidance. Live project and isolated release fixture converted. Pre-commit suites passed.

### Git Commits

| Hash | Message |
|------|---------|
| `42592172` | fix(cli): convert migrated Codex and OpenCode projects to private safely |

### Status

[OK] **Completed**


## Session 64: 跨会话工作约定与入口引导
<!-- heap-session: v=2 fp=3b51e8d742241f55 -->

**Date**: 2027-01-02
**Task**: 跨会话工作约定与入口引导
**Branch**: `main`

### Summary

提交工作区约定管理及宿主引导。完整回归 3832 通过，2 跳过。Codex 跨会话复用和 OpenCode 修正后保存已实测。按用户要求归档，Claude Code 审批与完整 R5 矩阵仍未验证。

### Git Commits

| Hash | Message |
|------|---------|
| `c57966f5` | fix(cli): direct agreement commands to the installed Heap CLI |
| `ab2d8403` | feat(cli): store and check scoped working agreements across sessions |

### Status

[OK] **Completed**
