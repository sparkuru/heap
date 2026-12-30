"""Content evidence for unattended verification; never change Git state."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess


_TASK_FILES = {"prd.md", "design.md", "implement.md", "workflow.md",
               "implement.jsonl", "check.jsonl"}
_CHUNK = 1024 * 1024
_BAD = bytes(int(c < 32 and c not in (8, 9, 10, 12, 13, 27) or c == 127)
             for c in range(256))
_OPENAT = os.open in os.supports_dir_fd and hasattr(os, "O_DIRECTORY") and hasattr(os, "O_NOFOLLOW")
_INDEX_DEBUG = re.compile(rb"(?:  [^\n]*\n){4}  size: [^\n]*\tflags: ([0-9a-fA-F]+)\r?\n")


def _git(root: Path, *args: str, data: bytes | None = None,
         allowed: tuple[int, ...] = (0,)) -> tuple[int, bytes, bytes]:
    # Do not let inherited overrides redirect the index, repository or config.
    env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    env.update(GIT_OPTIONAL_LOCKS="0", GIT_NO_LAZY_FETCH="1", GIT_NO_REPLACE_OBJECTS="1",
               GIT_TERMINAL_PROMPT="0", GIT_ALLOW_PROTOCOL="", LC_ALL="C")
    try:
        result = subprocess.run(
            ["git", "-c", "core.fsmonitor=false", "-c", f"core.hooksPath={os.devnull}",
             "-c", "maintenance.auto=false", *args], cwd=root, env=env, input=data,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60, check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise ValueError("Cannot read Git verification inputs") from exc
    if result.returncode not in allowed:
        raise ValueError("Cannot read Git verification inputs: " +
                         result.stderr.decode("utf-8", "replace").strip())
    return result.returncode, result.stdout, result.stderr


def _repository(root: Path) -> bool:
    code, out, err = _git(root, "rev-parse", "--is-inside-work-tree", allowed=(0, 128))
    if code == 0 and out.strip() == b"true":
        return True
    if code == 128 and err.startswith(b"fatal: not a git repository"):
        # Git ignores invalid ancestor markers. An empty, unrelated ancestor
        # placeholder does not make this project a broken repository, but a
        # local marker or recognizable ancestor repository must fail closed.
        if os.path.lexists(root / ".git"):
            raise ValueError("Git worktree is unavailable or ambiguous")
        for parent in root.parents:
            marker = parent / ".git"
            if not os.path.lexists(marker):
                continue
            if not stat.S_ISDIR(marker.lstat().st_mode) or any(
                    os.path.lexists(marker / name) for name in ("HEAD", "config", "objects", "index", "refs")):
                raise ValueError("Git worktree is unavailable or ambiguous")
        return False
    raise ValueError("Git worktree is unavailable or ambiguous")


def _check_partial(root: Path) -> None:
    # Older Git versions can fetch missing promisor objects even for a read.
    # Refuse that boundary rather than risk network access or object writes.
    _, partial, _ = _git(root, "config", "--get-regexp",
                         r"^remote\..*\.promisor$|^extensions\.partialclone$", allowed=(0, 1))
    if partial:
        raise ValueError("Partial Git repositories need manual verification")


def _git_revision(root: Path) -> str:
    rc, output, _ = _git(root, "rev-parse", "--verify", "--quiet", "HEAD", allowed=(0, 1))
    if rc == 0:
        oid = output.strip().decode("ascii")
        if not re.fullmatch(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", oid):
            raise ValueError("Invalid Git HEAD")
        _, kind, _ = _git(root, "cat-file", "-t", oid)
        if kind.strip() != b"commit":
            raise ValueError("Git HEAD is not a commit")
        return oid
    rc, branch, _ = _git(root, "symbolic-ref", "--quiet", "HEAD", allowed=(0, 1))
    if rc or not branch.startswith(b"refs/heads/"):
        raise ValueError("Invalid Git HEAD")
    rc, _, _ = _git(root, "show-ref", "--verify", "--quiet",
                    branch.strip().decode("utf-8"), allowed=(0, 1))
    if rc != 1:
        raise ValueError("Invalid Git HEAD")
    return "unborn"


def revision(root: Path) -> str:
    """Return the full business HEAD, or an explicit non-Git/unborn marker."""
    try:
        root = Path(root).resolve(strict=True)
        if not root.is_dir():
            raise ValueError("Invalid business root")
        if not _repository(root):
            return "manual"
        _check_partial(root)
        return _git_revision(root)
    except (OSError, UnicodeError, subprocess.SubprocessError, RecursionError) as exc:
        raise ValueError("Cannot read verification baseline") from exc


def _tree(root: Path, oid: str) -> dict[Path, tuple[str, str]]:
    _, tree, _ = _git(root, "ls-tree", "-r", "-z", oid, "--", ".")
    entries = {}
    for entry in tree.split(b"\0"):
        if not entry:
            continue
        header, name = entry.split(b"\t", 1)
        mode, kind, blob = header.decode("ascii").split(" ")
        if kind != "blob" or mode not in ("100644", "100755", "120000"):
            raise ValueError("Unsupported Git tree entry")
        entries[Path(os.fsdecode(name))] = (mode, blob)
    return entries


def _check_blobs(root: Path, entries, algorithm: str) -> None:
    oids = sorted({entry[1] for entry in entries})
    if any(len(oid) != (40 if algorithm == "sha1" else 64) for oid in oids):
        raise ValueError("Invalid Git object identifier")
    if oids:
        _, checked, _ = _git(root, "cat-file", "--batch-check=%(objectname) %(objecttype)",
                             data=b"".join(oid.encode("ascii") + b"\n" for oid in oids))
        if checked.splitlines() != [oid.encode("ascii") + b" blob" for oid in oids]:
            raise ValueError("Missing or invalid Git input object")


def _entries(root: Path) -> tuple:
    _check_partial(root)
    _, result, _ = _git(root, "ls-files", "--stage", "--debug", "-z")
    index: dict[Path, tuple[str, str]] = {}
    intent: set[Path] = set()
    remaining = result
    while remaining:
        entry, separator, remaining = remaining.partition(b"\0")
        details = _INDEX_DEBUG.match(remaining)
        if not separator or not details:
            raise ValueError("Invalid Git index listing")
        remaining = remaining[details.end():]
        header, name = entry.split(b"\t", 1)
        mode, oid, stage = header.decode("ascii").split(" ")
        if stage != "0" or mode not in ("100644", "100755", "120000"):
            raise ValueError("Unmerged or unsupported Git index entry")
        path = Path(os.fsdecode(name))
        if int(details.group(1), 16) & 0x20000000:  # CE_INTENT_TO_ADD is not staged content.
            intent.add(path)
        else:
            index[path] = (mode, oid)

    current = _git_revision(root)
    tree_ref = "HEAD^{tree}" if current == "unborn" else f"{current}^{{tree}}"
    rc, ref, _ = _git(root, "rev-parse", "--verify", "--quiet", tree_ref, allowed=(0, 1))
    head_tree = (rc, ref)
    if (current == "unborn") != (rc == 1):
        raise ValueError("Git HEAD changed while reading")
    head = {} if current == "unborn" else _tree(root, current)

    _, fmt, _ = _git(root, "config", "--get", "extensions.objectformat", allowed=(0, 1))
    algorithm = fmt.strip().decode("ascii") or "sha1"
    if algorithm not in ("sha1", "sha256"):
        raise ValueError("Unsupported Git object format")
    _check_blobs(root, (*index.values(), *head.values()), algorithm)
    return index, head, intent, algorithm, result, head_tree, current


def _parents(base: Path, relative: Path) -> bool:
    if relative.is_absolute() or not relative.parts or any(p in ("", ".", "..") for p in relative.parts):
        raise ValueError("Unsafe verification input path")
    path = base
    for part in relative.parts[:-1]:
        path = path / part
        try:
            info = path.lstat()
        except (FileNotFoundError, NotADirectoryError):
            return False
        if stat.S_ISLNK(info.st_mode) or (
                getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0)):
            raise ValueError("Linked or invalid verification input directory")
        if not stat.S_ISDIR(info.st_mode):
            return False
    return True


def _directory_fd(base: Path, relative: Path) -> int:
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open(base, flags)
    try:
        for part in relative.parts:
            child = os.open(part, flags, dir_fd=fd)
            os.close(fd)
            fd = child
        return fd
    except BaseException:
        os.close(fd)
        raise


def _open_file(base: Path, relative: Path, flags: int) -> int:
    if not _OPENAT:
        return os.open(base / relative, flags)
    fd = _directory_fd(base, relative.parent)
    try:
        return os.open(relative.name, flags, dir_fd=fd)
    finally:
        os.close(fd)


def _readlink(base: Path, relative: Path) -> bytes:
    if not _OPENAT or os.readlink not in os.supports_dir_fd:
        return os.fsencode(os.readlink(base / relative))
    fd = _directory_fd(base, relative.parent)
    try:
        return os.fsencode(os.readlink(relative.name, dir_fd=fd))
    finally:
        os.close(fd)


def _read(base: Path, relative: Path, algorithm: str | None = None,
          *, metadata: bool = False, conversions: bool = False, capture: bool = False) -> tuple | None:
    if not _parents(base, relative):
        return None
    path = base / relative
    try:
        before = path.lstat()
    except (FileNotFoundError, NotADirectoryError):
        return None
    if stat.S_ISLNK(before.st_mode):
        if metadata:
            raise ValueError("Linked project or task input")
        content = _readlink(base, relative)
        after = path.lstat()
        if not os.path.samestat(before, after) or before.st_mtime_ns != after.st_mtime_ns:
            raise ValueError("Verification input changed while reading")
        blob = hashlib.new(algorithm, b"blob %d\0" % len(content) + content).hexdigest() if algorithm else None
        return ("link", "120000", hashlib.sha256(content).hexdigest(), blob, 0, False)
    if not stat.S_ISREG(before.st_mode) or (metadata and before.st_nlink != 1) or (
            getattr(before, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0)):
        raise ValueError("Invalid verification input file")

    digest = hashlib.sha256()
    blob = hashlib.new(algorithm, b"blob %d\0" % before.st_size) if algorithm else None
    crlf = cr = lf = bad = nul = 0
    previous = b""
    content = bytearray() if capture else None
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0)
    fd = _open_file(base, relative, flags)
    with os.fdopen(fd, "rb") as stream:
        opened = os.fstat(stream.fileno())
        if not stat.S_ISREG(opened.st_mode) or not os.path.samestat(before, opened):
            raise ValueError("Verification input was replaced")
        while True:
            block = stream.read(_CHUNK)
            if not block:
                break
            digest.update(block)
            if content is not None:
                content.extend(block)
            if blob:
                blob.update(block)
            if conversions:
                crlf += block.count(b"\r\n") + int(previous == b"\r" and block.startswith(b"\n"))
                cr += block.count(b"\r")
                lf += block.count(b"\n")
                nul += block.count(b"\0")
                bad += block.translate(_BAD).count(1)
                previous = block[-1:]
        after = os.fstat(stream.fileno())
    current = path.lstat()
    if (not os.path.samestat(before, after) or not os.path.samestat(before, current)
            or (before.st_size, before.st_mode, before.st_mtime_ns, before.st_ctime_ns)
            != (after.st_size, after.st_mode, after.st_mtime_ns, after.st_ctime_ns)):
        raise ValueError("Verification input changed while reading")
    bad -= int(previous == b"\x1a")
    printable = before.st_size - cr - lf - nul - bad
    binary = bool(nul or cr != crlf or bad > (printable >> 7))
    mode = "100755" if before.st_mode & stat.S_IXUSR else "100644"
    value = ("file", oct(stat.S_IMODE(before.st_mode)), digest.hexdigest(),
             blob.hexdigest() if blob else None, crlf, binary, mode)
    return value + (bytes(content),) if content is not None else value


def _normalized_blob(base: Path, relative: Path, algorithm: str, crlf: int,
                     expected: str, expected_mode: str) -> str:
    """Hash Git's CRLF-to-LF conversion without invoking a clean filter."""
    if not _parents(base, relative):
        raise ValueError("Verification input disappeared")
    path = base / relative
    before = path.lstat()
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0)
    fd = _open_file(base, relative, flags)
    with os.fdopen(fd, "rb") as stream:
        opened = os.fstat(stream.fileno())
        if not stat.S_ISREG(opened.st_mode) or not os.path.samestat(before, opened):
            raise ValueError("Verification input was replaced")
        digest = hashlib.new(algorithm, b"blob %d\0" % (before.st_size - crlf))
        original = hashlib.sha256()
        tail = b""
        while True:
            block = stream.read(_CHUNK)
            if not block:
                break
            original.update(block)
            block = tail + block
            tail = b"\r" if block.endswith(b"\r") else b""
            digest.update((block[:-1] if tail else block).replace(b"\r\n", b"\n"))
        digest.update(tail)
        after = os.fstat(stream.fileno())
    if ((before.st_size, before.st_mode, before.st_mtime_ns, before.st_ctime_ns)
            != (after.st_size, after.st_mode, after.st_mtime_ns, after.st_ctime_ns)
            or not os.path.samestat(before, path.lstat()) or original.hexdigest() != expected
            or oct(stat.S_IMODE(before.st_mode)) != expected_mode):
        raise ValueError("Verification input changed while reading")
    return digest.hexdigest()


