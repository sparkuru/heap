"""Physical context documents only. Pass the absolute business root.

discover_context(root, kind=None) -> list[ContextFile] (includes missing slots).
read_context(root, kind, source=None) -> str (exact UTF-8 text).
select_context(root, kind, source=None, *, create=False) -> ContextFile.
write_context(root, kind, text, source=None, *, expected=None) -> ContextFile.
Omit expected for create-only. For edits pass the previously selected record.
source accepts a source name or exact logical_path to disambiguate within it.
Private callers follow heap.py: bind inside checked_write and hold through write.
Failures raise ValueError or OSError. No history, prompts or automatic migration.
"""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import os
import re
import stat
from pathlib import Path
from typing import Callable, Iterator
from uuid import uuid4

from . import private_runtime as runtime
from .git import run_git
from .identity_files import inspect_path, require
from .integration_store import metadata, publish
from .project_identity import probe

CONTEXT_TYPES = (
    "PROJECT", "WORKSPACE", "AGENTS", "DESIGN", "ARCHITECTURE", "REQUIREMENTS",
    "SPEC", "PLAN", "TASKS", "SECURITY", "TESTING", "CONTRIBUTING", "DECISIONS",
    "MEMORY", "GLOSSARY", "ROADMAP",
)
PROJECT_PATHS = {kind: f"context/{kind}.md" for kind in CONTEXT_TYPES if kind != "WORKSPACE"}
CONTEXT_PATHS = ("AGENTS.md", *PROJECT_PATHS.values())
MAX_BYTES = 1024 * 1024
EXTENSION_TYPES_DIR = "context-types"
EXTENSION_DESCRIPTOR_BYTES = 16 * 1024
EXTENSION_PATH_BYTES = 256
EXTENSION_RULE_LIMIT = 16
EXTENSION_RULES_ENUMERATED = 32
EXTENSION_SCAN_ENTRIES = 512
EXTENSION_MATCH_LIMIT = 32
EXTENSION_NAME = re.compile(r"^[a-z][a-z0-9-]{0,47}$")
_SEGMENT = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
_WINDOWS_RESERVED = re.compile(r"^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$", re.I)
_RESERVED_EXTENSION_NAMES = frozenset(name.lower() for name in CONTEXT_TYPES) | frozenset({
    "derived", "repository", "shared", "private", "docs", "doc", "source", "sources",
    "extension", "extensions", "context", "contexts", "context-types", "list", "show",
    "doctor", "add", "edit", "remember", "all", "none", "builtin", "builtins",
    "common", "default", "claude", "gemini", "copilot", "codex", "opencode", "qoder",
    "readme", "workflow", "mainline", "instructions", "copilot-instructions",
})
_FORBIDDEN_DOC_NAMES = frozenset({
    *(f"{name.lower()}.md" for name in CONTEXT_TYPES),
    "agents.local.md", "claude.md", "claude.local.md", "gemini.md", "copilot.md",
    "copilot-instructions.md", "codex.md", "opencode.md", "cursor.md", "windsurf.md",
    "roo.md", "cline.md", "kiro.md", "qoder.md", "context.md", "codebuddy.md",
    "droid.md", "trae.md", "zcode.md", "snow.md", "reasonix.md", "readme.md",
    "mainline.md", "workflow.md",
})


@dataclass(frozen=True)
class ContextFile:
    kind: str
    source: str  # repository, shared, private, workspace
    scope: str  # project, docs, workspace
    logical_path: str
    status: str  # available, missing, unreadable
    writable: bool
    digest: str | None = None
    error: str | None = None
    revision: str | None = None
    rules: tuple[str, ...] = ()

    @property
    def available(self) -> bool:
        return self.status == "available"


@dataclass(frozen=True)
class _Slot:
    source: str
    scope: str
    logical: str
    path: Path
    base: Path


