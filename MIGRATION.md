# Move a project from Trellis to Heap

The migration command accepts Trellis 0.6.17 and the pre-rename Heap fork with a version 2 template receipt. It runs locally and keeps your Git index intact. It does not install software or publish anything.

## Before starting

1. Use a trusted project checkout. Stop agents, watchers and other writers. Keep the original CLI available in case you need to restore an earlier ablation.
2. Back up your work independently, including ignored files. Check available space in your home directory. The migration backup includes project history and may contain private data.
3. Use Linux with Python 3.9 or newer, `/usr/bin/flock`, support for `renameat2(RENAME_NOREPLACE)` and a filesystem supported by Heap's metadata-preserving replacement helper. The verified targets are ext4 and tmpfs. Use a separate supported checkout if your platform cannot preserve access metadata.
4. Start at the project root with just `.trellis/`. If both project directories exist, compare them and preserve both until you know which one is authoritative. Never merge them by copying one over the other.

## Migrate

```sh
heap migrate
```

The command records recovery data under `~/.heap-migrations/` before changing the project. Keep that directory private. Run recovery as the same user from the same project location.

Review any reported custom files and check paths in local hooks, CI, project-specific workflows and third-party integrations. New commands use `heap` and the project root is `.heap/`. Existing environment variables and configuration keys remain valid. Global channels and ablation backups retain their original paths. Historical notes may still mention the old layout.

### Read the exit status first

| Code | Meaning and next step |
| --- | --- |
| 0 | No blocking issue detected. Read warnings. Visible untracked files can still be absent from a clone. Private projects skip distribution and legacy path diagnostics. |
| 1 | The command failed. Check the error and transaction state before retrying. See recovery below for interrupted writes. |
| 2 | Migration applied. A previously indexed file or required runtime file is missing or ignored at its destination. Repair distribution and recheck. |

An `unknown` warning alone permits 0. For unknown Git distribution, check repository access and ignore rules, then retry in a clean process without the reported Git overrides. An unknown pre-migration index baseline stays unknown on retry. Compare against an independent pre-migration index record to identify previously tracked files.

Missing optional platform files stay absent with their receipt hashes intact. For “partially missing” or “no confirmed installation”, check each reported path with `git ls-files -- <path>` and review whether the deletion was intentional. Missing managed core files can stop migration with 1.

Review reported file and line numbers for current instructions using old paths. Update live commands to use `.heap/`. Preserve historical wording. The archived context warning counts missing mapped targets in archived JSONL without rewriting history.

### Review a shared project

1. Compare `git status --short` and `git ls-files -- .trellis/` with the intended move. Reports show only sample paths. Check each ignored archive file or launcher separately with `git check-ignore -v -- <path>`, for example `.heap/tasks/archive/<month>/<task>/task.json` or `.heap/bin/heap`. Also check `.heap/bin/heap.cmd`. Restore missing files from a trusted backup and narrow ignore rules only for intended paths.
2. Review workspace counts locally. Check each previously tracked journal individually and keep personal material local unless explicitly approved. Keep identities, session pointers and local runtime state private. If preparing a change, stage only individually reviewed exact paths, including corresponding old deletions. Never force or bulk stage. Review `git diff --cached --name-status`.
3. Rerun `heap migrate` from the same checkout and account. An applied transaction rechecks current files and Git rules against its saved baseline. Without that transaction an existing `.heap/` returns immediately. Recheck visible untracked files even after 0.
4. Once a reviewed revision is available, use `git clone --no-local <local-repository> <fresh-directory>`. Copy no local state. Inspect the clone's tracked archive, launchers, specs and active task context. Review scripts before running `python3 .heap/scripts/task.py list` offline with Python 3.9+ and Git. Confirm a fresh session can follow the task references without the original checkout.

## Undo or recover

```sh
heap migrate --rollback
```

If migration stops midway, leave the backup and project directories in place. Resolve the reported error and run rollback before retrying. Rollback leaves the Git index and manual ignore-rule edits to you. Verify the original files and Git status. The recovery command removes its transaction after verification.

If a file that migration needs to restore has changed, save your newer work separately. Resolve the conflict before retrying rollback. Never delete an unresolved transaction or edit its state by hand. For a custom runtime script, save your changes separately, restore its original managed version and reapply the customization after migration.
