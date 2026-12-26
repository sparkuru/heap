# Migration System

智能迁移系统，用于处理模板文件重命名和删除。

## 目录结构

```
src/migrations/
├── index.ts              # 迁移逻辑 (动态加载 JSON)
└── manifests/
    └── {version}.json    # 各版本迁移清单
```

## 添加新版本迁移

创建 `src/migrations/manifests/{version}.json`：

```json
{
  "version": "0.2.0",
  "description": "变更说明",
  "breaking": false,
  "recommendMigrate": false,
  "changelog": "一行变更摘要",
  "migrations": [
    {
      "type": "rename",
      "from": ".claude/commands/old.md",
      "to": ".claude/commands/new.md",
      "description": "重命名原因"
    },
    {
      "type": "delete",
      "from": ".trellis/scripts/deprecated.py",
      "description": "删除原因"
    }
  ]
}
```

**无需修改任何代码** - 构建时自动复制到 dist。

### Breaking 版本必须提供 `migrationGuide` + `aiInstructions`

任何 `breaking: true` + `recommendMigrate: true` 的 manifest 必须额外附带这两个字段：

```json
{
  "version": "0.5.0-beta.0",
  "breaking": true,
  "recommendMigrate": true,
  "migrationGuide": "## 0.4.x → 0.5.x: What This Release Actually Changes\n\n0.5.0-beta.0 is a breaking release...\n\n### 1. Skills got renamed: ...\n\n### 2. Six commands retired...",
  "aiInstructions": "When helping a user migrate from 0.4.x to 0.5.x:\n\n1. Check for retired commands first...\n2. Run trellis update --migrate...",
  "migrations": [ /* ... */ ]
}
```

**强制原因**（历史事故驱动）：`update.ts` 生成 migration task 时会枚举 `fromVersion` 到 `toVersion` 之间**所有**带 `migrationGuide` 的 manifest 拼成 task PRD。如果当前 breaking release 漏写 `migrationGuide`：

- 场景 A：用户从比 current 早 N 个版本升级 → migration task PRD 里全是 N-1 / N-2 时代的老 guide，**一字不提本次 breaking**
- 场景 B：中间所有 manifest 都没 `migrationGuide` → task **根本不生成**，用户以为 update 是安全的、实际踩一脸 breaking

历史事故：**0.5.0-beta.0**（206 条 migration、真正大 breaking）manifest 漏写 `migrationGuide`，导致 0.4 → 0.5 的用户一路迁盲。`0.5.0-beta.9` hotfix 回填了这份 guide，同时在 `packages/cli/scripts/create-manifest.js` 加了强制校验（`--stdin` 模式下 `breaking && recommendMigrate && !migrationGuide` 直接 exit 1）。

**字段语义**：
- `migrationGuide` —— 面向最终用户的 narrative，被模板化塞进 `.trellis/tasks/MM-DD-migrate-to-<version>/prd.md` 的 PRD section
- `aiInstructions` —— 面向 AI 的指令：帮用户迁移时 grep 什么、check 什么、常见坑；和 `migrationGuide` 分开避免把 AI 指令和人类说明写在一起

**何时 _不_ 需要**：
- 非 breaking 版本（`breaking: false`）：不需要 `migrationGuide`
- breaking 但 `recommendMigrate: false`：罕见（"breaking 但不建议 migrate" 基本不存在），真要这样跑，没校验强制。

## 迁移类型

| Type | 必填字段 | 说明 |
|------|----------|------|
| `rename` | `from`, `to` | 重命名文件 |
| `rename-dir` | `from`, `to` | 重命名目录（包含所有子文件） |
| `delete` | `from` | 删除文件 |
| `safe-file-delete` | `from`, `allowed_hashes` | Hash 校验后自动删除废弃文件（无需 `--migrate`） |

### rename-dir 示例

```json
{
  "type": "rename-dir",
  "from": ".trellis/structure",
  "to": ".trellis/spec",
  "description": "重命名 structure 为 spec"
}
```

**特点**：
- 整个目录移动（包括用户添加的文件）
- 自动批量更新 hash 追踪
- 移动后自动清理空的源目录
- 嵌套目录按深度优先处理（避免父目录先移动导致子目录找不到）
- 目标目录不存在时，是否自动执行取决于归属：只有当 manifest 记录了 `from` 目录下的文件才会 `auto`；否则视为可能是用户自建的同名目录，路由到 `skip`（即使 `--force` 也不执行）。退役平台路径在分类前被过滤，不受此规则授权。详见下方分类逻辑与 [Filesystem Safety](./filesystem-safety.md)。

