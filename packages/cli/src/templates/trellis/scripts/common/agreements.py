"""Private agreement storage and read-only decisions for the installed runtime.

Decisions describe recorded user intent; they are not capabilities and do not
replace the host's permissions. Project files are never an agreement source.
"""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import base64
import binascii
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import posixpath
import re
import stat
import tempfile
from typing import Iterator, NoReturn
from uuid import uuid4

from . import identity_registry as registry
from .active_task import resolve_context_key
from .identity_files import checked_directory, evidence, fingerprint, git_directory, inspect_path, require
from .project_identity import Identity, probe, resolve, current

_MAX_BYTES = 1024 * 1024
_LABEL = re.compile(r"[A-Za-z][A-Za-z0-9_.-]{0,63}\Z")
_SECRET_LABEL = re.compile(r"password|credential|secret|token|api[_.-]?key|private[_.-]?key", re.IGNORECASE)
_ID = re.compile(r"[0-9a-f]{32}\Z")
_KINDS = {"preference", "fact", "trust", "allow", "deny"}
_SCOPES = {"task", "workspace", "user", "host"}
_EVENTS = {"created", "updated", "revoked"}
_HOST = re.compile(r"(?=.{1,253}\Z)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\Z")
_REMOTE_USER = re.compile(r"[A-Za-z_][A-Za-z0-9_.-]{0,63}\Z")


class Unavailable(ValueError):
    """A necessary trusted input or adapter is unavailable."""


def _fail() -> NoReturn:
    raise Unavailable("Agreement service unavailable")


def _time() -> str:
    return datetime.now(timezone.utc).isoformat()


def _date(value: object) -> datetime:
    if not isinstance(value, str) or len(value) > 40:
        _fail()
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        _fail()
    if parsed.tzinfo is None:
        _fail()
    return parsed


def _label(value: object) -> bool:
    return (isinstance(value, str) and bool(_LABEL.fullmatch(value))
            and not _SECRET_LABEL.search(value))


def _labels(value: object) -> bool:
    return (isinstance(value, list) and 0 < len(value) <= 64
            and all(_label(item) for item in value) and len(set(value)) == len(value))


def _pairs(pairs: list) -> dict:
    return registry.unique(pairs)


def _read(path: Path, *, private: bool = True) -> bytes:
    info = inspect_path(path, directory=False, private=private)
    if info is None:
        _fail()
    require(info.st_size <= _MAX_BYTES)
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    fd = os.open(path, flags)
    try:
        opened = os.fstat(fd)
        require((opened.st_dev, opened.st_ino, opened.st_size) == (info.st_dev, info.st_ino, info.st_size))
        require(stat.S_ISREG(opened.st_mode) and opened.st_nlink == 1)
        with os.fdopen(fd, "rb", closefd=False) as stream:
            data = stream.read(_MAX_BYTES + 1)
        require(len(data) == opened.st_size and len(data) <= _MAX_BYTES)
        return data
    finally:
        os.close(fd)


def _json(data: bytes) -> object:
    return json.loads(data.decode("utf-8"), object_pairs_hook=_pairs,
                      parse_constant=lambda _value: _fail())


def _machine() -> str:
    """Only a protected system machine ID is accepted; no model/env override."""
    if os.name != "posix" or not hasattr(os, "geteuid"):
        _fail()
    path = Path("/etc/machine-id")
    info = inspect_path(path, directory=False)
    require(info and info.st_uid == 0 and not info.st_mode & 0o022)
    value = _read(path, private=False).strip()
    require(bool(re.fullmatch(rb"[0-9a-f]{32}", value)) and value != b"0" * 32)
    return hashlib.sha256(value).hexdigest()


