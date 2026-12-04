# 上游问题与本地任务的后续工作

## 接管摘要

- 目标与完成判据：根据上游 issue/PR 和本地历史，维护可追踪的优先级队列，并逐项实现、用本地构建的 heap 在隔离项目验证。
- 范围与权限：用户授权继承旧任务、设计和实现，并于 2026-12-03 确认任务树修复及后续同类任务在完成验证后按相同流程分别提交、归档；保留历史任务，不推送远程。
- 当前状态：原 13 个子任务中前十二项、新发现的 OpenCode v2 兼容修复及远程规范符号链接 P1 均已完成并归档。生命周期 hook 的运行时执行保护仍未实现。
- 已完成：上游筛查、历史任务对照、排序；前六项的代码或评估、回归、规范及隔离 CLI 验证；hook 根目录解析及真实初始化、更新、卸载验证。
- 未完成：任务 workflow 子任务。
- 下一步：处理 `12-02-task-specific-workflows`。
- 阻塞与停止条件：不得把未验证平台、独立 Python atomic writer 或生命周期 hook 风险写成已解决；归档新任务时继续依赖已修复的范围限定提交。
- 工作状态：`/home/wkyuu/cargo/repo/40-heap`，`main`；P0 提交 `a716e51a`、归档 `b2c32746`；原子写 P1 提交 `deafc45d`、归档 `f82a8b2b`；#630 提交 `c5f174c5`、归档 `eb7216d0`；hook 评估和文档修正提交 `8c037b05`；当前任务切换保护提交 `914e08c7`、归档 `261ca819`；任务树修复提交 `fa26e9f9`、归档 `2b69d05f`；hook 根目录修复提交 `b883d92d`、归档 `230d6ef1`；Pi 修复提交 `074bce7b`、归档 `5d6015ea`；本地 hook 忽略提交 `b8f630c1`、归档 `ed3dd041`；研究代理指引提交 `0728c072`、归档 `0182db65`；OpenCode v2 提交 `2c55db50`、归档 `769a4381`；monorepo 基线提交 `bc0b5fbe`、归档 `13535ed1`；远程规范链接修复提交 `122cf1ef`、归档 `eee0f52c`。开始新工作前重新运行 `git status --short`，不要覆盖其他修改。
- 环境：源码树已安装依赖；`marketplace/` 和 `docs-site/` 已作为普通目录并入 heap，当前树不再需要子模块初始化或独立推送。`docs-site/` 作为历史快照保留，不再纳入日常维护、独立 CI 和发布检查；具体来源见[迁移任务](../archive/2026-12/12-02-integrate-submodules/prd.md)。旧提交仍可能包含历史 gitlink。临时目录可能被清理，不能当作持久依赖。
- 最近更新：2026-12-04。
- 最后验证：空规范初始化完整回归 core 399 通过、1 跳过，CLI 2183 通过；额外补充既有 monorepo 用例后 init 集成 122 项通过。构建、lint、typecheck 及真实 CLI 离线隔离项目通过；证据见[验证记录](../archive/2026-12/12-02-init-without-generic-specs/verification.md)。

## 目标 / 资产清单