### safe-file-delete 示例

```json
{
  "type": "safe-file-delete",
  "from": ".claude/commands/trellis/before-backend-dev.md",
  "description": "Replaced by before-dev.md",
  "allowed_hashes": ["7e35444de2a5779ef39944f17f566ea21d2ed7f4994246f4cfe6ebf9a11dd3e3"]
}
```

**工作机制**：
- **无需 `--migrate`** — 在每次 `trellis update` 时自动执行
- **Hash 校验** — 只有当文件内容的 SHA256 匹配 `allowed_hashes` 中的某个值时才删除
- **版本无关** — 从所有 manifest 收集符合条件的 safe-file-delete 条目，不受版本范围限制；退役平台路径及存在退役平台时的共享 skills 路径会先被排除
- 删除后自动清理 hash 记录和空目录

**分类逻辑**：

| 分类 | 条件 | 行为 |
|------|------|------|
| `delete` | 文件存在，hash 匹配，非 protected，非 update.skip | 删除文件 |
| `skip-missing` | 文件不存在 | 跳过 |
| `skip-modified` | 文件存在但 hash 不匹配（用户已修改） | 保留 |
| `skip-protected` | 路径在 PROTECTED_PATHS 中 | 保留 |
| `skip-update-skip` | 路径在 config.yaml `update.skip` 中 | 保留 |

## 分类逻辑

| 分类 | 条件 | 行为 |
|------|------|------|
| `auto` | 文件未被用户修改 / rename-dir 目标不存在且源目录有 manifest 记录（trellis 建的）/ rename-dir 目标存在且只含未修改模板文件 | 自动迁移 |
| `confirm` | 文件已被用户修改 | 默认询问，`-f` 强制，`-s` 跳过 |
| `conflict` | 新旧路径都存在且新路径含用户修改内容 | 跳过并提示手动解决 |
| `skip` | 旧路径不存在 / 路径受保护 / rename-dir 目标不存在且源目录无 manifest 记录（疑似用户自建同名目录，即使 `--force` 也不执行） | 无需操作 |

## `configSectionsAdded`（追加式 config.yaml 节）

可选 manifest 字段，声明本版本在 `.trellis/config.yaml` 引入的新顶层 section。`trellis update` 走完文件写入循环后会再扫一遍 `getConfigSectionsAddedBetween(fromVersion, toVersion)`，每条 entry 命中"目标文件存在 + sentinel 不在文件里"才会从打包模板里抽对应 section 追加到末尾。仅追加，幂等（重跑时 sentinel 已在）。

```jsonc
{
  "version": "0.5.7",
  "configSectionsAdded": [
    {
      "file": ".trellis/config.yaml",
      "sentinel": "codex:",                                 // 用户文件里出现这个 substring（注释或活配）就视为已存在
      "sectionHeading": "Codex (sub-agent dispatch behavior)" // 模板里 #--- 分隔块内 `# <heading>` 行匹配此值
    }
  ]
}
```

**字段语义**：

- `file` —— 目标文件相对仓库根的路径（当前只用过 `.trellis/config.yaml`，机制本身不限定）
- `sentinel` —— 幂等 gate：用户文件包含此 substring（live 或注释）就跳过。挑稳定的 token，比如新引入的顶层 YAML key
- `sectionHeading` —— 模板里 `#---` 分隔块内 `# <heading>` 那一行的内容，extractor 从此分隔块开始抽到下一个 `#---` 分隔块（或 EOF）

**为什么不直接覆盖 config.yaml**：用户基本都改过 `session_commit_message` / `packages` 等字段，hash 不匹配，常规 file-write 流程会触发 `y/n/d` 询问 —— `y` 丢自定义，`n` 拿不到新 section。`configSectionsAdded` 走 sentinel-gated 追加路径，绕过这个二选一。

**未来加新 section**：在对应版本 manifest 加一条 entry 即可，`update.ts` 不需要改。`packages/cli/src/templates/trellis/config.yaml` 模板里加对应 `#---` 分隔块和 section 内容，`trellis init` 走默认写入路径自然会拿到新 section。

## 受保护路径

以下路径不会被任何迁移操作修改或删除（用户数据）：