def _identity() -> tuple[Identity, str]:
    if os.name != "posix" or not hasattr(os, "O_NOFOLLOW"):
        _fail()
    home = checked_directory(Path.home())
    home_info = home.stat()
    require(home_info.st_uid == os.geteuid() and not home_info.st_mode & 0o022)
    project = probe()
    require(project.status in ("shared", "legacy-private", "private"))
    if project.business_root is None:
        _fail()
    root = checked_directory(project.business_root)
    git = git_directory(root)
    identity = [str(home), fingerprint(home), os.geteuid(), _machine(), str(root),
                evidence(root, git), project.status, project.project_id, project.copy_id]
    digest = hashlib.sha256(json.dumps(identity, separators=(",", ":")).encode()).hexdigest()
    return project, digest


def _task(project: Identity) -> dict | None:
    key = resolve_context_key()
    if not key:
        return None
    require(Path(key).name == key and "\\" not in key)
    root = project.business_root
    if root is None:
        _fail()
    knowledge = project.knowledge_root if project.status == "private" else root / ".heap"
    if knowledge is None:
        _fail()
    state = project.state_root if project.status == "private" else knowledge / ".runtime"
    if state is None:
        _fail()
    sessions = state / "sessions"
    if not inspect_path(state) or not inspect_path(sessions):
        return None
    pointer = sessions / (key + ".json")
    if not inspect_path(pointer, directory=False):
        return None
    data = _json(_read(pointer, private=False))
    if not isinstance(data, dict):
        _fail()
    ref = data.get("current_task")
    if not isinstance(ref, str) or not ref.startswith(".heap/tasks/"):
        _fail()
    name = ref[len(".heap/tasks/"):]
    require(name and name not in (".", "..", "archive") and Path(name).name == name
            and "\\" not in name and name.isprintable())
    tasks = knowledge / "tasks"
    task = tasks / name
    require(inspect_path(tasks) and inspect_path(task))
    metadata = _json(_read(task / "task.json", private=False))
    require(isinstance(metadata, dict) and metadata.get("status") in ("planning", "in_progress", "review"))
    return {"ref": ref, "identity": fingerprint(task)}


def _remote_target(value: dict) -> dict:
    """Normalize a declared pin, not a live host or remote filesystem."""
    require(set(value) == {"type", "alias", "host", "host_key", "user", "port", "path"})
    require(value["type"] == "remote-directory" and _label(value["alias"]))
    host, host_key, user, port, path = (value[k] for k in ("host", "host_key", "user", "port", "path"))
    require(isinstance(host, str) and host.isascii() and host and len(host) <= 253)
    try:
        host = ipaddress.ip_address(host).compressed
    except ValueError:
        host = host.lower()
        require(_HOST.fullmatch(host))
    require(isinstance(user, str) and _REMOTE_USER.fullmatch(user))
    require(type(port) is int and 1 <= port <= 65535)
    require(isinstance(host_key, str) and re.fullmatch(r"SHA256:[A-Za-z0-9+/]{43}", host_key))
    try:
        key_bytes = base64.b64decode(host_key[7:] + "=", validate=True)
    except (binascii.Error, ValueError):
        _fail()
    require(len(key_bytes) == 32 and base64.b64encode(key_bytes).decode("ascii").rstrip("=") == host_key[7:])
    # This is a canonical POSIX spelling, not an assertion about symlinks on
    # an offline host. Reject alternate spellings instead of guessing.
    require(isinstance(path, str) and path.isprintable() and len(path) <= 4096
            and path.startswith("/") and not path.startswith("//") and "\\" not in path
            and posixpath.normpath(path) == path)
    return {"type": "remote-directory", "alias": value["alias"], "host": host,
            "host_key": host_key, "user": user, "port": port, "path": path}


def _target(value: object) -> dict:
    if isinstance(value, dict) and value.get("type") == "remote-directory":
        return _remote_target(value)
    if not isinstance(value, dict) or set(value) != {"type", "alias", "path"}:
        _fail()
    if value["type"] != "local-directory" or not _label(value["alias"]):
        _fail()
    path = value["path"]
    if not isinstance(path, str) or not path or "\0" in path:
        _fail()
    directory = checked_directory(Path(path))
    return {"type": "local-directory", "alias": value["alias"],
            "path": str(directory), "identity": fingerprint(directory)}


