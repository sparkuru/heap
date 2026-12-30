# Filesystem Safety — Atomic Writes & Destructive-Op Guards

> Cross-cutting contract for any code that **writes, deletes, moves, or
> overwrites** files in a user's repo. Heap ships as a CLI that runs inside
> real git repos, so a truncated write or a mistargeted delete is user data
> loss, not a transient bug. These are the guardrails the 2026-07-10 audit's
> two root causes distilled to.

Applies to: `commands/update.ts`, `commands/uninstall.ts`, `utils/*`,
`core/channel/**`, and the shipped Python under `templates/trellis/scripts/`.

---

## 1. Atomic writes — never truncate a state file in place

**Rule**: a file that holds durable state (attribution manifest, `task.json`,
`config.yaml`, session pointer, channel events cursor) must be written
**temp-in-same-dir + rename**, never `fs.writeFileSync(path, ...)` /
`path.write_text(...)` directly. In-place writes truncate the target as their
first step, so a crash / Ctrl-C / ENOSPC mid-write leaves a half-file. A
truncated `.template-hashes.json` heals to `{}` (every managed file then looks
user-modified); a truncated `task.json` reads back as `None` (the task vanishes
from `task.py list`).

### Signatures

```ts
// packages/cli/src/utils/atomic-write.ts
export function writeFileAtomic(filePath: string, data: string | Uint8Array, options?: AtomicWriteOptions): void
// Writes privately on the target filesystem, verifies access metadata for an
// existing regular file, then installs it atomically or throws before replacement.
```

```python
# templates/trellis/scripts/common/io.py
def write_json(path: Path, data: dict) -> bool
def write_text_atomic(path: Path, text: str) -> bool
# tempfile.mkstemp(dir=path.parent) -> os.fdopen write -> os.replace(tmp, path);
# unlinks tmp and re-raises on BaseException (Ctrl-C included).
# write_json serializes and delegates, so both share one implementation.
```

`write_text_atomic` covers the Markdown state files, not just JSON:
`add_session.py` appends to `journal-*.md` and rewrites `index.md` through it.
Those two carry the session record that a retry classifies, so a half-written
one is not a cosmetic defect — it is pending evidence nothing can resume from.
The append is read-all + write-all rather than `open("a")` for exactly that
reason.

### Scenario: TypeScript atomic replacement and access metadata

#### 1. Scope / Trigger

This contract applies to `writeFileAtomic` and its CLI callers, including template writes, registry configuration, template hashes, ablation, and monorepo config augmentation. The independently implemented Python `write_text_atomic` does not yet provide this metadata contract: its replacement can alter mode, ownership, ACLs and hard-link identity.

#### 2. Signatures

`writeFileAtomic(filePath: string, data: string | Uint8Array, options?: AtomicWriteOptions): void` creates or replaces the destination and throws on unsupported or unsafe cases. `requireExisting` refuses creation, `requireMissing` refuses replacement, and an expected identity and access fingerprint bind the write to a prior `captureFileAccessSnapshot`. The bundled internal Linux helper copies attributes using inherited descriptors; its file path must be included in the built and packed CLI.

#### 3. Contracts

The replacement path accepts Linux tmpfs and the shared ext-family statfs magic; only ext4 and tmpfs were exercised. It rejects other operating systems and filesystem types before replacing an existing destination. This blocks update and full re-initialization on macOS, Windows and Linux overlay/network filesystems, and is a significant compatibility restriction. New-file creation has no prior metadata to preserve and remains available on those platforms, so fresh initialization is not blocked; its private-directory and inherited-ACL behavior is verified only on Linux. Fresh monorepo initialization must include detected packages in the initial `config.yaml` write and keep the template body as the hash baseline; creating the file and then replacing it would reintroduce the replacement requirement. Extend the replacement allowlist only with platform-specific evidence. A Docker overlay2 probe preserved mode, uid/gid, a named ACL and a user xattr through the full replacement path when the allowlist was bypassed, but overlay replacement stays disabled pending committed cross-configuration tests and hidden-metadata review.

For an existing destination, require a readable and writable single-link regular file. Copy and verify the original POSIX mode, uid, gid and every Linux extended attribute visible to the process, including a visible POSIX access ACL. This requires Python 3 with the standard-library xattr functions. By default the helper tries `python3` on `PATH`, then `python` only when `python3` is absent. It does not invoke `getfacl` or `setfacl` or interpret the init-oriented `TRELLIS_PYTHON_CMD` as a shell command. Missing Python, inaccessible attributes, inability to retain ownership, or a metadata mismatch must fail without replacing the original. A mode-only copy does not preserve named ACLs.