def _slots(root: Path, kind: str) -> Iterator[_Slot]:
    name = kind + ".md"
    base = runtime.knowledge(root)
    if kind == "WORKSPACE":
        state = runtime.runtime(root)
        yield _Slot("workspace", "workspace", ".heap/.runtime/context/" + name,
                    state / "context" / name, state if runtime.identity else base)
        return

    yield _Slot("repository", "project", name, root / name, root)
    yield _Slot("repository", "docs", "docs/" + name, root / "docs" / name, root)
    source = "private" if runtime.identity else "shared"
    yield _Slot(source, "project", ".heap/" + PROJECT_PATHS[kind], base / PROJECT_PATHS[kind], base)
    if runtime.identity and kind == "AGENTS":
        yield _Slot(source, "project", ".heap/" + name, base / name, base)


def _check_root(root: Path) -> None:
    actual = probe(root)
    bound = actual == runtime.identity if runtime.identity else actual.status == "shared"
    if actual.business_root != root or not bound:
        raise ValueError("Unverified context project or copy. Check heap probe.")


def _parent(slot: _Slot, *, create: bool = False) -> Path:
    """Validate every component, including nested repository boundaries."""
    parent = slot.base
    if not inspect_path(parent):
        raise ValueError("Missing context root. Check project initialization.")
    if slot.source in ("shared", "workspace") and os.path.lexists(parent / ".git"):
        raise ValueError("Nested project boundary")
    for part in slot.path.parent.relative_to(parent).parts:
        child = parent / part
        if not inspect_path(child):
            if not create:
                break
            child.mkdir(mode=0o700, exist_ok=True)
            require(inspect_path(child))
        if os.path.lexists(child / ".git") or os.path.lexists(child / ".heap"):
            raise ValueError("Nested project boundary")
        parent = child
    return parent


def can_write(path: Path) -> bool:
    info = path.lstat()
    directory = stat.S_ISDIR(info.st_mode)
    if os.name == "posix":
        if info.st_uid != os.geteuid() or not info.st_mode & 0o200:
            return False
        if not directory and info.st_mode & 0o7000:
            return False
    return os.access(path, os.W_OK | os.X_OK if directory else os.W_OK)


def _workspace_safe(root: Path, logical: str) -> bool:
    # check-ignore alone can miss an already tracked file below an ignored dir.
    code, top, _ = run_git(["rev-parse", "--show-toplevel"], cwd=root)
    if code or Path(top.strip()) != root:
        return False
    code, tracked, _ = run_git(["ls-files", "--stage", "--", logical], cwd=root)
    return (code == 0 and not tracked
            and run_git(["check-ignore", "-q", "--", logical], cwd=root)[0] == 0)


def display_text(text: str) -> str:
    """Escape terminal and bidi controls for human output. Keep tabs and CRLF."""
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u061c\u200e\u200f"
                  r"\u2028-\u202e\u2066-\u2069\ud800-\udfff]|\r(?!\n)",
                  lambda match: ascii(match.group())[1:-1], text)


def decode_document(data: bytes) -> str:
    if len(data) > MAX_BYTES or b"\0" in data:
        raise ValueError("Expected a UTF-8 text file of at most 1 MiB")
    return data.decode("utf-8")


def _read(path: Path, info: os.stat_result) -> bytes:
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    with os.fdopen(os.open(path, flags | getattr(os, "O_BINARY", 0)), "rb") as stream:
        require(os.path.samestat(info, os.fstat(stream.fileno())))
        data = stream.read(MAX_BYTES + 1)
        after = os.fstat(stream.fileno())
        require(after.st_nlink == 1 and after.st_ctime_ns == info.st_ctime_ns
                and after.st_mtime_ns == info.st_mtime_ns and after.st_size == len(data))
        return data


