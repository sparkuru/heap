"""Keep the complete hook in one atomic RC edit, with no sidecar to roll back."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
import shlex

from heap_runtime import Binding, binding, runtime

from . import identity_registry, project_identity
from .identity_files import checked_directory, git_directory, inspect_path, require
from .integration_store import FileState, destination, metadata, publish

START = b"# >>> heap shell"
END = b"# <<< heap shell <<<\n"

BASH = r"""
  if [[ ${PROMPT_COMMAND[*]-} != *__heap_refresh* ]]; then
    if (( BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 1) )); then
      PROMPT_COMMAND+=(__heap_refresh)
    else
      PROMPT_COMMAND="${PROMPT_COMMAND-}"$'\n''__heap_refresh'
    fi
  fi
"""
ZSH = r"""
  typeset -ga chpwd_functions precmd_functions
  (( ${chpwd_functions[(I)__heap_refresh]} )) || chpwd_functions+=(__heap_refresh)
  (( ${precmd_functions[(I)__heap_refresh]} )) || precmd_functions+=(__heap_refresh)
"""


def hook(shell: str, entry: Path) -> bytes:
    command = shlex.join([*runtime(entry), "shell", "hint"])
    return (r"""if [[ $- == *i* ]]; then
  __heap_refresh() {
    if [[ ${HEAP_SHELL_DISABLE-} == 1 ]]; then
      unset HEAP_SHELL_HINT __heap_last_pwd
      return 0
    fi
    [[ ${__heap_last_pwd-} != "$PWD" ]] || return 0
    __heap_last_pwd=$PWD
    unset HEAP_SHELL_HINT
    if [[ $(""" + command + r""" 2>/dev/null) == '[heap private]' ]]; then
      HEAP_SHELL_HINT='[heap private]'
      printf '%s\n' "$HEAP_SHELL_HINT" >&2
    fi
    return 0
  }
""" + (BASH if shell == "bash" else ZSH) + """
  unset __heap_last_pwd
  __heap_refresh
fi
""").encode()


def block(body: bytes, origin: bytes) -> bytes:
    digest = hashlib.sha256(origin + body).hexdigest().encode()
    return START + b" " + origin + b" " + digest + b" >>>\n" + body + END


def edit(data: bytes, exists: bool, shell: str, action: str, selected: Binding) -> tuple[bytes | None, str]:
    if START not in data and END.rstrip() not in data:
        if b"__heap_refresh" in data or b"HEAP_SHELL_HINT" in data:
            raise ValueError("Conflicting shell configuration")
        if action in ("doctor", "uninstall"):
            return data, "absent"
        origin = b"new" if not exists else b"existing"
        if data and not data.endswith(b"\n"):
            origin = b"separator"
            data += b"\n"
        return data + block(hook(shell, selected.entry), origin), "installed"

    prefix, _, rest = data.partition(START)
    header, _, rest = rest.partition(b"\n")
    body, _, suffix = rest.partition(END)
    origin = header.split(b" ")[1:2]
    if (data.count(START) != 1 or data.count(END.rstrip()) != 1
            or not origin or origin[0] not in (b"new", b"existing", b"separator")
            or (prefix and not prefix.endswith(b"\n"))
            or prefix + block(body, origin[0]) + suffix != data):
        raise ValueError("Conflicting or edited Heap shell block")
    replacement = hook(shell, selected.entry)
    if action == "doctor" and body != replacement:
        return data, "update required"
    if body != replacement and not selected.installer:
        command = body.partition(b"if [[ $(")[2].partition(b" 2>/dev/null)")[0]
        previous = shlex.split(command.decode())
        selected.check_previous(previous, ["shell", "hint"], action)
        require(body == hook(shell, Path(previous[2])))
    if action == "uninstall":
        if origin[0] == b"separator" and not suffix:
            prefix = prefix[:-1]
        remaining = prefix + suffix
        return (None if not remaining and origin[0] == b"new" else remaining), "absent"
    return prefix + block(replacement, origin[0]) + suffix, "installed"


def snapshot(directory: int, name: str) -> tuple[bytes, FileState | None]:
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    except FileNotFoundError:
        return b"", None
    with os.fdopen(fd, "rb") as stream:
        state = metadata(fd)
        return stream.read(), state


def apply(rc: Path, shell: str, action: str) -> str:
    selected = binding(action)
    dest = destination(rc)
    target = dest.path
    inspect_path(target, directory=False)
    directory = os.open(target.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        data, state = snapshot(directory, target.name)

        def validate() -> None:
            selected.recheck(action)
            require(os.path.samestat(os.fstat(directory), target.parent.stat()))
            require(destination(rc) == dest)
            if state:
                require(state.matches(rc.stat()))
            else:
                require(dest.link is None and not os.path.lexists(rc))
            require(snapshot(directory, target.name) == (data, state))

        validate()
        updated, result = edit(data, state is not None, shell, action, selected)
        if action == "doctor" or updated == data:
            return result
        # A formerly Heap-created RC may have been moved into a dotfiles repo.
        if dest.link and updated is None:
            updated = b""
        publish(directory, target.name, updated, state, validate)
        return result
    finally:
        os.close(directory)


def check_location(home: Path, info: os.stat_result, projects: dict) -> project_identity.Identity:
    if not os.path.samestat(checked_directory(home).stat(), info):
        raise ValueError("HOME changed during shell edit")
    identity = project_identity.resolve(project_identity.current(None), projects, host="shell")
    if identity.status not in ("private", "unmanaged"):
        raise ValueError("Use an unmanaged directory or a confirmed Private project")
    # The resolver stops at HOME to avoid inheriting the user registry.
    # Check the destination separately, including relocated registrations.
    records = list(identity_registry.entries(projects))
    for root in (home, *home.parents):
        meta = root.stat()
        git = git_directory(root)
        if ((git and (root == home or inspect_path(git / "HEAD", directory=False)))
                or (root != home and os.path.lexists(root / ".heap"))
                or any(Path(record["root"]) == root or
                       record["identity"][0][:2] == [meta.st_dev, meta.st_ino]
                       for _, _, record in records)):
            raise ValueError("HOME must be outside business trees")
    return identity


def configure(shell: str, action: str) -> str:
    if os.name != "posix":
        raise ValueError("Shell integration requires POSIX")
    home = checked_directory(Path.home())
    if shell == "zsh" and Path(os.getenv("ZDOTDIR", str(home))) != home:
        raise ValueError("Custom ZDOTDIR unsupported")
    directory = os.open(home, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        info = os.fstat(directory)
        name = f".{shell}rc"
        if action == "doctor":
            result = apply(home / name, shell, action)
            return "disabled" if os.getenv("HEAP_SHELL_DISABLE") == "1" else result
        binding(action)
        # Lock acquisition can create ~/.heap, so validate before it as well.
        expected = check_location(home, info, identity_registry.load())
        with identity_registry.locked() as projects:
            if check_location(home, info, projects) != expected:
                raise ValueError("Project identity changed during shell edit")
            return apply(home / name, shell, action)
    finally:
        os.close(directory)
