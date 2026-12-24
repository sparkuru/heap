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
heap platforms
python3 .heap/scripts/task.py list
git status --short
```

The command records recovery data under `~/.heap-migrations/` before changing the project. Keep that directory private. Run recovery as the same user from the same project location.

Review any reported custom files and check paths in local hooks, CI, project-specific workflows and third-party integrations. New commands use `heap` and the project root is `.heap/`. Existing environment variables and configuration keys remain valid. Global channels and ablation backups retain their original paths. Historical notes may still mention the old layout.

Review the result before starting a new task or refreshing project files. Repeating `heap migrate` after success is safe. Use `heap update` for subsequent template updates.

## Undo or recover

```sh
heap migrate --rollback
```

If migration stops midway, leave the backup and project directories in place. Resolve the reported error and run rollback before retrying. After successful restoration, verify the original files and Git status. The recovery command removes its transaction after verification.

If a file that migration needs to restore has changed, save your newer work separately. Resolve the conflict before retrying rollback. Never delete an unresolved transaction or edit its state by hand. For a custom runtime script, save your changes separately, restore its original managed version and reapply the customization after migration.
