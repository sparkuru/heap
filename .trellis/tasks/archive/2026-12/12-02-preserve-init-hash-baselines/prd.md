# 重新初始化时保护模板哈希基线

## 目标与优先级

P0：避免用户先修改配置、再通过 `trellis init` 添加平台时，修改被错误认定为未修改，并在后续更新中遭覆盖。

## 来源与本地证据

- 上游：[issue #620](https://github.com/mindfold-ai/Trellis/issues/620)、[PR #653](https://github.com/mindfold-ai/Trellis/pull/653)，截至 2026-12-02 均开放。
- `packages/cli/src/commands/init.ts:909` 在添加平台时以 `merge: true` 调用 `initializeHashes`；`packages/cli/src/utils/template-hash.ts:358` 即使 merge 也遍历并重新计算整个 `.trellis/` 内未排除文件的哈希。
- `init.ts:1195` 和 `:1972` 表明，对已有项目执行 `--skip-existing`、恢复中断初始化以及其他完整初始化入口也会进入默认的重新计算路径；上游 PR #653 只更改 merge 分支，不能直接假定覆盖这些入口。
- `init.ts:1973` 在远程 spec 下载成功后遍历现有 spec 并记录哈希，而 `template-fetcher.ts:944` 的 append 策略只复制缺失文件；已有 spec 可能被错误记录成基线。该路径需使用 registry 更新流程验证。
- 独立审查发现全新 monorepo 初始化也存在同类问题：写入模板后追加 `packages` 和 `default_package`，随后误将合并内容记录为模板基线；实际执行 `update --skip-all` 会删除这些配置。详见 `research/baseline-reproduction.md`。
- `packages/cli/src/commands/update.ts:966` 使用旧哈希区分用户修改和可自动更新文件。已用当前仓库构建的 CLI 在隔离项目中复现两条路径；添加平台后执行非强制 `update --skip-all` 实际覆盖了自定义配置，见 `research/baseline-reproduction.md`。

## 要求

保留未由本次 init 正确写入的用户文件的原有模板基线，正确记录确实生成或更新的文件；新项目初始化、重复初始化和添加平台均保留现有兼容行为。不要直接将上游 PR 视为已验证补丁。

## 验收标准

- [x] 临时项目中先初始化并修改 `.trellis/config.yaml` 或 `workflow.md`，再添加新平台，`trellis update --dry-run` 仍识别为用户修改；常规更新不静默覆盖修改。
- [x] 对已有项目添加平台和执行完整初始化的无强制覆盖路径均保留用户修改；显式强制覆盖仅记录实际写入的内容。
- [x] 成功进入顶层远程模板或 registry 哈希分支的 append 场景中，未写入的已有文件保留原基线或无基线，新复制的文件按实际内容跟踪；覆盖和跳过策略按各自真实写入行为处理。
- [x] 全新 monorepo 或重新初始化期间生成的包配置不会因被错误纳入模板基线而被后续非强制更新删除；registry 元数据保留其现有功能。
- [x] 保持已有 monorepo 配置写入的权限、符号链接、硬链接和只读目标行为，不因本次修复引入元数据回归；原子化及 ACL 问题另有 P1 后续任务。
- [x] 干净文件、新平台文件、无既有 hash、用户自定义文件和非模板运行数据的基线处理均有覆盖；原有受保护数据及平台保持不变。
- [x] 在 `/tmp` 建 PRD 并以本地构建的 heap 执行 `trellis init`、复现和回归；补充与哈希和 update 相关的自动测试。

## 限制

无有效旧基线时保守处理未写入的文件；历史上已被错误记录的基线无法自动从当前内容恢复，另行评估恢复方法。仅发生 monorepo 每包远程下载、未进入顶层哈希分支的既有追踪缺口另由 `12-02-track-monorepo-spec-baselines` 跟进。详见 `design.md` 和 `implement.md`。