def _resolved_target(value: object, records: list[dict], *, owner_verified: bool) -> dict:
    """Resolve an alias from the locked per-copy store, never return it to a caller."""
    if not isinstance(value, dict) or value.get("type") != "local-only":
        return _target(value)
    require(owner_verified and set(value) == {"type", "alias"} and _label(value["alias"]))
    matches = [record for record in records if record["privacy"] == "local-only"
               and record["subject"] == value["alias"] and _live(record)]
    require(len(matches) == 1)
    payload = _json(matches[0]["local_value"].encode("utf-8"))
    require(isinstance(payload, dict) and set(payload) == {"schema", "target"}
            and type(payload["schema"]) is int and payload["schema"] == 1)
    if not isinstance(payload, dict):
        _fail()
    target = _target(payload["target"])
    require(target["type"] == "remote-directory" and target["alias"] == value["alias"])
    return target


def _source(value: object) -> dict:
    if not isinstance(value, dict) or set(value) != {"type", "path"}:
        _fail()
    if value["type"] != "local-directory":
        _fail()
    path = value["path"]
    if not isinstance(path, str) or not path or "\0" in path:
        _fail()
    directory = checked_directory(Path(path))
    return {"type": "local-directory", "path": str(directory), "identity": fingerprint(directory)}


def _stored_target(value: object) -> bool:
    if isinstance(value, dict) and value.get("type") == "remote-directory":
        try:
            return _remote_target(value) == value
        except (OSError, ValueError, TypeError, KeyError, RecursionError):
            return False
    return (isinstance(value, dict) and set(value) == {"type", "alias", "path", "identity"}
            and value["type"] == "local-directory" and _label(value["alias"])
            and isinstance(value["path"], str) and Path(value["path"]).is_absolute()
            and ".." not in Path(value["path"]).parts and _fingerprint(value["identity"]))


def _stored_source(value: object) -> bool:
    return (isinstance(value, dict) and set(value) == {"type", "path", "identity"}
            and value["type"] == "local-directory"
            and isinstance(value["path"], str) and Path(value["path"]).is_absolute()
            and ".." not in Path(value["path"]).parts and _fingerprint(value["identity"]))


def _fingerprint(value: object) -> bool:
    return (isinstance(value, list) and len(value) == 3
            and all(type(n) is int and n >= 0 for n in value) and value[1] > 0 and value[2] > 0)


def _record(value: object, bucket: str) -> None:
    fields = {"id", "version", "kind", "scope", "privacy", "status", "created", "expires",
              "target", "actions", "data", "subject", "setting", "task"}
    if not isinstance(value, dict):
        _fail()
    require(set(value) in (fields, fields | {"source"}, fields | {"local_value"}))
    require(isinstance(value["id"], str) and _ID.fullmatch(value["id"]))
    require(type(value["version"]) is int and value["version"] > 0)
    require(value["kind"] in _KINDS and value["scope"] in _SCOPES)
    require((bucket == "global") == (value["scope"] in ("user", "host")))
    require(value["privacy"] in ("private", "local-only") and value["status"] in ("active", "revoked"))
    _date(value["created"])
    if value["expires"] is not None:
        _date(value["expires"])
    task = value["task"]
    if value["scope"] == "task":
        require(isinstance(task, dict) and set(task) == {"ref", "identity"}
                and isinstance(task["ref"], str) and task["ref"].startswith(".heap/tasks/")
                and _fingerprint(task["identity"]))
    else:
        require(task is None)
    if value["privacy"] == "local-only":
        require(value["kind"] == "fact" and value["scope"] == "workspace"
                and value["target"] is None and value["actions"] == [] and value["data"] == []
                and _label(value["subject"]) and value["setting"] is None and value["task"] is None
                and set(value) == fields | {"local_value"} and _local_value(value["local_value"]))
    elif value["kind"] in ("allow", "deny"):
        require(value["scope"] in ("task", "workspace") and _stored_target(value["target"])
                and _labels(value["actions"]) and _labels(value["data"])
                and value["subject"] is None and value["setting"] is None and "local_value" not in value)
        # Older records lack a source. They remain readable, but only a legacy
        # deny can affect decisions, conservatively covering every source.
        if "source" in value:
            require(_stored_source(value["source"]))
    else:
        require(value["target"] is None and value["actions"] == [] and value["data"] == []
                and _label(value["subject"]) and _label(value["setting"]) and "source" not in value
                and "local_value" not in value)


