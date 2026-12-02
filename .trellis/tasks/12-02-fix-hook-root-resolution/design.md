# Resolve hook installation roots

## Boundary and design

Codex hook commands must find the installed hook when launched below the installation; shared context hooks must find the applicable Trellis root rather than stopping at an unrelated nested `.git`. Define a consistent precedence for hook input, cwd and nearest valid installation, including a Trellis installation within a larger Git worktree and a Trellis polyrepo containing child Git repositories.

Review [PR #677](https://github.com/mindfold-ai/Trellis/pull/677) and [PR #650](https://github.com/mindfold-ai/Trellis/pull/650), but do not equate the Git root with the Trellis installation. Preserve streams, exit code, Windows quoting, uninstall recognition, hook trust and strict session isolation. Keep generated and dogfood hooks aligned.

## Validation

Run actual generated hook launchers in temporary nested, space-containing, worktree and polyrepo paths for both Codex events. Assert the selected task and injected context, not just the command string. Test Windows when available.