| 项 | 描述 | 状态 | 证据 |
| --- | --- | --- | --- |
| 任务队列 | 父任务和 15 个子任务，含优先级与执行顺序 | 确认 | [prd.md](prd.md)、`task.json` |
| 历史任务 | 保留旧目录和状态，按现有提交及证据继承 | 确认 | [research/task-inheritance.md](research/task-inheritance.md) |
| 上游筛查 | 2026-12-02 的开放 issue、PR 与排除理由 | 确认 | [research/upstream-inventory.md](research/upstream-inventory.md)；外部状态之后可能变化 |
| P0 基线修复 | 初始化、重新初始化及 registry append 的所有权 | 已归档，提交 `a716e51a` / 归档 `b2c32746` | [子任务验证记录](../archive/2026-12/12-02-preserve-init-hash-baselines/verification.md) |
| 原子写元数据 | 替换保留 mode/ACL/owner/xattr；临时目录竞争已修复；替换仍限已验证平台 | 已归档，提交 `deafc45d` / 归档 `f82a8b2b` | [P1 验证记录](../archive/2026-12/12-02-preserve-atomic-file-metadata/verification.md) |
| 归档提交范围 | 归档只提交实际目的地、源删除和子任务元数据，保留其他已归档任务改动 | 已归档，提交 `c5f174c5` / 归档 `eb7216d0` | [验证记录](../archive/2026-12/12-02-scope-task-archive-commits/verification.md) |
| 生命周期 hook 信任 | 四事件会执行 shell 并继承环境；已修正文档，未添加运行时保护 | 评估完成并归档，提交 `8c037b05` | [风险模型](../archive/2026-12/12-02-assess-lifecycle-hook-trust/research/threat-model.md)、[验证记录](../archive/2026-12/12-02-assess-lifecycle-hook-trust/verification.md) |
| 当前任务切换保护 | 创建保留未完成指针，启动另一任务需 `--switch`；不同会话隔离 | 已归档，提交 `914e08c7` / 归档 `261ca819` | [设计](../archive/2026-12/12-02-guard-active-task-switches/design.md)、[验证记录](../archive/2026-12/12-02-guard-active-task-switches/verification.md) |
| 任务树关联与过滤 | 拒绝错误父节点解除、保持旧格式兼容，过滤时完整遍历后代 | 已归档，提交 `fa26e9f9` / 归档 `2b69d05f` | [设计](../archive/2026-12/12-02-fix-task-tree-consistency/design.md)、[验证记录](../archive/2026-12/12-02-fix-task-tree-consistency/verification.md) |
| hook 根目录解析 | 查找最近的 Trellis 安装，保留 Codex 会话隔离与卸载兼容 | 已归档，提交 `b883d92d` / 归档 `230d6ef1` | [设计](../archive/2026-12/12-02-fix-hook-root-resolution/design.md)、[验证记录](../archive/2026-12/12-02-fix-hook-root-resolution/verification.md) |
| Pi 子代理生命周期 | 区分终态、失败与重试，限制结果并有界清理子进程 | 已归档，提交 `074bce7b` / 归档 `5d6015ea` | [设计](../archive/2026-12/12-02-fix-pi-subagent-lifecycle/design.md)、[验证记录](../archive/2026-12/12-02-fix-pi-subagent-lifecycle/verification.md) |
| 本地 hook 配置忽略 | 新项目默认忽略，升级时追加并保留 Git 反向规则及已跟踪文件 | 已归档，提交 `b8f630c1` / 归档 `ed3dd041` | [设计](../archive/2026-12/12-02-ignore-local-hook-config/design.md)、[验证记录](../archive/2026-12/12-02-ignore-local-hook-config/verification.md) |
| 研究代理指引 | 仅对已验证任务提供研究写入位置，使用已配置检索工具 | 已归档，提交 `0728c072` / 归档 `0182db65` | [设计](../archive/2026-12/12-02-fix-research-agent-guidance/design.md)、[验证记录](../archive/2026-12/12-02-fix-research-agent-guidance/verification.md) |
| OpenCode v2 生成插件 | 补齐 v2 入口并保持旧 v1 兼容 | 已归档，提交 `2c55db50` / 归档 `769a4381` | [验证记录](../archive/2026-12/12-03-support-opencode-v2-plugins/verification.md) |
| monorepo 规范基线 | 跟踪实际写入的包级规范并隔离全局来源 | 已归档，提交 `bc0b5fbe` / 归档 `13535ed1` | [验证记录](../archive/2026-12/12-02-track-monorepo-spec-baselines/verification.md) |
| 远程规范链接穿越 | 嵌套目录、悬空叶链接及 registry update 可将远程文件写入规范树外 | 已归档，提交 `122cf1ef` / 归档 `eee0f52c` | [验证记录](../archive/2026-12/12-03-guard-remote-spec-symlinks/verification.md) |
| 初始化时跳过通用 spec | 保留项目已有规范，显式和交互选择均可跳过通用规范及 registry 下载 | 已归档，提交 `241e6e3e` / 归档 `25d961d5` | [验证记录](../archive/2026-12/12-02-init-without-generic-specs/verification.md) |