def _local_value(value: object) -> bool:
    return (isinstance(value, str) and bool(value) and value.isprintable()
            and len(value.encode("utf-8")) <= 4096)


def _digest(value: dict) -> str:
    body = {key: value[key] for key in ("schema", "bucket", "revision", "records", "events")}
    if value["schema"] == 2:
        body["owner"] = value["owner"]
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"),
                                     ensure_ascii=True).encode()).hexdigest()


def _empty(bucket: str, *, owner: str | None = None) -> dict:
    value = {"schema": 2 if owner is not None else 1, "bucket": bucket,
             "revision": 0, "records": [], "events": []}
    if owner is not None:
        require(bucket == "workspace" and bool(re.fullmatch(r"[0-9a-f]{64}", owner)))
        value["owner"] = owner
    value["digest"] = _digest(value)
    return value


def _load(directory: Path, name: str, bucket: str, *, owner: str | None = None) -> dict:
    path = directory / name
    if not inspect_path(path, directory=False, private=True):
        return _empty(bucket, owner=owner)
    value = _json(_read(path))
    fields = {"schema", "bucket", "revision", "records", "events", "digest"}
    if not isinstance(value, dict):
        _fail()
    require(type(value.get("schema")) is int)
    if value["schema"] == 2:
        require(bucket == "workspace" and owner is not None
                and set(value) == fields | {"owner"} and value["owner"] == owner)
    else:
        require(value["schema"] == 1 and set(value) == fields)
    require(value["bucket"] == bucket)
    require(type(value["revision"]) is int and value["revision"] >= 0)
    require(isinstance(value["records"], list) and len(value["records"]) <= 1024)
    require(isinstance(value["events"], list) and len(value["events"]) <= 4096)
    require(isinstance(value["digest"], str) and value["digest"] == _digest(value))
    seen = set()
    for record in value["records"]:
        _record(record, bucket)
        require(record["id"] not in seen)
        seen.add(record["id"])
    for event in value["events"]:
        require(isinstance(event, dict) and set(event) == {"id", "event", "time", "version"})
        require(event["id"] in seen and event["event"] in _EVENTS
                and type(event["version"]) is int and event["version"] > 0)
        _date(event["time"])
    return value


def _publish(directory: Path, name: str, value: dict) -> None:
    path = directory / name
    old = inspect_path(path, directory=False, private=True)
    value["revision"] += 1
    value["digest"] = _digest(value)
    payload = (json.dumps(value, ensure_ascii=True, separators=(",", ":")) + "\n").encode()
    require(len(payload) <= _MAX_BYTES and len(value["records"]) <= 1024 and len(value["events"]) <= 4096)
    fd, temp = tempfile.mkstemp(prefix=".agreement-", dir=directory)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb") as stream:
            stream.write(payload)
            stream.flush()
            os.fsync(stream.fileno())
        latest = inspect_path(path, directory=False, private=True)
        require((old is None and latest is None) or (old is not None and latest is not None
                and (old.st_dev, old.st_ino) == (latest.st_dev, latest.st_ino)))
        os.replace(temp, path)
    finally:
        if os.path.lexists(temp):
            os.unlink(temp)