- `.trellis/workspace` — 开发者工作记录
- `.trellis/tasks` — 任务追踪
- `.trellis/spec` — 开发指南（用户自定义）
- `.trellis/.developer` — 开发者身份
- `.trellis/.current-task` — 当前任务指针

> 注意：`rename`/`rename-dir` 类型允许将文件迁移 **到** 受保护路径（例如 0.2.0 的 `agent-traces` → `workspace` 重命名），但不允许从受保护路径迁移。

## update.skip 配置

在 `config.yaml` 中配置跳过路径，防止 safe-file-delete 删除指定文件：

```yaml
update:
  skip:
    - .claude/commands/trellis/my-custom.md
    - .codex/agents/
```

- 支持文件路径和目录路径（目录路径以 `/` 结尾，匹配所有子文件）
- 同时影响模板更新和 safe-file-delete

## 模板哈希追踪

- 存储位置：`.trellis/.template-hashes.json`
- 用途：检测用户是否修改过模板文件
- 原理：比较当前文件 SHA256 与存储的哈希值
- 初始化：`trellis init` 时自动创建
- 更新：`trellis update` 后自动更新被覆盖文件的哈希

### Manifest ownership contract (CRITICAL — data loss prevention)

`.template-hashes.json` records template baselines used by `trellis update` and the ownership-aware `trellis ablate` planner. It must contain only files Trellis actually wrote during init/update, never files that merely happen to exist under a managed directory. `trellis uninstall` does not select files from this receipt: it removes the framework directory and its managed `AGENTS.md` block only.

#### Why this matters

`.codex/`, `.claude/`, `.opencode/` etc. contain platform-specific user data:
- `.codex/sessions/*.jsonl` — Codex chat history
- `.codex/history` — Codex prompt history
- `.claude/projects/<sanitized-cwd>/*.jsonl` — Claude Code conversation history
- User-added `.codex/skills/<name>/`, `.claude/agents/<name>/`

If `initializeHashes` walks these dirs and hashes everything, later receipt-driven update or ablation can treat user data as managed. Older uninstall behavior also deleted such data; reported incidents include GitHub Issue #221 (`.codex/sessions/` wiped) and PR #271 (pre-existing `AGENTS.md` wiped).

#### Required contract

**`initializeHashes(cwd, opts)`** must derive the manifest set from `opts.trackedPaths` (a `Set<string>` of paths trellis **actually wrote this run**), NOT from `fs.readdirSync` walks of platform dirs.

The set is produced by `startRecordingWrites()` / `stopRecordingWrites()` instrumentation inside `utils/file-writer.ts`. `writeFile()` records `recordWrite(absPath)` ONLY when:

- The file did not exist → wrote (recorded)
- The file existed and content differed → overwrote (recorded)

And **does NOT record** when:

- The file existed and content was byte-identical (no disk write)
- `writeMode` was `skip-existing` and the file existed (skipped)
- The call was append-mode (`appendFile`)

Every configurator that wants its writes tracked must funnel through `writeFile()` — direct `fs.writeFileSync` bypasses the recorder.

#### Scenario: preserve init baselines for existing projects (#620)

##### 1. Scope / Trigger

Reinitializing an existing project must not recalculate an untouched user edit as its template baseline. Doing so makes the next `trellis update` classify that edit as an unmodified template and can silently overwrite user configuration.

##### 2. Signatures

`initializeHashes(cwd: string, options: { trackedPaths?: ReadonlySet<string>; merge?: boolean }): number` writes the v2 receipt. `trackedPaths` contains the POSIX paths recorded by the init file writer; `merge` preserves prior receipt entries.

##### 3. Contracts

- Fresh initialization keeps the existing recursive `.trellis/` scan with `EXCLUDE_FROM_HASH`. Record the template baseline before appending project-specific monorepo or registry configuration; apply those config writes before bootstrap/joiner tasks. Platform and root files remain governed by actual-write recording.
- Every existing-project init path that initializes hashes uses merge semantics. In merge mode, hash only recorded, non-excluded `.trellis/` writes; leave all other previous entries and deliberate absences unchanged. Missing `trackedPaths` must not adopt an existing root `AGENTS.md`.
- The recorder includes new and overwritten files; identical, skipped and append-mode files are not recorded. Do not infer ownership from the mere presence of a file.
- Registry-spec downloads bypass the recorder. For a successful top-level append, preserve receipt entries or their absence for pre-existing spec paths, and record newly added paths. Snapshot before per-package append writes; if earlier per-package downloads used skip and created new directories, exclude those new directories from a later top-level append snapshot. Skip and overwrite must not perform an unnecessary pre-download walk.
- Preserve the existing v2 schema, POSIX keys, LF-normalized hashes, excluded user-data paths, custom workflow handling and update-side repair of already-identical files.

