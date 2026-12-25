# P10-F synthetic migration acceptance

**PASS** on 2026-12-25. `PROJECT/MIGRATE/accept` exited 0.
Evidence in `/tmp/heap-p10-f-2wmw9a0e/commands.jsonl` and adjacent snapshots.
Full and tracked-only inputs returned 2 on apply and repeat. The tracked
copy returned 0 after narrow rule edits. Independent offline task start,
current, continuation write and context read passed. Script modes were
compared against each checkout's own baseline because Git tracks the
executable bit. The fixture supplies a description and both context files.

The successful run used an isolated temporary workspace outside the command
sandbox. Inside it Node reported EPERM for Git, producing an unknown
distribution baseline in `/tmp/heap-p10-f-oh3fmd1i/commands.jsonl`.

Run `PROJECT/MIGRATE/accept --prepare` for local executable and artifact
presence only. After building CLI and core, MA runs `PROJECT/MIGRATE/accept`
from the checkout. Use Linux with a supported /tmp filesystem (ext4 or tmpfs),
flock, Git, Python 3.9+, Node and a local `trellis` 0.6.17 on PATH. The run
checks the version and generated marker. It never installs a substitute.
Use an offline host. The Node connection guard and file-only Git protocol
are additional precautions, not a network sandbox.

Every run retains a new private `/tmp/heap-p10-f-*` directory printed at
startup. Only these synthetic repositories receive commits. The harness uses
a separate HOME for the reader, disables system and global Git config, and
calls the checkout's Node entry for migration. The reader uses the cloned
launcher with only python3 and git on PATH.

| Scenario | Required evidence |
| --- | --- |
| Real init | Codex receipt, old task creation, custom spec, developer note, local pointers and session. Commit history before introducing generic archive/ and bin/ rules. |
| Full checkout | Dual roots refuse with 1. A Node preload kills only the migrating child immediately after root rename. Retry refuses with 1, rollback restores the manifest. |
| Both inputs | Full and independent tracked-only clone apply with **2**. Both launchers and previously indexed history exist on disk but Git ignores them. Repeat returns 2 with identical tree. Compare HEAD and index bytes around every migration. |
| Preservation | Compare historical JSONL, workspace note, spec, task PRD and script mode. Active JSONL changes only the file reference. Full pointers move and identity stays local. Missing Codex files in the tracked clone produce a diagnostic without recreation. |
| Recovery and Private | Full rollback twice returns 0 and restores the original tree. A separate synthetic marker checks distribution suppression and rollback only. |
| Manual policy simulation | In tracked-only, reopen exact parents and ignore their children again. Allow only the three paths below. Verify unrelated siblings remain ignored. Repeat migration before staging must return 0. |
| Indexed launcher | Stage the reviewed paths with core.filemode=false. Require 100644 despite a locally executable launcher, migration exit 2 and an unchanged index. Commit and clone with --no-local. Direct execution must exit 126. Change only the indexed mode to 100755, verify the same blob, recheck for 0 and commit. |
| Independent reader | Clone the repaired commit with --no-local, check history, spec and absence of local state. Run the launcher directly for --version and task list. Initialize a fresh identity, start the existing task, read current, write continuation.md and read JSON context offline. |

The only new exceptions for files are
`.heap/tasks/archive/2025-01/01-01-demo/check.jsonl`,
`.heap/bin/heap` and `.heap/bin/heap.cmd`. The harness implements the
reviewed intervention in `share()` and never executes CLI suggestions.
The generic rules stay in place. Inspect `tracked/.gitignore` and the
recorded check-ignore results on both sides of the change.

`commands.jsonl` records working directory, argv, actual return code and
combined output. Named JSON snapshots hold relative paths, modes and SHA-256
digests outside .git. A final PASS requires all assertions. A failed assertion
stops the run and leaves evidence. Remaining cases are NOT TESTED.
No real private installation, host trust, agent session, remote service,
Windows launcher execution, ACL/xattr comparison or power-loss recovery is covered.