@contextmanager
def _locked(directory: Path, *, exclusive: bool) -> Iterator[Path]:
    import fcntl

    info = inspect_path(directory, private=True)
    if info is None:
        _fail()
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        opened = os.fstat(fd)
        require((info.st_dev, info.st_ino) == (opened.st_dev, opened.st_ino))
        fcntl.flock(fd, fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH)
        check = inspect_path(directory, private=True)
        require(check and (check.st_dev, check.st_ino) == (opened.st_dev, opened.st_ino))
        # Anchor every read, temp file and rename to the locked directory,
        # rather than following a replaced pathname. Refuse without procfs.
        pinned = Path("/proc/self/fd") / str(fd)
        view = pinned.stat()
        require((view.st_dev, view.st_ino) == (opened.st_dev, opened.st_ino))
        yield pinned
        check = inspect_path(directory, private=True)
        require(check and (check.st_dev, check.st_ino) == (opened.st_dev, opened.st_ino))
    finally:
        os.close(fd)


def _directory(create: bool) -> Path | None:
    base = registry.home()
    if not inspect_path(base, private=True):
        require(not create)
        return None
    directory = base / "agreements"
    if create:
        directory.mkdir(mode=0o700, exist_ok=True)
    return directory if inspect_path(directory, private=True) else None


def _names(key: str) -> tuple[str, str]:
    host = hashlib.sha256(f"{os.geteuid()}:{_machine()}".encode()).hexdigest()
    return "workspace-" + key + ".json", "global-" + host + ".json"


def _pending_names(workspace: str) -> tuple[str, str]:
    match = re.fullmatch(r"workspace-([0-9a-f]{64})\.json", workspace)
    if match is None:
        _fail()
    return "local-input-" + match.group(1) + ".json", "local-input-" + match.group(1) + ".meta"


def _pending(directory: Path | None, workspace: str) -> bool:
    return bool(directory and any(os.path.lexists(directory / name) for name in _pending_names(workspace)))


@contextmanager
def _access(*, write: bool = False) -> Iterator[tuple[Identity, Path | None, str, str]]:
    project, key = _identity()
    workspace, global_name = _names(key)
    if write:
        # Registry then agreement lock is also the ordering for Private startup.
        with registry.locked() as projects:
            require(resolve(current(None), projects) == project)
            directory = _directory(True)
            if directory is None:
                _fail()
            with _locked(directory, exclusive=True) as pinned:
                require(_identity() == (project, key))
                yield project, pinned, workspace, global_name
                require(_identity() == (project, key))
    else:
        directory = _directory(False)
        if directory is None:
            yield project, None, workspace, global_name
            require(_identity() == (project, key))
        else:
            with _locked(directory, exclusive=False) as pinned:
                require(_identity() == (project, key))
                yield project, pinned, workspace, global_name
                require(_identity() == (project, key))


def _all(directory: Path | None, workspace: str, global_name: str) -> tuple[dict, dict]:
    match = re.fullmatch(r"workspace-([0-9a-f]{64})\.json", workspace)
    if match is None:
        _fail()
    owner = match.group(1)
    if directory is None:
        return _empty("workspace", owner=owner), _empty("global")
    return _load(directory, workspace, "workspace", owner=owner), _load(directory, global_name, "global")