##### 4. Validation & Error Matrix

| Condition | Required receipt behavior |
| --- | --- |
| Fresh project | Existing workflow scan and actual platform writes are tracked. |
| Fresh or forced monorepo init adds package configuration | Track the clean config template before adding project-specific package data; a later non-forced update must retain the data. |
| Add platform or full reinit; customized path not written | Preserve its prior hash or intentional lack of one. |
| Existing project; file actually overwritten by explicit force | Track the newly written bytes. |
| Missing or invalid old receipt | Leave untouched files untracked; update retains its existing conservative classification and known-pristine exceptions. |
| Remote spec append | Do not bless pre-existing files that append did not write; track newly added files. |
| Receipt already poisoned by an earlier init | This change cannot reconstruct a missing historical baseline; recovery requires separate evidence. |

##### 5. Good / Base / Bad Cases

Good: add a platform after editing `.trellis/config.yaml`; the old template hash remains and update still treats the file as modified. Base: fresh init records the files it creates. Bad: re-hash the edited config during reinit and allow a later non-forced update to replace it.

##### 6. Tests Required

Unit tests cover recorded and untouched paths, exclusions, missing/invalid receipts and POSIX normalization. Integration tests cover add-platform, full `--skip-existing`, interrupted-init recovery, explicit force, monorepo config augmentation, registry append/skip, unreadable directories under skip, and a per-package skip followed by interactive top-level append. A built CLI must reproduce init → edit → reinit → `update --skip-all` and verify that a non-forced update retains the edit and generated monorepo package configuration. Run existing update and uninstall ownership regressions.

##### 7. Wrong vs Correct

Wrong: during merge, walk `.trellis/` and hash every current file. Correct: retain the old receipt and update only files recorded as written in that invocation; handle registry append using its actual pre-download state.

#### Scenario: per-package remote specs in a monorepo

Per-package template downloads happen before ordinary init write recording and may use different sources. Record hashes only for files installed by each successful download: a newly created or overwritten destination supplies its installed files, append supplies only paths absent from that destination before the download, and a skipped or failed download supplies none. Do not inspect unrelated spec trees for package-only downloads or adopt untouched files during reinit. Refuse append to a directly symlinked package destination before scanning or downloading; skipping that existing destination stays a no-op. Nested destination symlinks remain a separate [download safety task](../../../tasks/12-03-guard-remote-spec-symlinks/prd.md). If a later top-level overwrite replaces the entire spec tree, only the final top-level writes own its paths.

The v2 receipt may contain `packageSpecRoots`, an optional sorted list of independently installed POSIX directories below `.trellis/spec/`. This is a source boundary, not a per-package registry configuration. All receipt writers preserve the list; invalid entries fail closed before init overwrites or update planning. Explicit top-level replacement or recreation clears it. The global registry update excludes every candidate at or below each marked root, including new, deleted, unchanged and modified files; compare case-insensitively with Unicode normalization on all platforms and respect segment boundaries. This can conservatively skip distinct case-sensitive paths. Existing receipts with no markers retain their existing behavior because their sources cannot be reconstructed safely.

Older CLI releases do not understand this optional field and may discard it while rewriting the receipt; running them can remove the protection. Package-specific remote refresh is not implemented, and a global registry is never assumed to represent each package's independently selected source. A top-level append inside a marked root remains conservatively excluded from later global refresh.

Tests must cover fresh and existing monorepos; skip, append, overwrite and repeated init; mixed per-package and top-level download flows; malformed metadata; case and Unicode path comparison; preservation of markers across receipt rewrites; global source path collisions; and update/uninstall regressions. Validate a built CLI in an initialized temporary project using a controlled registry fixture and identify mocked remote I/O as such.

#### Self-heal contract: `pruneOrphanManifestKeys`

Existing users may have poisoned manifests from older Trellis versions. `pruneOrphanManifestKeys(cwd, configuredPlatforms, hashes, opts)` runs before update and ablation planning. Uninstall does not read or prune the receipt.

**Preserve set** (a key is kept iff one of):

