# 上游问题与本地任务的后续工作

## 接管摘要

- 目标与完成判据：根据上游 issue/PR 和本地历史，维护可追踪的优先级队列，并逐项实现、用本地构建的 heap 在隔离项目验证。
- 范围与权限：用户授权继承旧任务、设计和开始实现；保留历史任务，提交和归档按项目工作流及实际权限处理。
- 当前状态：已建父任务和 13 个子任务；P0 哈希基线修复、P1 原子写元数据和 #630 归档提交范围均已实现、验证、提交并安全归档（`b2c32746`、`f82a8b2b`、`eb7216d0`）。归档提交只包含各自任务路径，工作树中无关平台 hook / `.trellis` 自身更新保持原状。
- 已完成：上游筛查、历史任务对照、排序；P0 的代码、测试、规范、真实 CLI 验证和独立复核；P1 的代码、测试、规范、隔离 CLI 验证、兼容性评估和提交；#630 的代码、回归测试、规范、真实 CLI 冒烟、提交和归档。
- 未完成：其余后续子任务尚未实现，下一项按父任务优先级为 P1 生命周期 hook 信任边界。
- 下一步：开始父任务优先级队列中的下一项 P1（`12-02-assess-lifecycle-hook-trust`），按独立 PRD/设计实施和验证。
- 阻塞与停止条件：不得把未验证平台或未修复的独立 Python atomic writer 写成已解决；归档新任务时继续依赖已修复的范围限定提交。
- 工作状态：`/home/wkyuu/cargo/repo/40-heap`，`main`；P0 提交 `a716e51a`、归档 `b2c32746`；P1 提交 `deafc45d`、归档 `f82a8b2b`；#630 提交 `c5f174c5`、归档 `eb7216d0`。开始新工作前重新运行 `git status --short`，不要覆盖其他修改。
- 环境：源码树已安装依赖；marketplace 子模块已按仓库锁定提交 `7d5298d16e07c328c09493eed1f0652571744b17` 初始化。临时目录可能被清理，不能当作持久依赖。
- 最近更新：2026-12-02。
- 最后验证：P1 最终 core 399 通过、1 跳过；CLI 2007 通过（`LC_ALL=C`，含锁定 marketplace）；#630 的 task-archive 8 项、相关 add-session/regression 546 项通过；真实 CLI init/archive 冒烟与证据见各任务 `verification.md`。

## 目标 / 资产清单

| 项 | 描述 | 状态 | 证据 |
| --- | --- | --- | --- |
| 任务队列 | 父任务和 13 个子任务，含优先级与执行顺序 | 确认 | [prd.md](prd.md)、`task.json` |
| 历史任务 | 保留旧目录和状态，按现有提交及证据继承 | 确认 | [research/task-inheritance.md](research/task-inheritance.md) |
| 上游筛查 | 2026-12-02 的开放 issue、PR 与排除理由 | 确认 | [research/upstream-inventory.md](research/upstream-inventory.md)；外部状态之后可能变化 |
| P0 基线修复 | 初始化、重新初始化及 registry append 的所有权 | 已归档，提交 `a716e51a` / 归档 `b2c32746` | [子任务验证记录](../archive/2026-12/12-02-preserve-init-hash-baselines/verification.md) |
| 原子写元数据 | 替换保留 mode/ACL/owner/xattr；临时目录竞争已修复；替换仍限已验证平台 | 已归档，提交 `deafc45d` / 归档 `f82a8b2b` | [P1 验证记录](../archive/2026-12/12-02-preserve-atomic-file-metadata/verification.md) |
| 归档提交范围 | 归档只提交实际目的地、源删除和子任务元数据，保留其他已归档任务改动 | 已归档，提交 `c5f174c5` / 归档 `eb7216d0` | [验证记录](../archive/2026-12/12-02-scope-task-archive-commits/verification.md) |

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
- **仅 per-package 的远程 spec 下载可能缺少基线** — 状态：待验证。
  - 证据：[P2 任务](../12-02-track-monorepo-spec-baselines/prd.md) 中的控制流分析；需按其验收标准复现并区分来源语义。
  - 最后验证：代码复核于 2026-12-02，尚无真实 registry 端到端结果。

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
- 下一项：父任务优先级队列中的 P1 生命周期 hook 信任边界（`12-02-assess-lifecycle-hook-trust`）。
- 已归档证据：`archive/2026-12/` 下三项任务的 `verification.md`；本文件保留跨会话状态。

## 下一步行动

- **评估生命周期 hook 信任边界** — 状态：未开始。
  - 前置 / 触发：P0/P1/#630 已归档；读取 [生命周期 hook 信任边界 task](../12-02-assess-lifecycle-hook-trust/prd.md) 及其 design/implement（如存在）。
  - 位置和文件：`.trellis/config.yaml` 的 `hooks`、`templates/trellis/scripts/common/config.py`、`task_utils.py`/`task_store.py` 的 hook 执行点，以及各平台 hook 注入路径。
  - 预期 / 判据：明确仓库配置的 shell hook 继承调用方环境的风险，评估与现有契约的取舍，形成可实施的安全边界；若无法安全解决，记录证据和选项。
  - 停止条件：不能把未验证的信任边界或平台行为写成已解决。
- **后续任务** — 状态：未开始。
  - 按父 `prd.md` 顺序继续：防静默切换当前任务、任务树关联与过滤、hook 根目录解析、Pi 子代理生命周期等。
  - 每项独立 PRD/设计、隔离验证、规范同步和提交；归档使用已修复的范围限定提交。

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