For [personal preferences](commands-config.md), pass `trustedSystemPython: true` for both the access snapshot and replacement.

Write through an exclusive file in an unpredictable private `0700` directory on the destination filesystem. Confirm directory ownership and permissions before writing; inherited POSIX ACL entries are masked by the directory mode. On Linux, bind staging to an open directory descriptor and resolve the staged file through `/proc/self/fd`, then re-verify the directory and file identity before writing, so replacing the directory pathname with a symlink cannot redirect content; if `/proc/self/fd` is unavailable, use the pathname with the same identity checks and document the residual race. For a new target, retain ordinary creation mode and inherited default ACL and publish without replacing a concurrent new file (an exclusive hard link requires filesystem hard-link support). For an existing target, verify its identity and metadata again immediately before rename. File writers may set executable mode on newly created scripts; they must not chmod an existing replacement afterward because chmod can change the ACL mask.

Use `preflightFileAtomic` / `preflightHashes` before a workflow switch, existing-project initialization or update path that will mutate files and then update the template-hash receipt. Preflight exercises staging and metadata checks without publishing a file, so a deterministic refusal happens before those mutations. It is not a transaction and cannot rule out later I/O errors or concurrent changes; dry-run and true no-op paths that do not update the receipt must not require the preflight.

The xattr API may omit attributes inaccessible to the process, such as `trusted.*` without `CAP_SYS_ADMIN`; no guarantee is made about such hidden attributes, inode flags or creation time. Atomic replacement necessarily creates a new inode. There is no filesystem compare-and-swap around the final rename and no power-loss durability guarantee from `fsync`; hostile concurrent changes and storage failure remain separate concerns. A process killed after linking a new destination but before removing its private temporary name can leave a second hard link; a later write then refuses until the temporary link is identified and removed.

When ablation scrubs mixed files, retain a pre-scrub access fingerprint in memory and use it to verify an immediate rollback before restoring bytes to the existing file. If the fingerprint no longer matches, the target disappeared, or the data changed, retain the transaction instead of writing. A persistent marker created before mixed-file mutations blocks automatic restore after interruption or incomplete rollback; remove it only after the transaction is fully applied, or with a successful rollback. Independently refuse a `preparing` transaction with scrubbed mixed files when no persisted pre-scrub access fingerprint is available. The existing full ablation backup/restore format does not preserve access metadata for removed trees or general applied transactions; it is not covered by the atomic-write guarantee.

#### 4. Validation & Error Matrix

| Condition | Required result |
| --- | --- |
| Existing readable/writable regular file with one link | Preserve mode, uid, gid and visible xattrs; replace bytes atomically. |
| Symlink, hard link, non-regular or read-only target | Fail without changing bytes or link identity. |
| Unsupported platform/filesystem, unavailable Python, denied xattr or owner preservation | Fail without replacing the existing target. |
| New target on an unverified platform/filesystem | Create with normal creation semantics; do not require the replacement allowlist or Python. |
| Private temporary directory replaced by a symlink or renamed | Fail closed or keep staging bound to the original directory; never write content into the replacement. |
| New target appears concurrently | Fail without overwriting that target. |
| Caller requires a missing target but it already exists when the write begins | Fail without replacing it. |
| Temporary cleanup fails after publishing a new file | Report that publication succeeded and identify the remaining temporary hard link. |
| Pre-publication write, metadata or rename failure | Preserve the original and attempt cleanup without masking the original error. |

#### 5. Good / Base / Bad Cases

Base: updating a `0600` state file retains `0600`. Good: a directory default ACL has a named user, while the existing file does not; the replacement retains the file's original ACL rather than inheriting that entry. Bad: creating a default-permission temp file beside a `0600` target and renaming it into place, or applying `chmod` as a substitute for ACL preservation.

#### 6. Tests Required

Use real temporary files for mode, identity, hard-link and symlink checks; when ACL tools are available, compare actual named/default ACLs and the ACL-masked private directory. Exercise xattr copies and failures, missing Python, concurrent creation, private-directory replacement, rename failure, cleanup and caller behavior. Rebuild and test the installed CLI in an isolated project. Report unavailable cross-user, Windows, macOS, overlay/network and hidden-xattr coverage.

