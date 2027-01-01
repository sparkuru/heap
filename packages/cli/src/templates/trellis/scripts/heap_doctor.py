#!/usr/bin/env python3
"""Read-only storage checks for identified Heap project copies.

The installed CLI invokes this module from its packaged template directory.
It treats project files and Git metadata as data and never runs project code.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass, field
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
from typing import Any
from uuid import UUID

_RUNTIME_DIRECTORY = Path(__file__).resolve().parent
sys.path.insert(0, str(_RUNTIME_DIRECTORY))

from common.identity_files import birth_ns
from common.identity_registry import home_checkout, unique
from heap import VERSION

MAX_METADATA_BYTES = 4 * 1024 * 1024
MAX_IGNORE_BYTES = 1024 * 1024
MAX_DIRECTORIES = 20000
MAX_ENTRIES_PER_DIRECTORY = 20000
MAX_DEPTH = 128
MAX_FINDINGS = 20000
VERSION_PATTERN = re.compile(r"^[0-9]+(?:\.[0-9]+){2}$")
RULE_WORKSPACE_SHARED = "workspace.shared"
RULE_WORKSPACE_PRIVATE = "workspace.private"
RULE_DEVELOPER_SHARED = "developer.shared"
RULE_LEGACY_PRIVATE = "legacy.private"
RULE_IDENTITY_PRIVATE = "identity.private"
RULE_IDENTITY_RUNTIME = "identity.runtime"
RULE_COVERAGE = "coverage.scan"
SUPPORTED_STORAGE_VERSIONS = {
    RULE_IDENTITY_RUNTIME: frozenset((VERSION,)),
    RULE_WORKSPACE_SHARED: frozenset((VERSION,)),
    RULE_DEVELOPER_SHARED: frozenset((VERSION,)),
    RULE_LEGACY_PRIVATE: frozenset((VERSION,)),
}
WORKSPACE_SHARED = ".heap/.runtime/context/WORKSPACE.md"
DEVELOPER_SHARED = ".heap/.developer"
WORKSPACE_PRIVATE_KNOWLEDGE = "knowledge/context/WORKSPACE.md"
WORKSPACE_PRIVATE_STATE = "state/context/WORKSPACE.md"
HEAP_EVIDENCE = (
    ".private", ".version", "config.yaml", "workflow.md", "scripts",
    "spec", "tasks", "workspace",
)
TRELLIS_EVIDENCE = (".private", ".version", "config.yaml", "workflow.md", "scripts")


class UnsafePath(ValueError):
    """A local path cannot be inspected without following a link."""


@dataclass
class Finding:
    status: str
    rule: str
    location: str
    observed: str
    expected: str
    recommendation: str

    def public(self, alias: str | None = None) -> dict[str, str]:
        location = self.location
        if alias and location.startswith("@PROJECT@"):
            location = alias + location[len("@PROJECT@"):]
        return {
            "status": self.status,
            "rule": self.rule,
            "location": location,
            "observed": self.observed,
            "expected": self.expected,
            "recommendation": self.recommendation,
        }


@dataclass
class Boundary:
    kind: str
    findings: list[Finding] = field(default_factory=list)


@dataclass
class Project:
    root: Path | None
    sort_key: str
    physical_key: tuple[int, int] | None
    boundaries: list[Boundary] = field(default_factory=list)
    alias: str = ""


@dataclass
class RegistryRecord:
    project: str
    copy: str
    root: Path
    identity: list[list[int]]
    marked: bool


@dataclass
class GitEvidence:
    index: bool | None
    ignored: bool | None


def _linked(info: os.stat_result) -> bool:
    reparse = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0)
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & reparse)


def _absolute(path: Path) -> Path:
    return Path(os.path.abspath(os.fspath(path)))


def _check_directory_chain(path: Path) -> None:
    """lstat every component; Path.resolve would follow the very links we reject."""
    absolute = _absolute(path)
    if not absolute.is_absolute() or ".." in absolute.parts:
        raise UnsafePath("unsafe directory")
    current = Path(absolute.anchor)
    for component in absolute.parts[1:]:
        current = current / component
        info = current.lstat()
        if _linked(info) or not stat.S_ISDIR(info.st_mode):
            raise UnsafePath("linked or non-directory component")


def _check_existing_chain(path: Path) -> bool:
    """Validate an existing path chain, returning false after the first gap."""
    absolute = _absolute(path)
    if not absolute.is_absolute() or ".." in absolute.parts:
        raise UnsafePath("unsafe directory")
    current = Path(absolute.anchor)
    for component in absolute.parts[1:]:
        current = current / component
        try:
            info = current.lstat()
        except FileNotFoundError:
            return False
        if _linked(info) or not stat.S_ISDIR(info.st_mode):
            raise UnsafePath("linked or non-directory component")
    return True


def _safe_path_info(path: Path) -> os.stat_result | None:
    if not _check_existing_chain(path.parent):
        return None
    return _lstat(path)


def _scan_directory_fd(descriptor: int) -> list[tuple[str, os.stat_result | None]]:
    scan_descriptor = os.dup(descriptor)
    try:
        with os.scandir(scan_descriptor) as iterator:
            names = sorted(entry.name for entry in iterator)
        entries: list[tuple[str, os.stat_result | None]] = []
        for name in names:
            try:
                entries.append((name, os.stat(name, dir_fd=descriptor, follow_symlinks=False)))
            except OSError:
                entries.append((name, None))
        return entries
    finally:
        try:
            os.close(scan_descriptor)
        except OSError:
            # Some supported Python builds transfer fd ownership to scandir.
            pass


def _lstat(path: Path) -> os.stat_result | None:
    try:
        return path.lstat()
    except FileNotFoundError:
        return None


def _safe_read(path: Path, limit: int) -> bytes:
    _check_directory_chain(path.parent)
    before = path.lstat()
    if _linked(before) or not stat.S_ISREG(before.st_mode) or before.st_nlink != 1:
        raise UnsafePath("unsafe metadata file")
    if before.st_size > limit:
        raise UnsafePath("metadata limit exceeded")
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0)
    flags |= getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    descriptor = os.open(path, flags)
    try:
        opened = os.fstat(descriptor)
        if not os.path.samestat(before, opened) or opened.st_nlink != 1:
            raise UnsafePath("metadata changed")
        chunks: list[bytes] = []
        remaining = limit + 1
        while remaining:
            chunk = os.read(descriptor, min(remaining, 65536))
            if not chunk:
                break
            chunks.append(chunk)
            remaining -= len(chunk)
        data = b"".join(chunks)
        after = os.fstat(descriptor)
        if (not os.path.samestat(before, after) or after.st_nlink != 1
                or after.st_ctime_ns != before.st_ctime_ns
                or after.st_mtime_ns != before.st_mtime_ns
                or after.st_size != len(data)):
            raise UnsafePath("metadata changed")
        if len(data) > limit:
            raise UnsafePath("metadata limit exceeded")
        return data
    finally:
        os.close(descriptor)


def _safe_json(path: Path, limit: int) -> Any:
    return json.loads(_safe_read(path, limit).decode("utf-8"), object_pairs_hook=unique)


def _referenced_directory(base: Path, metadata: Path) -> Path | None:
    info = _safe_path_info(metadata)
    if info is None:
        return None
    value = _safe_read(metadata, 4096).decode("utf-8").rstrip("\r\n")
    if not value or "\n" in value or "\r" in value or "\0" in value:
        raise UnsafePath("invalid Git directory reference")
    target_part = Path(value)
    target = _absolute(target_part if target_part.is_absolute() else base / target_part)
    _check_directory_chain(target)
    return target


def _git_directory(root: Path) -> Path | None:
    dot_git = root / ".git"
    info = _safe_path_info(dot_git)
    if info is None:
        return None
    if _linked(info):
        raise UnsafePath("linked Git metadata")
    if stat.S_ISDIR(info.st_mode):
        git = _absolute(dot_git)
        _check_directory_chain(git)
    elif stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
        value = _safe_read(dot_git, 4096).decode("utf-8").rstrip("\r\n")
        if not value.startswith("gitdir: ") or "\n" in value or "\r" in value:
            raise UnsafePath("invalid Git directory reference")
        target = Path(value[8:])
        git = _absolute(target if target.is_absolute() else root / target)
        _check_directory_chain(git)
    else:
        raise UnsafePath("special Git metadata")
    home_private = _absolute(Path.home() / ".heap")
    if _within(git, home_private):
        raise UnsafePath("Git metadata is inside private storage")
    return git


def _common_directory(git: Path) -> Path:
    common = _referenced_directory(git, git / "commondir")
    result = common if common is not None else git
    home_private = _absolute(Path.home() / ".heap")
    if _within(result, home_private):
        raise UnsafePath("common Git metadata is inside private storage")
    objects = _safe_path_info(result / "objects")
    if objects is not None and (_linked(objects) or not stat.S_ISDIR(objects.st_mode)):
        raise UnsafePath("unsafe common Git objects")
    return result


def _marker_id(git: Path | None) -> str | None:
    if git is None:
        return None
    marker_dir = _safe_path_info(git / "heap")
    if marker_dir is None:
        return None
    if _linked(marker_dir) or not stat.S_ISDIR(marker_dir.st_mode):
        raise UnsafePath("unsafe project marker directory")
    marker = git / "heap" / "project-id"
    info = _safe_path_info(marker)
    if info is None:
        return None
    if _linked(info) or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise UnsafePath("unsafe project marker")
    return _safe_read(marker, 4096).decode("utf-8").rstrip("\r\n")


def _identity_evidence(root: Path) -> tuple[list[list[int]], str | None]:
    identity = [list(_fingerprint(root))]
    git = _git_directory(root)
    if git is None:
        return identity, None
    head = _safe_path_info(git / "HEAD")
    if head is None or _linked(head) or not stat.S_ISREG(head.st_mode) or head.st_nlink != 1:
        raise UnsafePath("unsafe Git HEAD")
    common = _common_directory(git)
    identity.extend((list(_fingerprint(git)), list(_fingerprint(common / "objects"))))
    return identity, _marker_id(git)


def _fingerprint(path: Path) -> tuple[int, int, int]:
    _check_directory_chain(path.parent)
    info = path.lstat()
    if _linked(info) or not stat.S_ISDIR(info.st_mode) or not info.st_ino:
        raise UnsafePath("unsafe project identity")
    born = birth_ns(path, info)
    if born <= 0:
        raise UnsafePath("project identity unavailable")
    after = path.lstat()
    if not os.path.samestat(info, after) or after.st_ctime_ns != info.st_ctime_ns:
        raise UnsafePath("project changed")
    return (info.st_dev, info.st_ino, born)


def _physical_key(path: Path) -> tuple[int, int] | None:
    try:
        _check_directory_chain(path.parent)
        info = path.lstat()
        if _linked(info) or not stat.S_ISDIR(info.st_mode) or not info.st_ino:
            return None
        after = path.lstat()
        if not os.path.samestat(info, after) or after.st_ctime_ns != info.st_ctime_ns:
            return None
        return (info.st_dev, info.st_ino)
    except (OSError, ValueError, RuntimeError, OverflowError):
        return None


def _directory_readable(path: Path, info: os.stat_result) -> bool:
    if os.name == "posix" and (not info.st_mode & 0o444 or not info.st_mode & 0o111):
        return False
    try:
        return os.access(path, os.R_OK | os.X_OK)
    except OSError:
        return False


def _version_tuple(value: str) -> tuple[int, int, int] | None:
    if not VERSION_PATTERN.fullmatch(value):
        return None
    try:
        return tuple(int(part) for part in value.split("."))  # type: ignore[return-value]
    except (ValueError, OverflowError):
        return None


def _new_finding(
    status: str,
    rule: str,
    location: str,
    observed: str,
    expected: str,
    recommendation: str,
) -> Finding:
    return Finding(status, rule, location, observed, expected, recommendation)


def _coverage(location: str, observed: str, recommendation: str) -> Finding:
    return _new_finding(
        "UNKNOWN", RULE_COVERAGE, location, observed,
        "The selected scope is safely inspectable.", recommendation,
    )


def _record_gap(gaps: list[Finding], finding: Finding) -> None:
    if len(gaps) < MAX_FINDINGS:
        gaps.append(finding)
    elif not any(gap.observed == "The bounded finding limit was reached." for gap in gaps):
        gaps[-1] = _coverage(
            "<selected scope>", "The bounded finding limit was reached.",
            "Narrow the selected directory and rerun the check.",
        )


def _valid_uuid(value: object) -> bool:
    if not isinstance(value, str):
        return False
    try:
        parsed = UUID(value)
    except (ValueError, AttributeError):
        return False
    return parsed.version == 4 and str(parsed) == value


def _valid_registry(data: Any) -> list[RegistryRecord]:
    if not isinstance(data, dict) or set(data) != {"schema", "projects"}:
        raise UnsafePath("invalid registry")
    if type(data.get("schema")) is not int or data["schema"] != 1:
        raise UnsafePath("unsupported registry")
    projects = data["projects"]
    if not isinstance(projects, dict):
        raise UnsafePath("invalid registry")
    records: list[RegistryRecord] = []
    seen: set[object] = set()
    for project, copies in projects.items():
        if not _valid_uuid(project) or not isinstance(copies, dict):
            raise UnsafePath("invalid registry identity")
        for copy, record in copies.items():
            if not _valid_uuid(copy) or not isinstance(record, dict):
                raise UnsafePath("invalid registry copy")
            if set(record) != {"root", "identity", "marked"}:
                raise UnsafePath("invalid registry record")
            raw_root = record["root"]
            if not isinstance(raw_root, str) or "\0" in raw_root:
                raise UnsafePath("invalid registered root")
            root = Path(raw_root)
            if not root.is_absolute() or str(root) != raw_root or ".." in root.parts:
                raise UnsafePath("invalid registered root")
            if type(record["marked"]) is not bool:
                raise UnsafePath("invalid registry marker")
            identity = record["identity"]
            if (not isinstance(identity, list) or len(identity) not in (1, 3)
                    or (record["marked"] and len(identity) != 3)):
                raise UnsafePath("invalid registry identity")
            normalized: list[list[int]] = []
            for item in identity:
                if (not isinstance(item, list) or len(item) != 3
                        or any(type(number) is not int or number < 0 for number in item)
                        or item[1] == 0 or item[2] == 0):
                    raise UnsafePath("invalid registry fingerprint")
                normalized.append(item)
            duplicate_keys: list[object] = [copy, root, tuple(normalized[0])]
            if len(normalized) == 3:
                duplicate_keys.append(("gitdir", *normalized[1]))
            if any(key in seen for key in duplicate_keys):
                raise UnsafePath("ambiguous registry")
            seen.update(duplicate_keys)
            records.append(RegistryRecord(project, copy, root, normalized, record["marked"]))
            if len(records) > 5000:
                raise UnsafePath("registry record limit exceeded")
    return records


def _within(path: Path, root: Path) -> bool:
    try:
        path.relative_to(root)
        return True
    except ValueError:
        return False


def _read_registry(
    scope: Path, recursive: bool
) -> tuple[list[RegistryRecord], Finding | None]:
    try:
        home = Path.home()
        _check_directory_chain(home)
        base = home / ".heap"
        info = _lstat(base)
        if info is None:
            return [], None
        if _linked(info) or not stat.S_ISDIR(info.st_mode):
            raise UnsafePath("unsafe registry home")
        if home_checkout(base):
            return [], None
        registry_path = base / "registry.json"
        registry_info = _lstat(registry_path)
        if registry_info is None:
            projects = base / "projects"
            projects_info = _lstat(projects)
            if projects_info is None:
                return [], None
            raise UnsafePath("incomplete registry")
        if os.name == "posix" and (
            info.st_uid != os.geteuid() or info.st_mode & 0o077
            or registry_info.st_uid != os.geteuid() or registry_info.st_mode & 0o077
        ):
            raise UnsafePath("unsafe registry permissions")
        records = _valid_registry(_safe_json(registry_path, MAX_METADATA_BYTES))
        selected_scope = _absolute(scope)
        selected = (
            (record for record in records if _within(record.root, selected_scope))
            if recursive else
            (record for record in records if record.root == selected_scope)
        )
        return list(selected), None
    except (OSError, ValueError, RuntimeError, RecursionError, UnicodeError):
        return [], _coverage(
            "<private registry>", "The registration metadata is unavailable or invalid.",
            "Review the local Heap registry with the installed CLI before relying on Private coverage.",
        )


def _has_evidence(directory: Path, names: tuple[str, ...]) -> tuple[bool, bool]:
    """Return (candidate, unsafe) without entering metadata subdirectories."""
    try:
        info = _lstat(directory)
        if info is None:
            return False, False
        if _linked(info) or not stat.S_ISDIR(info.st_mode):
            return True, True
        for name in names:
            child = directory / name
            item = _lstat(child)
            if item is not None:
                return True, _linked(item)
        return False, False
    except OSError:
        return True, True


def _regular_optional(path: Path) -> tuple[bool, bool]:
    try:
        # lstat does not follow the leaf, but the OS resolves every parent
        # component first. Validate that chain before probing nested metadata.
        if not _check_existing_chain(path.parent):
            return False, False
        info = _lstat(path)
        if info is None:
            return False, False
        return True, _linked(info) or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
    except (OSError, ValueError, RuntimeError, OverflowError):
        return True, True


def _private_owner_mode_safe(info: os.stat_result, owner: int) -> bool:
    return (
        os.name != "posix"
        or (info.st_uid == owner and (info.st_mode & 0o077) == 0)
    )


def _private_directory_chain(paths: tuple[Path, ...]) -> tuple[bool, str | None]:
    """Validate exact selected Private roots with inspect_path(private=True) semantics.

    Missing directories are legal before private initialization. Every present
    component must be a real directory owned by the current user with no group
    or other permissions. No sibling project is enumerated.
    """
    for path in paths:
        try:
            info = _safe_path_info(path)
        except (OSError, ValueError, RuntimeError, OverflowError):
            return True, "A selected Private storage path cannot be checked without following links."
        if info is None:
            return False, None
        if _linked(info) or not stat.S_ISDIR(info.st_mode):
            return True, "A selected Private storage path is linked or is not a directory."
        if not _private_owner_mode_safe(info, os.geteuid() if os.name == "posix" else 0):
            return True, "A selected Private storage directory has unsafe ownership or permissions."
    return True, None


def _heap_candidate(root: Path, known_outputs: set[str]) -> tuple[str | None, list[str], str | None]:
    heap = root / ".heap"
    present, unsafe = _has_evidence(heap, HEAP_EVIDENCE)
    if not present:
        return None, [], None
    if unsafe:
        return "suspected", [], "Heap metadata contains a linked, special, or inaccessible marker."
    marker_path = heap / ".private"
    marker_exists, marker_unsafe = _regular_optional(marker_path)
    version_path = heap / ".version"
    version_exists, version_unsafe = _regular_optional(version_path)
    workflow_exists, workflow_unsafe = _regular_optional(heap / "workflow.md")
    receipt_path = heap / "scripts" / "runtime.json"
    receipt_exists, receipt_unsafe = _regular_optional(receipt_path)
    if marker_unsafe or version_unsafe or workflow_unsafe or receipt_unsafe:
        return "suspected", [], "Heap marker metadata is unsafe or unreadable."
    if not version_exists:
        return "suspected", [], "A Heap marker is present but its version cannot be verified."
    try:
        version = _safe_read(version_path, 128).decode("utf-8").strip()
    except (OSError, ValueError, UnicodeError):
        return "suspected", [], "A Heap version marker is invalid or unreadable."
    rule = RULE_LEGACY_PRIVATE if marker_exists else RULE_IDENTITY_RUNTIME
    if version not in SUPPORTED_STORAGE_VERSIONS[rule]:
        return "suspected", [], "The Heap version is not verified for current storage rules."
    if _version_tuple(version) is None:
        return "suspected", [], "The Heap version is unsupported by this installed CLI."
    receipt_version: str | None = None
    if receipt_exists:
        try:
            receipt = _safe_json(receipt_path, MAX_METADATA_BYTES)
            if (not isinstance(receipt, dict) or type(receipt.get("schema")) is not int
                    or receipt["schema"] != 1 or not isinstance(receipt.get("files"), dict)
                    or not isinstance(receipt.get("version"), str)):
                return "suspected", [], "The installed runtime receipt is invalid."
            receipt_version = receipt["version"]
        except (OSError, ValueError, UnicodeError, RecursionError):
            return "suspected", [], "The installed runtime receipt is invalid or unreadable."
        if _version_tuple(receipt_version) is None or receipt_version != version:
            return "suspected", [], "Heap version markers do not agree."
    elif not workflow_exists:
        return "suspected", [], "No independent initialized Heap artifact is available."

    if not marker_exists:
        return "shared", [], None
    if not known_outputs:
        return "suspected", [], "The generated-output allowlist is unavailable."
    try:
        marker = _safe_json(marker_path, 64 * 1024)
    except (OSError, ValueError, UnicodeError, RecursionError):
        return "suspected", [], "The generated-output marker is invalid or unreadable."
    if not isinstance(marker, list) or len(marker) > 2048:
        return "suspected", [], "The generated-output marker is invalid."
    outputs: list[str] = []
    for item in marker:
        if (not isinstance(item, str) or item not in known_outputs
                and item.removesuffix(".new") not in known_outputs):
            return "suspected", [], "The generated-output marker contains an unknown entry."
        path = Path(item)
        if (path.is_absolute() or not path.parts or ".." in path.parts
                or any(part in ("", ".") for part in path.parts)):
            return "suspected", [], "The generated-output marker contains an unsafe entry."
        outputs.append(item)
    return "legacy-private", outputs, None


def _project_for(
    projects: list[Project],
    root: Path | None,
    physical_key: tuple[int, int] | None,
    sort_key: str,
) -> Project:
    if physical_key is not None:
        for project in projects:
            if project.physical_key == physical_key:
                return project
    project = Project(root, sort_key, physical_key)
    projects.append(project)
    return project


def _candidate_group(projects: list[Project], root: Path) -> Project:
    key = _physical_key(root)
    return _project_for(projects, root if key else None, key, str(root))


def _walk_candidates(
    scope: Path,
    recursive: bool,
    projects: list[Project],
    gaps: list[Finding],
    known_outputs: set[str],
) -> None:
    visited = 0

    def inspect_root(root: Path) -> None:
        try:
            _check_directory_chain(root.parent)
            info = root.lstat()
            if _linked(info) or not stat.S_ISDIR(info.st_mode):
                raise UnsafePath("linked project directory")
        except (OSError, ValueError, RuntimeError):
            _record_gap(gaps, _coverage(
                "<selected scope>/<uninspected directory>",
                "A candidate directory changed or could not be checked safely.",
                "Review the selected boundary and rerun the check.",
            ))
            return
        heap_present, heap_unsafe = _has_evidence(root / ".heap", HEAP_EVIDENCE)
        trellis_present, trellis_unsafe = _has_evidence(root / ".trellis", TRELLIS_EVIDENCE)
        if heap_unsafe:
            _record_gap(gaps, _coverage(
                "<selected scope>", "A Heap marker could not be inspected safely.",
                "Inspect the affected project boundary and its permissions manually.",
            ))
        elif heap_present:
            kind, outputs, problem = _heap_candidate(root, known_outputs)
            if kind:
                project = _candidate_group(projects, root)
                if project.root is None:
                    project.root = root
                    project.sort_key = str(root)
                if problem:
                    project.boundaries.append(Boundary("suspected", [
                        _new_finding(
                            "UNKNOWN", RULE_IDENTITY_RUNTIME, "@PROJECT@/.heap",
                            problem, "Supported Heap metadata identifies one storage model.",
                            "Review the project metadata and installed Heap version manually.",
                        )
                    ]))
                else:
                    project.boundaries.append(Boundary(kind, []))
                    if kind == "legacy-private":
                        _legacy_checks(root, outputs, project.boundaries[-1].findings)
                    elif kind == "shared":
                        _shared_checks(root, project.boundaries[-1].findings)
        if trellis_unsafe:
            _record_gap(gaps, _coverage(
                "<selected scope>", "A legacy team marker could not be inspected safely.",
                "Inspect the affected project boundary and its permissions manually.",
            ))
        elif trellis_present:
            key = _physical_key(root)
            project = _project_for(projects, root if key else None, key, str(root))
            project.boundaries.append(Boundary("legacy-team", [
                _new_finding(
                    "UNKNOWN", RULE_IDENTITY_RUNTIME, "@PROJECT@/.trellis",
                    "A legacy team marker is present; its storage rules cannot be verified by this runtime.",
                    "Only current, version-verified Heap storage rules are classified.",
                    "Review or migrate this legacy team tree with its matching Heap release.",
                )
            ]))

    def visit(directory: Path, depth: int) -> None:
        nonlocal visited
        visited += 1
        if visited > MAX_DIRECTORIES:
            _record_gap(gaps, _coverage(
                "<selected scope>", "The bounded directory limit was reached.",
                "Narrow the selected directory and rerun the check.",
            ))
            return
        inspect_root(directory)
        if not recursive:
            return
        if depth >= MAX_DEPTH:
            _record_gap(gaps, _coverage(
                "<selected scope>/<uninspected directory>", "The bounded depth limit was reached.",
                "Narrow the selected directory and rerun the check.",
            ))
            return
        try:
            info = directory.lstat()
            if _linked(info) or not stat.S_ISDIR(info.st_mode):
                raise UnsafePath("linked directory")
            if not _directory_readable(directory, info):
                raise PermissionError
            flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
            descriptor = os.open(directory, flags)
            opened = os.fstat(descriptor)
            if not os.path.samestat(info, opened):
                os.close(descriptor)
                raise UnsafePath("directory changed")
            try:
                entries = _scan_directory_fd(descriptor)
            finally:
                os.close(descriptor)
        except (OSError, ValueError):
            _record_gap(gaps, _coverage(
                "<selected scope>/<uninspected directory>", "A directory could not be read safely.",
                "Review directory permissions and links, then rerun the check.",
            ))
            return
        if len(entries) > MAX_ENTRIES_PER_DIRECTORY:
            _record_gap(gaps, _coverage(
                "<selected scope>/<uninspected directory>", "The bounded entries limit was reached.",
                "Narrow the selected directory and rerun the check.",
            ))
            entries = entries[:MAX_ENTRIES_PER_DIRECTORY]
        for name, entry_info in entries:
            if name in (".git", ".heap", ".trellis"):
                continue
            child = directory / name
            if entry_info is None:
                _record_gap(gaps, _coverage(
                    "<selected scope>/<uninspected entry>", "A directory entry changed or was inaccessible.",
                    "Review the affected directory and rerun the check.",
                ))
            elif _linked(entry_info):
                _record_gap(gaps, _coverage(
                    "<selected scope>/<linked entry>", "A linked entry was not followed.",
                    "Review the link target yourself and scan its real directory explicitly if intended.",
                ))
            elif stat.S_ISDIR(entry_info.st_mode):
                visit(child, depth + 1)

    visit(scope, 0)


def _safe_system_executable(candidate: Path, name: str) -> bool:
    roots = (Path("/usr/bin"), Path("/bin"), Path("/usr/local/bin"), Path("/opt/homebrew/bin"))
    try:
        real = candidate.resolve(strict=True)
        if not any(_within(real, root.resolve()) for root in roots if root.exists()):
            return False
        info = real.stat()
        if not stat.S_ISREG(info.st_mode) or not os.access(real, os.X_OK):
            return False
        if os.name == "posix" and (
            info.st_mode & 0o022
            or (info.st_uid == os.geteuid() and info.st_mode & 0o200)
        ):
            return False
        for parent in real.parents:
            if parent == parent.parent:
                break
            parent_info = parent.stat()
            if os.name == "posix" and (parent_info.st_uid != 0 or parent_info.st_mode & 0o022):
                return False
        return candidate.name.lower() in (name.lower(), (name + ".exe").lower())
    except OSError:
        return False


def _trusted_executable(name: str) -> str | None:
    executable = name + (".exe" if os.name == "nt" and not name.lower().endswith(".exe") else "")
    candidates = [Path("/usr/bin") / executable, Path("/bin") / executable,
                  Path("/usr/local/bin") / executable, Path("/opt/homebrew/bin") / executable]
    for candidate in candidates:
        if candidate.exists() and _safe_system_executable(candidate, name):
            return str(candidate.resolve())
    return None


def _strip_git_comment(raw: str) -> tuple[str, bool]:
    """Remove Git config comments while validating quoted strings."""
    quoted = False
    escaped = False
    for index, character in enumerate(raw):
        if quoted:
            if escaped:
                escaped = False
            elif character == "\\":
                escaped = True
            elif character == '"':
                quoted = False
        elif character == '"':
            quoted = True
        elif character in ("#", ";") and (index == 0 or raw[index - 1].isspace()):
            raw = raw[:index]
            break
    if quoted:
        return "", False
    body = raw.rstrip()
    trailing_slashes = len(body) - len(body.rstrip("\\"))
    if trailing_slashes % 2:
        return "", False
    return body, True


def _safe_config(path: Path) -> tuple[bool, bool]:
    """Return (safe-without-includes, has-core-excludes-file)."""
    try:
        if not _check_existing_chain(path.parent):
            return True, False
        info = _lstat(path)
        if info is None:
            return True, False
        content = _safe_read(path, MAX_METADATA_BYTES).decode("utf-8")
    except (OSError, ValueError, UnicodeError):
        return False, False

    section = ""
    external_excludes = False
    section_pattern = re.compile(
        r'^\[\s*([A-Za-z][A-Za-z0-9-]*)(?:\s+"(?:\\.|[^"\\])*")?\s*\]$'
    )
    key_pattern = re.compile(r"^([A-Za-z][A-Za-z0-9-]*)(?:\s*=.*)?$")
    for raw in content.splitlines():
        line, valid = _strip_git_comment(raw)
        if not valid:
            return False, external_excludes
        line = line.strip()
        if not line:
            continue
        if line.startswith("["):
            match = section_pattern.fullmatch(line)
            if match is None:
                return False, external_excludes
            section = match.group(1).lower()
            if section == "include" or section.startswith("includeif"):
                return False, external_excludes
            continue
        match = key_pattern.fullmatch(line)
        if match is None or not section:
            return False, external_excludes
        if section == "core" and match.group(1).lower() == "excludesfile":
            external_excludes = True
    return True, external_excludes


def _git_config_paths(git: Path, common: Path) -> tuple[list[Path], bool]:
    """List config files without following includes or ambient config commands."""
    if (os.environ.get("HEAP_DOCTOR_GIT_CONFIG_UNVERIFIED") == "1"
            or "GIT_CONFIG_COUNT" in os.environ
            or "GIT_CONFIG_PARAMETERS" in os.environ):
        return [], False
    paths = [git / "config", git / "config.worktree", common / "config"]

    system_override = os.environ.get("GIT_CONFIG_SYSTEM")
    system_disabled = os.environ.get("GIT_CONFIG_NOSYSTEM") == "1"
    if system_override is not None:
        if system_override != os.devnull:
            candidate = Path(system_override)
            if not candidate.is_absolute() or ".." in candidate.parts:
                return paths, False
            paths.append(candidate)
    elif not system_disabled:
        paths.extend((Path("/etc/gitconfig"), Path("/usr/local/etc/gitconfig"),
                      Path("/opt/homebrew/etc/gitconfig")))

    global_override = os.environ.get("GIT_CONFIG_GLOBAL")
    if global_override is not None:
        if global_override != os.devnull:
            candidate = Path(global_override)
            if not candidate.is_absolute() or ".." in candidate.parts:
                return paths, False
            paths.append(candidate)
    else:
        home = Path.home()
        xdg = os.environ.get("XDG_CONFIG_HOME")
        config_home = home / ".config" if xdg is None else Path(xdg)
        if not config_home.is_absolute() or ".." in config_home.parts:
            return paths, False
        paths.extend((home / ".gitconfig", config_home / "git" / "config"))
    return list(dict.fromkeys(paths)), True


def _global_excludes_file() -> Path | None:
    """Resolve and validate Git's default global ignore file without reading it."""
    try:
        home = Path.home()
        raw_xdg = os.environ.get("XDG_CONFIG_HOME")
        config_home = home / ".config" if raw_xdg is None else Path(raw_xdg)
        if not config_home.is_absolute() or ".." in config_home.parts:
            return None
        path = config_home / "git" / "ignore"
        if not _check_existing_chain(path.parent):
            return Path(os.devnull)
        info = _lstat(path)
        if info is None:
            return Path(os.devnull)
        if (_linked(info) or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                or info.st_size > MAX_IGNORE_BYTES):
            return None
        if any(character in str(path) for character in ("\0", "\n", "\r")):
            return None
        return path
    except (OSError, ValueError, RuntimeError):
        return None