def _walk(base: Path, relative: Path, *, exclude: Path | None = None):
    path = base / relative
    try:
        info = path.lstat()
    except FileNotFoundError:
        return
    if not stat.S_ISDIR(info.st_mode) or stat.S_ISLNK(info.st_mode) or (
            getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0)):
        raise ValueError("Invalid verification input directory")
    fd = _directory_fd(base, relative) if _OPENAT else None
    try:
        with os.scandir(fd if fd is not None else path) as entries:
            names = sorted(entry.name for entry in entries)
    finally:
        if fd is not None:
            os.close(fd)
    for name in names:
        child = relative / name
        if child == exclude or (not relative.parts and name == ".git"):
            continue
        item = (base / child).lstat()
        if stat.S_ISDIR(item.st_mode) and not stat.S_ISLNK(item.st_mode):
            yield from _walk(base, child, exclude=exclude)
        else:
            yield child


def _task_input(path: Path) -> bool:
    return len(path.parts) == 1 and path.name in _TASK_FILES or path.parts[:1] == ("research",)


def _add(digest, *values: bytes) -> None:
    for value in values:
        digest.update(len(value).to_bytes(8, "big"))
        digest.update(value)


def _requirements(content: bytes) -> str:
    data = json.loads(content)
    if not isinstance(data, dict) or any(
            data.get(key) is not None and not isinstance(data[key], str)
            for key in ("title", "description")):
        raise ValueError("Invalid task requirements")
    fields = [(key in data, data.get(key)) for key in ("title", "description")]
    canonical = json.dumps(fields, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def snapshot(root: Path, heap: Path, folder: Path, *, baseline: str | None = None) -> str:
    """Fingerprint business, rule and task inputs; raise ValueError if uncertain."""
    if baseline is None:
        raise ValueError("Missing verification baseline")
    try:
        return _snapshot(root, heap, folder, baseline)
    except (OSError, UnicodeError, subprocess.SubprocessError, RecursionError) as exc:
        raise ValueError("Cannot read verification inputs safely") from exc


def _snapshot(root: Path, heap: Path, folder: Path, baseline: str | None) -> str:
    root_arg = Path(os.path.abspath(root))
    root = root_arg.resolve(strict=True)
    heap_arg = Path(os.path.abspath(heap))
    folder_arg = Path(os.path.abspath(folder))
    heap_real = heap_arg.resolve(strict=True)
    if not root.is_dir() or not heap_real.is_dir() or root == heap_real:
        raise ValueError("Invalid verification roots")
    try:
        task = folder_arg.relative_to(heap_arg)
    except ValueError:
        task = folder_arg.relative_to(heap_real)
    if not task.parts or task.parts[0] != "tasks":
        raise ValueError("Task is outside the knowledge root")
    if not _parents(heap_real, task / "input"):
        raise ValueError("Invalid task directory")
    if not (heap_real / task).is_dir() or (heap_real / task).is_symlink():
        raise ValueError("Invalid task directory")
    heap_relative = None
    for root_path in (root_arg, root):
        try:
            heap_relative = heap_arg.relative_to(root_path)
            break
        except ValueError:
            pass

    def logical(path: Path) -> tuple[str, Path] | None:
        if heap_relative is not None and (path == heap_relative or heap_relative in path.parents):
            local = path.relative_to(heap_relative)
            if local in (Path("config.yaml"), Path("workflow.md")) or local.parts[:1] == ("spec",):
                return "rule", local
            if task in local.parents:
                part = local.relative_to(task)
                if part == Path("task.json") or _task_input(part):
                    return "task", part
            return None
        return "business", path

    files: dict[tuple[str, Path], tuple[Path, Path, bool]] = {}
    for name in ("config.yaml", "workflow.md"):
        files[("rule", Path(name))] = (heap_real, Path(name), True)
    for name in _walk(heap_real, Path("spec")):
        files[("rule", name)] = (heap_real, name, True)
    for name in _TASK_FILES:
        files[("task", Path(name))] = (heap_real, task / name, True)
    task_key = ("task", Path("task.json"))
    files[task_key] = (heap_real, task / "task.json", True)
    for name in _walk(heap_real, task / "research"):
        files[("task", name.relative_to(task))] = (heap_real, name, True)

    is_git = _repository(root)
    index: dict[Path, tuple[str, str]] = {}
    head: dict[Path, tuple[str, str]] = {}
    algorithm = "sha1"
    if is_git:
        index, head, intent, algorithm, index_bytes, head_tree, current = _entries(root)
        if baseline == "unborn":
            verified = {}
        elif (isinstance(baseline, str)
              and re.fullmatch(r"[0-9a-f]{40}" if algorithm == "sha1" else r"[0-9a-f]{64}", baseline)):
            _, kind, _ = _git(root, "cat-file", "-t", baseline)
            if kind.strip() != b"commit":
                raise ValueError("Verification baseline is not a commit")
            verified = head if baseline == current else _tree(root, baseline)
            if baseline != current:
                _check_blobs(root, verified.values(), algorithm)
        else:
            raise ValueError("Missing or invalid Git verification baseline")
        _, output, _ = _git(root, "ls-files", "--others", "--exclude-standard", "-z")
        visible = set(index) | intent | {Path(os.fsdecode(name)) for name in output.split(b"\0") if name}
    else:
        if baseline != "manual":
            raise ValueError("Invalid non-Git verification baseline")
        verified = {}
        visible = set(_walk(root, Path(), exclude=heap_relative))

    staged: dict[tuple[str, Path], tuple[str, str] | None] = {}
    head_entries: dict[tuple[str, Path], tuple[str, str] | None] = {}
    verified_entries: dict[tuple[str, Path], tuple[str, str] | None] = {}
    paths: dict[tuple[str, Path], Path] = {}
    for path in visible | set(head) | set(verified):
        key = logical(path)
        if key is None:
            continue
        if key in paths and paths[key] != path:
            raise ValueError("Ambiguous verification input path")
        paths[key] = path
        staged[key], head_entries[key], verified_entries[key] = (
            index.get(path), head.get(path), verified.get(path))
        if key[0] == "business":
            files[key] = (root, path, False)

    records = {}
    candidates = []
    for key, (base, path, metadata) in files.items():
        entry = staged.get(key)
        changed = entry != head_entries.get(key)
        committed = head_entries.get(key) != verified_entries.get(key)
        needs_blob = bool(entry and changed or head_entries.get(key) and committed)
        value = _read(base, path, algorithm if is_git and needs_blob else None,
                      metadata=metadata, conversions=needs_blob, capture=key == task_key)
        if key == task_key:
            if value is None:
                raise ValueError("Missing task requirements")
            records[key] = ("task", "requirements", _requirements(value[7]))
            continue
        if value is not None:
            records[key] = value
        if is_git and changed:
            candidates.append(key)
    candidates.extend(key for key in staged if key not in files and staged[key] != head_entries.get(key))

    pending: dict[tuple[str, Path], set[tuple[str, str]]] = {}
    extras: dict[tuple[str, Path], set[tuple[str, str]]] = {}

    def add_extra(key, entry):
        extras.setdefault(key, set()).add(entry)

    def compare(key, entry):
        value = records.get(key)
        if value is None:
            if entry:
                add_extra(key, entry)
        elif entry is None:
            add_extra(key, ("deleted", ""))
        else:
            mode = value[1] if value[0] == "link" else value[6]
            if mode != entry[0]:
                add_extra(key, entry)
            elif value[3] != entry[1]:
                pending.setdefault(key, set()).add(entry)

    for key in candidates:
        compare(key, staged.get(key))
    for key in head_entries:
        if key != task_key and head_entries[key] != verified_entries.get(key):
            compare(key, head_entries[key])

    if is_git:
        task_blobs = {}

        def task_fields(entry):
            if entry is None:
                return None
            if entry[0] not in ("100644", "100755"):
                raise ValueError("Invalid task requirements in Git")
            if entry[1] not in task_blobs:
                _, content, _ = _git(root, "cat-file", "blob", entry[1])
                task_blobs[entry[1]] = _requirements(content)
            return task_blobs[entry[1]]

        present = records[task_key][2]
        staged_task, head_task, old_task = (staged.get(task_key), head_entries.get(task_key),
                                            verified_entries.get(task_key))
        if staged_task != head_task:
            staged_fields = task_fields(staged_task)
            if staged_fields != present:
                add_extra(task_key, ("requirements", staged_fields or "deleted"))
        if head_task != old_task:
            head_fields = task_fields(head_task)
            if head_fields != task_fields(old_task) and head_fields != present:
                add_extra(task_key, ("requirements", head_fields or "deleted"))

    if pending:
        raw = b"".join(os.fsencode(paths[key]) + b"\0" for key in pending)
        _, attrs, _ = _git(root, "check-attr", "--stdin", "-z", "text", "eol", "ident",
                           "working-tree-encoding", "filter", data=raw)
        fields = attrs.split(b"\0")
        if fields[-1:] != [b""] or (len(fields) - 1) != len(pending) * 15:
            raise ValueError("Invalid Git attributes")
        _, config, _ = _git(root, "config", "--get", "core.autocrlf", allowed=(0, 1))
        autocrlf = config.strip().lower()
        if autocrlf not in (b"", b"false", b"no", b"off", b"0", b"true", b"yes", b"on", b"1", b"input"):
            raise ValueError("Unsupported Git line ending configuration")
        for number, key in enumerate(pending):
            group = fields[number * 15:(number + 1) * 15]
            attrs_for_path = {group[i + 1]: group[i + 2] for i in range(0, 15, 3)}
            if (any(group[i] != os.fsencode(paths[key]) for i in range(0, 15, 3))
                    or set(attrs_for_path) != {b"text", b"eol", b"ident", b"working-tree-encoding", b"filter"}):
                raise ValueError("Invalid Git attributes")
            if any(attrs_for_path[name] not in (b"unspecified", b"unset")
                   for name in (b"ident", b"working-tree-encoding", b"filter")):
                raise ValueError("Cannot compare a staged input requiring Git conversion or a filter")
            value = records[key]
            text = attrs_for_path[b"text"]
            eol = attrs_for_path[b"eol"]
            auto = text == b"auto" or (text == b"unspecified" and eol == b"unspecified")
            convert = text == b"set" or eol in (b"lf", b"crlf") or (
                auto and (text == b"auto" or autocrlf in (b"true", b"yes", b"on", b"1", b"input"))
                and not value[5])
            normalized = None
            if value[0] == "file" and value[4] and convert:
                base, path, _ = files[key]
                normalized = _normalized_blob(base, path, algorithm, value[4], value[2], value[1])
            for entry in pending[key]:
                if normalized != entry[1]:
                    add_extra(key, entry)

    if is_git:
        _, current_index, _ = _git(root, "ls-files", "--stage", "--debug", "-z")
        current_head, current_tree, _ = _git(
            root, "rev-parse", "--verify", "--quiet", "HEAD^{tree}", allowed=(0, 1))
        _, current_others, _ = _git(root, "ls-files", "--others", "--exclude-standard", "-z")
        if current_index != index_bytes or (current_head, current_tree) != head_tree or current_others != output:
            raise ValueError("Git inputs changed while reading")

    digest = hashlib.sha256(b"heap-unattended-inputs-v1\0")
    for key in sorted(records, key=lambda item: (item[0], os.fsencode(item[1]))):
        value = records[key]
        _add(digest, key[0].encode(), os.fsencode(key[1]), *(str(part).encode() for part in value[:3]))
    for key in sorted(extras, key=lambda item: (item[0], os.fsencode(item[1]))):
        for entry in sorted(extras[key]):
            _add(digest, b"index", key[0].encode(), os.fsencode(key[1]), entry[0].encode(), entry[1].encode())
    return ("git:" if is_git else "manual:") + digest.hexdigest()