## 关键事实与发现

- **P0 原问题可造成非强制更新覆盖配置** — 状态：确认。
  - 证据：[基线复现](../12-02-preserve-init-hash-baselines/research/baseline-reproduction.md)，含未修改 HEAD 的真实 CLI 项目路径和日志。
  - 最后验证：2026-12-02。
- **最终代码通过 build、lint、typecheck、全量测试及本地 CLI 临时项目验证** — 状态：确认。
  - 证据：[verification.md](../12-02-preserve-init-hash-baselines/verification.md)；完整结果见 `/tmp/heap-full-tests-verified.log`。
  - 最后验证：2026-12-02；临时日志不保证长期存在。
- **模式位相同并不代表 ACL 未改变** — 状态：确认。
  - 证据：`/tmp/heap-atomic-acl-before-en6wsddq` 的原 helper 对照；本沙箱只能映射当前 uid，因此跨用户实际读取属于条件推断。
  - 最后验证：2026-12-02。
- **临时私有目录被替换的竞争已修复并回归** — 状态：确认。
  - 证据：早期同进程注入可让攻击目录读到 staged 内容；当前实现通过打开的目录描述符和 `/proc/self/fd` 绑定 staging，注入在写入前失败或仍绑定原目录。P1 测试覆盖两种时机；真实跨用户利用未证明。
  - 最后验证：2026-12-02。
- **未验证平台的新文件创建已放行，既有文件替换仍拒绝** — 状态：确认。
  - 证据：Docker overlay2 中 fresh `trellis init` 和 fresh monorepo init 成功，`trellis update --force` 在改动前失败；绕过 allowlist 的探针显示 overlay2 可保留 mode/ACL/uid/gid/xattr，但未启用。fresh monorepo init 将 packages 写入首次 config 创建并以模板 body 作为哈希基线；macOS/Windows 未实际运行。
  - 影响：基础 fresh init（含 monorepo）不再被整体阻断；update、完整 re-init、workflow 替换、既有 monorepo config 追加，以及 fresh init 中创建后再次更新 receipt/config 的远程模板/registry 路径，在 macOS、Windows、overlay/网络文件系统上仍可能 fail-closed。
  - 最后验证：2026-12-02。
- **归档自动提交会夹带其他已归档任务的修改** — 状态：确认，已修复。
  - 证据（修复前）：在 `/tmp/heap-630-before-8EOCfJ` 用本仓库构建的 CLI 初始化项目，归档新建测试任务后，另一个合成归档任务的已暂存和未暂存文件均进入提交；日志 `/tmp/heap-630-before-results.log`。
  - 证据（修复后）：`safe_archive_paths_to_add` 接收实际 `archived_task_dir`，只暂存该目的地、源删除和 `modified_children`；新增集成测试覆盖另一归档任务的 staged/unstaged 状态保留，真实 CLI `/tmp/opencode/heap-630-e2e-L952K4` 冒烟通过。提交 `c5f174c5`，见 [verification.md](../12-02-scope-task-archive-commits/verification.md)。
  - 最后验证：2026-12-02。
- **Python 原子写入是另一套有类似局限的实现** — 状态：确认，尚未修复。
  - 证据：运行 `common.io.write_text_atomic` 曾将 `0640` 文件变为 `0600` 并拆分硬链接；原临时目录被执行环境重置清理，记录见 P1 的 `research/caller-inventory.md`。TypeScript helper 修复不能自动覆盖这些调用方。
  - 最后验证：2026-12-02。