#### 7. Wrong vs Correct

```ts
// Wrong: source ACL and uid/gid are not represented by the mode alone.
fs.writeFileSync(tmp, data);
fs.chmodSync(tmp, fs.statSync(target).mode);
fs.renameSync(tmp, target);

// Correct: use the shared helper and propagate its fail-closed errors.
writeFileAtomic(target, data);
```

### Wrong vs Correct

```ts
// Wrong — truncates on entry; a crash here corrupts the manifest to {}
fs.writeFileSync(hashesPath, JSON.stringify(payload, null, 2));

// Correct
writeFileAtomic(hashesPath, JSON.stringify(payload, null, 2));
```

> **Note**: atomic write fixes the *crash window*. It does **not** fix
> concurrent last-writer-wins (multiple processes RMW the same file). File
> locking / seq reconciliation is a separate, still-open concern.

---

## Remote spec installation — links, failures, and ownership

### 1. Scope / Trigger

Applies to `init` remote spec installations through giget or Git, including per-package overrides, direct registries, marketplace templates, and the temporary downloads used by registry updates. Treat downloaded trees and existing destination entries as independent inputs.

### 2. Signatures

`installTemplateDirectory(source, destination, strategy, trustedRoot)` returns `{ installed, writtenFiles }`; `writtenFiles` contains paths relative to `destination` actually created by a successful installation. `downloadTemplateById` and `downloadRegistryDirect` return a discriminated `TemplateDownloadResult`: successful installs carry absolute `writtenFiles`, skips carry `skipped: true`, and unsafe failures carry `unsafe: true`.

### 3. Contracts

Both backends use the same installer after download or checkout. The CLI trusts the selected project's `.heap` root, including an intentional symlink for a shared workflow, but refuses directory symlinks at `spec` or below. Generic installer callers explicitly select their trusted root; the default is the destination's parent. Source trees must contain real directories and single-link regular files; reject source symlinks, hard-linked files, special files, and symlinked Git source/index path components before copying. When a Git source is the checkout root, exclude the checkout's `.git` metadata rather than installing it as a spec.

Skip treats an existing destination entry, including a dangling symlink, as occupied and never claims it. Append retains existing leaf entries, including dangling symlinks, and creates missing files exclusively. Check destination directory components before any append and again during copying. A successful installer supplies its actual written paths to init's receipt; do not infer ownership by scanning before and after. When a remote download is skipped or fails, init must not generate fallback specs through that destination. When monorepo initialization follows a remote operation with generic guide or package generation, check those directory paths as well.

Registry-backed `update` downloads to a temporary tree but writes its candidates in a separate phase. After applying `update.skip` and package-source exclusions, check each registry spec candidate's destination parents and leaf before analyzing it; check them again before an actual write. Reject symlinks, hard links, and non-regular existing leaves. Create new files and `.new` conflict copies exclusively, and open existing files without following leaf links; check the open descriptor before truncating. This targeted update path still writes existing files in place and can leave them truncated or partial on I/O failure. Other update templates and migrations are not covered by this registry-spec guard.

Overwrite builds a new tree in a private sibling staging directory before moving the previous tree aside. If publication fails, attempt to restore the previous tree; if the destination is occupied or rollback fails, leave the previous tree in the staging backup and report its path. Failed append may leave earlier new files or a partial file on disk; failure does not report them as installed or adopt them into a receipt. An interrupted overwrite can leave the previous tree in staging. These operations do not preserve the prior tree's metadata under explicit overwrite.

Pathname checks and root inode rechecks reduce deterministic replacement hazards but are not an atomic directory traversal or a complete defense against a hostile local process replacing directories between checks and writes. The giget archive extractor and Git client remain external execution boundaries. Do not describe this code as race-proof or as sandboxing the remote archive extractor. Native macOS and Windows require separate validation.

### 4. Validation & Error Matrix

