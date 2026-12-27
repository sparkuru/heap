# Helping a user install Heap

This directory is an offline Linux distribution. Treat it as installation media.
Do not run project initialization, create tasks, edit the package or install
dependencies from the network. The same installer serves people and agents.

## Inspect first

1. Use the extracted directory containing this file. Confirm the package came
   from a source the user trusts before executing anything. Check the archive
   against an independently supplied digest when available. Internal checksums
   detect damage but cannot authenticate the publisher.
2. Run `./install.sh --inspect --json`. Pass the requested `--prefix` and
   `--bin-dir` here and on every later invocation. Read the exit status and
   JSON. Report missing prerequisites, existing installations, collisions and
   configuration-only detections. Never run detected host binaries to test them.
3. Summarize the destination, executable, selected integrations and shell
   changes. Honor choices already given. Ask once for any missing choice that
   would change existing settings. A request for the CLI alone needs no hooks.
   Keep unmanaged files, existing installs and private data intact. Do not use
   sudo or change permissions to bypass a failed check.

If the agent sandbox reports an unsafe system directory, check whether the
sandbox maps its owner to an unknown UID. Ask for the host's normal permission
to run the same inspection in the user's environment, or have the user run
it in a regular terminal. Never assume a path is safe because it is common.
Stop if the ownership conflict persists. Keep both installation paths outside
the extracted package so future integrity checks still pass.

In the JSON report, check `success`, `prerequisites.ready`, `incoming`,
`previous`, `warnings` and `platforms`. A platform's `configured` flag only
indicates that its configuration path exists. Check `integration` on inspection
and the installed CLI's doctor result after changes. Compare build IDs even
when the version numbers match.

If an executable already exists, distinguish the command on PATH from the
requested destination. A developer's `debug/dist/current/bin/heap` link may
already provide a working CLI. Keep it when the user only needs integrations.
For a parallel installation, use a separate program directory and a free
command directory. Never unlink an executable to get past a collision.

If the user wants this release to take over the development command, use
`--takeover-dev` with all existing development integrations and shell hints
selected. Review the verified source, destination and backup with the user.
Follow the switch instructions in README.md. Leave host approval to the user.
Do not run a discovered executable until its provenance has been verified.

## Apply the user's choices

Use the official entry point. Examples for separate requests follow.

```sh
./install.sh --yes --json
./install.sh --yes --json --prefix "$HOME/apps/heap" --bin-dir "$HOME/bin"
./install.sh --yes --json --integrations codex,opencode --shell zsh
```

Use `--integrations auto` only when the user requested all detected supported
hosts. Codex, Claude Code and OpenCode accept user integrations. Copilot, DSH
and Oh My Pi support project setup only. Do not edit host JSON or shell files
by hand. Avoid writing secrets or full configuration contents to the chat.
For a change to an existing selection, `--manage --integrations codex`
replaces the managed host list with Codex alone. Use it only if removing
other managed hosts is intended. `--manage --shell none` removes managed shell
integration. Confirm removals as part of the original configuration decision.

## Verify and hand off

- Check the exit status and JSON result. Report partial changes on failure.
  Stop on a conflict. Preserve the previous version and any recovery evidence.
- Run the installed executable by absolute path with `--version`. Compare
  `command -v heap` with the requested entry. Explain any PATH mismatch.
- With that same trusted executable, read `heap status --json` and
  `heap doctor --json`. Check the project separately from the installation.
  An unmanaged directory is expected in the extracted package. Optional
  integration suggestions do not authorize configuration changes.
  Treat output paths and task details as private.
- For every selected host run `heap integration doctor <host>` using that
  executable. For the selected shell run `heap shell doctor <shell>`.
  Report installation, configuration, user approval and observed delivery
  separately. Never approve hooks on the user's behalf. Ask the user to review
  Codex hooks in `/hooks` and start a fresh session when needed.
- Only test real delivery in a project the user selected. Without one, finish
  with the installed paths and the optional next step `heap init --private`
  from a future project root. Never run it in this directory.

## Maintenance

For a trusted, current installation, use `heap setup --help` to check available
choices without the original archive. Review existing selections before
changing them. `heap setup --integrations <list> --yes --json` replaces
the entire managed host selection. Include all hosts the user wants to keep.
Omit the shell option to leave that group alone. After an error, inspect
the reported changes and recheck status before retrying. Use
`heap --help --user` for user commands and
`heap --help --project` for project commands. `heap uninstall` acts on a
project. Never use it to remove the user's CLI installation.

Inspect the same paths before using `--upgrade`, `--repair` or `--rollback`.
Use `./uninstall.sh` only on an explicit uninstall request. Recheck ownership
and any enabled integrations afterwards. Never remove the user's `~/.heap`,
other versions by hand, credentials, or unrelated host configuration.
