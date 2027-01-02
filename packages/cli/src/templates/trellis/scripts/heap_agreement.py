"""Installed-only CLI for local working agreements.

JSON bodies are read from stdin, never command-line arguments. Local-only
target definitions enter through an owner-protected per-copy file.
"""

from __future__ import annotations

import json
import sys

from common import agreements

_HELP = """Usage: heap agreement COMMAND [--json]

Commands: add, check, list, show, update, revoke, history, clear, summary
add/check/show/update/revoke/history read one JSON object from stdin.
list/summary and clear take no input. No command performs the described action.
Target type local-directory requires an existing, unlinked absolute directory;
remote-directory takes a host, SSH SHA256 host-key fingerprint, user, port and
canonical POSIX directory spelling. Heap compares declared pins offline; it does
not authenticate a live host, inspect remote directories or resolve symlinks.
The operator must independently verify the host key and actual directory at use.
To avoid bypass through remote aliases/symlinks, a deny covers all directories,
users and ports with that key for matching source/action/data. A different key
with an overlapping active deny returns unavailable: offline Heap cannot know
whether that key is another identity of the restricted machine.
Every authorization and checked operation also requires an existing, unlinked
absolute local source directory. Data labels describe content, not its location.
Authorization records are private, never grant platform permission, and must be
checked immediately before each operation. Store no credentials or chat text.

JSON stdin examples (paths must identify real local directories):
  add: {"kind":"allow","scope":"workspace","privacy":"private",
        "target":{"type":"local-directory","alias":"builder","path":"/example"},
        "source":{"type":"local-directory","path":"/example-source"},
        "actions":["build"],"data":["source"],"expires":null}
  check: {"operations":[{"target":{"type":"local-directory","alias":"builder",
          "path":"/example"},"source":{"type":"local-directory",
          "path":"/example-source"},"action":"build","data":"source"}]}
  show/history: {"id":"<agreement-id>"}
  revoke: {"id":"<agreement-id>","version":1}
  update: {"id":"<agreement-id>","version":1,"agreement":<add-object>}
  remote target: {"type":"remote-directory","alias":"builder",
    "host":"example.invalid","user":"builder","port":22,"path":"/srv/build",
    "host_key":"SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}

Local-only remote target definitions (not credentials):
  heap agreement local prepare <alias>
  heap agreement local import <alias>
  heap agreement local discard <alias>
Prepare returns the per-copy input-file path. Independently edit that file with
your own trusted local editor, filling its host, host_key, user, port and path.
Keep the same file inode, owner and private permissions; editors that replace
the file on save are rejected. Do not put private values in a CLI, agent, tool,
terminal transcript or chat. Import reads only that file, returns a redacted
result, and normally removes the input. If cleanup is required, inspect and
remove your own pending files locally. Discard removes a verified pending input.
If an editor replaces the file, import and discard refuse; remove your own
input .json and its same-basename .meta locally before preparing again.
Do not enter passwords, tokens, private keys or other credentials; Heap cannot
reliably identify credentials hidden inside otherwise valid target fields.
Use {"type":"local-only","alias":"builder"} as the target in add/check JSON.
Importing a target does not authorize an operation; add a separate allow or
deny only for the user's approved scope and check again before each action.
The protocol trusts a cooperating user and agent; it does not authenticate a
human. Same-user processes and backups can read the plaintext files. Information
already sent to a cloud service cannot be recalled by Heap. Old PTY-based
`local set` and `local resolve` remain unavailable. Revoke prevents reuse but
retains data; clear removes the current copy's store, and refuses while an input
file is pending. Older local-only records may also contain plaintext.
This path was tested on Linux and needs procfs, stable file birth times and a
verifiable local machine and workspace identity; otherwise it is unavailable.

Kinds: allow, deny, preference, fact, trust. Non-authorization kinds use
subject and setting labels instead of target/actions/data. Scopes: task,
workspace, user or host; authorization supports only task and workspace.
Session-only consent is not persisted. Expiry is an ISO-8601 timestamp with
timezone, or null for until revoked. A version mismatch refuses the update.
Older allows without source identity no longer authorize operations; older denies
remain restrictions. Clear removes only records verified for this copy. Legacy
stores without copy ownership cannot be cleared; replaced or expired copies may
leave records that cannot safely be identified or deleted.
"""


def _input() -> object:
    data = sys.stdin.buffer.read(agreements._MAX_BYTES + 1)
    if len(data) > agreements._MAX_BYTES:
        raise ValueError("input unavailable")
    return agreements._json(data)


def main(args: list[str]) -> int:
    if args in ([], ["--help"], ["-h"]) or (len(args) == 2 and args[1] in ("--help", "-h")):
        print(_HELP, end="")
        return 0
    if args[:1] == ["local"]:
        if len(args) != 3 or args[1] not in ("prepare", "import", "discard", "set", "resolve"):
            print(json.dumps({"status": "unavailable", "reason": "invalid_arguments"}))
            return 2
        try:
            from common import local_values
            result = local_values.run(args[1], args[2])
        except (ImportError, OSError, ValueError, TypeError, KeyError, RecursionError, OverflowError):
            reason = ("local_only_adapter_unavailable" if args[1] in ("set", "resolve")
                      else "local_input_unavailable")
            result = {"status": "unavailable", "reason": reason}
        print(json.dumps(result, ensure_ascii=True, separators=(",", ":")))
        return 1 if result["status"] == "unavailable" else 0
    if len(args) > 2 or (len(args) == 2 and args[1] != "--json"):
        print(json.dumps({"status": "unavailable", "reason": "invalid_arguments"}))
        return 2
    action = args[0]
    if action not in {"add", "check", "list", "show", "update", "revoke", "history", "clear", "summary"}:
        print(json.dumps({"status": "unavailable", "reason": "invalid_command"}))
        return 2
    try:
        value = {} if action in ("list", "summary", "clear") else _input()
        if isinstance(value, dict) and (value.get("privacy") == "local-only" or
                isinstance(value.get("agreement"), dict) and value["agreement"].get("privacy") == "local-only"):
            result = {"status": "unavailable", "reason": "local_only_adapter_unavailable"}
        elif action in ("list", "summary"):
            result = agreements.list_agreements(include_inactive=action == "list")
        elif action == "check":
            result = agreements.check(value)
        elif action in ("add", "update", "revoke", "clear"):
            result = agreements.manage(action, value)
        else:
            result = agreements.inspect(action, value)
    except (OSError, ValueError, TypeError, KeyError, RecursionError, OverflowError):
        result = {"status": "unavailable", "reason": "identity_storage_or_input_unavailable"}
    print(json.dumps(result, ensure_ascii=True, separators=(",", ":")))
    return 1 if result["status"] == "unavailable" else 0
