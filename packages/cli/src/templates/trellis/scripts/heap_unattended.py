"""Offline approval and checkpoint ledger. No task or project code is run."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import socket
import stat
import sys
import tempfile
import time
import unicodedata
import uuid
from datetime import datetime

# `python -IS heap_unattended.py` remains a supported standalone Shared entry.
if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import private_runtime as private

ACTIONS = ("plan", "implement", "verify", "commit", "archive")
INVALID = "Invalid input or unsafe state. Use short, non-secret single-line values."
PRIVATE_RECOVERY = (
    "Private checkpoint or publication marker is missing or unsafe. "
    "Preserve the state and restore or reconcile the records before retrying."
)
PRIVATE_INTERRUPTED = (
    "Private checkpoint publication was interrupted or may have succeeded. "
    "Preserve markers, records and staged files; restore or reconcile before retrying."
)
SECRET = re.compile(
    r"""(?:password|passwd|token|secret|pwd|passphrase|api[_-]?key|authorization|cookie|credential|private[_ -]?key)\s*["']?\s*[:=]"""
    r"|(?:bearer|basic)\s|://[^/\s]*@|glpat-|xox[baprs]-|gh[pousr]_|github_pat_"
    r"|(?a:\bsk-[a-z0-9_-]{8,}|AKIA[A-Z0-9]{16}|-----BEGIN|eyJ[\w-]+\.)",
    re.I,
)


class SafeError(ValueError):
    """A diagnostic constructed without filesystem paths or input contents."""


def check(ok, message=INVALID):
    if not ok:
        raise SafeError(message)


def now():
    return time.time_ns() // 1_000_000


def encode(data, pretty=False):
    return json.dumps(
        data,
        ensure_ascii=False,
        allow_nan=False,
        indent=2 if pretty else None,
        separators=None if pretty else (",", ":"),
    )


def digest(data):
    return hashlib.sha256(encode(data).encode()).hexdigest()


def string(value):
    check(isinstance(value, str))
    return value


def note(value):
    value = string(value).strip()
    check(value and len(value.encode("utf-16-le")) <= 1024 and not SECRET.search(value))
    check(all(unicodedata.category(c) not in ("Cc", "Cf") for c in value))
    return value


def dirname(value):
    name = note(value)
    check(
        name.lower() != "archive"
        and not name.startswith(".")
        and not name.endswith(".")
    )
    check(all(c.isalnum() or c in "_.-" for c in name))
    return name


def normalize(value):
    return dirname(re.sub(r"^(?:\./)?\.heap/tasks/", "", value).removesuffix("/"))


def timestamp(value):
    match = re.fullmatch(
        r"(\d{4}-\d\d-\d\dT\d\d:\d\d)(:\d\d)?(?:\.(\d+))?(Z|[+-]\d\d:[0-5]\d)",
        string(value),
        re.ASCII,
    )
    check(match)
    base, seconds, fraction, zone = match.groups()
    check(seconds or not fraction)
    try:
        dt = datetime.fromisoformat(
            base + (seconds or ":00") + ("+00:00" if zone == "Z" else zone)
        )
        return int(dt.timestamp()) * 1000 + int(((fraction or "") + "000")[:3])
    except (ValueError, OverflowError, OSError):
        raise SafeError(INVALID) from None


def number(value):
    check(type(value) in (int, float) and math.isfinite(value))
    return int(value) if int(value) == value else value


def count(value):
    check(type(value) is int and 0 <= value <= 2**53 - 1)
    return value


def boolean(value):
    check(type(value) is bool)
    return value


def choice(*options):
    def parse(value):
        check(value in options)
        return value

    return parse


def array(parse):
    def validate(values):
        check(isinstance(values, list))
        return [parse(value) for value in values]

    return validate


def fields(schema, *, strict=True):
    """Rebuild in the original schema order for JSON.stringify checksums."""

    def parse(value):
        check(isinstance(value, dict))
        result = {}
        for key, validate in schema.items():
            name = key.rstrip("?")
            if name in value:
                result[name] = validate(value[name])
            else:
                check(key.endswith("?"))
        check(not strict or len(result) == len(value))
        return result

    return parse


action = choice(*ACTIONS)
mode_value = choice("development", "learning", "discussion", "creative")


def input_digest(value):
    check(re.fullmatch(r"(?:git|manual):[0-9a-f]{64}", string(value)), "Invalid verification input digest")
    return value


def outcome_digest(value):
    check(value == "development" or re.fullmatch(r"[0-9a-f]{64}", string(value)),
          "Invalid mode evidence digest")
    return value