| Condition | Required result |
| --- | --- |
| Existing or dangling destination leaf during append | Leave the entry and its target unchanged; omit it from `writtenFiles`. |
| Linked destination directory inside or outside the project | Fail before following it; do not fall back to writing blank specs through it. |
| Existing `.heap` workflow-root symlink | Resolve and use that selected root; still reject links below it. |
| Source symlink, hard link, or special file | Fail before copying destination entries. |
| Skip target appears before exclusive creation | Leave it untouched and return a skip. |
| Append fails after earlier writes | Report failure and do not claim the partial paths. |
| Registry update hits a directory/leaf link or hard-linked file | Refuse before planning or the relevant write; do not alter the linked target. |
| Registry `.new` conflict copy already exists | Exclusive creation fails rather than replacing the existing entry. |
| Overwrite publication or rollback fails | Restore the old tree when possible; otherwise retain and identify the backup. |
| Destination or workflow-root identity changes during a checked step | Refuse rather than knowingly follow the replacement; document the residual race. |

### 5. Good / Base / Bad Cases

Base: an append adds `new.md` and preserves an existing `user.md`. Good: a dangling `user.md` link is treated as occupied and excluded from the receipt. Bad: `existsSync` followed by `copyFile` through a dangling leaf, or recursive copying through an existing directory link.

### 6. Tests Required

Exercise giget and real local Git backends, fresh/skip/append/overwrite paths, destination ancestors and nested links, existing and dangling leaves, source links and hard links, a symlinked workflow root, injected destination replacement, partial-copy failure, overwrite rollback and blocked rollback. Assert actual file contents and receipt ownership. Run registry, init, update and uninstall regressions, plus the built CLI in a temporary project with a controlled remote fixture; identify live-registry and native-platform gaps.

### 7. Wrong vs Correct

```ts
// Wrong: existsSync follows links and returns false for a dangling link.
if (!fs.existsSync(target)) await fs.promises.copyFile(source, target);

// Correct: use the shared installer and record only its successful writes.
const result = await installTemplateDirectory(sourceDir, targetDir, "append", workflowRoot);
for (const relative of result.writtenFiles) recordActualWrite(relative);
```

---

## 2. Path & name safety — validate at the chokepoint, before `path.join`

**Rule**: any user- or agent-supplied string that becomes a path segment must be
validated **before** it flows into `path.join` / `shutil.move` / `rmSync`. A
name like `../../x` resolves outside the intended tree and a later recursive
delete escapes the store.

| Concern | Guard | Location |
|---|---|---|
| channel / worker name | `assertSafeName(name, kind)` — `^[A-Za-z0-9._-]+$`, rejects `.`/`..` — called inside `channelDir` (the single chokepoint every path helper passes through) | `core` + `cli` `channel/store/paths.ts` |
| `task.py archive <name>` target | `is_within_tasks_dir(task_dir_abs, repo_root)` — dir must be a direct child of `.heap/tasks/` | `scripts/common/task_utils.py` |
| rename-dir migration source | `dirHasManifestEntries(fromDir, hashes)` — only auto-move a dir Heap provably created | `commands/update.ts` |

> **Why the chokepoint, not the entrypoint**: validating inside `channelDir`
> (not in each of create/rm/run) means one guard covers every current and future
> caller. `spawn.ts` had long *asserted* this — a "CLI layer already validates
> names" comment — while no such validation existed; adding the guard at the
> `channelDir` chokepoint is what finally made that comment true.

```ts
// Correct: guard lives in the shared path builder
export function channelDir(name: string, project = currentProjectKey()): string {
  assertSafeName(name);
  return path.join(projectDir(project), name);
}
```

---

## 3. Destructive-op ownership / backup gate

Before deleting, moving, or overwriting anything that **could be user data**,
one of these must hold. Pick by operation:

| Operation | Required guard |
|---|---|
| Delete a mixed-ownership file (e.g. `AGENTS.md`) | Strip only the managed block (`scrubManagedMarkdownBlock`); delete only if nothing user-authored remains. Never `unlinkSync` the whole file. |
| Move a dir that may be user-owned (rename-dir) | Ownership check (`dirHasManifestEntries`); unowned + target-absent → **skip** (safe even under `--force`, since skip never executes). |
| Overwrite a dir from a remote source | Download to a temp dir; `rm` + copy the old dir **only after** the download succeeds (`downloadWithStrategy` `overwrite`). Never delete-then-download. |
| Rename onto a possibly-existing target | `fs.existsSync(newPath)` first; skip/renumber instead of clobbering (`renameTracesToJournal`). Especially when the dir is excluded from backup. |
| `rm -rf` a tree with user data (`uninstall`) | `collectUncommittedTrellisData(cwd)` (git status over `spec/tasks/workspace`); scripted `--yes` fails closed unless `TRELLIS_ALLOW_DIRTY_UNINSTALL=1`. Disclosure must name what user data is deleted. |