- **生命周期 hook 的现有信任边界不隔离不可信配置** — 状态：已复现，未修复。
  - 证据：真实初始化项目中四个生命周期事件均执行仓库配置的 shell 并继承合成变量；只读命令未触发，`TRELLIS_HOOKS=0` 不关闭这些命令。[canary](../archive/2026-12/12-02-assess-lifecycle-hook-trust/research/hook-canary.md) 不证明提示注入、真实凭据访问或网络利用。
  - 后续保护需要独立于可修改仓库代码的执行边界，并先决定兼容性、审批及 CI 迁移；详见 [风险模型](../archive/2026-12/12-02-assess-lifecycle-hook-trust/research/threat-model.md)。
- **当前任务保护不提供同一会话并发写入事务** — 状态：顺序场景已修复，并发竞争仍存在。
  - 证据：create/start 在读取会话指针和写入之间没有共享锁；不同会话仍按标识隔离。无会话身份沿用降级模式，无法保护不可识别的其他会话。
  - 验证与边界：[当前任务验证记录](../archive/2026-12/12-02-guard-active-task-switches/verification.md)；macOS 和 Windows 未在原生主机实测。
- **仅 per-package 的远程 spec 下载缺少基线** — 状态：已修复、提交并归档。
  - 证据：[P2 验证记录](../archive/2026-12/12-02-track-monorepo-spec-baselines/verification.md)；真实 CLI 使用模拟远程下载确认缺失及修复。单纯添加 hash 会使全局 registry 的同名路径自动覆盖包级文件，现通过收据的包目录来源边界隔离；旧收据和旧 CLI 的限制见验证记录。
- **远程模板追加和 registry update 可穿越嵌套符号链接** — 状态：已修复并归档。
  - 证据：修复前真实 CLI 和 update 集成测试均复现目录外写入；修复后两个入口、Git 和 HTTP 后端及文件归属通过隔离验证，详见[验证记录](../archive/2026-12/12-03-guard-remote-spec-symlinks/verification.md)。路径检查不能消除恶意并发目录替换竞态。
- **任务树两个问题已复现并修复** — 状态：已提交并归档。
  - 证据：在 `/tmp/heap-task-tree-before-P1aoNY9I` 执行 `trellis init` 后，`list --mine` 和 `list --status in_progress` 的文本遗漏匹配子任务，而 JSON 包含它；对错误父任务执行 `remove-subtask` 返回成功并清空子任务的真实 parent，留下不一致。项目中的 `prd.md` 与 `baseline.log` 记录命令；临时目录可能被清理。
  - 兼容边界：现有 `task-children-normalization.integration.test.ts` 要求子任务确实指向目标父任务时，允许把父任务的 `children: null` 规范化并解除关联；实施前需据此细化设计。
  - 修复后：[验证记录](../archive/2026-12/12-02-fix-task-tree-consistency/verification.md) 包含完整回归、真实初始化项目，以及 1,050 层任务树的验证；不同文件的两次解除写入仍不是事务，失败时沿用半写入诊断。
  - 最后验证：2026-12-03。
