# Troubleshoot startup project discovery

When the installed `heap context --mode startup` reports `unmanaged`, check for
a fresh Heap host hint for this directory in this turn. If there is none, stop.
Do not ask for a root or reuse an old hint.

Only with a fresh hint should you consider that the host and CLI may see
different filesystem views. The CLI cannot confirm that a host hint was shown.
Use only a root the user explicitly specified for this query. If none was
specified, ask once and wait. Do not reuse old hints or guess a parent.

Require an existing identity for this session in the shell. Never invent or
print a session ID. On POSIX, Codex can check for a nonempty `CODEX_THREAD_ID`
with `test -n "${CODEX_THREAD_ID:-}"` without printing it. If identity is
absent, stop before recovery startup. Without it, startup may clean up old tickets.

Run `heap probe` at the chosen root. Its `business_root` must exactly match
that root. Probe can walk up from a named subdirectory, so a parent result does
not confirm the choice. Require access and a trusted project and copy. Stop on
uncertainty or conflict. For Shared, review the local entry, scripts and hooks
before use. Only then run `heap context --mode startup` once, read-only, with
the verified root as the command's working directory. Keep the original cwd
and permissions. Check the session binding. The result applies only to that
root and does not establish the original directory's project membership. Do
not initialize or bind.
