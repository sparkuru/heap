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
- For every selected host run `heap integration doctor <host>` using that
  executable. For the selected shell run `heap shell doctor <shell>`.
  Report installation, configuration, user approval and observed delivery
  separately. Never approve hooks on the user's behalf. Ask the user to review
  Codex hooks in `/hooks` and start a fresh session when needed.
- Only test real delivery in a project the user selected. Without one, finish
  with the installed paths and the optional next step `heap init --private`
  from a future project root. Never run it in this directory.

## Maintenance

Inspect the same paths before using `--upgrade`, `--repair` or `--rollback`.
Use `./uninstall.sh` only on an explicit uninstall request. Recheck ownership
and any enabled integrations afterwards. Never remove the user's `~/.heap`,
other versions by hand, credentials, or unrelated host configuration.