def _ignore_inputs_safe(
    root: Path, git: Path, logical: str, global_excludes: Path
) -> bool:
    path = root
    for part in Path(logical).parts[:-1]:
        path = path / part
        info = _lstat(path)
        if info is None:
            break
        if _linked(info) or not stat.S_ISDIR(info.st_mode):
            return False
        ignore = path / ".gitignore"
        ignore_info = _lstat(ignore)
        if ignore_info is not None:
            if (_linked(ignore_info) or not stat.S_ISREG(ignore_info.st_mode)
                    or ignore_info.st_nlink != 1 or ignore_info.st_size > MAX_IGNORE_BYTES):
                return False
    root_ignore = root / ".gitignore"
    root_info = _lstat(root_ignore)
    if root_info is not None and (
        _linked(root_info) or not stat.S_ISREG(root_info.st_mode)
        or root_info.st_nlink != 1 or root_info.st_size > MAX_IGNORE_BYTES
    ):
        return False
    try:
        metadata_roots = dict.fromkeys((git, _common_directory(git)))
        for metadata_root in metadata_roots:
            if not _check_existing_chain(metadata_root / "info"):
                continue
            info_exclude = metadata_root / "info" / "exclude"
            exclude_info = _lstat(info_exclude)
            if exclude_info is not None and (
                _linked(exclude_info) or not stat.S_ISREG(exclude_info.st_mode)
                or exclude_info.st_nlink != 1 or exclude_info.st_size > MAX_IGNORE_BYTES
            ):
                return False
    except (OSError, ValueError, RuntimeError):
        return False
    if global_excludes != Path(os.devnull):
        try:
            if not _check_existing_chain(global_excludes.parent):
                return False
            info = _lstat(global_excludes)
            if (info is None or _linked(info) or not stat.S_ISREG(info.st_mode)
                    or info.st_nlink != 1 or info.st_size > MAX_IGNORE_BYTES):
                return False
        except (OSError, ValueError, RuntimeError):
            return False
    return True