def revision_value(value):
    check(isinstance(value, str) and (value in ("manual", "unborn")
          or re.fullmatch(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", value)),
          "Invalid verification baseline")
    return value


def schemas(version):
    done_fields = dict(action=action, evidence=note, time=number, **{"testing?": string})
    claim_fields = dict(action=action, time=number, baseline=number)
    if version == 2:
        done_fields.update({"input?": input_digest, "mode?": mode_value, "outcome?": outcome_digest,
                            "revision?": revision_value,
                            "testingSource?": choice("task", "project", "default"), "legacy?": boolean})
        claim_fields.update({"input?": input_digest, "mode?": mode_value,
                             "revision?": revision_value, "legacy?": boolean})
    done = fields(done_fields)
    claim = fields(claim_fields)
    item_fields = {
        "dir": dirname,
        "id": note,
        "identity": string,
        "dependencies": array(dirname),
        "done": array(done),
        "claim?": claim,
        "blocked?": note,
        "failures": count,
    }
    if version == 2:
        item_fields["previousVerify?"] = array(done)
    return fields(item_fields)


event = fields({"operation": note, "time": number, "dir?": dirname, "evidence?": note})


def batch_schema(version):
    return fields({
        "version": count,
        "batch": string,
        "root": note,
        "host": note,
        "privateMode": boolean,
        "environment?": note,
        "scope": note,
        "source": note,
        "expires?": number,
        "retries": count,
        "allow": array(action),
        "tasks": array(schemas(version)),
        "revoked?": note,
        "event": event,
        "ownerProject?": string,
        "ownerCopy?": string,
    })


def validate(value):
    check(isinstance(value, dict) and type(value.get("version")) is int
          and value["version"] in (1, 2), "Unsupported checkpoint version")
    state = batch_schema(value["version"])(value)
    check(("ownerProject" in state) == ("ownerCopy" in state))
    check(
        state["allow"]
        and state["tasks"]
        and state["retries"] <= 10
    )
    if state["version"] == 2:
        check(state["allow"] == [action for action in ACTIONS if action in state["allow"]])
        for task in state["tasks"]:
            completed = [entry["action"] for entry in task["done"]]
            check(completed == state["allow"][:len(completed)])
            active = task.get("claim", {})
            if active:
                next_action = state["allow"][len(completed)] if len(completed) < len(state["allow"]) else None
                check(active["action"] == next_action or (
                    active["action"] == "verify" and "verify" in completed
                    and next_action in ("commit", "archive")
                ))
            if active:
                keys = ("input", "mode", "revision")
                if active["action"] == "verify":
                    if active.get("legacy") is True:
                        check(not any(key in active for key in keys))
                    else:
                        check("legacy" not in active and all(key in active for key in keys))
                        check((active["revision"] == "manual") == active["input"].startswith("manual:"))
                else:
                    check("legacy" not in active and not any(key in active for key in keys))
            for entry in task["done"] + task.get("previousVerify", []):
                keys = ("input", "mode", "outcome", "revision", "testingSource")
                if entry["action"] == "verify" and entry.get("legacy") is True:
                    check(not any(key in entry for key in keys))
                elif entry["action"] == "verify":
                    check("legacy" not in entry and all(key in entry for key in keys) and "testing" in entry)
                    check(re.fullmatch(r"(?:normal|focused|skip):(?:passed|skipped):[0-9a-f]{64}", entry["testing"]))
                    check(not entry["testing"].startswith(("normal:skipped:", "focused:skipped:")))
                    check((entry["mode"] == "development") == (entry["outcome"] == "development"))
                    check((entry["revision"] == "manual") == entry["input"].startswith("manual:"))
                else:
                    check("legacy" not in entry and not any(key in entry for key in keys))
            check(all(entry["action"] == "verify" for entry in task.get("previousVerify", [])))
    check(
        re.fullmatch(
            r"(?:[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}|0{8}-0{4}-0{4}-0{4}-0{12}|f{8}-f{4}-f{4}-f{4}-f{12})",
            state["batch"],
            re.I,
        )
    )
    return state


def info(path):
    try:
        return path.lstat()
    except FileNotFoundError:
        return None


def directory(path):
    meta = info(path)
    check(
        meta and stat.S_ISDIR(meta.st_mode) and not getattr(meta, "st_reparse_tag", 0),
        "Missing or unsafe directory",
    )
    return f"{meta.st_dev}-{meta.st_ino}"


def file_identity(meta):
    return (meta.st_dev, meta.st_ino, meta.st_mode, meta.st_nlink, meta.st_size,
            meta.st_mtime_ns, meta.st_ctime_ns)


def read(path):
    meta = info(path)
    check(
        meta and stat.S_ISREG(meta.st_mode) and meta.st_nlink == 1,
        "Missing or unsafe file",
    )
    fd = os.open(
        path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    )
    with os.fdopen(fd, "rb") as stream:
        actual = os.fstat(fd)
        check(
            os.path.samestat(meta, actual) and actual.st_nlink == 1,
            "Missing or unsafe file",
        )
        content = stream.read()
        check(file_identity(actual) == file_identity(os.fstat(stream.fileno())),
              "File changed while reading")
        return content.decode("utf8")


def record(path):
    raw = read(path)
    try:
        return json.loads(raw, parse_constant=lambda _: check(False))
    except (ValueError, RecursionError):
        raise SafeError("Invalid JSON record") from None


class Store:
    def __init__(self, create, project=None, *, verify_binding=True):
        self.project = project or private.identity
        self.verify_binding = verify_binding
        self.root = Path.cwd()
        self.parents = {}
        self.current = None
        self.previous = None
        self.markers = {}
        if self.project:
            self.private_store(create)
            return
        self.legacy = self.root / ".trellis"
        check(
            not info(self.legacy),
            "Legacy or dual project. Explicit migration required.",
        )
        self.heap = self.root / ".heap"
        runtime = self.heap / ".runtime"
        self.folder = runtime / "unattended"
        for path in (self.heap, runtime, self.folder):
            if create and path != self.heap and not info(path):
                try:
                    path.mkdir(mode=0o700)
                except FileExistsError:
                    pass
            self.parents[path] = directory(path)
        files = sorted(
            p.name for p in self.folder.iterdir() if p.name.endswith(".json")
        )
        check(
            all(name == f"{i:012}.json" for i, name in enumerate(files, 1)),
            "Missing or unexpected checkpoint",
        )
        self.target = self.folder / f"{len(files) + 1:012}.json"
        if files:
            last = fields(dict(state=validate, checksum=string))(
                record(self.folder / files[-1])
            )
            check(digest(last["state"]) == last["checksum"], "Damaged checkpoint")
            self.current = last["state"]

    def private_store(self, create):
        from common.identity_files import inspect_path
        from common.identity_registry import home, valid_id

        project = self.project
        check(project.status == "private" and valid_id(project.project_id)
              and valid_id(project.copy_id), "Invalid private project identity")
        self.root = project.business_root
        self.heap = project.knowledge_root
        base = home()
        state = project.state_root.parent
        self.folder = state / "unattended"
        check(project.state_root.name != self.folder.name, "Invalid private state")
        # A registered but uninitialized copy can be detached without creating state.
        for path in (base, base / "projects", state.parent, state):
            meta = inspect_path(path, private=True)
            if not meta:
                check(not create, "Private project is not initialized")
                return
            self.parents[path] = directory(path)
        if create and not info(self.folder):
            self.unchanged()
            if os.name == "posix" and os.mkdir in os.supports_dir_fd:
                fd = self.open_directory(state)
                try:
                    try:
                        os.mkdir(self.folder.name, 0o700, dir_fd=fd)
                    except FileExistsError:
                        pass
                finally:
                    os.close(fd)
            else:
                try:
                    self.folder.mkdir(mode=0o700)
                except FileExistsError:
                    pass
        try:
            meta = inspect_path(self.folder, private=True)
        except (OSError, ValueError):
            raise SafeError(PRIVATE_RECOVERY) from None
        if not meta:
            return
        self.parents[self.folder] = directory(self.folder)
        self.unchanged()
        if os.name == "posix" and os.open in os.supports_dir_fd:
            fd = self.open_directory(self.folder)
            try:
                self.load_private(os.listdir(fd), fd)
            finally:
                os.close(fd)
        else:
            self.load_private([p.name for p in self.folder.iterdir()], None)
        self.unchanged()

    def open_directory(self, path):
        flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
        fd = os.open(path, flags)
        actual = os.fstat(fd)
        if not stat.S_ISDIR(actual.st_mode) or f"{actual.st_dev}-{actual.st_ino}" != self.parents[path]:
            os.close(fd)
            raise SafeError("Private state changed. Preserve it and inspect the original copy.")
        return fd

    def load_private(self, names, fd):
        from common.identity_files import inspect_path

        files = sorted(name for name in names if name.endswith(".json"))
        markers = sorted(name for name in names if name.endswith(".marker"))
        check(all(name == f"{i:012}.json" for i, name in enumerate(files, 1))
              and markers == [f"{i:012}.marker" for i in range(1, len(files) + 1)],
              PRIVATE_RECOVERY)
        for name in markers:
            try:
                meta = inspect_path(self.folder / name, directory=False, private=True)
                check(meta and meta.st_size == 0, PRIVATE_RECOVERY)
                if fd is not None:
                    check(file_identity(meta) == file_identity(os.stat(name, dir_fd=fd, follow_symlinks=False)),
                          PRIVATE_RECOVERY)
                self.markers[name] = file_identity(meta)
            except (OSError, ValueError):
                raise SafeError(PRIVATE_RECOVERY) from None
        self.target = self.folder / f"{len(files) + 1:012}.json"
        if not files:
            return
        from common.identity_registry import unique, valid_id

        name = files[-1]
        try:
            meta = inspect_path(self.folder / name, directory=False, private=True)
            check(meta, PRIVATE_RECOVERY)
            flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
            opened = os.open(name if fd is not None else self.folder / name, flags, **({"dir_fd": fd} if fd is not None else {}))
            with os.fdopen(opened, "rb") as stream:
                actual = os.fstat(stream.fileno())
                check(os.path.samestat(meta, actual) and actual.st_nlink == 1, PRIVATE_RECOVERY)
                raw = stream.read().decode("utf8")
                check(file_identity(actual) == file_identity(os.fstat(stream.fileno())), PRIVATE_RECOVERY)
        except (OSError, ValueError):
            raise SafeError(PRIVATE_RECOVERY) from None
        try:
            last = fields(dict(state=validate, checksum=string))(
                json.loads(raw, object_pairs_hook=unique, parse_constant=lambda _: check(False))
            )
        except (ValueError, RecursionError):
            raise SafeError("Invalid private checkpoint. Preserve it for recovery.") from None
        state = last["state"]
        try:
            owner_valid = valid_id(state.get("ownerCopy"))
        except ValueError:
            raise SafeError(PRIVATE_RECOVERY) from None
        check(digest(state) == last["checksum"] and state.get("privateMode")
              and state.get("ownerProject") == self.project.project_id
              and owner_valid, PRIVATE_RECOVERY)
        self.current = state
        self.previous = (name, file_identity(actual))

    def unchanged(self):
        if self.project:
            from common.identity_files import inspect_path
            from common.project_identity import probe

            check(all(inspect_path(p, private=True) and directory(p) == identity
                      for p, identity in self.parents.items()), "Private state changed")
            try:
                for name, expected in self.markers.items():
                    meta = inspect_path(self.folder / name, directory=False, private=True)
                    check(meta and file_identity(meta) == expected, PRIVATE_RECOVERY)
                if self.previous:
                    name, expected = self.previous
                    meta = inspect_path(self.folder / name, directory=False, private=True)
                    check(meta and file_identity(meta) == expected, PRIVATE_RECOVERY)
            except (OSError, ValueError):
                raise SafeError(PRIVATE_RECOVERY) from None
            if self.verify_binding:
                check(probe(self.root) == self.project, "Private project binding changed")
            return
        check(
            all(directory(p) == identity for p, identity in self.parents.items())
            and not info(self.legacy),
            "Project changed",
        )

    def save(self, value):
        state = validate(value)
        data = (encode(dict(state=state, checksum=digest(state))) + "\n").encode()
        self.unchanged()
        if self.project:
            if os.name == "posix" and os.open in os.supports_dir_fd and os.link in os.supports_dir_fd:
                self.save_private(data)
            else:
                self.save_private_portable(data)
            return
        # A generation is the lock. A stale writer cannot replace a winner.
        with tempfile.TemporaryDirectory(dir=self.folder) as staging:
            temp = Path(staging) / "checkpoint"
            with temp.open("xb") as out:
                out.write(data)
            self.unchanged()
            try:
                os.link(temp, self.target)
            except FileExistsError:
                raise SafeError(
                    "Checkpoint already exists. Inspect next and reconcile claims."
                ) from None
            try:
                temp.unlink()
            except OSError:
                raise SafeError(
                    f"Checkpoint published. Inspect temporary link {temp.parent.name}/{temp.name} "
                    "under the unattended checkpoint directory."
                ) from None

    def save_private(self, data):
        fd = self.open_directory(self.folder)
        name = ".checkpoint-" + uuid.uuid4().hex
        marker_name = self.target.stem + ".marker"
        staged = None
        marked = False
        confirmed = False
        try:
            flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
            with os.fdopen(os.open(name, flags, 0o600, dir_fd=fd), "wb") as out:
                out.write(data)
                out.flush()
                staged = os.fstat(out.fileno())
            self.unchanged()
            check(staged.st_nlink == 1 and staged.st_size == len(data)
                  and file_identity(staged) == file_identity(os.stat(name, dir_fd=fd, follow_symlinks=False)),
                  "Private checkpoint staging changed")
            try:
                marker_fd = os.open(marker_name, flags, 0o600, dir_fd=fd)
            except FileExistsError:
                raise SafeError(PRIVATE_RECOVERY) from None
            marked = True
            try:
                marker = os.fstat(marker_fd)
                check(stat.S_ISREG(marker.st_mode) and marker.st_nlink == 1
                      and marker.st_size == 0, PRIVATE_RECOVERY)
            finally:
                os.close(marker_fd)
            self.unchanged()
            check(file_identity(marker) == file_identity(os.stat(marker_name, dir_fd=fd, follow_symlinks=False)),
                  PRIVATE_RECOVERY)
            os.link(name, self.target.name, src_dir_fd=fd, dst_dir_fd=fd, follow_symlinks=False)
            check(os.path.samestat(staged, os.stat(self.target.name, dir_fd=fd, follow_symlinks=False)),
                  "Checkpoint publication changed. Preserve state for recovery.")
            check(file_identity(marker) == file_identity(os.stat(marker_name, dir_fd=fd, follow_symlinks=False)),
                  PRIVATE_RECOVERY)
            self.unchanged()
            confirmed = True
        except (OSError, ValueError) as exc:
            if marked:
                raise SafeError(PRIVATE_INTERRUPTED) from exc
            raise
        finally:
            try:
                if staged and (not marked or confirmed) and os.path.samestat(staged, os.stat(name, dir_fd=fd, follow_symlinks=False)):
                    os.unlink(name, dir_fd=fd)
                if confirmed:
                    target = os.stat(self.target.name, dir_fd=fd, follow_symlinks=False)
                    check(os.path.samestat(staged, target) and target.st_nlink == 1, PRIVATE_RECOVERY)
                    check(file_identity(marker) == file_identity(os.stat(marker_name, dir_fd=fd, follow_symlinks=False)),
                          PRIVATE_RECOVERY)
                    self.unchanged()
            except (OSError, ValueError):
                if marked:
                    raise SafeError(PRIVATE_INTERRUPTED) from None
            finally:
                os.close(fd)

    def save_private_portable(self, data):
        # On systems without directory-relative operations, never recursively
        # clean a staging directory reached through a possibly replaced path.
        temp = self.folder / (".checkpoint-" + uuid.uuid4().hex)
        marker_path = self.target.with_suffix(".marker")
        staged = None
        marked = False
        confirmed = False
        try:
            with temp.open("xb") as out:
                out.write(data)
                out.flush()
                staged = os.fstat(out.fileno())
            self.unchanged()
            check(staged.st_nlink == 1 and staged.st_size == len(data)
                  and file_identity(staged) == file_identity(temp.lstat()),
                  "Private checkpoint staging changed")
            flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
            try:
                marker_fd = os.open(marker_path, flags, 0o600)
            except FileExistsError:
                raise SafeError(PRIVATE_RECOVERY) from None
            marked = True
            try:
                marker = os.fstat(marker_fd)
                check(stat.S_ISREG(marker.st_mode) and marker.st_nlink == 1
                      and marker.st_size == 0, PRIVATE_RECOVERY)
            finally:
                os.close(marker_fd)
            self.unchanged()
            check(file_identity(marker) == file_identity(marker_path.lstat()), PRIVATE_RECOVERY)
            os.link(temp, self.target)
            check(os.path.samestat(staged, self.target.lstat()), "Checkpoint publication changed")
            check(file_identity(marker) == file_identity(marker_path.lstat()), PRIVATE_RECOVERY)
            self.unchanged()
            confirmed = True
        except (OSError, ValueError) as exc:
            if marked:
                raise SafeError(PRIVATE_INTERRUPTED) from exc
            raise
        finally:
            if staged and (not marked or confirmed):
                try:
                    self.unchanged()
                    meta = info(temp)
                    if meta and os.path.samestat(staged, meta):
                        temp.unlink()
                    if confirmed:
                        target = self.target.lstat()
                        check(os.path.samestat(staged, target) and target.st_nlink == 1, PRIVATE_RECOVERY)
                        check(file_identity(marker) == file_identity(marker_path.lstat()), PRIVATE_RECOVERY)
                        self.unchanged()
                except (OSError, ValueError):
                    if marked:
                        raise SafeError(PRIVATE_INTERRUPTED) from None


def inspect(heap, name, archived=False):
    tasks = heap / "tasks"
    directory(tasks)
    folder = tasks / name
    if archived:
        check(not info(folder), "Task still active")
        archive = tasks / "archive"
        directory(archive)
        matches = []
        for month in archive.iterdir():
            if re.fullmatch(r"[0-9]{4}-[0-9]{2}", month.name):
                directory(month)
                if info(month / name):
                    matches.append(month / name)
        check(len(matches) == 1, "Expected one matching archive")
        folder = matches[0]
    identity = directory(folder)
    task_id = fields(dict(id=note), strict=False)(record(folder / "task.json"))["id"]
    check(
        task_id in (name, re.sub(r"^[0-9]{2}-[0-9]{2}-", "", name)),
        "Task identity mismatch",
    )
    return task_id, identity, folder


def locate(heap, task, archived=False):
    task_id, identity, folder = inspect(heap, task["dir"], archived)
    check(task_id == task["id"] and identity == task["identity"], "Task replaced")
    return folder


def nonempty(value):
    text = string(value).strip()
    check(text)
    return text


policy = choice("normal", "focused", "skip")
entry = fields(
    dict(
        task=dirname,
        time=string,
        policy=policy,
        reason=nonempty,
        revision=nonempty,
        source=choice("task", "project", "default"),
        result=choice("passed", "failed", "skipped"),
    ),
    strict=False,
)
testing = fields({"override?": policy, "history": array(entry)}, strict=False)


def tests(heap, folder):
    file = folder / "testing.json"
    data = testing(record(file)) if info(file) else {"history": []}
    for row in data["history"]:
        timestamp(row["time"])
    config = heap / "config.yaml"
    lines = (
        [
            line
            for line in read(config).split("\n")
            if re.match(r"^\s*testing_policy\s*:", line)
        ]
        if info(config)
        else []
    )
    check(len(lines) <= 1, "Conflicting testing policy")
    project = "normal"
    if lines:
        raw = lines[0].split(":")[1].split("#")[0].strip()
        project = policy(re.sub(r"""^(['"])(.*)\1$""", r"\2", raw))
    return (
        data["history"],
        data.get("override", project),
        "task" if "override" in data else "project" if lines else "default",
    )


def verified(heap, task, folder, testing_data=None):
    history, mode, source = testing_data if testing_data is not None else tests(heap, folder)
    last = history[-1] if history else None
    check(
        last
        and last["task"] == task["dir"]
        and last["policy"] == mode
        and last["source"] == source
        and (
            last["result"] == "passed"
            or (mode == "skip" and last["result"] == "skipped")
        )
        and timestamp(last["time"]) <= now(),
        "Need matching task.py testing evidence. Only explicit skip policy permits skipped.",
    )
    active = task.get("claim")
    if active and active["action"] == "verify":
        check(
            len(history) > active["baseline"]
            and timestamp(last["time"]) >= active["time"],
            "Record fresh testing results after begin",
        )
    return mode + ":" + last["result"] + ":" + digest(history)


def task_state(folder):
    from common.task_store import task_mode

    data = record(folder / "task.json")
    check(isinstance(data, dict), "Invalid task.json. Repair it before continuing")
    status = data.get("status")
    check(status in ("planning", "in_progress", "completed"),
          "Missing or invalid task status. Repair task.json before continuing")
    try:
        return status, task_mode(data)
    except (ValueError, TypeError):
        raise SafeError("Invalid task mode. Repair task.json before continuing") from None


def require_phase(folder, step, archived=False):
    status, mode = task_state(folder)
    if archived:
        check(status == "completed", "Archived task is not completed. Reconcile the move before continuing")
    elif step == "plan":
        check(status in ("planning", "in_progress"), "Task cannot be planned in its current status")
    else:
        check(status == "in_progress", "Task has not successfully started. Review and start it before " + step)
    return mode


def mode_outcome(folder, mode):
    if mode == "development":
        return "development"
    from common.task_store import _validate_evidence

    try:
        text = read(folder / "MODE.md")
        evidence = _validate_evidence(folder, mode, text=text)
    except (ValueError, OSError):
        raise SafeError("MODE.md is missing, unsafe or incomplete") from None
    return hashlib.sha256(evidence.encode("utf-8")).hexdigest()


def verification_revision(store):
    try:
        from common.unattended_inputs import revision
        return revision_value(revision(store.root))
    except (ImportError, ValueError, OSError, TypeError, RecursionError):
        raise SafeError("Cannot determine the verification baseline. Check the Git state and matching Heap runtime") from None


def inputs(store, folder, baseline, cache):
    baseline = revision_value(baseline)
    key = (folder, baseline)
    if key not in cache:
        try:
            from common.unattended_inputs import snapshot
            value = input_digest(snapshot(store.root, store.heap, folder, baseline=baseline))
            check((baseline == "manual") == value.startswith("manual:"))
        except (ImportError, ValueError, OSError, TypeError, RecursionError):
            raise SafeError("Cannot safely compare verification inputs and commit history. Reconcile the project state") from None
        cache[key] = value
    return cache[key]


def init(store, o):
    names = list(map(normalize, o.task))
    tasks = []
    for name in names:
        task_id, identity, _ = inspect(store.heap, name)
        tasks.append(
            dict(
                dir=name,
                id=task_id,
                identity=identity,
                dependencies=[],
                done=[],
                failures=0,
            )
        )
    check(len({t["identity"] for t in tasks}) == len(tasks), "Duplicate task")
    by_name = {t["dir"]: t for t in tasks}
    for edge in o.depends:
        parts = list(map(normalize, edge.split(":")))
        check(
            len(parts) == 2 and all(p in by_name for p in parts),
            "Expected --depends task:prerequisite within batch",
        )
        by_name[parts[0]]["dependencies"].append(parts[1])
    remaining = set(names)
    while remaining:
        ready = {
            n for n in remaining if remaining.isdisjoint(by_name[n]["dependencies"])
        }
        check(ready, "Dependency cycle")
        remaining -= ready
    requested = [a.strip() for a in o.allow.split(",")]
    allow = [a for a in ACTIONS if a in requested]
    check(len(allow) == len(requested), "Unknown or duplicate action")
    optional = {}
    if o.environment is not None:
        optional["environment"] = o.environment
    if o.expires is not None:
        optional["expires"] = timestamp(o.expires)
        check(optional["expires"] > now(), "Approval expired")
    check(re.fullmatch("[0-9]|10", o.retries), "Expected 0-10 retries")
    ownership = (dict(ownerProject=store.project.project_id, ownerCopy=store.project.copy_id)
                 if store.project else {})
    return dict(
        version=2,
        batch=str(uuid.uuid4()),
        host=socket.gethostname(),
        privateMode=bool(store.project or info(store.heap / ".private")),
        root=str(store.root),
        scope=note(o.scope),
        source=note(o.source),
        **optional,
        retries=int(o.retries),
        allow=allow,
        tasks=tasks,
        event=dict(operation="init", time=now()),
        **ownership,
    )


def complete(b):
    return all(len(t["done"]) == len(b["allow"]) for t in b["tasks"])


def constraint(store, b):
    if b.get("revoked"):
        return "Revoked"
    if b["privateMode"] != bool(store.project or info(store.heap / ".private")):
        return "Private mode changed"
    if str(store.root) != b["root"] or socket.gethostname() != b["host"]:
        return "Host or project changed"
    if "expires" in b and now() >= b["expires"]:
        return "Approval expired"
    if complete(b):
        return "Complete"


def expected(b, t):
    index = len(t["done"])
    return b["allow"][index] if index < len(b["allow"]) else None


def proof(t):
    return next((d for d in t["done"] if d["action"] == "verify"), None)


def stale_proof(store, t, folder, mode, cache):
    prior = proof(t)
    if not prior or not all(key in prior for key in
                            ("testing", "input", "mode", "outcome", "revision", "testingSource")):
        return "Legacy verification record lacks sealed evidence or a baseline"
    if prior["mode"] != mode:
        return "Task mode changed since verification"
    testing_data = tests(store.heap, folder)
    _, policy, source = testing_data
    if prior["testing"].split(":", 1)[0] != policy or prior["testingSource"] != source:
        return "Testing policy or its source changed since verification"
    try:
        current_testing = verified(store.heap, t, folder, testing_data)
    except ValueError:
        return "Testing evidence changed since verification"
    if prior["testing"] != current_testing:
        return "Testing evidence changed since verification"
    try:
        outcome = mode_outcome(folder, mode)
    except ValueError:
        return "Mode outcome is missing, unsafe or incomplete"
    if prior["outcome"] != outcome:
        return "Mode outcome changed since verification"
    if prior["input"] != inputs(store, folder, prior["revision"], cache):
        return "Verification inputs or committed content changed"
    return None


def gate(store, b, t, cache, *, check_delivery=True):
    heap = store.heap
    step = expected(b, t)
    if not step:
        return None, None
    if t["failures"] > b["retries"]:
        return None, "Retries exhausted. New approval required: " + t.get(
            "blocked", "undefined"
        )
    if t.get("blocked"):
        return None, t["blocked"]
    if any(
        not any(
            x["dir"] == dep and len(x["done"]) == len(b["allow"]) for x in b["tasks"]
        )
        for dep in t["dependencies"]
    ):
        return None, "Waiting for prerequisites"
    try:
        if t.get("claim", {}).get("action") == "archive":
            return None, "Check archive destination and finish confirmed move. Never repeat blindly"
        folder = locate(heap, t)
        if "claim" in t:
            return None, "Reconcile in-flight effects before finish or fail"
        mode = require_phase(folder, step)
        if step == "verify":
            tests(heap, folder)
        if check_delivery and step in ("commit", "archive"):
            stale = stale_proof(store, t, folder, mode, cache)
            if stale:
                if "verify" in b["allow"]:
                    if any("claim" in item for item in b["tasks"]):
                        return None, stale + ". Reconcile outstanding claims before reverifying"
                    return "verify", stale
                return None, stale + ". Verify is not authorized; renew scope before delivery"
        if check_delivery and store.project and step == "commit":
            from common.identity_files import git_directory

            if not git_directory(store.root):
                return None, "No Git repository in this private copy. Commit is unavailable."
    except SafeError as exc:
        return None, str(exc)
    except (ValueError, OSError, OverflowError, RecursionError, ImportError, TypeError):
        return None, "Cannot inspect task or verification inputs safely. Reconcile before continuing"
    return step, None


def busy(heap, t):
    if "claim" not in t or "blocked" in t:
        return False
    try:
        locate(heap, t)
        return True
    except (ValueError, OSError, OverflowError):
        return False


def report(store, b, cache=None):
    cache = {} if cache is None else cache
    stop = constraint(store, b)
    active = not stop and any(busy(store.heap, t) for t in b["tasks"])
    blocked = []
    recommendation = None
    recommendation_reason = None
    if not stop:
        for task in b["tasks"]:
            # Only the next candidate needs an input scan. Later tasks are
            # checked when they reach the front of the approved queue.
            step, reason = gate(store, b, task, cache,
                                check_delivery=not active and recommendation is None)
            if reason and not step:
                blocked.append(dict(dir=task["dir"], reason=reason))
            elif step and not active and recommendation is None:
                recommendation = dict(dir=task["dir"], action=step)
                recommendation_reason = reason
        if active:
            stop = "Reconcile active claim"
        elif not recommendation:
            stop = "No eligible tasks"
    result = dict(state=b, private=bool(store.project or info(store.heap / ".private")), blocked=blocked)
    if stop:
        result["stop"] = stop
    result["next"] = recommendation
    if recommendation_reason:
        result["reason"] = recommendation_reason
    result["instructions"] = (
        "Context only. Check source, environment, scope, host permission, HANDOFF.md, ownership and actual effects. "
        "Check independence even without declared dependencies. Block conflicts and stop other work before isolating a claim. "
        "Always use --no-commit for archive and journal. Never stage private/runtime files. Skipped is not passed. "
        "Reverify stale evidence only under the original approval without repeating completed effects. "
        "Non-Git snapshots require manual review of business inputs and external changes."
    )
    return result


def advance(store, b, o, change, cache):
    stop = constraint(store, b)
    check(not stop, stop)
    name = normalize(o.dir)
    change["dir"] = name
    t = next((x for x in b["tasks"] if x["dir"] == name), None)
    check(t, "Outside approved tasks")
    step = expected(b, t)
    check(step, "Task complete")
    heap = store.heap
    if o.operation == "begin":
        candidate = report(store, b, cache)["next"]
        check(
            candidate and candidate["dir"] == name and candidate["action"] == o.action,
            "Not eligible. Inspect next and reconcile claims.",
        )
        step = candidate["action"]
        folder = locate(heap, t)
        mode = require_phase(folder, step)
        baseline = len(tests(heap, folder)[0]) if step == "verify" else 0
        t["claim"] = dict(action=step, time=change["time"], baseline=baseline)
        if step == "verify":
            revision = verification_revision(store)
            t["claim"].update(input=inputs(store, folder, revision, cache), mode=mode, revision=revision)
    elif o.operation == "block":
        check("blocked" not in t, "Already blocked")
        t["blocked"] = note(o.reason)
    elif o.operation == "resume":
        check(
            "claim" not in t
            or not any(
                x is not t and "claim" in x and "blocked" not in x for x in b["tasks"]
            ),
            "Another step active",
        )
        check(
            "blocked" in t and t["failures"] <= b["retries"],
            "Not blocked or retries exhausted",
        )
        note(o.evidence)
        del t["blocked"]
    elif o.operation == "fail":
        check("claim" in t and t["claim"]["action"] == o.action, "No matching claim")
        note(o.evidence)
        locate(heap, t)
        t["failures"] += 1
        t["blocked"] = note(o.reason)
        del t["claim"]
    elif o.operation == "finish":
        check("claim" in t and t["claim"]["action"] == o.action, "No matching claim")
        step = t["claim"]["action"]
        folder = locate(heap, t, step == "archive")
        mode = require_phase(folder, step, step == "archive")
        extra = {}
        if step == "verify":
            active = t["claim"]
            recovery = (
                "Reconcile effects, then use "
                f"`heap unattended fail {name} verify --reason <reason> --evidence <evidence>`; "
                f"use `heap unattended resume {name} --evidence <evidence>` and begin verify again "
                "only if retries and approval remain; otherwise renew approval"
            )
            check(active.get("input") and active.get("revision") and active.get("mode") == mode,
                  "Verification inputs or mode changed during verify. " + recovery)
            try:
                current = inputs(store, folder, active["revision"], cache)
            except ValueError:
                raise SafeError("Cannot confirm verification inputs. " + recovery) from None
            check(active["input"] == current,
                  "Verification inputs or mode changed during verify. " + recovery)
            testing_data = tests(heap, folder)
            extra["testing"] = verified(heap, t, folder, testing_data)
            extra.update(input=active["input"], mode=mode, outcome=mode_outcome(folder, mode),
                         revision=active["revision"], testingSource=testing_data[2])
        if step in ("commit", "archive"):
            stale = stale_proof(store, t, folder, mode, cache)
            check(not stale, (stale or "") + ". Reconcile claimed effects; never repeat commit or archive blindly")
        finished = dict(action=step, time=change["time"], evidence=note(o.evidence), **extra)
        previous = proof(t) if step == "verify" else None
        if previous:
            t.setdefault("previousVerify", []).append(previous)
            t["done"][t["done"].index(previous)] = finished
        else:
            t["done"].append(finished)
        del t["claim"]
        t.pop("blocked", None)
        if step != "verify":
            t["failures"] = 0


def upgrade_legacy(b):
    if b["version"] != 1:
        return
    for task in b["tasks"]:
        active = task.get("claim")
        if active and active["action"] == "verify" and "revision" not in active:
            active["legacy"] = True
        for entry in task["done"] + task.get("previousVerify", []):
            if entry["action"] == "verify" and "revision" not in entry:
                entry["legacy"] = True
    b["version"] = 2


def run(o):
    if private.identity and private.identity.relocated and o.operation not in ("next", "revoke"):
        raise SafeError("Project moved. Revoke any active batch in this verified copy, then run heap project relocate.")
    store = Store(o.operation == "init")
    cache = {}
    b = store.current
    foreign = bool(store.project and b and b["ownerCopy"] != store.project.copy_id)
    if foreign and (o.operation != "init" or not (complete(b) or b.get("revoked"))):
        raise SafeError("Private batch belongs to another copy. Inspect or revoke it in the original copy; preserve its state if that copy is unavailable.")
    if o.operation == "init":
        check(
            not b or complete(b) or b.get("revoked"),
            "Active batch exists. Reconcile or revoke first",
        )
        b = init(store, o)
        if store.current and any("claim" in t for t in store.current["tasks"]):
            check(o.evidence, "Reconcile revoked claims first. Provide --evidence")
    else:
        check(b, "No batch")
        if o.operation == "next":
            result = report(store, b, cache)
            store.unchanged()
            return result
        check(not b.get("revoked") and not complete(b), "Batch closed")
        b["event"] = dict(operation=o.operation, time=now())
        if o.operation == "revoke":
            b["revoked"] = note(o.reason)
        else:
            advance(store, b, o, b["event"], cache)
    if getattr(o, "evidence", None) is not None:
        b["event"]["evidence"] = o.evidence
    upgrade_legacy(b)
    store.save(b)
    return report(store, b, cache)


class UnattendedGuardError(ValueError):
    """A private lifecycle change needs explicit batch recovery."""


def guard_lifecycle(project, *, whole_project=False):
    """Called under the identity lock before a private copy can be changed."""
    try:
        store = Store(False, project, verify_binding=False)
    except (OSError, ValueError, RecursionError) as exc:
        raise UnattendedGuardError(
            "Cannot verify private batch state. Preserve it and inspect the original copy before continuing."
        ) from exc
    state = store.current
    if state and not (state.get("revoked") or complete(state)):
        if whole_project or state["ownerCopy"] == project.copy_id:
            raise UnattendedGuardError(
                "An active private batch must be reconciled and revoked in its original copy first. "
                "If the copy moved, verify its identity and revoke there. "
                "If it is unavailable, preserve the state for manual recovery."
            )


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise SafeError("Invalid unattended arguments. See `heap unattended --help`.")


def arguments(argv):
    parser = Parser(
        prog="heap unattended",
        allow_abbrev=False,
        description="Inspect and checkpoint an approved batch. External Private uses project-level state owned by the initiating copy. Never executes actions. Use only non-secret references.",
    )
    parser.add_argument(
        "--brief",
        action="store_true",
        help="Show JSON summary without the full task list",
    )
    commands = parser.add_subparsers(dest="operation", required=True)
    descriptions = {
        "init": "Start one approved batch in this project on this host",
        "next": "Read only. Check blockers and reconcile claims before acting",
        "begin": "Claim the recommended step exclusively",
        "finish": "Confirm checked effects. Verify requires a fresh task.py testing record. Archive requires the moved task.",
        "fail": "Charge one confirmed failure and pause. Never retry uncertain effects.",
        "block": "Isolate a stopped task without spending retries. Retain any claim for reconciliation.",
        "resume": "Clear resolved blocker without resetting retries or repeating claimed work",
        "revoke": "Close batch. Check outstanding effects before new approval.",
    }
    for op, description in descriptions.items():
        cmd = commands.add_parser(
            op, allow_abbrev=False, help=description, description=description
        )
        cmd.add_argument("--brief", action="store_true", default=argparse.SUPPRESS)
        if op == "init":
            cmd.add_argument(
                "--task",
                action="append",
                required=True,
                help="exact task directory, repeat in priority order",
            )
            cmd.add_argument(
                "--allow",
                required=True,
                help="comma-separated subset of plan,implement,verify,commit,archive. Commit/archive require verify",
            )
            cmd.add_argument(
                "--source", required=True, help="original approval reference"
            )
            cmd.add_argument(
                "--scope",
                required=True,
                help="boundaries, exclusions, stop conditions and specs",
            )
            cmd.add_argument(
                "--evidence",
                help="required after revoking outstanding claims. Confirm reconciled effects and exclude completed actions",
            )
            cmd.add_argument(
                "--environment", help="target alias and conventions for agent to check"
            )
            cmd.add_argument(
                "--depends", action="append", default=[], metavar="TASK:PREREQUISITE"
            )
            cmd.add_argument("--expires", help="ISO 8601 with timezone")
            cmd.add_argument("--retries", default="1", help="per step, 0-10")
        if op in ("begin", "finish", "fail", "block", "resume"):
            cmd.add_argument("dir")
        if op in ("begin", "finish", "fail"):
            cmd.add_argument("action")
        if op in ("fail", "block", "revoke"):
            cmd.add_argument("--reason", required=True)
        if op in ("finish", "fail", "resume"):
            cmd.add_argument("--evidence", required=True)
    if argv[:1] == ["help"]:
        argv = argv[1:] + ["--help"]
    if not argv:
        parser.print_help(sys.stderr)
        raise SystemExit(1)
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
    try:
        o = arguments(argv)
        result = run(o)
        if o.brief:
            state = result["state"]
            state["claims"] = [
                dict(dir=t["dir"], claim=t["claim"])
                for t in state.pop("tasks")
                if "claim" in t
            ]
        print(encode(result, pretty=not o.brief))
        return 0
    except SystemExit as exc:
        return int(exc.code or 0)
    except (UnicodeError, OverflowError, RecursionError, ImportError, TypeError):
        print(INVALID, file=sys.stderr)
    except OSError:
        print("Cannot access project or checkpoint state. Preserve it and reconcile before retrying.", file=sys.stderr)
    except SafeError as exc:
        print(exc, file=sys.stderr)
    except ValueError:
        print("Cannot validate project or checkpoint state. Preserve it and reconcile before retrying.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
