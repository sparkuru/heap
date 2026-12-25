"""Keep the complete hook in one atomic RC edit, with no sidecar to roll back."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
import secrets
import shlex
import stat
import sys

from . import identity_registry, project_identity
from .identity_files import checked_directory, git_directory, inspect_path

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


def hook(shell: str) -> bytes:
    entry = Path(__file__).parent.parent / "heap.py"
    checked_directory(entry.parent)
    if not inspect_path(entry, directory=False) or not str(entry).isprintable():
        raise ValueError("Unsafe runtime path")
    python = Path(sys.executable).resolve(strict=True)
    command = shlex.join([str(python), "-IS", str(entry), "--distribution", "shell", "hint"])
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


def edit(data: bytes, exists: bool, shell: str, action: str) -> tuple[bytes | None, str]:
    if START not in data and END.rstrip() not in data:
        if b"__heap_refresh" in data or b"HEAP_SHELL_HINT" in data:
            raise ValueError("Conflicting shell configuration")
        if action in ("doctor", "uninstall"):
            return data, "absent"
        origin = b"new" if not exists else b"existing"
        if data and not data.endswith(b"\n"):
            origin = b"separator"
            data += b"\n"
        return data + block(hook(shell), origin), "installed"

    prefix, _, rest = data.partition(START)
    header, _, rest = rest.partition(b"\n")
    body, _, suffix = rest.partition(END)
    origin = header.split(b" ")[1:2]
    if (data.count(START) != 1 or data.count(END.rstrip()) != 1
            or not origin or origin[0] not in (b"new", b"existing", b"separator")
            or (prefix and not prefix.endswith(b"\n"))
            or prefix + block(body, origin[0]) + suffix != data):
        raise ValueError("Conflicting or edited Heap shell block")
    if action == "uninstall":
        if origin[0] == b"separator" and not suffix:
            prefix = prefix[:-1]
        remaining = prefix + suffix
        return (None if not remaining and origin[0] == b"new" else remaining), "absent"
    replacement = hook(shell)
    if action == "doctor" and body != replacement:
        return data, "update required"
    return prefix + block(replacement, origin[0]) + suffix, "installed"


def snapshot(directory: int, name: str) -> tuple[bytes, os.stat_result | None, dict[str, bytes]]:
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    except FileNotFoundError:
        return b"", None, {}
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                or info.st_uid != os.geteuid() or info.st_mode & 0o7022):
            raise ValueError("Unsafe shell RC ownership, links or permissions")
        attrs = {}
        if hasattr(os, "listxattr"):
            attrs = {key: os.getxattr(fd, key) for key in os.listxattr(fd)}
        return stream.read(), info, attrs


def apply(directory: int, name: str, shell: str, action: str) -> str:
    data, info, attrs = snapshot(directory, name)

    def unchanged() -> bool:
        # Reading the RC may change atime, even with no concurrent editor.
        current, meta, attributes = snapshot(directory, name)
        if current != data or attributes != attrs:
            return False
        if not info or not meta:
            return info is meta
        return (os.path.samestat(info, meta) and info.st_mode == meta.st_mode
                and info.st_gid == meta.st_gid and info.st_ctime_ns == meta.st_ctime_ns
                and info.st_mtime_ns == meta.st_mtime_ns)

    updated, result = edit(data, info is not None, shell, action)
    if action == "doctor" or updated == data:
        return result
    if info and not info.st_mode & stat.S_IWUSR:
        raise ValueError("Read-only shell RC")
    if updated is None:
        if not unchanged():
            raise ValueError("Shell RC changed during uninstall")
        os.unlink(name, dir_fd=directory)
        return result

    temp = ".heap-shell-" + secrets.token_hex(16)
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=directory)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(updated)
            stream.flush()
            if info:
                os.fchown(fd, info.st_uid, info.st_gid)
                os.fchmod(fd, stat.S_IMODE(info.st_mode))
                for key, value in attrs.items():
                    os.setxattr(fd, key, value)
            os.fsync(fd)
        staged, meta, copied = snapshot(directory, temp)
        if (staged != updated or not meta or (info and (
                meta.st_mode != info.st_mode or meta.st_gid != info.st_gid or copied != attrs))):
            raise ValueError("Cannot preserve shell RC metadata")
        if not unchanged():
            raise ValueError("Shell RC changed during edit")
        if info:
            os.replace(temp, name, src_dir_fd=directory, dst_dir_fd=directory)
        else:
            os.link(temp, name, src_dir_fd=directory, dst_dir_fd=directory)
    finally:
        try:
            os.unlink(temp, dir_fd=directory)
        except FileNotFoundError:
            pass
    return result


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
        if info.st_uid != os.geteuid() or info.st_mode & 0o022:
            raise ValueError("Unsafe HOME")
        name = f".{shell}rc"
        if action == "doctor":
            result = apply(directory, name, shell, action)
            return "disabled" if os.getenv("HEAP_SHELL_DISABLE") == "1" else result
        # Lock acquisition can create ~/.heap, so validate before it as well.
        expected = check_location(home, info, identity_registry.load())
        with identity_registry.locked() as projects:
            if check_location(home, info, projects) != expected:
                raise ValueError("Project identity changed during shell edit")
            return apply(directory, name, shell, action)
    finally:
        os.close(directory)