def _inspect(root: Path, kind: str, slot: _Slot) -> tuple[ContextFile, str]:
    fields = (kind, slot.source, slot.scope, slot.logical)
    try:
        parent = _parent(slot)
        info = inspect_path(slot.path, directory=False) if parent == slot.path.parent else None
        writable = slot.source != "repository" and can_write(parent)
        error = None
        if slot.source == "workspace" and not runtime.identity and not _workspace_safe(root, slot.logical):
            writable = False
            error = "Ensure WORKSPACE.md is ignored and untracked in this Git checkout"
        if info is None:
            binding = hashlib.sha256(repr((root, runtime.identity)).encode()).hexdigest()
            return ContextFile(*fields, "missing", writable and slot.logical != ".heap/AGENTS.md",
                               error=error, revision=binding), ""
        if info.st_size > MAX_BYTES:
            raise ValueError("Context file exceeds 1 MiB")
        data = _read(slot.path, info)
        text = decode_document(data)
        writable = writable and can_write(slot.path)
        digest = hashlib.sha256(data).hexdigest()
        version = (runtime.identity, root, info.st_dev, info.st_ino, info.st_ctime_ns,
                   info.st_mtime_ns, info.st_mode, digest)
        revision = hashlib.sha256(repr(version).encode()).hexdigest()
        return ContextFile(*fields, "available", writable, digest, error, revision), text
    except (OSError, ValueError) as exc:
        reason = exc.strerror if isinstance(exc, OSError) else str(exc)
        return ContextFile(*fields, "unreadable", False, error=reason), ""


@dataclass(frozen=True)
class _Snapshot:
    slot: _Slot
    record: ContextFile
    text: str


def _scan(root: Path, kind: str) -> list[_Snapshot]:
    kind = kind.upper()
    if kind not in CONTEXT_TYPES:
        raise ValueError("Unknown context type")
    rows = [_Snapshot(slot, *_inspect(root, kind, slot)) for slot in _slots(root, kind)]
    if kind == "AGENTS" and runtime.identity:
        # Never create a legacy file or offer a parallel copy when it exists.
        if rows[-1].record.status == "missing":
            rows.pop()
        elif rows[-2].record.status == "missing":
            rows.pop(-2)
    return rows


def discover_context(root: Path, kind: str | None = None) -> list[ContextFile]:
    """Equal digests identify byte-identical available sources. Keep both labels."""
    _check_root(root)
    kinds = CONTEXT_TYPES if kind is None else (kind,)
    return [row.record for name in kinds for row in _scan(root, name)]


def _select(root: Path, kind: str, source: str | None, create: bool) -> _Snapshot:
    _check_root(root)
    rows = [row for row in _scan(root, kind)
            if source is None or source in (row.record.source, row.record.logical_path)]
    existing = [row for row in rows if row.record.status != "missing"]
    if create and existing:
        paths = ", ".join(row.record.logical_path for row in existing)
        raise ValueError(f"Context already exists. Reuse {paths} or select another source.")
    candidates = [row for row in rows if row.record.source != "repository"] if create else existing
    if not candidates:
        raise ValueError(f"No matching context source for {kind}")
    if len(candidates) > 1:
        paths = ", ".join(row.record.logical_path for row in candidates)
        raise ValueError(f"Ambiguous context. Select a source or logical path from {paths}")
    selected = candidates[0]
    record = selected.record
    if record.status == "unreadable" or (create and not record.writable):
        raise ValueError(f"{record.logical_path}: {record.error or 'read-only'}")
    if create and record.source == "shared" and os.path.lexists(root / ".git"):
        # A sparse or locally deleted tracked file is not a free destination.
        code, tracked, _ = run_git(["ls-files", "--stage", "--", record.logical_path], cwd=root)
        if code or tracked:
            raise ValueError(f"Check tracked or sparse context path: {record.logical_path}")
    return selected


def select_context(root: Path, kind: str, source: str | None = None, *,
                   create: bool = False) -> ContextFile:
    return _select(root, kind, source, create).record


def read_context(root: Path, kind: str, source: str | None = None) -> str:
    return _select(root, kind, source, False).text


