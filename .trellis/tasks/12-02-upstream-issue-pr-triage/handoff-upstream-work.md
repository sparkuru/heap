# 上游问题与本地任务的后续工作

## 接管摘要

- 目标与完成判据：根据上游 issue/PR 和本地历史，维护可追踪的优先级队列，并逐项实现、用本地构建的 heap 在隔离项目验证。
- 范围与权限：用户授权继承旧任务、设计和开始实现；保留历史任务，提交和归档按项目工作流及实际权限处理。
- 当前状态：已建父任务和 13 个子任务；P0 哈希基线修复、验证和代码提交完成，任务元数据仍为 `in_progress`，待安全归档。P1 原子写元数据实现、临时目录替换竞争修复、兼容性降级、完整测试和真实 CLI 验证已完成，待提交。
- 已完成：上游筛查、历史任务对照、排序；P0 的代码、测试、规范、真实 CLI 验证和独立复核；P1 的代码、测试、规范、隔离 CLI 验证和兼容性评估。
- 未完成：P0 的安全归档；P1 的提交与状态收尾；12 个后续子任务尚未实现，下一项是 #630 归档提交范围。
- 下一步：提交 P1 代码、测试、规范和验证记录，然后开始 #630。
- 阻塞与停止条件：任务归档先等待 #630 修复，避免归档自动提交夹带其他任务；不得把旧任务均视为未实现。
- 工作状态：`/home/wkyuu/cargo/repo/40-heap`，`main`；P0 代码和规范提交为 `a716e51a`，本交接随任务文档提交。开始新工作前重新运行 `git status --short`，不要覆盖其他修改。
- 环境：源码树已安装依赖；marketplace 子模块已按仓库锁定提交 `7d5298d16e07c328c09493eed1f0652571744b17` 初始化。临时目录可能被清理，不能当作持久依赖。
- 最近更新：2026-12-02。
- 最后验证：P1 最终修改后 core 399 通过、1 跳过；CLI 2004 通过（`LC_ALL=C`，含锁定 marketplace）；P1 聚焦测试 277 通过；真实 CLI init/reinit/update/ablate/restore、fresh monorepo init 与 overlay2 探针见 P1 `verification.md`。

## 目标 / 资产清单

| 项 | 描述 | 状态 | 证据 |
| --- | --- | --- | --- |
| 任务队列 | 父任务和 13 个子任务，含优先级与执行顺序 | 确认 | [prd.md](prd.md)、`task.json` |
| 历史任务 | 保留旧目录和状态，按现有提交及证据继承 | 确认 | [research/task-inheritance.md](research/task-inheritance.md) |
| 上游筛查 | 2026-12-02 的开放 issue、PR 与排除理由 | 确认 | [research/upstream-inventory.md](research/upstream-inventory.md)；外部状态之后可能变化 |
| P0 基线修复 | 初始化、重新初始化及 registry append 的所有权 | 确认 | [子任务验证记录](../12-02-preserve-init-hash-baselines/verification.md) |
| 原子写元数据 | 替换保留 mode/ACL/owner/xattr；临时目录竞争已修复；替换仍限已验证平台 | 确认 | [P1 验证记录](../12-02-preserve-atomic-file-metadata/verification.md) |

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
- **归档自动提交会夹带其他已归档任务的修改** — 状态：确认。
  - 证据：在 `/tmp/heap-630-before-8EOCfJ` 用本仓库构建的 CLI 初始化项目，归档新建测试任务后，另一个合成归档任务的已暂存和未暂存文件均进入提交；没有在本仓库归档旧任务。日志 `/tmp/heap-630-before-results.log`。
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

- P0：功能、测试和代码提交完成；状态仍为 `in_progress`，待修复归档提交范围后安全归档。
- P1 原子写元数据：实现、测试、规范、真实 CLI 验证和兼容性评估完成，见其 `verification.md`；待提交与任务状态收尾。替换仍只支持 Linux ext/tmpfs，macOS、Windows、overlay/网络文件系统上的 update/re-init 会 fail-closed；fresh init 的新文件创建已放行。
- P1 归档提交范围：未开始；修复前不依靠 archive 命令整理历史任务。

## 下一步行动

- **提交 P1 并收尾任务状态** — 状态：进行中。
  - 前置 / 触发：本文件与 P1 `verification.md` 已按最终证据更新；工作树只应包含 P1 及必要规范/任务文档变更。
  - 位置和文件：[P1 任务](../12-02-preserve-atomic-file-metadata/prd.md)、`design.md`、`implement.md`、`verification.md`、`packages/cli/src/utils/atomic-write.ts`、相关测试和 `.trellis/spec/cli/backend/filesystem-safety.md`。
  - 预期 / 判据：提交前复核 diff，运行 build/lint/typecheck 与相关回归；不得把未验证平台写成通过。
  - 停止条件：出现无关工作树改动或测试失败未解释时，不提交。
- **实现 #630 归档提交范围** — 状态：未开始。
  - 前置 / 触发：P1 提交完成；读取 [归档提交范围 task](../12-02-scope-task-archive-commits/prd.md)、`design.md`、`implement.md`。
  - 位置和文件：`packages/cli/src/templates/trellis/scripts/common/task_store.py`、其 dogfood twin、`safe_commit.py` 和相关集成测试。
  - 预期 / 判据：归档指定任务时只提交其源路径、实际归档目的地及必要父子关系，保留其他已归档任务的暂存/未暂存修改和索引状态。
  - 停止条件：无法隔离无关归档内容或 dogfood twin 不一致时，不执行真实归档。
- **安全归档已完成的 P0** — 状态：未开始。
  - 前置 / 触发：归档提交范围 #630 已修复并经过隔离验证；核对当前分支与 Trellis 的归档条件。
  - 位置和文件：[P0 task](../12-02-preserve-init-hash-baselines/prd.md)、[归档提交范围 task](../12-02-scope-task-archive-commits/prd.md)。
  - 预期 / 判据：归档仅涉及指定任务及必要关系，不夹带其他任务的索引或工作树修改。
  - 停止条件：归档命令会提交无关改动或分支条件未满足时，不执行。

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
  - 依据：代码及规范已提交为 `a716e51a`；当前任务文档随本交接提交。
