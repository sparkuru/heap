# 项目上下文存储调研

建议将项目级文档放在知识根下的 `context/`，按副本保存本机边界。原生文档只读发现，按需读取，缺失时不自动生成。以下 Python 锚点相对 `packages/cli/src/templates/trellis/scripts/`，TS 相对 `packages/cli/src/`。

## 根与副本

- `common/private_runtime.py:15–47`、`common/paths.py:59–85,185–205`。Shared 知识根为业务根下的 `.heap/`，状态在 `.heap/.runtime/`。`workspace/<developer>` 已用于日志，勿挪作工作副本配置。持久引用统一用逻辑路径 `.heap/context/…`。
- `common/project_identity.py:39–53,66–112,128–136,197–200`。Private 显式 attach 的副本共享 `~/.heap/projects/<project>/knowledge/`，各用 `state/<copy>/`。建议 PROJECT、GLOSSARY、ROADMAP 及可共享的 WORKSPACE 规则入知识根，绝对路径、稀疏检出范围和本机覆盖只进副本状态。禁止在共用文档中缓存某副本的发现结果。
- `heap.py:230–263`。先 probe，遇嵌套 Git 边界、身份冲突或未管理目录不得向外回退。Private 写入在 checked_write 锁内复核身份，禁止写业务树。新增命令须核对 Private 分派白名单，保留提前返回的 `context --minimal` 和无任务入口。
- `common/private_runtime.py:40–47` 的 reference 允许普通路径直接拼接，不能单独用作安全校验。建议按文档类型限定相对路径，拒绝绝对路径、上跳、跨仓及链接，逐级用 `common/identity_files.py:16–36` 检查，限量读普通文件。稀疏缺失只报告当前副本不可见，不补检出、不从其他副本取文。

## 历史与转换

- Shared 沿用业务 Git，显式选择文档，尊重 ignore。勿扩大日志、归档暂存范围或强制添加整个目录（`common/safe_commit.py:61,144,229`）。
- Private 用独立 Git。建议仅扩展 `common/private_history_git.py:14–31` 的 ROOTS 与 KNOWLEDGE_DIRS，按需建目录。直接改 DIRECTORIES 会扩大 LEGACY_ROOTS，改变旧 `.private` 转换及回滚预期（`common/private_convert.py:52–79`）。若初始化预置文档，另核对 `common/private_init_transaction.py:65–104` 的计划白名单。
- `common/private_history.py:56–94,130–165`、`heap_history.py:26–100`。按知识根相对路径提交具体文件。历史共用，pending 按副本保存，重试须检查快照及 HEAD，恢复保留脏文件保护和显式 --apply。扩大 ROOTS 也会扩大默认恢复范围，不应纳入本机状态或原生文件。
- `common/conversion_files.py:59–100,124–140` 按 ROOTS 双向复制，过滤隐藏项、拒绝敏感文件名，不能识别正文中的秘密。Private 转 Shared 会导出文档，应提示审阅并保留显式确认。沿用 `common/conversion.py:23–45,144–151,249–253` 的索引、HEAD、稀疏冲突和兄弟副本保护。

## 旧 AGENTS.md

`utils/managed-paths.ts:12–65` 仅凭已发布块的哈希白名单识别旧 TRELLIS 块。保留原生 Trellis、用户正文及歧义标记。Shared init 遇标记保留，update 对无标记文件可追加，对定制 HEAP 块校验哈希（`commands/init.ts:2159–2182`、`commands/update.ts:171–206`）。发现流程勿调用这些写入口。Private 不改根 AGENTS.md，也不自动复制进历史。显式模式转换另有归属检查（`common/conversion_files.py:143–205`、`common/conversion.py:111–115`）。

## 回归入口（仅列建议，未运行）

相对 `packages/cli/test/`，使用临时 HOME 和隔离仓库。

- `scripts/project-identity.integration.test.ts`、`scripts/runtime-private.integration.test.ts`。无任务、嵌套仓、双副本同知识异边界，核对业务文件、索引和 exclude 字节不变。
- `scripts/private-history.integration.test.ts`。单文件提交、状态与差异、恢复、兄弟副本修改后重试，拒绝链接和越界路径。
- `scripts/convert.integration.test.ts:100,189,319`、`scripts/private-convert.integration.test.ts`。仅 docs 的稀疏检出、双向转换、冲突与回滚、旧迁移范围不变。
- `commands/update-internals-agents.test.ts`、`commands/init-uninstall-overdelete.integration.test.ts`。已知旧块、原生块、混合正文、重复或残缺标记及文件归属。