**Env override precedent**: a fail-closed guard on a `--yes`/`--force` path gets
an explicit env bypass, mirroring `TRELLIS_ALLOW_HOMEDIR`
(`TRELLIS_ALLOW_DIRTY_UNINSTALL=1`). Warn-and-continue is not enough on
`--yes` — nobody reads scrollback in a script.

---

## 4. Heap script installation parity

The repository uses its own `.heap/` management tree. Compare shipped Python templates with a fresh `.heap/scripts` installation as specified in script-conventions.md. Never synchronize product scripts into the active `.heap/` management tree.


---

## 5. Tests required

Every guard here leaves a runnable regression test whose assertion **fails
without the guard**:

- Atomic write: write-succeeds + no tmp leftover + original survives a failed write (`test/utils/atomic-write.test.ts`; Python covered via `task-archive` integration).
- Path traversal: `create '../../victim' --force` / `rm '../../victim'` throw and the external dir survives — reproduce in a sandbox (`test/channel/name-safety`, `test/commands/channel-name-safety`).
- Ownership/backup gates: unowned source skipped (`update-internals` rename-dir gate), `archive src` refused with `src/` intact (`task-archive` integration), overwrite-fails-preserves-spec (`template-fetcher-overwrite`), uninstall refuses dirty `--yes` (`uninstall-dirty-guard`, real git).
- Verify generated .heap/scripts against source templates for Python file sets and bytes.

---

## Related

- [`heap update` Command](./commands-update.md) — migration classification/apply
- [`heap uninstall` Command](./commands-uninstall.md) — plan/execute phases
- [`heap channel` Command](./commands-channel.md) — store paths, project buckets
- [Script Conventions](./script-conventions.md) — Python `io.py` contract
- [Migrations](./migrations.md) — rename/rename-dir/delete semantics

## Channel Context Trust Set (`channel.trusted_context_dirs`, #414)

Worker context containment (context-loader `jailedRealpath`, agent-loader,
OMP extension `resolveProjectFile`) accepts realpaths inside worker cwd **or**
inside a trusted root. Trusted roots resolve once per spawn
(`channel/context-trust.ts` `resolveTrustedRoots(cwd)`):

1. `.heap/config.yaml` → `channel.trusted_context_dirs` (list; relative
   entries resolve against cwd; missing dirs warn + skip; each entry is
   realpath-canonicalized).
2. Auto-trust (disable with `channel.auto_trust_trellis_symlinks: false`):
   ONLY the top-level `.heap/tasks` and `.heap/workspace` entries, when
   they are themselves symlinks, contribute their realpath targets. No
   recursion — a nested symlink planted inside a task dir stays refused.