def _decode_index(data: bytes, hash_size: int, wanted: set[bytes]) -> tuple[set[bytes], bool]:
    if len(data) < 12 + hash_size or data[:4] != b"DIRC":
        raise UnsafePath("invalid Git index")
    version = int.from_bytes(data[4:8], "big")
    count = int.from_bytes(data[8:12], "big")
    if version not in (2, 3, 4) or count > 1_000_000:
        raise UnsafePath("unsupported Git index")
    if hashlib.new("sha1" if hash_size == 20 else "sha256", data[:-hash_size]).digest() != data[-hash_size:]:
        raise UnsafePath("invalid Git index checksum")
    limit = len(data) - hash_size
    offset = 12
    previous = b""
    found: set[bytes] = set()
    prefixes = {item for item in wanted if item.endswith(b"/")}
    for _ in range(count):
        start = offset
        minimum = 40 + hash_size + 2
        if offset + minimum > limit:
            raise UnsafePath("truncated Git index")
        offset += 40 + hash_size
        flags = int.from_bytes(data[offset:offset + 2], "big")
        offset += 2
        if version == 3 and flags & 0x4000:
            offset += 2
        if offset > limit:
            raise UnsafePath("truncated Git index")
        if version == 4:
            strip = 0
            while True:
                if offset >= limit:
                    raise UnsafePath("truncated Git index path")
                byte = data[offset]
                offset += 1
                strip = (strip << 7) + (byte & 0x7F)
                if byte & 0x80:
                    strip += 1
                else:
                    break
            if strip > len(previous):
                raise UnsafePath("invalid Git index path")
            end = data.find(b"\0", offset, limit)
            if end < 0:
                raise UnsafePath("invalid Git index path")
            current = previous[:len(previous) - strip] + data[offset:end]
            offset = end + 1
            previous = current
        else:
            end = data.find(b"\0", offset, limit)
            if end < 0:
                raise UnsafePath("invalid Git index path")
            current = data[offset:end]
            unpadded = end + 1 - start
            offset = start + ((unpadded + 7) // 8) * 8
            if offset > limit:
                raise UnsafePath("invalid Git index padding")
        if current in wanted:
            found.add(current)
        found.update(prefix for prefix in prefixes if current.startswith(prefix))
    has_split_index = False
    while offset < limit:
        if offset + 8 > limit:
            raise UnsafePath("invalid Git index extension")
        signature = data[offset:offset + 4]
        size = int.from_bytes(data[offset + 4:offset + 8], "big")
        offset += 8
        if offset + size > limit:
            raise UnsafePath("invalid Git index extension")
        if signature in (b"link", b"sdir"):
            has_split_index = True
        offset += size
    return found, has_split_index


def _raw_index(git: Path, logical_paths: list[str]) -> dict[str, bool] | None:
    index = git / "index"
    lock = git / "index.lock"
    if _lstat(lock) is not None:
        return None
    info = _lstat(index)
    if info is None:
        return {path: False for path in logical_paths}
    try:
        data = _safe_read(index, 64 * 1024 * 1024)
        wanted = {path.encode("utf-8") for path in logical_paths}
        for hash_size in (20, 32):
            try:
                found, split = _decode_index(data, hash_size, wanted)
                if split:
                    return None
                return {path: path.encode("utf-8") in found for path in logical_paths}
            except (ValueError, OverflowError):
                continue
    except (OSError, ValueError, UnicodeError):
        return None
    return None


def _run_git(
    git_exe: str,
    root: Path,
    git_dir: Path,
    args: list[str],
    excludes_file: Path = Path(os.devnull),
) -> tuple[int, bytes]:
    env = {key: value for key, value in os.environ.items()
           if not key.startswith("GIT_") and not key.startswith("PYTHON")}
    env.update({
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_CONFIG_SYSTEM": os.devnull,
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_OPTIONAL_LOCKS": "0",
        "GIT_NO_LAZY_FETCH": "1",
        "GIT_NO_REPLACE_OBJECTS": "1",
        "GIT_ALLOW_PROTOCOL": "",
        "GIT_TERMINAL_PROMPT": "0",
        "LC_ALL": "C",
    })
    command = [git_exe, "--no-pager", "-c", f"core.hooksPath={os.devnull}",
               "-c", "core.fsmonitor=false", "-c", "core.excludesFile=" + str(excludes_file),
               "-c", "maintenance.auto=false", "-c", "gc.auto=0",
               "--git-dir", str(git_dir), "--work-tree", str(root), *args]
    try:
        result = subprocess.run(command, cwd=root, env=env, stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                timeout=4, check=False)
        return result.returncode, result.stdout
    except (OSError, subprocess.TimeoutExpired):
        return 126, b""


def _git_evidence(root: Path, logical_paths: list[str]) -> dict[str, GitEvidence]:
    unknown = {path: GitEvidence(None, None) for path in logical_paths}
    try:
        git_dir = _git_directory(root)
        common = _common_directory(git_dir) if git_dir is not None else None
        head = _safe_path_info(git_dir / "HEAD") if git_dir is not None else None
        if (git_dir is None or head is None or _linked(head)
                or not stat.S_ISREG(head.st_mode) or head.st_nlink != 1):
            return unknown
    except (OSError, ValueError, RuntimeError, OverflowError):
        return unknown
    if common is None:
        return unknown

    configs, config_environment_safe = _git_config_paths(git_dir, common)
    ignore_safe = config_environment_safe
    index_safe = config_environment_safe
    external_excludes = False
    for config in configs:
        safe, excludes = _safe_config(config)
        if not safe:
            ignore_safe = False
            index_safe = False
        external_excludes = external_excludes or excludes
    global_excludes = _global_excludes_file()
    if global_excludes is None:
        ignore_safe = False
        global_excludes = Path(os.devnull)

    raw = _raw_index(git_dir, logical_paths)
    git_exe = _trusted_executable("git")
    index_result: dict[str, bool | None] = (
        dict(raw) if raw is not None else {path: None for path in logical_paths}
    )
    # A validated, non-split index can be cross-checked with Git's exact
    # built-in query. Never ask Git to parse an untrusted or split index.
    if raw is not None and index_safe and git_exe:
        for logical in logical_paths:
            rc, output = _run_git(
                git_exe, root, git_dir,
                ["--literal-pathspecs", "ls-files", "--cached", "-z", "--", logical],
            )
            if rc == 0:
                if bool(output) != raw[logical]:
                    index_result[logical] = None
            else:
                index_result[logical] = None

    result: dict[str, GitEvidence] = {}
    for logical in logical_paths:
        ignored: bool | None = None
        if (ignore_safe and not external_excludes and git_exe
                and _ignore_inputs_safe(root, git_dir, logical, global_excludes)):
            rc, _ = _run_git(
                git_exe, root, git_dir,
                ["check-ignore", "--no-index", "-q", "--", logical],
                excludes_file=global_excludes,
            )
            if rc == 0:
                ignored = True
            elif rc == 1:
                ignored = False
        result[logical] = GitEvidence(index_result[logical], ignored)
    return result


def _workspace_finding(
    root: Path, evidence: GitEvidence, *, private: bool = False
) -> list[Finding]:
    location = "@PROJECT@/" + (WORKSPACE_PRIVATE_KNOWLEDGE if private else WORKSPACE_SHARED)
    rule = RULE_WORKSPACE_PRIVATE if private else RULE_WORKSPACE_SHARED
    findings: list[Finding] = []
    if not private:
        try:
            path_info = _safe_path_info(root / WORKSPACE_SHARED)
        except (OSError, ValueError, RuntimeError):
            path_info = None
            findings.append(_new_finding(
                "UNKNOWN", RULE_WORKSPACE_SHARED, location,
                "The WORKSPACE path could not be inspected without following links.",
                "An existing Shared WORKSPACE file is a regular local file.",
                "Review the path and its parent permissions manually.",
            ))
        else:
            if path_info is not None and (
                _linked(path_info) or not stat.S_ISREG(path_info.st_mode)
                or path_info.st_nlink != 1
            ):
                findings.append(_new_finding(
                    "FAIL", RULE_WORKSPACE_SHARED, location,
                    "The recognized WORKSPACE path is a link or special file.",
                    "An existing Shared WORKSPACE file is a regular local file.",
                    "Review the path without following links.",
                ))
    if private:
        index_status = "UNKNOWN" if evidence.index is None else (
            "FAIL" if evidence.index else "PASS"
        )
        index_observed = (
            "Git index evidence is unavailable."
            if evidence.index is None else
            "The WORKSPACE path remains in the Git index."
            if evidence.index else
            "No indexed WORKSPACE file exists in the private knowledge tree."
        )
        findings.append(_new_finding(
            index_status, rule, location, index_observed,
            "WORKSPACE may exist only in the selected copy state.",
            "Review Git index evidence manually." if index_status != "PASS" else "No action is needed.",
        ))
        return findings
    present = path_info is not None
    ignore_status = "UNKNOWN" if evidence.ignored is None else (
        "PASS" if evidence.ignored else "FAIL"
    )
    ignore_observed = (
        "Ignore evidence is unavailable."
        if evidence.ignored is None else
        ("The file is ignored." if present else "The absent WORKSPACE slot is ignored.")
        if evidence.ignored else
        ("The file exists but Git does not ignore it." if present else
         "The WORKSPACE slot is absent but Git does not ignore its path.")
    )
    findings.append(_new_finding(
        ignore_status, RULE_WORKSPACE_SHARED, location, ignore_observed,
        "The WORKSPACE slot is ignored, even when no file is present.",
        "No action is needed." if ignore_status == "PASS" else
        "Review project ignore inputs and add a narrow rule only when appropriate.",
    ))
    index_status = "UNKNOWN" if evidence.index is None else (
        "FAIL" if evidence.index else "PASS"
    )
    index_observed = (
        "Git index evidence is unavailable."
        if evidence.index is None else
        "The path remains in the Git index." if evidence.index else
        "No WORKSPACE index entry exists."
    )
    findings.append(_new_finding(
        index_status, RULE_WORKSPACE_SHARED, location, index_observed,
        "WORKSPACE is copy-local and absent from the business index.",
        "Review the exact index entry before changing repository state."
        if index_status != "PASS" else "No action is needed.",
    ))
    return findings


def _shared_checks(root: Path, findings: list[Finding]) -> None:
    evidence = _git_evidence(root, [WORKSPACE_SHARED, DEVELOPER_SHARED])
    findings.extend(_workspace_finding(root, evidence[WORKSPACE_SHARED]))
    findings.extend(_developer_finding(root, evidence[DEVELOPER_SHARED]))


def _developer_finding(root: Path, evidence: GitEvidence) -> list[Finding]:
    location = "@PROJECT@/" + DEVELOPER_SHARED
    findings: list[Finding] = []
    path_status = "PASS"
    try:
        info = _safe_path_info(root / DEVELOPER_SHARED)
    except (OSError, ValueError, RuntimeError):
        info = None
        path_status = "UNKNOWN"
    if info is not None and (
        _linked(info) or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
    ):
        path_status = "UNKNOWN"
    findings.append(_new_finding(
        path_status, RULE_DEVELOPER_SHARED, location,
        "The local identity path is a regular file or absent."
        if path_status == "PASS" else
        "The local identity path is inaccessible, linked or special.",
        "An existing local identity path is a regular file.",
        "No action is needed." if path_status == "PASS" else
        "Review the path and its parent permissions manually.",
    ))
    ignore_status = "UNKNOWN" if evidence.ignored is None else (
        "PASS" if evidence.ignored else "FAIL"
    )
    ignore_observed = (
        "Ignore evidence is unavailable."
        if evidence.ignored is None else
        ("The local identity path is ignored." if info is not None else
         "The absent local identity path is ignored.")
        if evidence.ignored else
        ("The local developer identity file is not ignored." if info is not None else
         "The absent local developer identity path is not ignored.")
    )
    findings.append(_new_finding(
        ignore_status, RULE_DEVELOPER_SHARED, location, ignore_observed,
        "The optional local identity path is ignored.",
        "No action is needed." if ignore_status == "PASS" else
        "Review Git ignore inputs and add the narrow local-file rule if appropriate.",
    ))
    index_status = "UNKNOWN" if evidence.index is None else (
        "FAIL" if evidence.index else "PASS"
    )
    index_observed = (
        "Git index evidence is unavailable."
        if evidence.index is None else
        "The local developer identity path remains in the Git index."
        if evidence.index else "No local developer identity index entry exists."
    )
    findings.append(_new_finding(
        index_status, RULE_DEVELOPER_SHARED, location, index_observed,
        "The optional local identity file is absent from the index.",
        "Review the exact index entry before changing repository state."
        if index_status != "PASS" else "No action is needed.",
    ))
    return findings


def _legacy_checks(root: Path, outputs: list[str], findings: list[Finding]) -> None:
    paths = [".heap/", ".heap/.private", *outputs]
    evidence = _git_evidence(root, paths)
    tracked = any(item.index is True for item in evidence.values())
    unknown_index = any(item.index is None for item in evidence.values())
    unknown_ignore = any(item.ignored is None for item in evidence.values())
    not_ignored = any(item.ignored is False for item in evidence.values())
    if tracked:
        findings.append(_new_finding(
            "FAIL", RULE_LEGACY_PRIVATE, "@PROJECT@/.heap",
            "One or more private Heap paths remain in the business Git index.",
            "Legacy Private .heap data and validated generated outputs are untracked.",
            "Review exact indexed paths before changing repository state.",
        ))
    if unknown_index:
        findings.append(_new_finding(
            "UNKNOWN", RULE_LEGACY_PRIVATE, "@PROJECT@/.heap",
            "Git index evidence is unavailable for one or more validated private paths.",
            "Legacy Private .heap data and validated generated outputs are untracked.",
            "Review Git metadata and the exact generated-output marker manually.",
        ))
    if not tracked and not unknown_index:
        findings.append(_new_finding(
            "PASS", RULE_LEGACY_PRIVATE, "@PROJECT@/.heap",
            "Validated private Heap paths are absent from the business Git index.",
            "Legacy Private .heap data and validated generated outputs are untracked.",
            "No action is needed.",
        ))
    if not_ignored:
        findings.append(_new_finding(
            "FAIL", RULE_LEGACY_PRIVATE, "@PROJECT@/.heap",
            "One or more validated private paths are not ignored.",
            "Legacy Private .heap data and validated generated outputs are ignored.",
            "Add narrow ignore rules after reviewing the generated-output list.",
        ))
    if unknown_ignore:
        findings.append(_new_finding(
            "UNKNOWN", RULE_LEGACY_PRIVATE, "@PROJECT@/.heap",
            "Ignore evidence is unavailable for one or more validated private paths.",
            "Legacy Private .heap data and validated generated outputs are ignored.",
            "Review Git ignore inputs and rerun the check.",
        ))
    if not not_ignored and not unknown_ignore:
        findings.append(_new_finding(
            "PASS", RULE_LEGACY_PRIVATE, "@PROJECT@/.heap",
            "Validated private Heap paths and generated outputs are ignored.",
            "Legacy Private .heap data and validated generated outputs are ignored.",
            "No action is needed.",
        ))


def _managed_tree(path: Path, *, knowledge: bool) -> tuple[list[str], str | None]:
    """Check exact registered knowledge/state trees without reading file bodies."""
    try:
        if not _check_existing_chain(path.parent):
            return [], None
        info = _lstat(path)
        if info is None:
            return [], None
        if _linked(info) or not stat.S_ISDIR(info.st_mode):
            return ["linked or special managed root"], None
        unsafe: list[str] = []
        count = 0

        def visit(directory: Path, depth: int) -> None:
            nonlocal count
            if depth > MAX_DEPTH:
                raise UnsafePath("managed tree depth limit")
            _check_directory_chain(directory.parent)
            directory_info = directory.lstat()
            if _linked(directory_info) or not stat.S_ISDIR(directory_info.st_mode):
                unsafe.append("linked or special directory")
                return
            if not _directory_readable(directory, directory_info):
                raise PermissionError
            flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
            descriptor = os.open(directory, flags)
            opened = os.fstat(descriptor)
            if not os.path.samestat(directory_info, opened):
                os.close(descriptor)
                raise UnsafePath("managed directory changed")
            try:
                entries = _scan_directory_fd(descriptor)
            finally:
                os.close(descriptor)
            if len(entries) > MAX_ENTRIES_PER_DIRECTORY:
                raise UnsafePath("managed tree entry limit")
            for name, child_info in entries:
                count += 1
                if count > MAX_DIRECTORIES:
                    raise UnsafePath("managed tree entry limit")
                if child_info is None:
                    raise PermissionError
                if knowledge and directory == path and name == ".git":
                    if _linked(child_info) or not stat.S_ISDIR(child_info.st_mode):
                        unsafe.append("linked or special Git metadata")
                    continue
                child = directory / name
                if _linked(child_info):
                    unsafe.append("linked managed object")
                elif stat.S_ISDIR(child_info.st_mode):
                    visit(child, depth + 1)
                elif not stat.S_ISREG(child_info.st_mode) or child_info.st_nlink != 1:
                    unsafe.append("special managed object")

        visit(path, 0)
        return unsafe, None
    except (OSError, ValueError, RuntimeError, RecursionError):
        return [], "A registered managed directory could not be inspected safely."


def _same_directory_entry(before: os.stat_result, after: os.stat_result) -> bool:
    return (
        not _linked(after)
        and stat.S_ISDIR(after.st_mode)
        and os.path.samestat(before, after)
        and before.st_mode == after.st_mode
        and before.st_uid == after.st_uid
        and before.st_gid == after.st_gid
        and before.st_ctime_ns == after.st_ctime_ns
        and before.st_mtime_ns == after.st_mtime_ns
    )


def _confirmed_missing_path(path: Path) -> bool:
    """Prove a missing path below stable, readable real directories.

    Walk from an open root descriptor with no-follow `openat`/`fstatat`
    semantics. Recheck every directory entry and the missing leaf before
    returning so a substituted, renamed, or unreadable parent stays UNKNOWN.
    Unsupported platforms fail closed.
    """
    if (
        os.name != "posix"
        or os.open not in os.supports_dir_fd
        or os.stat not in os.supports_dir_fd
        or not hasattr(os, "O_DIRECTORY")
        or not hasattr(os, "O_NOFOLLOW")
    ):
        return False
    try:
        absolute = _absolute(path)
        if not absolute.is_absolute() or ".." in absolute.parts:
            return False
        components = absolute.parts[1:]
        if not components:
            return False

        flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
        flags |= getattr(os, "O_CLOEXEC", 0)
        descriptors: list[int] = []
        edges: list[tuple[int, str, os.stat_result]] = []
        try:
            root_fd = os.open(absolute.anchor, flags)
            descriptors.append(root_fd)
            root_info = os.fstat(root_fd)
            if (not stat.S_ISDIR(root_info.st_mode)
                    or not root_info.st_mode & 0o444
                    or not root_info.st_mode & 0o111):
                return False

            def chain_unchanged() -> bool:
                current_root = os.fstat(root_fd)
                if not _same_directory_entry(root_info, current_root):
                    return False
                for parent_fd, name, before in edges:
                    current = os.stat(name, dir_fd=parent_fd, follow_symlinks=False)
                    if not _same_directory_entry(before, current):
                        return False
                return True

            for component in components:
                parent_fd = descriptors[-1]
                try:
                    info = os.stat(component, dir_fd=parent_fd, follow_symlinks=False)
                except FileNotFoundError:
                    # A missing component is meaningful only if its parent is
                    # still the same readable directory throughout rechecking.
                    for _ in range(2):
                        if not chain_unchanged():
                            return False
                        try:
                            os.stat(component, dir_fd=parent_fd, follow_symlinks=False)
                        except FileNotFoundError:
                            continue
                        else:
                            return False
                    if not chain_unchanged():
                        return False
                    try:
                        os.stat(component, dir_fd=parent_fd, follow_symlinks=False)
                    except FileNotFoundError:
                        return True
                    return False

                if (_linked(info) or not stat.S_ISDIR(info.st_mode)
                        or not info.st_mode & 0o444 or not info.st_mode & 0o111):
                    return False
                child_fd = os.open(component, flags, dir_fd=parent_fd)
                opened = os.fstat(child_fd)
                if not _same_directory_entry(info, opened):
                    os.close(child_fd)
                    return False
                edges.append((parent_fd, component, opened))
                descriptors.append(child_fd)
            return False
        finally:
            for descriptor in reversed(descriptors):
                try:
                    os.close(descriptor)
                except OSError:
                    pass
    except (OSError, ValueError, RuntimeError, OverflowError, NotImplementedError):
        return False


def _business_root_is_missing(root: Path) -> bool:
    """Return true only when a safe directory walk confirms the root is absent."""
    return _confirmed_missing_path(root)


def _private_checks(
    record: RegistryRecord,
    findings: list[Finding],
) -> None:
    location = "@PROJECT@/registration"
    try:
        root_key = _fingerprint(record.root)
    except FileNotFoundError:
        if _business_root_is_missing(record.root):
            findings.append(_new_finding(
                "WARN", RULE_IDENTITY_PRIVATE, location,
                "The registered business directory is missing.",
                "Each selected registration identifies an existing copy or a legal empty project.",
                "Verify whether this copy was moved or removed; no automatic repair was attempted.",
            ))
        else:
            findings.append(_new_finding(
                "UNKNOWN", RULE_IDENTITY_PRIVATE, location,
                "The registered business directory or its parent cannot be verified safely.",
                "The registered business directory is confirmed missing before reporting WARN.",
                "Review this path and its parent permissions manually.",
            ))
        return
    except (OSError, ValueError, RuntimeError, OverflowError):
        findings.append(_new_finding(
            "UNKNOWN", RULE_IDENTITY_PRIVATE, location,
            "Registered copy identity could not be verified safely.",
            "The physical copy, Git directory, and marker match the registration.",
            "Review this copy and its registration with the installed CLI.",
        ))
        return

    try:
        current, marker = _identity_evidence(record.root)
    except (OSError, ValueError, RuntimeError, OverflowError):
        findings.append(_new_finding(
            "UNKNOWN", RULE_IDENTITY_PRIVATE, location,
            "Git or copy identity metadata could not be verified safely.",
            "The physical copy, Git directory, and marker match the registration.",
            "Review this copy and its Git metadata with the installed CLI.",
        ))
        return

    if root_key != tuple(record.identity[0]):
        findings.append(_new_finding(
            "UNKNOWN", RULE_IDENTITY_PRIVATE, location,
            "The registered root no longer has its recorded physical identity.",
            "The physical copy, Git directory, and marker match the registration.",
            "Verify a move or replacement before using this registration.",
        ))
        return
    if current != record.identity:
        findings.append(_new_finding(
            "UNKNOWN", RULE_IDENTITY_PRIVATE, location,
            "Git or copy identity metadata differs from the registration.",
            "The physical copy, Git directory, and marker match the registration.",
            "Review the registration and worktree metadata manually.",
        ))
        return
    expected_marker = record.project if record.marked else None
    if marker != expected_marker:
        if marker is not None and marker != expected_marker:
            findings.append(_new_finding(
                "FAIL", RULE_IDENTITY_PRIVATE, location,
                "A local project marker conflicts with the selected registration.",
                "The local marker agrees with this copy registration.",
                "Resolve the verified identity conflict with the installed CLI.",
            ))
        else:
            findings.append(_new_finding(
                "UNKNOWN", RULE_IDENTITY_PRIVATE, location,
                "The expected local project marker is absent or unreadable.",
                "The local marker agrees with this copy registration.",
                "Review the local marker and registration manually.",
            ))
        return

    if _lstat(record.root / ".heap") is not None:
        findings.append(_new_finding(
            "FAIL", RULE_IDENTITY_PRIVATE, location,
            "A project-local .heap boundary coexists with this registered Private copy.",
            "The selected Private identity does not conflict with a project-local .heap boundary.",
            "Review both boundaries and preserve any team-owned data while resolving the conflict.",
        ))
    else:
        findings.append(_new_finding(
            "PASS", RULE_IDENTITY_PRIVATE, location,
            "The registered physical copy and marker match.",
            "The physical copy, Git directory, and marker match the registration.",
            "No action is needed.",
        ))

    storage = Path.home() / ".heap"
    projects = storage / "projects"
    base = projects / record.project
    knowledge = base / "knowledge"
    state_parent = base / "state"
    state = state_parent / record.copy

    def storage_unknown(label: str, observed: str) -> None:
        findings.append(_new_finding(
            "UNKNOWN", RULE_IDENTITY_PRIVATE,
            "@PROJECT@/<registered " + label + ">", observed,
            "Selected Private storage roots and parents are owned by this user and have private permissions.",
            "Review the selected Private storage metadata and permissions manually.",
        ))

    def workspace_unknown(label: str, observed: str) -> None:
        findings.append(_new_finding(
            "UNKNOWN", RULE_WORKSPACE_PRIVATE, "@PROJECT@/" + label, observed,
            "Private WORKSPACE placement can be checked without following links.",
            "Review the selected Private storage path and permissions manually.",
        ))

    project_present, project_problem = _private_directory_chain(
        (storage, projects, base)
    )
    if project_problem:
        storage_unknown("projects", project_problem)
        workspace_unknown(
            WORKSPACE_PRIVATE_KNOWLEDGE,
            "The selected Private project directory cannot be checked safely.",
        )
        workspace_unknown(
            WORKSPACE_PRIVATE_STATE,
            "The selected Private project directory cannot be checked safely.",
        )
        return

    knowledge_present, knowledge_problem = _private_directory_chain(
        (storage, projects, base, knowledge)
    ) if project_present else (False, None)
    state_present, state_problem = _private_directory_chain(
        (storage, projects, base, state_parent, state)
    ) if project_present else (False, None)

    if knowledge_problem:
        storage_unknown("knowledge", knowledge_problem)
        workspace_unknown(
            WORKSPACE_PRIVATE_KNOWLEDGE,
            "The selected Private knowledge root cannot be checked safely.",
        )
    elif knowledge_present:
        unsafe, gap = _managed_tree(knowledge, knowledge=True)
        if gap:
            findings.append(_new_finding(
                "UNKNOWN", RULE_IDENTITY_PRIVATE, "@PROJECT@/<registered knowledge>",
                gap, "Registered managed trees contain only real directories and regular files.",
                "Review the selected managed tree's permissions and links manually.",
            ))
        elif unsafe:
            findings.append(_new_finding(
                "FAIL", RULE_IDENTITY_PRIVATE, "@PROJECT@/<registered knowledge>",
                "A linked or special object exists in the registered managed tree.",
                "Registered managed trees contain only real directories and regular files.",
                "Review the affected managed tree without following its links.",
            ))

    if state_problem:
        storage_unknown("state", state_problem)
        workspace_unknown(
            WORKSPACE_PRIVATE_STATE,
            "The selected Private state root or parent cannot be checked safely.",
        )
    elif state_present:
        unsafe, gap = _managed_tree(state, knowledge=False)
        if gap:
            findings.append(_new_finding(
                "UNKNOWN", RULE_IDENTITY_PRIVATE, "@PROJECT@/<registered state>",
                gap, "Registered managed trees contain only real directories and regular files.",
                "Review the selected managed tree's permissions and links manually.",
            ))
        elif unsafe:
            findings.append(_new_finding(
                "FAIL", RULE_IDENTITY_PRIVATE, "@PROJECT@/<registered state>",
                "A linked or special object exists in the registered managed tree.",
                "Registered managed trees contain only real directories and regular files.",
                "Review the affected managed tree without following its links.",
            ))

    if knowledge_problem is None:
        if not knowledge_present:
            findings.append(_new_finding(
                "PASS", RULE_WORKSPACE_PRIVATE, "@PROJECT@/" + WORKSPACE_PRIVATE_KNOWLEDGE,
                "No initialized private knowledge tree contains a WORKSPACE file.",
                "Private WORKSPACE belongs in this copy's state/context directory.",
                "No action is needed.",
            ))
        else:
            misplaced = knowledge / "context" / "WORKSPACE.md"
            try:
                info = _safe_path_info(misplaced)
                if info is None:
                    findings.append(_new_finding(
                        "PASS", RULE_WORKSPACE_PRIVATE, "@PROJECT@/" + WORKSPACE_PRIVATE_KNOWLEDGE,
                        "No WORKSPACE file exists in the private knowledge tree.",
                        "Private WORKSPACE belongs in this copy's state/context directory.",
                        "No action is needed.",
                    ))
                else:
                    findings.append(_new_finding(
                        "FAIL", RULE_WORKSPACE_PRIVATE, "@PROJECT@/" + WORKSPACE_PRIVATE_KNOWLEDGE,
                        "A WORKSPACE path exists in the private knowledge tree.",
                        "Private WORKSPACE belongs in this copy's state/context directory.",
                        "Review the path and move it only after confirming the intended owner.",
                    ))
            except (OSError, ValueError, RuntimeError):
                workspace_unknown(
                    WORKSPACE_PRIVATE_KNOWLEDGE,
                    "The selected Private knowledge WORKSPACE path cannot be checked safely.",
                )

    if state_problem is None:
        state_workspace = state / "context" / "WORKSPACE.md"
        if not state_present:
            findings.append(_new_finding(
                "PASS", RULE_WORKSPACE_PRIVATE, "@PROJECT@/" + WORKSPACE_PRIVATE_STATE,
                "The selected Private state tree is not initialized and has no WORKSPACE file.",
                "Private WORKSPACE belongs in this copy's state/context directory.",
                "No action is needed.",
            ))
        else:
            try:
                state_info = _safe_path_info(state_workspace)
                if state_info is not None and (
                    _linked(state_info) or not stat.S_ISREG(state_info.st_mode)
                    or state_info.st_nlink != 1
                ):
                    findings.append(_new_finding(
                        "FAIL", RULE_WORKSPACE_PRIVATE, "@PROJECT@/" + WORKSPACE_PRIVATE_STATE,
                        "The allowed state WORKSPACE path is a link or special file.",
                        "An existing copy-local WORKSPACE file is a regular file in state/context.",
                        "Review the path without following links.",
                    ))
                else:
                    findings.append(_new_finding(
                        "PASS", RULE_WORKSPACE_PRIVATE, "@PROJECT@/" + WORKSPACE_PRIVATE_STATE,
                        "The allowed state WORKSPACE path is absent or a regular file.",
                        "Private WORKSPACE belongs in this copy's state/context directory.",
                        "No action is needed.",
                    ))
            except (OSError, ValueError, RuntimeError):
                workspace_unknown(
                    WORKSPACE_PRIVATE_STATE,
                    "The selected Private state WORKSPACE path cannot be checked safely.",
                )


def _registry_projects(records: list[RegistryRecord], projects: list[Project]) -> None:
    for record in records:
        key = _physical_key(record.root)
        project = _project_for(
            projects, record.root if key else None, key, str(record.root)
        )
        boundary = Boundary("external-private")
        project.boundaries.append(boundary)
        _private_checks(record, boundary.findings)


def _project_status(project: Project) -> tuple[str, bool]:
    statuses = [finding.status for boundary in project.boundaries for finding in boundary.findings]
    checked = any(status in ("PASS", "FAIL", "WARN") for status in statuses)
    if "FAIL" in statuses:
        return "FAIL", checked
    if "UNKNOWN" in statuses or not statuses:
        return "UNKNOWN", checked
    if "WARN" in statuses:
        return "WARN", checked
    return "PASS", checked


def _report(scope: Path, recursive: bool, known_outputs: set[str]) -> tuple[dict[str, Any], int]:
    projects: list[Project] = []
    gaps: list[Finding] = []
    scope_ready = False
    scope_missing = False
    try:
        _check_directory_chain(scope)
        root_info = scope.lstat()
        if _linked(root_info) or not stat.S_ISDIR(root_info.st_mode):
            raise UnsafePath("invalid scan root")
        if not _directory_readable(scope, root_info):
            raise PermissionError
        scope_ready = True
    except FileNotFoundError:
        scope_missing = _confirmed_missing_path(scope)
        if not scope_missing:
            _record_gap(gaps, _coverage(
                "<selected scope>", "The selected directory cannot be inspected without following links.",
                "Choose a readable real directory and rerun the check.",
            ))
    except (OSError, ValueError, RuntimeError):
        _record_gap(gaps, _coverage(
            "<selected scope>", "The selected directory cannot be inspected without following links.",
            "Choose a readable real directory and rerun the check.",
        ))
    if scope_ready:
        _walk_candidates(scope, recursive, projects, gaps, known_outputs)
        records, registry_gap = _read_registry(scope, recursive)
        if registry_gap:
            _record_gap(gaps, registry_gap)
        else:
            _registry_projects(records, projects)
    elif scope_missing and recursive:
        _record_gap(gaps, _coverage(
            "<selected scope>", "The selected recursive root is confirmed missing.",
            "Select an existing real directory and rerun the check.",
        ))
    elif scope_missing:
        records, registry_gap = _read_registry(scope, False)
        if registry_gap:
            _record_gap(gaps, registry_gap)
        if records:
            _registry_projects(records, projects)
        else:
            _record_gap(gaps, _coverage(
                "<selected scope>", "The selected directory is missing and no exact registration could be verified.",
                "Select an existing directory or review the exact Private registration.",
            ))

    projects.sort(key=lambda item: item.sort_key)
    for index, project in enumerate(projects, start=1):
        project.alias = f"P{index:03d}"
    if not projects and not gaps:
        _record_gap(gaps, _coverage(
            "<selected scope>", "No identifiable Heap project was found in the selected range.",
            "Select a project directory or rerun with --recursive for a chosen directory tree.",
        ))

    public_projects: list[dict[str, Any]] = []
    checked = 0
    for project in projects:
        project_status, project_checked = _project_status(project)
        checked += int(project_checked)
        public_projects.append({
            "alias": project.alias,
            "status": project_status,
            "boundaries": [
                {"kind": boundary.kind,
                 "findings": [finding.public(project.alias) for finding in boundary.findings]}
                for boundary in project.boundaries
            ],
        })
    findings = [finding for project in projects for boundary in project.boundaries
                for finding in boundary.findings]
    findings.extend(gaps)
    counts = {name: sum(1 for finding in findings if finding.status == name.upper())
              for name in ("pass", "fail", "warn", "unknown")}
    report = {
        "schema_version": 1,
        "scope": {"mode": "recursive" if recursive else "single", "location": "selected directory"},
        "summary": {
            "discovered": len(projects), "checked": checked,
            **counts, "coverage_gaps": len(gaps),
        },
        "projects": public_projects,
        "coverage_gaps": [gap.public() for gap in gaps],
    }
    if counts["fail"]:
        return report, 1
    if counts["warn"] or counts["unknown"] or not projects or checked == 0:
        return report, 2
    return report, 0


def _text(report: dict[str, Any]) -> str:
    summary = report["summary"]
    lines = [
        "Heap storage doctor (" + report["scope"]["mode"] + ")",
        (f"Projects: {summary['discovered']} discovered, {summary['checked']} checked; "
         f"PASS {summary['pass']}, FAIL {summary['fail']}, WARN {summary['warn']}, "
         f"UNKNOWN {summary['unknown']}"),
    ]
    for project in report["projects"]:
        lines.append(f"{project['alias']}: {project['status']}")
        for boundary in project["boundaries"]:
            lines.append(f"  {boundary['kind']}")
            for finding in boundary["findings"]:
                lines.append(
                    f"    {finding['status']} {finding['rule']} at {finding['location']}: "
                    f"{finding['observed']} Expected: {finding['expected']} "
                    f"Advice: {finding['recommendation']}"
                )
    for gap in report["coverage_gaps"]:
        lines.append(
            f"UNKNOWN {gap['rule']} at {gap['location']}: {gap['observed']} "
            f"Advice: {gap['recommendation']}"
        )
    return "\n".join(lines) + "\n"


def _metadata() -> set[str]:
    try:
        raw = sys.stdin.buffer.read(256 * 1024 + 1)
        if len(raw) > 256 * 1024:
            return set()
        data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
        values = data.get("legacy_outputs") if isinstance(data, dict) else None
        if not isinstance(values, list) or len(values) > 4096:
            return set()
        result: set[str] = set()
        for value in values:
            if (not isinstance(value, str) or not value or "\0" in value
                    or Path(value).is_absolute() or ".." in Path(value).parts):
                return set()
            result.add(value)
        return result
    except (OSError, ValueError, UnicodeError, RecursionError):
        return set()


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="heap doctor storage", allow_abbrev=False)
    parser.add_argument("directory", nargs="?", default=".", help="Directory to inspect")
    parser.add_argument("--recursive", action="store_true", help="Inspect real descendants")
    parser.add_argument("--json", action="store_true", help="Output the structured report as JSON")
    args = parser.parse_args(argv)
    if sys.version_info < (3, 9):
        print("Heap storage doctor requires Python 3.9+.", file=sys.stderr)
        return 2
    sys.dont_write_bytecode = True
    supplied = Path(args.directory)
    scope = _absolute(supplied if supplied.is_absolute() else Path.cwd() / supplied)
    report, code = _report(scope, args.recursive, _metadata())
    if args.json:
        print(json.dumps(report, ensure_ascii=False, sort_keys=True))
    else:
        sys.stdout.write(_text(report))
    return code


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        sys.exit(130)
    except (OSError, ValueError, RuntimeError, RecursionError):
        print("heap doctor storage: inspection is incomplete; see the UNKNOWN coverage report.", file=sys.stderr)
        sys.exit(2)
