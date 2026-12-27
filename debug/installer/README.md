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

Choose program and executable directories outside the extracted package.
Review the suggested list of detected hosts and enter `none` for CLI only.
Review the selected hosts and shell, then confirm the changes.
To have an agent assist, open it in this
directory and ask it to follow AGENTS.md. For example, “Install Heap in
~/apps/heap with Codex only. Keep my shell unchanged and verify the result.”

The default executable is `~/.local/bin/heap`. The program lives under
`~/.local/opt/heap`. Keep the executable directory on PATH. For the current
terminal you can run `export PATH="$HOME/.local/bin:$PATH"`.

If Heap already exists, check its location and build ID. The program
directory holds the versioned files. The command directory holds the
`heap` link, so changing only the program directory cannot resolve a link
collision. Keep a working development link or choose a different command
directory for a parallel installation. Use the new executable's absolute
path until you have checked which copy your shell selects.

When the command path is occupied, press Enter to keep the existing
entry or type `change` to choose a different command directory. Replacement
is offered only for eligible standalone links. Review the original target
and backup path before confirming. Development and managed links are
protected. Unattended installation never replaces an unrelated entry.

## Switch from a development build

Use `--takeover-dev` only for a first installation over your verified
`debug/dist/current/bin/heap` link. Review the checkout, destination, build
ID, selected bindings and link backup before confirming. For example, if
your development copy manages Codex and Bash, run

```sh
./install.sh --takeover-dev --integrations codex --shell bash
```

If both Bash and Zsh are configured, select both with `--shell bash,zsh`.
For example, run `./install.sh --takeover-dev --integrations codex --shell bash,zsh`.
Subsequent upgrades and rollbacks retain both shells automatically.

Add `--yes` for unattended confirmation. Without `--takeover-dev`, even
`--yes` keeps the development link. Select every existing development
binding. A missing selection, changed hook, foreign owner or older command
pinned to one build stops the transfer. Review older bindings with the
development CLI and explicitly update them to its stable path first.
Choose a separate command directory for a parallel CLI-only installation.

The installed CLI, hooks and shell hints follow `<prefix>/current` through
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
./install.sh --yes --prefix "$HOME/apps/heap" --bin-dir "$HOME/bin"
./install.sh --yes --integrations codex,opencode --shell zsh --json
./install.sh --yes --integrations auto
```

On a new installation, `--yes` alone installs only the CLI. Automatic selection
uses detected executables with user-level support. Configuration directories
can outlive an uninstalled host. Claude Code (`claude`), Codex (`codex`) and
OpenCode (`opencode`) support user integrations. GitHub Copilot, DeepSeek
Harness and Oh My Pi currently support project-level setup only.

If your shell startup file or Claude settings file is a symlink, Heap edits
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
heap shell doctor zsh
```

Only run the last two commands for the host and shell you selected. Use their
actual names. Review any hook permissions in the host, including `/hooks`
in Codex. Open a new terminal for shell changes. A successful configuration
check cannot tell whether the host delivered the event or the agent followed it.

Run `heap` for an overview. `heap --help --user` lists commands for the
user environment. `heap --help --project` lists project commands. The
project may show as unmanaged even when the CLI is installed correctly.
Use `heap setup` to configure integrations later without unpacking the
archive again. For automation, `heap status --json` and `heap doctor --json`
provide structured reports. Review local paths before sharing them.

## Configure an installed CLI

Start with `heap setup` to review changes interactively. Each explicit group
is a complete selection. For example, the following command keeps Codex
and OpenCode as the selected hosts, removes other integrations managed by
this installation, and leaves shell settings alone.

```sh
heap setup --integrations codex,opencode --yes --json
```

Use `--integrations none` to deselect all managed hosts or `--shell none`
to deselect the managed shell. Check `heap status` afterwards, especially
if only some changes succeeded. A configuration change applies across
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

Keep the installer for maintenance. Reuse the same `--prefix` and `--bin-dir`
if you customized them. Run `./install.sh --help` for options. For upgrades,
start from the new trusted package. Use `--upgrade` to switch builds,
`--repair` to repair an installation or `--rollback` to return to the previous
version. Recheck the executable and selected integrations after a switch.
Use `./uninstall.sh` to uninstall. Keep private project knowledge and backups.

To change selections, use `--manage`. It replaces the named group and leaves
the other group selected. For example, the first command keeps only Codex
among this installation's AI integrations. The second removes its shell hint.

```sh
./install.sh --manage --integrations codex --yes
./install.sh --manage --shell none --yes
```

If another installation owns the executable, choose a separate directory
with `--bin-dir`. If a host configuration conflicts, preserve the existing
file and review its ownership before retrying. Never run the installer with
sudo to work around a conflict.
