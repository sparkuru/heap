"""User-owned hook destinations and reversible writes under the identity lock."""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
import stat
import tempfile

from .identity_files import inspect_path, require
from .identity_registry import home, unique

EVENTS = ["SessionStart", "UserPromptSubmit", "SubagentStart"]
HOSTS = {"codex": ("CODEX_HOME", "hooks.json"), "claude": ("CLAUDE_CONFIG_DIR", "settings.json")}


def store(host: str, kind: str) -> Path:
    require(re.fullmatch(r"[a-z][a-z0-9-]{0,39}", host))
    return home() / "integrations" / f"{host}.{kind}.json"


def snapshot(path: Path) -> tuple[str | None, int]:
    require(path.is_absolute() and ".." not in path.parts)
    for parent in reversed(path.parents):
        info = inspect_path(parent)
        if info and parent.is_relative_to(Path.home()):
            require(info.st_uid == os.geteuid() and not info.st_mode & 0o022)
    info = inspect_path(path, directory=False)
    if not info:
        return None, 0o600
    require(info.st_uid == os.geteuid() and not info.st_mode & 0o022 and info.st_size <= 4194304)
    return path.read_bytes().decode("utf-8"), stat.S_IMODE(info.st_mode)


def replace(path: Path, before: tuple, text: str | None) -> None:
    require(snapshot(path) == before)
    if text is None:
        path.unlink()
        return
    require(len(text.encode()) <= 4194304)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
        try:
            stream.write(text.encode())
            stream.flush()
            os.fchmod(stream.fileno(), before[1])
            require(snapshot(path) == before)
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def commit(changes: list) -> None:
    """Caller holds identity_registry.locked. Undo only bytes still matching our own write."""
    done = []
    made = []
    try:
        for path, before, text in changes:
            if before[0] == text:
                continue
            require(snapshot(path) == before)
            for parent in reversed(path.parents):
                if not inspect_path(parent):
                    parent.mkdir(mode=0o700)
                    made.append(parent)
            replace(path, before, text)
            done.append((path, (text, before[1]), before[0]))
    except Exception:
        for change in reversed(done):
            replace(*change)
        for parent in reversed(made):
            if not any(parent.iterdir()):
                parent.rmdir()
        raise


def template(raw: str) -> dict:
    data = json.loads(raw, object_pairs_hook=unique)
    require(isinstance(data, dict) and set(data) == {"host", "config", "events", "merge"})
    host = data["host"]
    store(host, "template")
    require(host not in (*HOSTS, "opencode", "heap", "git", "ssh", "config"))
    require(data["config"] in (f".{host}/hooks.json", f".{host}/settings.json"))
    require(data["merge"] == "hooks" and isinstance(data["events"], list))
    events = data["events"]
    require(events and len(set(events)) == len(events) and set(events) <= set(EVENTS))
    return data


def register(path: Path) -> dict:
    data = template(snapshot(path.absolute())[0])
    dest = store(data["host"], "template")
    before = snapshot(dest)
    require(before[0] is None or template(before[0]) == data)
    commit([(dest, before, json.dumps(data, sort_keys=True))])
    return data


def target(host: str) -> tuple[Path, list]:
    if host == "opencode":
        base = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
        root = base / "opencode"
        require(root.is_relative_to(Path.home()) and not root.is_relative_to(home()))
        return root / "plugins/heap-private.js", ["context", "execute.before"]
    if host in HOSTS:
        env, file = HOSTS[host]
        root = Path(os.environ.get(env) or Path.home() / ("." + host))
        require(root.is_relative_to(Path.home()) and root != Path.home())
        require(not root.is_relative_to(home()))
        return root / file, EVENTS
    data = template(snapshot(store(host, "template"))[0])
    require(data["host"] == host)
    return Path.home() / data["config"], data["events"]