1. Starts with `.trellis/` (walk-managed)
2. Path appears in `PLATFORM_FUNCTIONS[id].collectTemplates()` output for ANY configured platform
3. Path appears in `from` or `to` of a migration manifest entry (across all `migrations/manifests/*.json`, not just pending), subject to the retired-platform rules below
4. Path is `AGENTS.md` AND the file on disk contains `TRELLIS_BLOCK_START` + `TRELLIS_BLOCK_END` markers, OR the file is missing. Files lacking markers are treated as user-owned and pruned.

Retired-platform paths are preserved only for update via `preserveRetired`, so their records survive without authorizing destructive operations. When a retired integration is present, update also preserves shared skill records; ablation keeps a shared-skill entry only if a configured retained platform's collector owns it. Historical migration entries do not override these guards.

Use `options.persist: false` when the caller must not rewrite the receipt, including planning before confirmation.

#### Wrong vs Correct

```typescript
// Wrong — walk-based hashing pollutes manifest with user data
for (const dir of ALL_MANAGED_DIRS) {
  for (const f of collectFiles(cwd, dir)) {
    hashes[f] = sha256(read(f));   // includes .codex/sessions/foo.jsonl
  }
}

// Correct — manifest reflects exactly what trellis wrote this run
startRecordingWrites();
await runConfigurators(cwd);       // each writeFile() calls recordWrite()
const written = stopRecordingWrites();
initializeHashes(cwd, { trackedPaths: written });
```

#### Homedir guard (R2 — defense in depth)

Even with the manifest contract above, `trellis init` and `trellis uninstall` refuse to run when `process.cwd()` is exactly the user's home directory. Use `isCwdHomedir()` from `utils/cwd-guard.ts` — it compares via `fs.realpathSync.native()` on both sides, Windows-lowercases for case-insensitivity, try/catch defaults permissive on lookup failure. Override via `TRELLIS_ALLOW_HOMEDIR=1` only; `--force` does NOT bypass.

#### Tests required for any change in this area

- Integration: pre-populate user files under `.codex/`, `.claude/`, `.opencode/`, run init+uninstall, assert user data preserved.
- Integration: pre-existing `AGENTS.md` (skip-existing path), uninstall preserves it.
- Integration: poisoned manifest (manually injected key) → update prunes it and the user file survives; uninstall leaves all platform files intact without using the receipt.
- Unit: `recordWrite` instrumentation — new/overwrite recorded, identical/skip/append NOT recorded.
- Unit: `pruneOrphanManifestKeys` — preserves all four classes above; rewrites manifest only when pruned.length > 0.
- Unit: `isCwdHomedir` — symlinked home matches; subdirectory does NOT match; Windows case-insensitive.

### `workflow.md` whole-file update contract

`.trellis/workflow.md` is not only documentation. It is runtime input for
`get_context.py`, `workflow_phase.py`, SessionStart strippers, and per-turn
workflow-state hooks.

`trellis update` must therefore keep `workflow.md` on the normal whole-file
template path:

- If the installed file's current hash matches the tracked hash, update the
  entire file to the packaged template and refresh the tracked hash.
- If the installed file was edited by the user, use the standard
  modified-file decision path (`confirm`, `--force`, or `--skip`).
- Do not partially merge only `[workflow-state:*]` tag blocks.

Reason: runtime-significant routing markers and phase headings also live
outside `[workflow-state:*]` blocks. A partial tag-block merge can update hook
breadcrumbs while leaving stale platform blocks, for example `[Codex]` instead
of `[codex-inline]` / `[codex-sub-agent]`, causing `get_context.py --mode phase
--platform codex` to return empty or wrong step detail after upgrade.

Regression coverage for this belongs in versioned update integration tests,
not only fresh-init template tests: write the older `.trellis/.version`, stage
older hash-tracked template files, run `trellis update`, then assert the
installed files reach the current packaged shape and the version stamp advances.
For runtime templates such as `workflow.md`, the scenario must also assert that
runtime markers such as Codex virtual platform blocks are present after update.

## CLI 使用

```bash
trellis update              # 显示迁移提示
trellis update --migrate    # 执行迁移（修改过的文件会提示确认）
trellis update --migrate -f # 强制迁移（备份后执行）
trellis update --migrate -s # 跳过修改过的文件
```

## 相关文件

- `src/types/migration.ts` - 类型定义
- `src/migrations/index.ts` - 迁移逻辑
- `src/utils/template-hash.ts` - 哈希工具
- `src/commands/update.ts` - 更新命令集成