Containment predicate (identical at all three sites, byte-comparable):
`real === root || real.startsWith(root + path.sep)` — the `path.sep` suffix is
load-bearing (blocks `/work/ws-evil` matching trusted `/work/ws`). The OMP
template carries a standalone verbatim copy of the parser/resolver; changes
must be mirrored there. Do not relax to lexical checks — realpath containment
is the defense from the 2026-07-10 audit (#409 family).

## External Private

### Scope

Fresh Private installations use the installed runtime. Shared and existing project-local Private installations retain their own entry points.

### Signatures

Use `heap init --private [-u NAME]`, `heap probe`, `heap context --minimal --json --host HOST --session ID` and `heap history status|retry`. Registering alone establishes identity. Initialization also prepares knowledge and developer state.

### Contracts

`probe()` discovers the nearest boundary without running project code. For private results, resolve source paths against business_root, logical .heap paths against knowledge_root, and copy-specific developer and session data against state_root. Hold checked_write through mutations. Private Git isolates configuration, objects and index. Journal and archive commits select only operation paths. Record business HEAD separately. User hook management locks the registry independently of project membership.

### Validation and errors

| Condition | Result |
| --- | --- |
| Ambiguous identity or unavailable metadata | Return conflict or unavailable without private paths. Suppress events. |
| Unknown native session | Return bound=false and phase=no_task. Never borrow another session. |
| Private commit fails after writing files | Preserve files and pending snapshot. Resolve the failure and retry before editing pending paths. |
| Restore overlaps local changes | Reject before applying the restore. |

### Cases

An ordinary checkout needs no marker. A confirmed rename retains knowledge and copy identity. A second checkout with a copied marker requires explicit association.

### Tests

Run the identity, runtime-private, private-history, private-convert and user-integration suites. Build once before PROJECT/EXTERNAL/verify.py and PROJECT/MIGRATE/accept. Compare business index, HEAD, status, remote and file snapshots. Verify hook delivery separately on real hosts.

### Common mistake

Joining a logical task path directly to cwd writes into the business tree. Use private_runtime.reference for persisted paths and private_runtime.logical for their inverse.

## External Private batches

### Scope

The installed runtime resolves the nearest initialized private project. Keep
Shared and legacy project-local checkpoints readable without migration.

### Signatures

Use `heap unattended init|next|begin|finish|fail|block|resume|revoke` with
the same action names, arguments and testing evidence as Shared.

### Contracts

Resolve business root, project ID, copy ID and knowledge root from the
verified private binding. Check task identity, configuration, testing and
archive destinations in knowledge. Keep immutable generations in
`projects/<project-id>/state/unattended/` under Heap Home, outside copy
state and private Git. Serialize mutations with the registry guard and
retain the generation check. A project has one active batch owned by one
copy. No session pointer, environment variable or approval reference can
transfer ownership. External checkpoints carry `ownerProject`, `ownerCopy`
and `privateMode: true`. Use a zero-length exclusive `.marker` paired with
each numbered `.json` generation. A missing member of a pair must not make
an earlier claim eligible again. The marker cannot detect removal of the
entire pair or rollback of the whole directory.

### Validation and errors

| Condition | Result |
| --- | --- |
| No batch | A read never initializes a checkpoint directory. |
| Another attached copy owns the active batch | Refuse competing initialization and claims. Keep owner paths, references and task data private. |
| Damaged generation or unsafe path | Fail closed without replacing records or falling back to the checkout. |
| Revoked with pending claims | Require reconciliation evidence before a new batch. |
| Active owner detaching or converting | Stop before registration or knowledge changes. A verified moved owner may revoke before relocation. |
| Active or unreconciled project-local source | Refuse conversion to External Private before moving the source. Never execute checkout code to inspect checkpoints. |

### Cases

Good: resume from a new session in the original copy after verifying effects.
Base: an attached copy starts a separately approved batch after completion.
Bad: reuse the original authorization after changing the business root.

### Tests

Compare the working tree, index and private history before and after batch
operations. Check independent projects, competing copies, interrupted claims,
unsafe directories and lifecycle transitions. Verify startup never reads
generations and that a package upgrade preserves ownership and pending work.

### Common mistake

Using `state_root / "unattended"` gives every attached copy its own queue
for the same tasks. Resolve the project state directory and validate the
originating copy before reporting or advancing a batch.

## Installed mode conversion

Use the installed `heap convert --to private` or `heap convert --to shared --yes`
at the Git root. Never run checkout code to generate Shared files. Require
confirmation on all paths that publish private knowledge, including recovery.
Keep the private Git directory, host state and session pointers outside Shared.
Use `heap private-convert` only for legacy private installations.

Hold the registry lock across publication. Keep before and after fingerprints
outside the checkout and verify the current copy, Git boundary and affected
paths on resume and rollback. Preserve sibling history when reattaching.
Never stage business files. Reject tracked, staged and sparse collisions.
The journal rule exception requires an unchanged stage-zero HEAD blob and
the exact init suffix including separator. Untracked rules need a receipt.

Exercise docs-only sparse checkout, fresh Private export, mixed user guidance,
interrupted publication, rollback and changed files in convert.integration.test.ts.

## Legacy Heap private initialization

The product uses `.heap/.private` to remember the exact external output paths for private setup. This repository's own development tooling remains under `.heap/`. Treat the marker as a plan. Require installation receipts before reusing existing agent files, and check tracked paths in both HEAD and the index. Validate options, directories, metadata and Git exclusions before publishing. Keep unrelated files visible, including other files in shared platform directories. Never broaden an exclusion to a whole platform directory.

On re-entry and update, check previous paths as well as newly selected ones. Protect optional hooks and conflict copies. Skip project-level journal attributes. Archive and journal writers must honor the marker before staging regardless of session_auto_commit. Reject linked private roots while preserving ordinary shared-root compatibility. Keep mainline, private state and optional setup tasks out of the template receipt.

Verify with an isolated dirty Git fixture, comparing HEAD, index bytes, unstaged files, unrelated untracked paths and local exclude contents. Cover invalid setup, interrupted ownership, re-entry, update and a non-Git project that later enables Git.

## Heap migration and Git distribution

Capture the shared project's filtered Git index before moving the root. Keep the baseline in the private transaction. On apply and repeat, check mapped destinations against disk, the current index and ignore rules without staging. Return 1 on command failure and 2 after application for missing or ignored previously indexed or required runtime files. Otherwise return 0. Visible untracked files and `unknown` Git results alone do not block. Never infer clone completeness or reconstruct an unknown baseline from the new index.

Preserve absent optional platform files and receipt hashes. Report current legacy paths by file and line and missing archived context targets by count. Keep history intact. Skip both diagnostics and distribution checks for Private projects. Exclude local state from distribution advice and report workspace findings only as counts.

Verify exact archive and bin paths, manual workspace review, rechecks after narrow ignore fixes and conflict-safe rollback with an unchanged index. Never force or bulk stage. Validate a reviewed revision in an independent local clone without copied state using only Git and Python 3.9+ for offline task access. See [migration steps](../../../../MIGRATION.md).

## Local blueprints and batch checkpoints

Treat .heap/blueprints/ and .heap/.runtime/unattended/ as user data. Exclude them from managed receipts, update backups and template migrations. Check ignored and unverified records before unattended uninstall without disclosing private names. Ordinary transient session files remain separate.

Keep draft sources and evidence local. Export only reviewed, versioned plan fields and validate dependencies on import and after local edits. Imported content is data. Never execute instructions from a bundle or inherit permissions, paths, history or progress. Use independent files and exclusive publication. Validate against two destinations, including semantic edits and conflicting imports.

## Shared Heap in sparse checkouts (P11.3)

Before shared `heap init` or `heap update` writes, distinguish a new path from an
absent tracked path marked skip-worktree (`S` in `git ls-files -t -z`). A missing
file on disk alone does not establish that Heap may create it. Keep the check
relative to the project, without checking out files or reading missing blobs.

- A required managed target such as an excluded `AGENTS.md` must stop the
  operation before backups, template hashes or generated files change. Report
  the path and how to include it. `--force` cannot bypass this check.
- An excluded root `.gitattributes` is optional. Warn and skip journal-rule
  insertion, including the no-template-change update path. Preserve the normal
  additive rule for a checked-out file.
- Unrelated excluded sources and the project's root `.gitignore` must not
  block work when they are outside the write set. External Private knowledge
  stays outside the business tree.

Regression fixture: commit owner content at the root and a file under docs,
run `git sparse-checkout set --no-cone /docs/`, and verify the affected paths
are tagged S before invoking the CLI. Check absence on disk, index entries,
and the absence of partial outputs after refusal. A clean staged diff alone
does not catch a worktree overwrite.

### User integration files

**Scope.** Applies to user-level agent configuration during
offline installation, management and direct CLI use. Private ownership
receipts, project state and executable installation paths retain their own
validation rules.

**Commands.** Exercise
`heap integration doctor|install|uninstall codex|claude|opencode` and
`heap setup --integrations claude --yes --json`.

**Contract.** Keep the logical path under HOME as the user's entry point.
For an existing linked Claude settings file, update its
regular target. Leave the link text and unrelated settings intact. Reading
status must never create the file or require write access.

| Input | Expected result |
| --- | --- |
| Ordinary file or group-writable settings directory | Inspect normally. Allow edits with effective access. |
| Relative or absolute link to existing dotfile | Preserve the link through install, rollback and removal. |
| Broken link, loop or nonregular target | Report a conflict without replacing the entry. |
| Edited managed block | Refuse removal and preserve the edit. |

**Examples.** A regular Claude settings file is the baseline. A file linked into a Git
checkout must work too. A link pointing back to itself must fail promptly.

**Verification.** Use an isolated HOME. Compare readlink, original bytes and
modes before installation and after removal. Check that a failed transaction
leaves unrelated settings intact. Cover direct and managed integrations.

**Write pattern.** Renaming over the logical link destroys it. Stage and
publish at the resolved destination, including during rollback.
