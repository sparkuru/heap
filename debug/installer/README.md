# Install Heap offline

Heap manages project workflows, tasks and handoffs for coding agents.
You can install the CLI and user integrations before choosing any project.

Use a trusted Linux archive for your architecture. Verify its checksum against
a digest from the distributor before extracting it. The installer checks the
extracted files for damage. Keep the package intact. You need Node.js 18.17+,
Python 3.9+, Git and a filesystem with symbolic links. No npm download is needed.

## First installation

Open a terminal in the extracted `heap/` directory and run the installer.

```sh
./install.sh
```

Choose a directory for the `heap` executable outside the extracted package.
Select any agent integrations you want and review the changes before confirming.
You can also ask an agent to follow AGENTS.md in this directory.

The default installs an executable at `~/.local/bin/heap`. To put it in
`~/cargo/bin` instead, run this command from the extracted directory.

```sh
./install.sh --dir "$HOME/cargo/bin" --yes
```

This creates `~/cargo/bin/heap` and links `~/.local/bin/heap` directly to it.

`--dir` always names a directory. If you enter `~/cargo/bin/heap`, the
interactive installer asks whether to use `~/cargo/bin` instead. Keep the
original directory only if you want `~/cargo/bin/heap/heap`. With `--yes`,
Heap uses the directory exactly as supplied.

Keep `~/.local/bin` on PATH. For the current terminal you can run
`export PATH="$HOME/.local/bin:$PATH"`. Both entry points use the versioned
runtime and installation record in `~/.heap/runtime/`. Keep that directory
in place. After verification you can delete the downloaded archive and the
extracted package.

If an entry already exists, check its location and build ID before proceeding.
Heap protects unrelated files and changed links. For a parallel installation
use separate `--prefix` and `--bin-dir` paths as described below.

## Switch from a development build

Use `--takeover-dev` only for a first installation over your verified
`debug/dist/current/bin/heap` link. Review the checkout, destination, build
ID, selected bindings and link backup before confirming. For example, if
your development copy manages Codex, run

```sh
./install.sh --takeover-dev --integrations codex
```

Add `--yes` for unattended confirmation. Without `--takeover-dev`, even
`--yes` keeps the development link. Select every existing development
binding. A missing selection, changed hook, foreign owner or older command
pinned to one build stops the transfer. Review older bindings with the
development CLI and explicitly update them to its stable path first.
Choose a separate command directory for a parallel CLI-only installation.

The installed CLI and hooks follow the active runtime through
upgrades and rollbacks. The installer leaves the checkout's `current` alone.
Check host approvals again after switching. If installation fails, check
any recovery warnings before retrying. To return to development after a
successful switch, uninstall the managed copy, verify the original checkout,
rename the reported link backup back to `heap` and configure the desired
integrations again. The backup restores only the command link.

## Unattended examples

Pick one installation command. The inspection command makes no changes.

```sh
./install.sh --inspect --json
./install.sh --yes
./install.sh --dir "$HOME/cargo/bin" --integrations codex --yes
./install.sh --yes --integrations codex,opencode --json
./install.sh --yes --integrations auto
```

On a new installation, `--yes` alone installs only the CLI. Automatic selection
uses detected executables with user-level support. Configuration directories
can outlive an uninstalled host. Claude Code (`claude`), Codex (`codex`) and
OpenCode (`opencode`) support user integrations. GitHub Copilot, DeepSeek
Harness and Oh My Pi currently support project-level setup only.

If your Claude settings file is a symlink, Heap edits
the existing target and keeps the link. If you track that target in Git,
the managed configuration will appear in your working tree. Group write
permission on a host configuration directory is supported.

## Verify

```sh
command -v heap
heap --version
heap status
heap doctor
heap integration doctor codex
```

Replace `codex` in the last command with the host you configured.
Skip that command for a CLI-only installation. Review hook permissions in
the host, including `/hooks` in Codex. A successful configuration check
cannot tell whether the host delivered the event or the agent followed it.

Run `heap` for an overview. `heap --help --user` lists commands for the
user environment. `heap --help --project` lists project commands. The
project may show as unmanaged even when the CLI is installed correctly.
Use `heap setup` to configure integrations later without unpacking the
archive again. For automation, `heap status --json` and `heap doctor --json`
provide structured reports. Review local paths before sharing them.

## Configure an installed CLI

Start with `heap setup` to review changes interactively. The following
command keeps Codex and OpenCode and removes other integrations managed by
this installation.

```sh
heap setup --integrations codex,opencode --yes --json
```

Use `--integrations none` to deselect all managed hosts.
Check `heap status` afterwards, especially if only some changes succeeded.
A configuration change applies across
projects. It does not register the current directory.

When ready, open your own project's root. Check `heap probe`. For a new
unmanaged project, run `heap init --private` and choose your workflow.
In a fresh agent session ask “Which Heap workflow and tasks are available?
Do not edit files.” Check that the agent reads Heap context. Back up private
knowledge in `~/.heap` separately.

Run `heap uninstall` at a project root to stop using Heap there. For External
Private it detaches that copy and keeps the external data. For Shared it
removes local Heap data and managed guidance blocks. Review the plan before
confirming. The CLI and user integrations remain installed.

## Maintain an installation

For upgrades, extract the new trusted package and run `./install.sh --upgrade`.
The installer reuses your recorded executable directory. Run
`./install.sh --help` for options. Use `--repair` to restore a missing
launcher or `--rollback` to return to the previous version. Recheck the
executable and selected integrations after a switch. To change the executable
directory, uninstall Heap and install it again with the new `--dir`.

To remove the installed CLI from any directory, run `heap uninstall --global`.
Review the paths and integrations before confirming. For unattended removal,
use `heap uninstall --global --yes`. This removes the managed launcher,
command link if present, owned runtime versions and managed integrations.
It preserves your projects, registry, private history and backups. You can
also run `./uninstall.sh` from a trusted package.

Use `--manage` to replace the list of managed hosts. This example keeps
only Codex.

```sh
./install.sh --manage --integrations codex --yes
```

## Separate and legacy installations

For a second installation, choose an independent runtime prefix and a free
command directory. This uses the original layout. Reuse both options for
maintenance. Do not combine them with `--dir`.

```sh
./install.sh --prefix "$HOME/apps/heap" --bin-dir "$HOME/bin" --yes
```

If a host configuration conflicts, preserve the existing
file and review its ownership before retrying. Never run the installer with
sudo to work around a conflict.
