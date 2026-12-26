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
Review the selected hosts and
shell, then confirm the changes. To have an agent assist, open it in this
directory and ask it to follow AGENTS.md. For example, “Install Heap in
~/apps/heap with Codex only. Keep my shell unchanged and verify the result.”

The default executable is `~/.local/bin/heap`. The program lives under
`~/.local/opt/heap`. Keep the executable directory on PATH. For the current
terminal you can run `export PATH="$HOME/.local/bin:$PATH"`.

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

## Verify

```sh
command -v heap
heap --version
heap integration doctor codex
heap shell doctor zsh
```

Only run the last two commands for the host and shell you selected. Use their
actual names. Review any hook permissions in the host, including `/hooks`
in Codex. Open a new terminal for shell changes. A successful configuration
check cannot tell whether the host delivered the event or the agent followed it.

When ready, open your own project's root. Check `heap probe`. For a new
unmanaged project, run `heap init --private` and choose your workflow.
In a fresh agent session ask “Which Heap workflow and tasks are available?
Do not edit files.” Check that the agent reads Heap context. Back up private
knowledge in `~/.heap` separately.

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