def publish_document(path: Path, data: bytes | None, existing: bool,
                     validate: Callable[[], None]) -> None:
    """Keep access metadata when editing or restoring an existing document."""
    if os.name == "posix":
        import fcntl

        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            fcntl.flock(directory, fcntl.LOCK_EX)

            def recheck() -> None:
                validate()
                require(os.path.samestat(os.fstat(directory), path.parent.lstat()))

            recheck()
            before = None
            if existing:
                fd = os.open(path.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
                try:
                    before = metadata(fd)
                    require(before.uid == os.geteuid() and before.mode & 0o200)
                finally:
                    os.close(fd)
            publish(directory, path.name, data, before, recheck)
        finally:
            os.close(directory)
        return

    if data is None:
        validate()
        path.unlink()
        return
    temp = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
    stream = temp.open("xb")
    try:
        with stream:
            stream.write(data)
            stream.flush()
            staged = os.fstat(stream.fileno())
        validate()
        check = temp.lstat()
        require(os.path.samestat(staged, check) and check.st_nlink == 1
                and check.st_size == len(data) and staged.st_mtime_ns == check.st_mtime_ns)
        if existing:
            os.replace(temp, path)
        else:
            os.link(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def _publish(root: Path, selected: _Snapshot, source: str | None, data: bytes) -> None:
    slot, before = selected.slot, selected.record
    _parent(slot, create=True)

    def validate() -> None:
        current = _select(root, before.kind, source, not before.available)
        if current.record != before or current.slot != slot:
            raise ValueError("Context changed during write. Read it again.")

    publish_document(slot.path, data, before.available, validate)


def write_context(root: Path, kind: str, text: str, source: str | None = None, *,
                  expected: ContextFile | None = None) -> ContextFile:
    """Create exclusively or replace a reviewed snapshot. Never infer a path from it."""
    data = text.encode("utf-8")
    decode_document(data)
    selected = _select(root, kind, source, expected is None or not expected.available)
    before = selected.record
    if not before.writable:
        raise ValueError(f"{before.logical_path}: {before.error or 'read-only'}")
    if expected is not None and expected != before:
        raise ValueError("Context changed since selection. Read it again.")
    _publish(root, selected, source, data)
    return select_context(root, kind, before.logical_path)


# Extension context descriptors live only in the project knowledge root. The
# documents they point at stay repository-relative and are read on demand.
def _valid_extension_name(name: object) -> bool:
    return (isinstance(name, str) and EXTENSION_NAME.fullmatch(name) is not None
            and name.lower() not in _RESERVED_EXTENSION_NAMES
            and _WINDOWS_RESERVED.fullmatch(name) is None)


def parse_context_kind(kind: str, *, allow_extension: bool = True) -> str:
    """Normalize built-in kinds and validate optional extension kind names."""
    if not isinstance(kind, str) or not kind:
        raise ValueError("Unknown context type")
    if kind.upper() in CONTEXT_TYPES:
        return kind.upper()
    if allow_extension and _valid_extension_name(kind):
        return kind
    raise ValueError("Unknown context type")


def _safe_segment(segment: str, label: str) -> None:
    if not segment or not _SEGMENT.fullmatch(segment):
        raise ValueError(f"Invalid {label}")
    if segment.endswith(".") or segment.lower() in (".git", ".heap", "node_modules"):
        raise ValueError(f"Invalid {label}")
    if _WINDOWS_RESERVED.fullmatch(segment):
        raise ValueError(f"Invalid {label}")
    if segment.lower() in _FORBIDDEN_DOC_NAMES:
        raise ValueError(f"Invalid {label}: reserved document name")


def _validate_extension_path(value: object, index: int) -> str:
    label = f"context descriptor paths[{index}]"
    if not isinstance(value, str) or not value:
        raise ValueError(f"Invalid {label}: expected a non-empty string")
    if len(value) > EXTENSION_PATH_BYTES or not value.isascii():
        raise ValueError(f"Invalid {label}: expected at most {EXTENSION_PATH_BYTES} ASCII characters")
    if any(ord(c) < 32 or ord(c) == 127 for c in value):
        raise ValueError(f"Invalid {label}: control characters are not allowed")
    if value.startswith("/") or "\\" in value or ":" in value or value.endswith("/"):
        raise ValueError(f"Invalid {label}: expected a relative forward-slash path")
    if re.match(r"^[A-Za-z]:", value):
        raise ValueError(f"Invalid {label}: absolute or drive paths are not allowed")
    segments = value.split("/")
    if any(not segment for segment in segments) or any(segment in (".", "..") for segment in segments):
        raise ValueError(f"Invalid {label}: path traversal is not allowed")
    wildcard = segments[-1] == "*.md"
    if wildcard:
        if len(segments) < 2:
            raise ValueError(f"Invalid {label}: *.md requires a fixed directory")
        for segment in segments[:-1]:
            _safe_segment(segment, label)
    else:
        if not segments[-1].endswith(".md") or "*" in segments[-1]:
            raise ValueError(f"Invalid {label}: only Markdown files or a fixed directory ending in *.md")
        for segment in segments:
            _safe_segment(segment, label)
        if segments[-1].lower() in _FORBIDDEN_DOC_NAMES:
            raise ValueError(f"Invalid {label}: reserved document name")
    return value


def _no_duplicate_json_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key '{display_text(key)}'")
        result[key] = value
    return result


def _reject_json_constant(value: str) -> object:
    raise ValueError(f"Invalid JSON constant {display_text(value)}")


def _parse_extension_descriptor(data: bytes, expected_name: str) -> tuple[str, ...]:
    if len(data) > EXTENSION_DESCRIPTOR_BYTES:
        raise ValueError(f"Context descriptor exceeds {EXTENSION_DESCRIPTOR_BYTES} bytes")
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        raise ValueError("Context descriptor must be valid UTF-8") from None
    if text.startswith("\ufeff") or "\0" in text:
        raise ValueError("Context descriptor must be strict UTF-8 JSON without BOM or NUL")
    try:
        parsed = json.loads(text, object_pairs_hook=_no_duplicate_json_keys,
                            parse_constant=_reject_json_constant)
    except (json.JSONDecodeError, RecursionError, ValueError) as exc:
        reason = exc.msg if isinstance(exc, json.JSONDecodeError) else str(exc)
        raise ValueError(f"Invalid context descriptor JSON: {display_text(reason)}") from None
    if not isinstance(parsed, dict):
        raise ValueError("Invalid context descriptor: expected an object")
    expected_fields = {"schema", "name", "paths"}
    keys = set(parsed)
    if keys != expected_fields:
        missing = sorted(expected_fields - keys)
        extra = sorted(keys - expected_fields)
        detail = []
        if missing:
            detail.append("missing " + ", ".join(display_text(k) for k in missing))
        if extra:
            detail.append("unknown " + ", ".join(display_text(k) for k in extra))
        raise ValueError("Invalid context descriptor fields: " + "; ".join(detail))
    schema = parsed["schema"]
    if type(schema) is not int or schema != 1:
        raise ValueError("Invalid context descriptor: schema must be 1")
    name = parsed["name"]
    if not _valid_extension_name(name):
        raise ValueError("Invalid context descriptor: invalid context type name")
    if name != expected_name:
        raise ValueError("Invalid context descriptor: name must match descriptor filename")
    raw_paths = parsed["paths"]
    if not isinstance(raw_paths, list) or not (1 <= len(raw_paths) <= EXTENSION_RULE_LIMIT):
        raise ValueError(
            f"Invalid context descriptor: paths must contain 1..{EXTENSION_RULE_LIMIT} entries")
    paths: list[str] = []
    seen: set[str] = set()
    for index, raw in enumerate(raw_paths):
        path = _validate_extension_path(raw, index)
        key = path.lower()
        if key in seen:
            raise ValueError(f"Invalid context descriptor: duplicate path '{display_text(path)}'")
        seen.add(key)
        paths.append(path)
    return tuple(paths)


def _read_limited(path: Path, info: os.stat_result, limit: int) -> bytes:
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    with os.fdopen(os.open(path, flags | getattr(os, "O_BINARY", 0)), "rb") as stream:
        require(os.path.samestat(info, os.fstat(stream.fileno())))
        data = stream.read(limit + 1)
        after = os.fstat(stream.fileno())
        require(after.st_nlink == 1 and after.st_ctime_ns == info.st_ctime_ns
                and after.st_mtime_ns == info.st_mtime_ns and after.st_size == len(data))
        if len(data) > limit:
            raise ValueError(f"{path.name} exceeds {limit} bytes")
        return data


def _regular_info(path: Path, label: str) -> os.stat_result | None:
    try:
        info = path.lstat()
    except FileNotFoundError:
        return None
    require(not getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)
    if stat.S_ISLNK(info.st_mode):
        raise ValueError(f"Refusing symlink {label}")
    if not stat.S_ISREG(info.st_mode):
        raise ValueError(f"Refusing non-regular file {label}")
    if info.st_nlink != 1:
        raise ValueError(f"Refusing hard-linked file {label}")
    return info


def _directory_info(path: Path, label: str) -> os.stat_result | None:
    try:
        info = path.lstat()
    except FileNotFoundError:
        return None
    require(not getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)
    if stat.S_ISLNK(info.st_mode):
        raise ValueError(f"Refusing symlink {label}")
    if not stat.S_ISDIR(info.st_mode):
        raise ValueError(f"Expected a directory {label}")
    return info


def _descriptor_diagnostic(kind: str, logical: str, error: object) -> ContextFile:
    reason = error.strerror if isinstance(error, OSError) and error.strerror else str(error)
    return ContextFile(kind, "context-types", "extension", display_text(logical),
                       "unreadable", False,
                       error=display_text(reason or "Invalid context descriptor"))


def _load_extension_descriptors(root: Path) -> tuple[dict[str, tuple[str, ...]],
                                                      list[tuple[str | None, ContextFile]]]:
    descriptors: dict[str, tuple[str, ...]] = {}
    diagnostics: list[tuple[str | None, ContextFile]] = []
    base = runtime.knowledge(root)
    base_logical = runtime.logical(base, root).as_posix()
    try:
        base_info = _directory_info(base, base_logical)
    except (OSError, ValueError) as exc:
        diagnostics.append((None, _descriptor_diagnostic("context-types", base_logical, exc)))
        return descriptors, diagnostics
    if base_info is None:
        return descriptors, diagnostics
    directory = base / EXTENSION_TYPES_DIR
    logical_dir = runtime.logical(directory, root).as_posix()
    try:
        directory_info = _directory_info(directory, logical_dir)
    except (OSError, ValueError) as exc:
        diagnostics.append((None, _descriptor_diagnostic("context-types", logical_dir, exc)))
        return descriptors, diagnostics
    if directory_info is None:
        return descriptors, diagnostics
    names: list[str] = []
    try:
        with os.scandir(directory) as iterator:
            count = 0
            for entry in iterator:
                count += 1
                if count > EXTENSION_SCAN_ENTRIES:
                    diagnostics.append((None, _descriptor_diagnostic(
                        "context-types", logical_dir,
                        f"{logical_dir}: scan limit exceeded "
                        f"({EXTENSION_SCAN_ENTRIES} directory entries)")))
                    break
                names.append(entry.name)
    except OSError as exc:
        diagnostics.append((None, _descriptor_diagnostic("context-types", logical_dir, exc)))
        return descriptors, diagnostics
    names.sort()
    for filename in names:
        if not filename.endswith(".json"):
            continue
        stem = filename[:-5]
        path = directory / filename
        logical = runtime.logical(path, root).as_posix()
        kind = stem if re.fullmatch(r"[A-Za-z0-9._-]{1,48}", stem) else "context-types"
        try:
            info = _regular_info(path, logical)
            if info is None:
                raise ValueError("Missing context descriptor")
            if info.st_size > EXTENSION_DESCRIPTOR_BYTES:
                raise ValueError(f"Context descriptor exceeds {EXTENSION_DESCRIPTOR_BYTES} bytes")
            data = _read_limited(path, info, EXTENSION_DESCRIPTOR_BYTES)
            rules = _parse_extension_descriptor(data, stem)
        except (OSError, ValueError, RecursionError) as exc:
            diagnostics.append((kind, _descriptor_diagnostic(kind, logical, exc)))
            continue
        descriptors[stem] = rules
    return descriptors, diagnostics


def _valid_extension_filename(name: str) -> bool:
    if not name.endswith(".md") or name.startswith("."):
        return False
    if not _SEGMENT.fullmatch(name) or name.endswith("."):
        return False
    if _WINDOWS_RESERVED.fullmatch(name) or len(name) > 255:
        return False
    return name.lower() not in _FORBIDDEN_DOC_NAMES


def _walk_directories(root: Path, parts: list[str], logical: str) -> Path | None:
    current = root
    prefix: list[str] = []
    for part in parts:
        prefix.append(part)
        current = current / part
        label = "/".join(prefix)
        info = _directory_info(current, label)
        if info is None:
            return None
    return current


def _scan_extension_rule(root: Path, rule: str) -> list[tuple[str, Path]]:
    segments = rule.split("/")
    wildcard = segments[-1] == "*.md"
    if wildcard:
        directory = _walk_directories(root, segments[:-1], rule)
        if directory is None:
            return []
        try:
            with os.scandir(directory) as iterator:
                names: list[str] = []
                count = 0
                for entry in iterator:
                    count += 1
                    if count > EXTENSION_SCAN_ENTRIES:
                        raise ValueError(
                            f"{rule}: scan limit exceeded ({EXTENSION_SCAN_ENTRIES} directory entries)")
                    names.append(entry.name)
        except FileNotFoundError:
            return []
        names.sort()
        matches: list[tuple[str, Path]] = []
        for name in names:
            if not _valid_extension_filename(name):
                continue
            path = directory / name
            try:
                info = _regular_info(path, "/".join((*segments[:-1], name)))
            except (OSError, ValueError):
                continue
            if info is None:
                continue
            matches.append(("/".join((*segments[:-1], name)), path))
            if len(matches) > EXTENSION_MATCH_LIMIT:
                raise ValueError(
                    f"{rule}: match limit exceeded ({EXTENSION_MATCH_LIMIT} files)")
        return matches

    parent = _walk_directories(root, segments[:-1], rule)
    if parent is None:
        return []
    path = parent / segments[-1]
    info = _regular_info(path, rule)
    if info is None:
        return []
    return [(rule, path)]


def _extension_record(root: Path, kind: str, logical: str, path: Path) -> ContextFile | None:
    try:
        info = _regular_info(path, logical)
        if info is None:
            return None
        if info.st_size > MAX_BYTES:
            raise ValueError("Context file exceeds 1 MiB")
        data = _read_limited(path, info, MAX_BYTES)
        decode_document(data)
        digest = hashlib.sha256(data).hexdigest()
        version = (runtime.identity, root, info.st_dev, info.st_ino, info.st_ctime_ns,
                   info.st_mtime_ns, info.st_mode, digest)
        revision = hashlib.sha256(repr(version).encode()).hexdigest()
        return ContextFile(kind, "repository", "extension", logical, "available", False,
                           digest, None, revision)
    except (OSError, ValueError) as exc:
        reason = exc.strerror if isinstance(exc, OSError) and exc.strerror else str(exc)
        return ContextFile(kind, "repository", "extension", logical, "unreadable", False,
                           error=display_text(reason))


def discover_extension_context(root: Path, kind: str | None = None) -> list[ContextFile]:
    """Discover declared extension context documents for list/show/doctor only."""
    name = None if kind is None else parse_context_kind(kind)
    if name is not None and name in CONTEXT_TYPES:
        raise ValueError("Expected an extension context type")
    _check_root(root)
    descriptors, diagnostics = _load_extension_descriptors(root)
    if name is not None and name not in descriptors:
        error_rows = []
        for diag_kind, row in diagnostics:
            if diag_kind in (name, None):
                error_rows.append(row if diag_kind == name else ContextFile(
                    name, row.source, row.scope, row.logical_path, row.status,
                    row.writable, row.digest, row.error, row.revision))
        if error_rows:
            return error_rows
        raise ValueError("Unknown context type")

    rows: list[ContextFile] = []
    names = sorted(descriptors) if name is None else [name]
    enumerated = 0
    for current_name in names:
        seen: set[str] = set()
        found_any = False
        had_error = False
        for rule in descriptors[current_name]:
            if enumerated >= EXTENSION_RULES_ENUMERATED:
                rows.append(_descriptor_diagnostic(
                    current_name, f".heap/{EXTENSION_TYPES_DIR}/{current_name}.json",
                    f"Context rule limit exceeded ({EXTENSION_RULES_ENUMERATED} rules)"))
                had_error = True
                break
            enumerated += 1
            try:
                matches = _scan_extension_rule(root, rule)
            except (OSError, ValueError) as exc:
                rows.append(_descriptor_diagnostic(current_name, rule, exc))
                had_error = True
                continue
            for logical, path in matches:
                if logical in seen:
                    continue
                seen.add(logical)
                record = _extension_record(root, current_name, logical, path)
                if record is not None:
                    found_any = True
                    rows.append(record)
        if not found_any and not had_error:
            descriptor_path = runtime.knowledge(root) / EXTENSION_TYPES_DIR / f"{current_name}.json"
            rows.append(ContextFile(
                current_name, "context-types", "extension",
                runtime.logical(descriptor_path, root).as_posix(), "unmatched", False,
                rules=descriptors[current_name]))
    rows.sort(key=lambda row: (row.kind, row.logical_path, row.status))
    for diag_kind, row in diagnostics:
        if name is None:
            rows.append(row)
        elif diag_kind == name:
            rows.append(row)
        elif diag_kind is None:
            rows.append(ContextFile(name, row.source, row.scope, row.logical_path,
                                    row.status, row.writable, row.digest, row.error,
                                    row.revision, row.rules))
    return rows


def read_extension_context(root: Path, kind: str, source: str | None = None) -> str:
    name = parse_context_kind(kind)
    if name in CONTEXT_TYPES:
        raise ValueError("Expected an extension context type")
    rows = discover_extension_context(root, name)
    errors = [row for row in rows if row.status == "unreadable"]
    if source is not None:
        error_matches = [row for row in errors if source in (row.source, row.logical_path)]
        available = [row for row in rows if row.available
                     and source in (row.source, row.logical_path)]
        if not available and error_matches:
            first = error_matches[0]
            raise ValueError(f"{first.logical_path}: {first.error or 'Unreadable context source'}")
        matches = available
    else:
        matches = [row for row in rows if row.available]
    if not matches:
        if errors:
            first = errors[0]
            raise ValueError(f"{first.logical_path}: {first.error or 'Unreadable context source'}")
        raise ValueError(f"No matching context source for {name}")
    if len(matches) > 1:
        paths = ", ".join(row.logical_path for row in matches)
        raise ValueError(f"Ambiguous context. Select a source or logical path from {paths}")
    selected = matches[0]
    parts = selected.logical_path.split("/")
    parent = _walk_directories(root, parts[:-1], selected.logical_path)
    if parent is None:
        raise ValueError(f"No matching context source for {name}")
    path = parent / parts[-1]
    try:
        info = _regular_info(path, selected.logical_path)
        if info is None:
            raise ValueError("Missing context file")
        if info.st_size > MAX_BYTES:
            raise ValueError("Context file exceeds 1 MiB")
        return decode_document(_read_limited(path, info, MAX_BYTES))
    except (OSError, ValueError) as exc:
        reason = exc.strerror if isinstance(exc, OSError) and exc.strerror else str(exc)
        raise ValueError(display_text(reason)) from None