- **Codex 嵌套目录 hook 启动和 polyrepo 子代理上下文丢失** — 状态：已修复、提交并归档。
  - 证据：`/tmp/heap-hook-root-before-u3hKzKHZ` 由 `trellis init --codex` 初始化；两类生成的 Codex 相对命令从嵌套目录启动失败，使用绝对 hook 路径时根目录 payload 能注入任务 canary，而嵌套 Git 目录 payload 不能。PRD 和结果见该临时目录，可能被环境清理。
  - 上游比较：[PR #677](https://github.com/mindfold-ai/Trellis/pull/677) 依赖 Git 根目录；其审查指出 Trellis 安装于大仓库子目录时会失效。[PR #650](https://github.com/mindfold-ai/Trellis/pull/650) 提议查找最近的 `.trellis`，现已关闭；不能把上游建议当成本仓库已验证修复。
  - 修复后：使用最近的 `.trellis` 安装，真实 init/update/uninstall 和完整回归通过；详见[验证记录](../archive/2026-12/12-02-fix-hook-root-resolution/verification.md)。用户已明确选择在嵌套项目存在时继续执行最近安装；父级批准的 hook 因此可能执行或导入内层代码，需要信任选中的项目。未在原生 Windows/macOS 或交互式 Codex 信任界面验证。
  - 最后验证：2026-12-03。
- **Pi 子代理失败误报与完成后挂起** — 状态：已修复、提交并归档。
  - 修复前：真实初始化项目中的合成子进程复现缺少终结事件和 assistant error 时误报成功、返回原始 JSON，以及 `agent_settled` 后进程不退出时调用仍挂起；见[研究记录](../archive/2026-12/12-02-fix-pi-subagent-lifecycle/research/pi-protocol.md)。
  - 修复后：区分最终回复、`agent_end`、`agent_settled`、退出和管道关闭；错误、取消、超时及链式失败保留，结果有界。当前 Pi 可在 settled 后有限等待并清理；旧版仅在进程和管道正常结束后接受 `agent_end`。Linux 进程组清理已用真实子进程测试，原生 Windows/macOS、真实 Pi 和提供商未测试；Windows 后代清理无保证。
- **机器本地 hook 配置未被忽略** — 状态：已修复、提交并归档。
  - 修复前：真实初始化的 Git 项目会把 `.trellis/hooks.local.json` 显示为未跟踪文件。修复后新项目使用根目录锚定规则；升级只追加并保留有效反向规则、已跟踪文件和用户编辑，见[验证记录](../archive/2026-12/12-02-ignore-local-hook-config/verification.md)。无法查询 Git 的已有项目不会修改忽略文件；不支持的文件系统及原生 Windows/macOS 保持原子替换限制。
- **研究代理写入指引冲突及 Exa 假设** — 状态：已修复、提交并归档。
  - 证据：[验证记录](../archive/2026-12/12-02-fix-research-agent-guidance/verification.md)。研究写入范围仅从当前会话、显式 context key 或 OpenCode 验证过的任务提示取得，不再借用另一个会话的唯一记录；提示不是实际文件系统隔离。OpenCode 工具权限仍服从用户策略。
- **生成的 OpenCode 插件缺少 v2 入口** — 状态：已修复、提交并归档。
  - 证据：本机 OpenCode 2.2.6 实际加载三个生成插件；隔离本机模拟模型验证请求上下文、会话标识和子代理注入。旧 v1.2 loader 使用源码契约与真实生成导出模拟，未运行实机旧版；原生 Windows/macOS 未测。升级保留用户改过的旧插件，需用户合并。详见[验证记录](../archive/2026-12/12-03-support-opencode-v2-plugins/verification.md)。

## 假设台账

- **原子写 helper 的现有调用中存在需要完整保留 ACL 或归属的文件** — 状态：确认（至少状态与配置文件）。
  - 证实判据：列出具体调用路径并在受支持系统上观察访问控制或身份变化。
  - 证伪判据：逐一证明调用目标不依赖相关元数据，且临时文件不会扩大访问。
  - 当前倾向：已确认 `config.yaml`、`.template-hashes.json` 和 `workflow.md` 会在父目录默认 ACL 下被替换；不预设所有调用方的风险相同。

## 决策与权衡

- **历史任务处置**：保留原目录和元数据，通过子任务引用历史证据；这是基于现有实现已在 HEAD、归档范围问题未修复作出的决定。
- **monorepo 配置写入**：已切换到 `writeFileAtomic`，在原有中断截断风险之外按 P1 契约保留 mode、ACL、owner 和 xattr；链接、硬链接、只读文件和未验证平台会在写入前拒绝。交互 `ask` 模式会在任何项目写入前预检，避免用户稍后选择覆盖时才发现链接冲突。
- **未验证平台的降级**：新文件创建不依赖既有元数据，因此不要求替换 allowlist；既有文件替换仍 fail-closed。该取舍优先保证访问控制安全，同时避免 fresh init 在 macOS、Windows 和 overlay 上整体失败。
- **registry 验证**：集成测试模拟网络下载；不将其描述为在线 registry 端到端验证。

## 当前焦点

- P0/P1/#630：功能、测试、规范、真实 CLI 验证、提交和归档完成。归档提交只包含各自任务路径；无关工作树改动保留。
- 生命周期 hook：评估及文档修正完成，运行时信任风险保留，不能称为安全修复。
- 当前项：P3 按任务选择 workflow（`12-02-task-specific-workflows`），先梳理兼容设计和全部上下文入口。
- 已完成：P2 初始化时跳过通用 spec 已提交并归档；已有 registry 在后续 update 时仍按原有规则生效。
- 已完成：P1 远程规范符号链接穿越已提交并归档；并发目录替换仍有竞态，不能称为完全隔离。
- 已完成：P2 monorepo 各包远程 spec 基线已提交并归档。
- 已完成：P1 OpenCode v2 生成插件兼容已提交并归档。
- 已完成：P2 研究代理指引已提交并归档。
- 已完成：P2 本地 hook 配置忽略已提交并归档。
- 已完成：P1 Pi 子代理生命周期已提交并归档。
- 已完成：P1 hook 根目录解析已提交并归档。
- 已完成：P1 任务树关联与过滤已提交并归档。
- 已完成：P1 当前任务切换保护已提交并归档。
- 已归档证据：`archive/2026-12/` 下四项任务的 `verification.md`；本文件保留跨会话状态。

## 下一步行动

- **按任务选择 workflow** — 状态：已建规划任务，待完成入口、持久化和兼容设计。
  - 证据：[任务 PRD](../12-02-task-specific-workflows/prd.md)；先核对已归档的 workflow marketplace 历史和现有 phase/context 消费者。
  - 下一步：完成详细设计、实施与隔离验证；归档使用已修复的范围限定提交。

## 接管验证

- 环境：`pwd`、`git branch --show-current`、`git status --short`；预期在本仓库、`main`，并先识别所有变更。
- 任务：`TRELLIS_DEVELOPER=wkyuu python3 ./.trellis/scripts/task.py current`；按当前会话的实际指针判断，不假设其他会话拥有相同指针。
- 最小验证：读取本文件、父 `prd.md`、P0 `verification.md` 和下一个 P1 `prd.md`；确认测试记录、已知限制与当前 diff 一致。
- 接管判据：工作树归属、用户批准状态和临时工具链可用性已核实。
- 接管后更新：完成首个动作后刷新接管摘要、当前焦点、下一步和事实证据。

## 已修正 / 历史结论

- **旧结论：仅保留 POSIX mode 即可安全地把 monorepo 配置切换为原子写入。**
  - 推翻于：2026-12-02。
  - 推翻依据：独立复现默认 ACL、链接、只读文件和父目录权限差异；尝试过的 atomic helper 修改已撤回。
  - 现结论：已按 P1 契约切换 monorepo 配置写入，保留 mode/ACL/owner/xattr，并对链接、硬链接、只读和未验证替换 fail-closed。
- **旧设计：未验证平台上的所有写入都必须拒绝。**
  - 更新于：2026-12-02。
  - 更新依据：该策略会让 macOS、Windows 和 overlay 上的 fresh init 整体失败。新文件创建没有既有元数据需要保留，因此已放行；既有文件替换仍拒绝。fresh init 在 overlay2 已实测成功，update 仍在改动前失败。
- **旧状态：P0 尚未提交。**
  - 更新于：2026-12-02。
  - 依据：P0 代码及规范提交为 `a716e51a`，并已归档为 `b2c32746`；P1 提交 `deafc45d`、归档 `f82a8b2b`；#630 提交 `c5f174c5`、归档 `eb7216d0`。
- **旧结论：归档自动提交只能通过整个 archive 子树限定范围。**
  - 更新于：2026-12-02。
  - 依据：`safe_archive_paths_to_add` 现在接收实际 `archived_task_dir`，只暂存该目的地、源删除和 `modified_children`；回归测试和真实归档验证了另一已归档任务的 staged/unstaged 修改不会进入提交。
