# 生成项目忽略本地 hook 配置

## 目标与优先级

P2：让文档所称的机器本地 `.trellis/hooks.local.json` 在新初始化及更新后的项目中得到 Git 忽略保护。

## 来源与本地证据

- 上游：[issue #633](https://github.com/mindfold-ai/Trellis/issues/633)、[PR #648](https://github.com/mindfold-ai/Trellis/pull/648)。
- `packages/cli/src/templates/trellis/gitignore.txt` 当前没有该条目；本仓库根 `.gitignore:151` 已单独忽略此路径，因此不能将本仓库的 `git check-ignore` 结果直接推论为生成项目安全。

## 验收标准

- [x] 全新初始化的 Git 项目中，`git check-ignore -v .trellis/hooks.local.json` 能匹配，其他应跟踪的文件仍正常跟踪。
- [x] 对没有明确反向规则的已有 Git 项目执行 `trellis update` 后得到保护，保留用户对 ignore 文件的既有规则和本地编辑；对用户有效的反向规则或已跟踪的文件保留其选择并清楚提示，不擅自移除已跟踪文件。
- [x] 在 `/tmp` 的新建和升级项目中测试，覆盖初始化、更新和重复运行。无法检查 Git 的已有项目会保留原文件并提示；原子替换在未验证平台/文件系统仍受现有安全限制。