def _new(value: object, project: Identity, *, record_id: str | None = None,
         version: int = 1, created: str | None = None, records: list[dict] | None = None,
         owner_verified: bool = False) -> dict:
    if not isinstance(value, dict):
        _fail()
    require(set(value) <= {"kind", "scope", "privacy", "expires", "target", "source", "actions", "data", "subject", "setting"})
    kind, scope, privacy = value.get("kind"), value.get("scope"), value.get("privacy")
    require(kind in _KINDS and scope in _SCOPES and privacy == "private")
    expires = value.get("expires")
    if expires is not None:
        require(_date(expires) > datetime.now(timezone.utc))
    task = _task(project) if scope == "task" else None
    if scope == "task":
        require(task)
    source = None
    if kind in ("allow", "deny"):
        require(scope in ("task", "workspace") and _labels(value.get("actions")) and _labels(value.get("data")))
        require("subject" not in value and "setting" not in value)
        target = _resolved_target(value.get("target"), records or [], owner_verified=owner_verified)
        source = _source(value.get("source"))
        actions, data = value["actions"], value["data"]
        subject = setting = None
    else:
        require(_label(value.get("subject")) and _label(value.get("setting")))
        require(not any(key in value for key in ("target", "source", "actions", "data")))
        target, actions, data = None, [], []
        subject, setting = value["subject"], value["setting"]
    result = {"id": record_id or uuid4().hex, "version": version, "kind": kind, "scope": scope,
              "privacy": privacy, "status": "active", "created": created or _time(), "expires": expires,
              "target": target, "actions": actions, "data": data, "subject": subject,
              "setting": setting, "task": task}
    if kind in ("allow", "deny"):
        if source is None:
            _fail()
        result["source"] = source
    _record(result, "global" if scope in ("user", "host") else "workspace")
    return result


def _summary(record: dict) -> dict:
    return {"id": record["id"], "version": record["version"], "kind": record["kind"],
            "scope": record["scope"], "privacy": record["privacy"], "status": record["status"],
            "alias": record["target"]["alias"] if record["target"] else record["subject"],
            "expires": record["expires"]}


def _live(record: dict) -> bool:
    return record["status"] == "active" and (record["expires"] is None
            or _date(record["expires"]) > datetime.now(timezone.utc))


def list_agreements(*, include_inactive: bool = False) -> dict:
    with _access() as (project, directory, workspace, global_name):
        local, global_store = _all(directory, workspace, global_name)
        task = (_task(project) if not include_inactive
                and any(r["scope"] == "task" and _live(r) for r in local["records"]) else None)
        entries = [_summary(r) for r in local["records"] + global_store["records"]
                   if include_inactive or (_live(r) and (r["scope"] != "task" or r["task"] == task))]
        return {"status": "available", "agreements": entries[:64], "truncated": len(entries) > 64}


def _decision(operation: object, records: list[dict], project: Identity, *, owner_verified: bool) -> dict:
    if not isinstance(operation, dict):
        _fail()
    require(set(operation) == {"target", "source", "action", "data"})
    require(_label(operation["action"]) and _label(operation["data"]))
    requested = _resolved_target(operation["target"], records, owner_verified=owner_verified)
    source = _source(operation["source"])
    matches, expired = [], []
    uncertain = []
    task_loaded = False
    task = None
    for record in records:
        if record["kind"] not in ("allow", "deny") or record["status"] != "active":
            continue
        target = record["target"]
        if operation["action"] not in record["actions"] or operation["data"] not in record["data"]:
            continue
        deny = record["kind"] == "deny"
        if target["type"] != requested["type"]:
            continue
        if deny:
            if target["type"] == "remote-directory":
                # Offline we cannot disambiguate remote symlinks or host
                # aliases, including one machine using different host keys.
                # The same key is denied; any other key is uncertain and
                # cannot be used to bypass an overlapping restriction.
                same_target = target["host_key"] == requested["host_key"]
                target_changed = not same_target
            else:
                same_target = target["identity"] == requested["identity"]
                target_changed = not same_target and (target["alias"] == requested["alias"]
                                                       or target["path"] == requested["path"])
            if not same_target and not target_changed:
                continue
        else:
            if target["alias"] != requested["alias"]:
                continue
            target_changed = target != requested
        recorded_source = record.get("source")
        if recorded_source is None:
            if not deny:
                continue
            source_changed = False  # A legacy deny is not narrowed by missing evidence.
        elif deny:
            same_source = recorded_source["identity"] == source["identity"]
            source_changed = not same_source and recorded_source["path"] == source["path"]
            if not same_source and not source_changed:
                continue
        else:
            source_changed = recorded_source["path"] == source["path"] and recorded_source != source
            if recorded_source != source and not source_changed:
                continue
        live = _live(record)
        if not live:
            if not target_changed and not source_changed:
                if record["scope"] == "task" and not task_loaded:
                    try:
                        task = _task(project)
                    except (OSError, ValueError, TypeError, KeyError, RecursionError):
                        task = None
                    task_loaded = True
                if record["scope"] != "task" or task == record["task"]:
                    expired.append(record)
            continue
        if record["scope"] == "task":
            if not task_loaded:
                try:
                    task = _task(project)
                except (OSError, ValueError, TypeError, KeyError, RecursionError):
                    task = None
                task_loaded = True
            if task is None:
                uncertain.append("task_identity_unavailable")
                continue
            if task != record["task"]:
                continue
        if target_changed or source_changed:
            uncertain.append("target_identity_changed" if target_changed else "source_identity_changed")
            continue
        matches.append(record)
    denied = [r["id"] for r in matches if r["kind"] == "deny"]
    allowed = [r["id"] for r in matches if r["kind"] == "allow"]
    if denied:
        return {"status": "denied", "reason": "explicit_restriction", "agreement_ids": denied}
    if uncertain:
        return {"status": "unavailable", "reason": uncertain[0], "agreement_ids": []}
    if allowed:
        # A check is advisory, but must not approve a replacement that occurred
        # while records were being evaluated. Callers still recheck before use.
        if _resolved_target(operation["target"], records, owner_verified=owner_verified) != requested:
            return {"status": "unavailable", "reason": "target_identity_changed", "agreement_ids": []}
        if _source(operation["source"]) != source:
            return {"status": "unavailable", "reason": "source_identity_changed", "agreement_ids": []}
        if task_loaded and _task(project) != task:
            return {"status": "unavailable", "reason": "task_identity_changed", "agreement_ids": []}
        return {"status": "allowed", "reason": "covered", "agreement_ids": allowed}
    if expired:
        return {"status": "expired", "reason": "expired", "agreement_ids": [r["id"] for r in expired]}
    return {"status": "missing", "reason": "no_matching_agreement", "agreement_ids": []}


