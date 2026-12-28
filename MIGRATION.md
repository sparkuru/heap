# Move a project from Trellis to Heap

The migration command accepts Trellis 0.6.17 and the pre-rename Heap fork with a version 2 template receipt. It runs locally and keeps your Git index intact. It does not install software or publish anything.

## Which project do you have?

- **Existing Heap with a .heap directory**. Use `heap update` to upgrade
  recognized old markers and platform files, even if the CLI still prints
  0.6.17. Review any files reported as modified, missing or unverified.
- **Original Trellis with a .trellis directory**. Use the explicit migration
  below to convert a shared project. It includes recognized agent skills, profiles and hooks
  and project references. Check the result before running any later
  `heap update`. Updates can change files covered by the migration backup
  and block automatic rollback.
- **External Private alongside Trellis**. Keep the team's markers and platform
  files unchanged. Use the installed CLI. If a user integration points to a
  previous build, check `heap integration doctor <host>` and use
  `heap integration update <host>` for that installation.

## Before starting

For a personal workspace alongside a team's existing Trellis checkout, see [External Private](readme.md#keep-a-private-workspace). Run `heap init --private -y -u alice` at the root to start with separate knowledge and history. No migration is needed. If you later decide to migrate the shared checkout, preserve your private history and detach the checkout with `heap project detach` first to avoid conflicting identities.

1. Use a trusted project checkout. Stop agents, watchers and other writers. Keep the original CLI available in case you need to restore an earlier ablation.
2. Back up your work independently, including ignored files. Check available space in your home directory. The migration backup includes project history and may contain private data.
3. Use Linux with Python 3.9 or newer, `/usr/bin/flock`, support for `renameat2(RENAME_NOREPLACE)` and a filesystem supported by Heap's metadata-preserving replacement helper. The verified targets are ext4 and tmpfs. Use a separate supported checkout if your platform cannot preserve access metadata.
4. Start at the project root with just `.trellis/`. If both project directories exist, compare them and preserve both until you know which one is authoritative. Never merge them by copying one over the other.

## Migrate

```sh
heap migrate
```

The command records recovery data under `~/.heap/migrations/` before changing the project. Keep that directory private. Run recovery as the same user from the same project location.

For Shared projects the same transaction covers recognized host files, current local links and project Git rules. Heap uses the installation receipt to identify managed files. Check any reported customizations and conflicting destinations before relying on a host. Check local hooks, CI and third-party integrations separately. Historical notes may still mention the old layout.

Verify the project from its root with `./.heap/bin/heap context --mode startup` and `./.heap/bin/heap task list`. Open a fresh agent session and check that its skills and hooks agree on the Heap paths. Existing environment variables and configuration keys remain valid. Global channels and ablation backups retain their original paths.

### Read the exit status first

| Code | Meaning and next step |
| --- | --- |
| 0 | No blocking issue detected. Read warnings. Visible untracked files can still be absent from a clone. Private projects skip distribution and legacy path diagnostics. |
| 1 | The command failed. Check the error and transaction state before retrying. See recovery below for interrupted writes. |
| 2 | Migration applied. A previously indexed file or required runtime file is missing or ignored at its destination. An invalid runtime index entry also blocks distribution. Repair and recheck. |

An `unknown` warning alone permits 0. For unknown Git distribution, check repository access and ignore rules, then retry in a clean process without the reported Git overrides. An unknown pre-migration index baseline stays unknown on retry. Compare against an independent pre-migration index record to identify previously tracked files.

Missing optional platform files stay absent with their receipt hashes intact. For “partially missing” or “no confirmed installation”, check each reported path with `git ls-files -- <path>` and review whether the deletion was intentional. Missing managed core files can stop migration with 1.

Review reported file and line numbers for current instructions using old paths. Update live commands to use `.heap/`. Preserve historical wording. The archived context warning counts missing mapped targets in archived JSONL without rewriting history.

### Review a shared project

1. Compare `git status --short` and `git ls-files -- .trellis/` with the intended move. Reports show only sample paths. Check each ignored archive file or launcher separately with `git check-ignore -v -- <path>`, for example `.heap/tasks/archive/<month>/<task>/task.json` or `.heap/bin/heap`. Also check `.heap/bin/heap.cmd`. Restore missing files from a trusted backup and narrow ignore rules only for intended paths.
2. Review workspace counts locally. Check each previously tracked journal individually and keep personal material local unless explicitly approved. Keep identities, session pointers and local runtime state private. If preparing a change, stage only individually reviewed exact paths, including corresponding old deletions. Never force or bulk stage. Review `git diff --cached --name-status`.
3. Inspect `git ls-files --stage -- .heap`. Every required script, runtime manifest, launcher and `.heap/.gitattributes` needs a regular stage-0 entry for delivery. Resolve conflicts and replace links, gitlinks or obstructing ancestors with reviewed files and directories. Both 100644 and 100755 work for regular files including `heap.cmd`, but `.heap/bin/heap` requires **100755**. A visible file without an index entry is pending and alone permits 0. An absent entry gives no assurance about the next clone.
4. With `core.filemode=false`, a locally executable launcher may be indexed as 100644. Review both `git diff -- .heap/bin/heap` and `git diff --cached -- .heap/bin/heap`. Only for a trusted, conflict-free 100644 entry with identical working content, run `git update-index --chmod=+x -- .heap/bin/heap`. Confirm the same blob ID and mode 100755. If only the working copy lacks execute permission, check local permissions separately. Migration never changes the index.
5. Rerun `heap migrate` from the same checkout and account. An applied transaction rechecks current files and Git rules against its saved baseline. Without that transaction an existing `.heap/` returns immediately. Recheck visible untracked files even after 0.
6. Once a reviewed revision is available, use `git clone --no-local <local-repository> <fresh-directory>`. Copy no local state. Inspect the clone's tracked archive, launchers, specs and active task context. Review scripts before running `./.heap/bin/heap --version` and `./.heap/bin/heap task list` offline with Python 3.9+ and Git. Confirm a fresh session can follow the task references without the original checkout.

## Undo or recover

```sh
heap migrate --rollback
```

If migration stops midway, leave the backup and project directories in place. Resolve the reported error and run rollback before retrying. Rollback leaves the Git index and manual ignore-rule edits to you. Verify the original files and Git status. The recovery command removes its transaction after verification.

If a file that migration needs to restore has changed, save your newer work separately. Resolve the conflict before retrying rollback. Never delete an unresolved transaction or edit its state by hand. For a custom runtime script, save your changes separately, restore its original managed version and reapply the customization after migration.

## Legacy Private

Existing `.heap/.private` projects retain local exclusions and disabled journal
and archive commits. Reinitialization does not convert them. Back up ignored
files and review local agent configuration before any conversion.

From the project root, `heap private-convert` imports legacy knowledge into
a separate local Git repository. This preview requires POSIX, a regular
`.git` directory and HOME on the same filesystem. Keep other sessions closed
during conversion. Preserve the transaction under `.git/heap-convert` and
the external `legacy-backup`. Check `heap probe` and `heap history log`.
After interruption use `heap private-convert resume` or
`heap private-convert rollback`. Review any conflicts before retrying.
Keep existing project instructions and exclusions under separate review.
