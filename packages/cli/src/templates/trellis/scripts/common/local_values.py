"""Per-copy, file-mediated entry for local-only remote target definitions.

The human edits the prepared file independently. This protocol relies on a
cooperating user and agent; same-user processes can read or alter these files.
It authenticates neither the human nor a live remote host.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import stat
import tempfile

from . import agreements
from .identity_files import birth_ns, inspect_path, require

_LIMIT = 16384
_TEMPLATE = (b'{"type":"remote-directory","host":"","host_key":"",'
             b'"user":"","port":22,"path":""}\n')


def _snapshot(info: os.stat_result) -> tuple:
    return (info.st_dev, info.st_ino, info.st_uid, info.st_mode, info.st_nlink,
            info.st_size, info.st_mtime_ns, info.st_ctime_ns)


def _read_checked(path: Path) -> tuple[bytes, tuple, list[int]]:
    before = inspect_path(path, directory=False, private=True)
    if before is None:
        agreements._fail()
    require(before.st_size <= _LIMIT)
    flags = os.O_RDONLY | os.O_NOFOLLOW | getattr(os, "O_NONBLOCK", 0)
    fd = os.open(path, flags)
    try:
        opened = os.fstat(fd)
        require(_snapshot(opened) == _snapshot(before) and stat.S_ISREG(opened.st_mode)
                and opened.st_uid == os.geteuid() and not opened.st_mode & 0o077
                and opened.st_nlink == 1)
        with os.fdopen(fd, "rb", closefd=False) as stream:
            data = stream.read(_LIMIT + 1)
        after = os.fstat(fd)
        current = inspect_path(path, directory=False, private=True)
        require(current and _snapshot(before) == _snapshot(after) == _snapshot(current)
                and len(data) == before.st_size and len(data) <= _LIMIT)
        identity = [before.st_dev, before.st_ino, birth_ns(path, before)]
        return data, _snapshot(before), identity
    finally:
        os.close(fd)


def _unchanged(path: Path, snapshot: tuple, identity: list[int]) -> None:
    current = inspect_path(path, directory=False, private=True)
    require(current and _snapshot(current) == snapshot
            and [current.st_dev, current.st_ino, birth_ns(path, current)] == identity)


def _create_input(path: Path) -> tuple[tuple, list[int]]:
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
    fd = os.open(path, flags, 0o600)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb", closefd=False) as stream:
            stream.write(_TEMPLATE)
            stream.flush()
            os.fsync(stream.fileno())
        opened = os.fstat(fd)
        current = inspect_path(path, directory=False, private=True)
        require(current and _snapshot(opened) == _snapshot(current))
        return _snapshot(opened), [opened.st_dev, opened.st_ino, birth_ns(path, opened)]
    finally:
        os.close(fd)


def _create_metadata(directory: Path, path: Path, data: dict) -> None:
    payload = (json.dumps(data, separators=(",", ":"), ensure_ascii=True) + "\n").encode("utf-8")
    fd, temporary = tempfile.mkstemp(prefix=".local-input-", dir=directory)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb") as stream:
            stream.write(payload)
            stream.flush()
            os.fsync(stream.fileno())
        # Exclusive publication; do not replace an existing pending marker.
        os.link(temporary, path)
    finally:
        if os.path.lexists(temporary):
            os.unlink(temporary)


def _pending(directory: Path, workspace: str, alias: str) -> tuple[Path, Path, bytes, tuple, list[int], tuple, list[int]]:
    input_name, metadata_name = agreements._pending_names(workspace)
    path, marker = directory / input_name, directory / metadata_name
    meta_bytes, meta_snapshot, meta_identity = _read_checked(marker)
    meta = agreements._json(meta_bytes)
    require(isinstance(meta, dict) and set(meta) == {"schema", "workspace", "alias", "identity"}
            and type(meta["schema"]) is int and meta["schema"] == 1
            and meta["workspace"] == workspace and meta["alias"] == alias
            and agreements._fingerprint(meta["identity"]))
    if not isinstance(meta, dict):
        agreements._fail()
    data, snapshot, identity = _read_checked(path)
    require(identity == meta["identity"])
    return path, marker, data, snapshot, identity, meta_snapshot, meta_identity


def _remove(path: Path, marker: Path, snapshot: tuple, identity: list[int],
            meta_snapshot: tuple, meta_identity: list[int]) -> None:
    _unchanged(path, snapshot, identity)
    _unchanged(marker, meta_snapshot, meta_identity)
    path.unlink()
    _unchanged(marker, meta_snapshot, meta_identity)
    marker.unlink()


def _prepare(alias: str) -> dict:
    with agreements._access(write=True) as (_, directory, workspace, global_name):
        if directory is None:
            agreements._fail()
        local, _ = agreements._all(directory, workspace, global_name)
        require(local["schema"] == 2)
        input_name, metadata_name = agreements._pending_names(workspace)
        path, marker = directory / input_name, directory / metadata_name
        require(not os.path.lexists(path) and not os.path.lexists(marker))
        snapshot, identity = _create_input(path)
        try:
            _create_metadata(directory, marker, {"schema": 1, "workspace": workspace,
                                                 "alias": alias, "identity": identity})
            _unchanged(path, snapshot, identity)
        except BaseException:
            # Remove only our unchanged placeholder; preserve any edited file.
            try:
                _unchanged(path, snapshot, identity)
                path.unlink()
            except (OSError, ValueError):
                pass
            raise
        return {"status": "prepared", "alias": alias,
                "input_file": "~/.heap/agreements/" + input_name}


def _import(alias: str) -> dict:
    with agreements._access(write=True) as (project, directory, workspace, global_name):
        if directory is None:
            agreements._fail()
        local, _ = agreements._all(directory, workspace, global_name)
        require(local["schema"] == 2)
        path, marker, data, snapshot, identity, meta_snapshot, meta_identity = _pending(directory, workspace, alias)
        value = agreements._json(data)
        require(isinstance(value, dict) and set(value) == {"type", "host", "host_key", "user", "port", "path"})
        if not isinstance(value, dict):
            agreements._fail()
        target = agreements._remote_target({**value, "alias": alias})
        encoded = json.dumps({"schema": 1, "target": target}, ensure_ascii=True, separators=(",", ":"))
        require(agreements._local_value(encoded))
        matches = [record for record in local["records"] if record["privacy"] == "local-only"
                   and record["subject"] == alias]
        require(len(matches) <= 1)
        if matches:
            record = matches[0]
            require(record["status"] == "active")
            record["local_value"] = encoded
            record["version"] += 1
            event = "updated"
        else:
            record = {"id": agreements.uuid4().hex, "version": 1, "kind": "fact", "scope": "workspace",
                      "privacy": "local-only", "status": "active", "created": agreements._time(),
                      "expires": None, "target": None, "actions": [], "data": [],
                      "subject": alias, "setting": None, "task": None, "local_value": encoded}
            local["records"].append(record)
            event = "created"
        agreements._record(record, "workspace")
        local["events"].append({"id": record["id"], "event": event,
                                "time": agreements._time(), "version": record["version"]})
        _unchanged(path, snapshot, identity)
        _unchanged(marker, meta_snapshot, meta_identity)
        current_project, current_key = agreements._identity()
        require(current_project == project and workspace == "workspace-" + current_key + ".json")
        _unchanged(path, snapshot, identity)
        agreements._publish(directory, workspace, local)
        try:
            _remove(path, marker, snapshot, identity, meta_snapshot, meta_identity)
            cleanup = "removed"
        except (OSError, ValueError):
            cleanup = "required"
        return {"status": event, "agreement": agreements._summary(record), "value": "redacted",
                "input_cleanup": cleanup}


def _discard(alias: str) -> dict:
    with agreements._access(write=True) as (_, directory, workspace, global_name):
        if directory is None:
            agreements._fail()
        agreements._all(directory, workspace, global_name)
        path, marker, _, snapshot, identity, meta_snapshot, meta_identity = _pending(directory, workspace, alias)
        _remove(path, marker, snapshot, identity, meta_snapshot, meta_identity)
        return {"status": "discarded", "alias": alias}


def run(action: str, alias: str) -> dict:
    require(agreements._label(alias))
    if action == "prepare":
        return _prepare(alias)
    if action == "import":
        return _import(alias)
    if action == "discard":
        return _discard(alias)
    # In particular, the old PTY set/resolve path remains unavailable.
    agreements._fail()