def check(value: object) -> dict:
    if not isinstance(value, dict):
        _fail()
    require(set(value) == {"operations"} and isinstance(value["operations"], list)
            and 0 < len(value["operations"]) <= 64)
    with _access() as (project, directory, workspace, global_name):
        local, _ = _all(directory, workspace, global_name)
        decisions = []
        for operation in value["operations"]:
            try:
                decisions.append(_decision(operation, local["records"], project,
                                           owner_verified=local["schema"] == 2))
            except (OSError, ValueError, TypeError, KeyError, RecursionError):
                decisions.append({"status": "unavailable", "reason": "identity_or_input_unavailable", "agreement_ids": []})
        states = {item["status"] for item in decisions}
        status = next(iter(states)) if len(states) == 1 else "partial"
        return {"status": status, "operations": decisions, "platform_approval": "required"}


def _clear_result(status: str) -> dict:
    return {"status": status, "scope": "verified_current_copy_only",
            "current_copy_audit_retained": False, "other_copies_and_global_retained": True,
            "previous_copy_records_may_remain": True,
            "limitation": "Records from replaced or expired copies cannot be safely attributed or cleared."}


def manage(action: str, value: object) -> dict:
    if not isinstance(value, dict):
        _fail()
    clear_copy = None
    # Reject unsupported inputs before creating a personal store.
    if action in ("add", "update"):
        candidate = value
        if action == "update":
            require(set(value) == {"id", "version", "agreement"})
            candidate = value["agreement"]
        requested = candidate.get("target") if isinstance(candidate, dict) else None
        if isinstance(requested, dict) and requested.get("type") == "local-only":
            with _access() as (project, directory, workspace, global_name):
                local, _ = _all(directory, workspace, global_name)
                _new(candidate, project, records=local["records"], owner_verified=local["schema"] == 2)
        else:
            project, _ = _identity()
            _new(candidate, project)
    elif action == "clear":
        require(not value)
        with _access() as (project, directory, workspace, global_name):
            clear_copy = (project, workspace)
            local, _ = _all(directory, workspace, global_name)
            if _pending(directory, workspace):
                return {"status": "unavailable", "reason": "local_input_pending"}
            if directory is None or not inspect_path(directory / workspace, directory=False, private=True):
                return _clear_result("no_current_records")
            if local["schema"] != 2:
                return {"status": "unavailable", "reason": "workspace_ownership_unverifiable",
                        "other_copies_and_global_retained": True,
                        "previous_copy_records_may_remain": True}
    with _access(write=True) as (project, directory, workspace, global_name):
        if directory is None:
            _fail()
        if action == "clear":
            require((project, workspace) == clear_copy)
        path = directory / workspace
        before = inspect_path(path, directory=False, private=True) if action == "clear" else None
        local, global_store = _all(directory, workspace, global_name)
        if action == "clear":
            require(not value)
            if _pending(directory, workspace):
                return {"status": "unavailable", "reason": "local_input_pending"}
            if before is None:
                return _clear_result("no_current_records")
            if local["schema"] != 2:
                return {"status": "unavailable", "reason": "workspace_ownership_unverifiable",
                        "other_copies_and_global_retained": True,
                        "previous_copy_records_may_remain": True}
            after = inspect_path(path, directory=False, private=True)
            require(after and (before.st_dev, before.st_ino) == (after.st_dev, after.st_ino))
            current_project, current_key = _identity()
            require((current_project, f"workspace-{current_key}.json") == clear_copy)
            path.unlink()
            return _clear_result("cleared")
        if action == "add":
            record = _new(value, project, records=local["records"], owner_verified=local["schema"] == 2)
            store = global_store if record["scope"] in ("user", "host") else local
            name = global_name if store is global_store else workspace
            store["records"].append(record)
            event = "created"
        else:
            require(set(value) == ({"id", "version", "agreement"} if action == "update" else {"id", "version"}))
            require(isinstance(value["id"], str) and _ID.fullmatch(value["id"])
                    and type(value["version"]) is int and value["version"] > 0)
            found = [(store, r) for store in (local, global_store) for r in store["records"] if r["id"] == value["id"]]
            require(len(found) == 1)
            store, previous = found[0]
            require(previous["status"] == "active" and previous["version"] == value["version"])
            name = global_name if store is global_store else workspace
            if action == "revoke":
                previous["status"] = "revoked"
                previous["version"] += 1
                record, event = previous, "revoked"
            else:
                require(action == "update")
                record = _new(value["agreement"], project, record_id=previous["id"],
                              version=previous["version"] + 1, created=previous["created"],
                              records=local["records"], owner_verified=local["schema"] == 2)
                require((record["scope"] in ("user", "host")) == (store is global_store))
                store["records"][store["records"].index(previous)] = record
                event = "updated"
        store["events"].append({"id": record["id"], "event": event, "time": _time(), "version": record["version"]})
        _publish(directory, name, store)
        return {"status": event, "agreement": _summary(record), "storage": "~/.heap/agreements/",
                "visibility": "current local user", "revocation": "heap agreement revoke --json"}


def inspect(action: str, value: object) -> dict:
    if not isinstance(value, dict):
        _fail()
    require(set(value) == {"id"} and isinstance(value["id"], str) and _ID.fullmatch(value["id"]))
    with _access() as (_, directory, workspace, global_name):
        local, global_store = _all(directory, workspace, global_name)
        matches = [(store, r) for store in (local, global_store) for r in store["records"] if r["id"] == value["id"]]
        require(len(matches) == 1)
        store, record = matches[0]
        if action == "history":
            return {"status": "available", "events": [e for e in store["events"] if e["id"] == value["id"]]}
        result = _summary(record)
        if record["kind"] in ("allow", "deny"):
            result.update(actions=record["actions"], data=record["data"])
        else:
            result.update(subject=record["subject"], setting=record["setting"])
        return {"status": "available", "agreement": result}
