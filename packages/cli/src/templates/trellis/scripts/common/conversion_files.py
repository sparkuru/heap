"""Data and template boundaries for installed Shared/Private conversion."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
from pathlib import Path
import shutil
import stat
import sys

from . import private_history_git as git
from .context_files import PROJECT_PATHS, decode_document
from .identity_files import inspect_path, require
from .identity_registry import home, unique
from .private_convert import snapshot, digest
from .private_init_transaction import owner

RECEIPT = ".template-hashes.json"
# f9809fae91aa's installed AGENTS template, excluding and including its LF.
# A legacy migration receipted the entire customized document, so its hash
# cannot by itself establish ownership of this block.
HISTORICAL_AGENTS_BLOCK = "f4cd0cd9318d1a66ec614e820d916f056c25ff183e179e1da7200cabf9aed100"
HISTORICAL_AGENTS_TEMPLATE = "1296c23fa66cb763ebabb643ea0f067173233b830d95865c44d046a4ad015006"
LEGACY_AGENTS_BLOCKS = {
    "79d35834c94981abfdd77a576480a54f5f5d0ba1335dd3eb9181c1ce47a157ab",
    "cfc5e730c255283f56bd4fba6ddae595c90ee4614e98483db31396f890f63592",
    "c1f511b1cfc1902f2147da159f09cc51f380b0c9e341cdb3ac5dea5233f3e307",
    "6cacfe99748b435d0660c2463c697bc323d53798aecf3492283ca8eac1b29682",
    "9dec40778abf8343aa40e3e7197cf8d0e310b500e02647b3e2412edbbfccab1b",
    "2f561e9815f6ab9a8a0190f272f08971aad291c9fd125d9453dc31f2fae44a41",
}
BACKUP_DIR = re.compile(r"^\.backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}(?:-[A-Za-z0-9]{6})?$")


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def fingerprint(path: Path) -> str | None:
    """Include empty directories, file modes and contents, never follow links."""
    try:
        info = path.lstat()
    except FileNotFoundError:
        return None
    if stat.S_ISDIR(info.st_mode):
        return digest(snapshot(path))
    require(inspect_path(path, directory=False) and info.st_uid == os.geteuid())
    return digest({"mode": stat.S_IMODE(info.st_mode), "hash": sha(path.read_bytes())})


def create(path: Path, data: bytes, executable: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("xb") as stream:
        stream.write(data)
    if executable:
        path.chmod(0o700)


def developer(state: Path) -> bytes | None:
    name = owner(state)
    if not name:
        return None
    # Never export arbitrary fields from the private state directory.
    data = (state / ".developer").read_bytes()
    if any(line != f"name={name}" and not re.fullmatch(r"initialized_at=[0-9T:.+ -]+", line)
           for line in data.decode().splitlines()):
        raise ValueError("Unexpected .developer metadata")
    return data


def confirm_context(paths: list[str], confirmed: list[str]) -> None:
    if sorted(confirmed) != sorted(paths):
        flags = " ".join(f"--export-context {name}" for name in sorted(paths))
        raise ValueError("Review private context before sharing. Confirm exactly these paths: "
                         + (flags or "(none)"))


def knowledge(source: Path, target: Path, private_source: bool, templates: dict,
              confirmed: list[str] | None = None) -> list[str]:
    from private_runtime_entry import render_workflow

    shared_default = templates["core"]["workflow.md"]
    private_default = render_workflow(shared_default)
    old, new = (private_default, shared_default) if private_source else (shared_default, private_default)
    entries = snapshot(source, knowledge=private_source)
    require(entries.get("workflow.md", [None, None])[1])
    if ".git" in entries:
        raise ValueError("Refusing to move a nested .heap Git repository")
    documents = sorted(entries.keys() & set(git.CONTEXT_PATHS))
    if private_source:
        if "AGENTS.md" in documents and PROJECT_PATHS["AGENTS"] in documents:
            raise ValueError("AGENTS.md and context/AGENTS.md conflict. Preserve both and resolve before export.")
        confirm_context(documents, confirmed or [])
    for name, (_, content) in sorted(entries.items()):
        parts = name.split("/")
        if name == "context" and content is None:
            continue
        if name in documents:
            require(content is not None and (private_source or name != "AGENTS.md"))
            data = (source / name).read_bytes()
            require(sha(data) == content)
            decode_document(data)
            create(target / (PROJECT_PATHS["AGENTS"] if name == "AGENTS.md" else name), data)
            continue
        if parts[0] == "context":
            raise ValueError(f"Review unsupported context before conversion: {name}")
        if parts[0] not in git.BASE_ROOTS:
            if private_source and (not parts[0].startswith(".") or parts[0] == ".gitignore"):
                raise ValueError(f"Review unsupported private knowledge before export: {name}")
            continue
        if not git.managed(name):
            if ".git" in parts:
                raise ValueError(f"Nested repository in {name}")
            if any(part.startswith(".") for part in parts):
                if not private_source and not any(part in (".agents", ".agent-log", ".session-id",
                                                          ".plan-log", ".runtime") for part in parts):
                    raise ValueError(f"Review hidden Shared knowledge before conversion: {name}")
                continue  # Local logs, session pointers and other hidden state.
            raise ValueError(f"Unsupported knowledge path: {name}")
        if any(part.lower() in ("credentials", "credentials.json", "auth.json", "id_rsa",
                                "id_ed25519", "secrets", "secrets.json", "__pycache__")
               or part.lower().endswith((".pem", ".key", ".p12", ".pfx", ".pyc"))
               for part in parts):
            raise ValueError(f"Review sensitive or local file before conversion: {name}")
        if content is None:
            require(len(parts) > 1 or name in git.KNOWLEDGE_DIRS)
            (target / name).mkdir()
        else:
            require(name not in git.KNOWLEDGE_DIRS)
            data = (source / name).read_bytes()
            require(sha(data) == content)
            if name == "workflow.md" and data == old.encode():
                data = new.encode()
            create(target / name, data)
    for folder in git.DIRECTORIES:
        (target / folder).mkdir(exist_ok=True)
    return documents


def template_hash(body: str) -> str:
    return sha(body.replace("\r\n", "\n").encode())


def receipt_hash(data: bytes) -> str:
    return sha(data.replace(b"\r\n", b"\n"))


def package_spec_roots(record: dict) -> list[str] | None:
    if "packageSpecRoots" not in record:
        return None
    roots = record["packageSpecRoots"]
    require(isinstance(roots, list) and all(
        isinstance(root, str) and root.startswith(".heap/spec/")
        and all(part not in ("", ".", "..") and "\\" not in part and "\0" not in part
                for part in root.split("/")) for root in roots))
    return roots


def agents_span(data: bytes) -> tuple[int, int]:
    start, end = b"<!-- HEAP:START -->", b"<!-- HEAP:END -->"
    if (data.count(start) != 1 or data.count(end) != 1
            or b"<!-- TRELLIS:" in data):
        raise ValueError("Ambiguous AGENTS.md markers")
    first, last = data.index(start), data.index(end) + len(end)
    if last < first or b"<!-- HEAP:" in data[:first] + data[last:]:
        raise ValueError("Ambiguous AGENTS.md markers")
    return first, last


def migration_backup(root: Path, data: bytes, receipt: bytes | None = None) -> tuple[bytes, bytes, int] | None:
    """Read the unique, checksummed applied migration for this checkout and document."""
    try:
        canonical = str(root.resolve(strict=True))
        directory = home() / "migrations"
        if not inspect_path(directory, private=True):
            return None
        directory /= sha(canonical.encode())
        if not inspect_path(directory, private=True):
            return None
        names = [item for item in directory.iterdir()
                 if not re.fullmatch(r"\.trellis-write-[a-zA-Z0-9]{6}", item.name)]
        if len(names) != 1:
            return None
        match = re.fullmatch(r"applied\.([0-9a-f]{64})\.json", names[0].name)
        if not match or not inspect_path(names[0], directory=False, private=True):
            return None
        raw = names[0].read_bytes()
        if sha(raw) != match[1]:
            return None
        tx = json.loads(raw, object_pairs_hook=unique)
        if (not isinstance(tx, dict) or tx.get("version") != 2 or tx.get("root") != canonical
                or not isinstance(tx.get("backup"), list) or not isinstance(tx.get("changes"), list)
                or not isinstance(tx.get("moves"), list) or not isinstance(tx.get("createdDirs"), list)):
            return None

        def records(group: str) -> dict:
            entries = tx[group]
            if not all(isinstance(item, dict) and isinstance(item.get("name"), str) for item in entries):
                raise ValueError("Invalid migration records")
            result = {item["name"]: item for item in entries}
            if len(result) != len(entries):
                raise ValueError("Duplicate migration records")
            return result

        backup, changes = records("backup"), records("changes")
        agents = changes["AGENTS.md"]
        manifest = changes[".trellis/.template-hashes.json"]
        for change in (agents, manifest):
            if (set(change) != {"name", "after", "access"}
                    or not isinstance(change["after"], str)
                    or not re.fullmatch(r"[0-9a-f]{64}", change["after"])
                    or not isinstance(change["access"], str)
                    or not re.fullmatch(r"[0-9a-f]{64}", change["access"])):
                return None
        if agents["after"] != sha(data) or (receipt is not None and manifest["after"] != sha(receipt)):
            return None
        for name in ("AGENTS.md", ".trellis/.template-hashes.json"):
            saved = backup[name]
            if (set(saved) != {"name", "mode", "bytes"} or type(saved["mode"]) is not int
                    or not 0 <= saved["mode"] <= 0o7777):
                return None
        original = base64.b64decode(backup["AGENTS.md"]["bytes"], validate=True)
        old_receipt = base64.b64decode(backup[".trellis/.template-hashes.json"]["bytes"], validate=True)
        return original, old_receipt, backup["AGENTS.md"]["mode"]
    except (OSError, ValueError, TypeError, KeyError, UnicodeError, RecursionError):
        return None


def prior_migration_receipt(root: Path, data: bytes, baseline: str, receipt: bytes) -> bool:
    """Prove the pre-live-document receipt using this checkout's applied backup."""
    try:
        saved = migration_backup(root, data, receipt)
        if saved is None:
            return False
        original, old_receipt, _ = saved
        # The old planner rejected non-UTF-8 documents before replacing a span.
        if original.decode("utf-8").encode("utf-8") != original:
            return False
        old_record = json.loads(old_receipt, object_pairs_hook=unique)
        old_hash = old_record["hashes"]["AGENTS.md"]
        if old_record.get("__version") != 2 or not isinstance(old_hash, str):
            return False
        legacy_start, legacy_end = b"<!-- TRELLIS:START -->", b"<!-- TRELLIS:END -->"
        if legacy_start in original or legacy_end in original:
            if (original.count(legacy_start) != 1 or original.count(legacy_end) != 1
                    or b"<!-- HEAP:" in original):
                return False
            first = original.index(legacy_start)
            last = original.index(legacy_end) + len(legacy_end)
        else:
            first, last = agents_span(original)
        if last < first:
            return False
        old_span = original[first:last]
        if (old_hash not in (receipt_hash(original), receipt_hash(old_span), receipt_hash(old_span + b"\n"))
                and not (legacy_start in original and receipt_hash(old_span) in LEGACY_AGENTS_BLOCKS)):
            return False
        a, b = agents_span(data)
        preimage = original[:first] + data[a:b] + original[last:]
        if receipt_hash(preimage) != baseline:
            return False
        # The affected release could rewrite live .trellis paths after hashing.
        # Accept only that exact byte transformation, with at least one rewrite.
        i = j = rewrites = 0
        while i < len(preimage) and j < len(data):
            if preimage[i:i + 9] == b".trellis/" and data[j:j + 6] == b".heap/":
                i += 9
                j += 6
                rewrites += 1
            elif preimage[i] == data[j]:
                i += 1
                j += 1
            else:
                return False
        return bool(rewrites and i == len(preimage) and j == len(data))
    except (OSError, ValueError, TypeError, KeyError, UnicodeError, RecursionError):
        return False


def agents_remaining(data: bytes, body: str, baseline: str, root: Path, receipt: bytes) -> bytes:
    first, last = agents_span(data)
    template = body.encode()
    a, b = agents_span(template)
    current = data[first:last] == template[a:b]
    historical = sha(data[first:last]) == HISTORICAL_AGENTS_BLOCK
    if not current and not historical:
        raise ValueError("Modified managed block in AGENTS.md")
    normal = ((current and baseline == template_hash(body))
              or (historical and baseline == HISTORICAL_AGENTS_TEMPLATE))
    whole_document = baseline == receipt_hash(data)
    stale_migration = (not normal and not whole_document and historical
                       and prior_migration_receipt(root, data, baseline, receipt))
    if not normal and not whole_document and not stale_migration:
        raise ValueError("Unverified template receipt for AGENTS.md")
    # Migration and update have receipted entire mixed documents. If that is
    # the baseline, their suffix, including its first newline, is user data.
    if normal:
        if current and template[a:] and data[first:].startswith(template[a:]):
            last = first + len(template[a:])
        elif historical and sha(data[first:last + 1]) == HISTORICAL_AGENTS_TEMPLATE:
            last += 1
    return data[:first] + data[last:]


def migrated_text(original: bytes, migrated: bytes) -> bool:
    """Allow only live-document path substitutions outside the managed block."""
    i = j = 0
    while i < len(original) and j < len(migrated):
        if (original[i:i + 9] in (b".trellis/", b".trellis\\")
                and migrated[j:j + 6] == b".heap" + original[i + 8:i + 9]):
            i += 9
            j += 6
        elif original[i] == migrated[j]:
            i += 1
            j += 1
        else:
            return False
    return i == len(original) and j == len(migrated)


def prove_tracked_agents(root: Path, original_blob: bytes, data: bytes, body: str,
                         receipt: bytes, restored: bool = False) -> None:
    """Connect the checked Git blob to the exact applied migration and current document."""
    try:
        saved = migration_backup(root, data, None if restored else receipt)
        if saved is None:
            raise ValueError("Missing migration backup")
        original, old_receipt, mode = saved
        require(original == original_blob and stat.S_IMODE((root / "AGENTS.md").stat().st_mode) == mode)
        require(original.decode("utf-8").encode("utf-8") == original)
        old_record = json.loads(old_receipt, object_pairs_hook=unique)
        require(isinstance(old_record, dict) and isinstance(old_record.get("hashes"), dict))
        old_hash = old_record["hashes"]["AGENTS.md"]
        require(old_record.get("__version") == 2 and isinstance(old_hash, str)
                and re.fullmatch(r"[0-9a-f]{64}", old_hash))
        start, end = b"<!-- TRELLIS:START -->", b"<!-- TRELLIS:END -->"
        if start in original or end in original:
            require(original.count(start) == original.count(end) == 1 and b"<!-- HEAP:" not in original)
            first, last = original.index(start), original.index(end) + len(end)
            require(last > first and receipt_hash(original[first:last]) in LEGACY_AGENTS_BLOCKS)
        else:
            first, last = agents_span(original)
            a, b = agents_span(body.encode())
            old_span = original[first:last]
            require((old_span == body.encode()[a:b] or sha(old_span) == HISTORICAL_AGENTS_BLOCK)
                    and old_hash in (receipt_hash(original), receipt_hash(old_span),
                                     receipt_hash(old_span + b"\n")))
        record = json.loads(receipt, object_pairs_hook=unique)
        require(isinstance(record, dict) and record.get("__version") == 2
                and isinstance(record.get("hashes"), dict))
        baseline = record["hashes"]["AGENTS.md"]
        require(isinstance(baseline, str) and re.fullmatch(r"[0-9a-f]{64}", baseline))
        agents_remaining(data, body, baseline, root, receipt)
        a, b = agents_span(data)
        require(migrated_text(original[:first], data[:a]))
        # The current planner inserted the template's final LF; older planners did not.
        inserted = data[b:b + 1] == b"\n" and migrated_text(original[last:], data[b + 1:])
        require(inserted or (baseline != template_hash(body) and migrated_text(original[last:], data[b:])))
    except (OSError, ValueError, TypeError, KeyError, UnicodeError, RecursionError) as exc:
        raise ValueError("Unverified tracked AGENTS.md migration provenance or original Git blob") from exc


def migrated_attributes(base: bytes) -> bytes | None:
    """Recognize the unambiguous single-rule legacy migration exactly."""
    rule = rb"(?m)^([ \t]*/?)\.trellis(/workspace/\*/journal-\*\.md[ \t]+merge=union[ \t]*)(\r?)$"
    if len(re.findall(rule, base)) != 1 or b".heap/workspace/*/journal-*.md" in base:
        return None
    return re.sub(rule, rb"\1.heap\2\3", base)


def git_baseline(root: Path, name: str) -> tuple[dict, bytes] | None:
    """Read a normal stage-zero entry identical to HEAD without touching the index."""
    def run(*args: str) -> bytes:
        return git.execute(root, list(args), business=True)

    require(name in ("AGENTS.md", ".gitattributes"))
    index = run("ls-files", "-v", "--stage", "-z", "--", name)
    revision = run("rev-parse", "--revs-only", "HEAD").strip()
    entry = run("ls-tree", "-z", "HEAD", "--", name) if revision else b""
    if not index and not entry:
        return None
    path = os.fsencode(name)
    match = re.fullmatch(rb"(100644|100755) blob ([0-9a-f]+)\t" + re.escape(path) + rb"\x00", entry)
    if (not match or not re.fullmatch(rb"[0-9a-f]{40,64}", revision)
            or index != b"H " + match[1] + b" " + match[2] + b" 0\t" + path + b"\0"):
        raise ValueError(f"Staged, sparse, skip-worktree or assume-unchanged {name} conflicts with conversion")
    if name == "AGENTS.md" and run("config", "--bool", "--default=false", "--get", "core.sparseCheckout") != b"false\n":
        raise ValueError("Sparse checkout conflicts with tracked AGENTS.md conversion")
    blob = run("cat-file", "blob", match[2].decode())
    return dict(head=revision.decode(), mode=match[1].decode(), object=match[2].decode(), hash=sha(blob)), blob


def attributes(root: Path) -> bytes | None:
    baseline = git_baseline(root, ".gitattributes")
    return baseline[1] if baseline is not None else None


def check_extras(local: Path, core: dict, hashes: dict) -> None:
    """Do not silently discard project data when regenerating the runtime."""
    entries = snapshot(local)
    for name, (_, content) in entries.items():
        top = name.split("/")[0]
        if BACKUP_DIR.fullmatch(top) and entries[top][1] is None:
            if name == top:
                print(f"Update backup retained in conversion transaction: .heap/{top}", file=sys.stderr)
            continue
        if top in (*git.BASE_ROOTS, "context", ".runtime", ".current-task", ".developer", ".version", RECEIPT):
            continue
        if name == "." or "__pycache__" in name.split("/"):
            continue
        if content is None and any(key.startswith(name + "/") for key in core):
            continue
        if name.startswith(("scripts/", "bin/")) and (name in core or ".heap/" + name in hashes):
            if content != hashes.get(".heap/" + name):
                print(f"Modified runtime retained only in transaction backup: .heap/{name}", file=sys.stderr)
            continue
        if (name == ".gitignore" and content) or (name in core and content == template_hash(core[name])):
            continue
        raise ValueError(f"Preserve or relocate unsupported user file before conversion: .heap/{name}")


def scrub(root: Path, templates: dict, stage: Path) -> dict[str, str | None]:
    """Require both an installation receipt and matching installed template bytes."""
    local = root / ".heap"
    receipt = (local / RECEIPT).read_bytes()
    record = json.loads(receipt, object_pairs_hook=unique)
    require(isinstance(record, dict) and record.get("__version") == 2)
    package_spec_roots(record)
    hashes = record.get("hashes")
    if not isinstance(hashes, dict) or ".heap/scripts/heap.py" not in hashes:
        raise ValueError("Invalid or unsafe project metadata")
    check_extras(local, templates["core"], hashes)
    # The prior release may differ. Verify its receipt, never execute or
    # publish the old launcher when rendering Shared again.
    if hashes.get(".heap/bin/heap") != sha((local / "bin/heap").read_bytes()):
        raise ValueError("Cannot verify Shared launcher ownership. Review .heap/bin/heap and receipt.")
    allowed = templates["integrations"]
    historical = templates["historical"]
    names = [key for key in hashes if not key.startswith(".heap/")]
    if any(key not in allowed and key not in historical for key in names):
        raise ValueError("Unsupported integration in template receipt. Review before converting.")
    changes = {}
    for name in sorted(allowed.keys() | historical.keys()):
        body = allowed.get(name)
        path = root / name
        for parent in reversed(path.relative_to(root).parents):
            inspect_path(root / parent)
        if not inspect_path(path, directory=False):
            if name in names:
                raise ValueError(f"Missing or sparse managed path: {name}. Review the installation.")
            continue
        initial = fingerprint(path)
        data = path.read_bytes()
        block = body.encode() if body is not None else None
        if name == ".gitattributes":
            assert block is not None
            if block not in data:
                if b".heap/workspace/*/journal-*.md" in data:
                    base = attributes(root)
                    if base is not None and b".trellis/workspace/*/journal-*.md" in base:
                        if migrated_attributes(base) != data:
                            raise ValueError("Modified migrated .gitattributes. Preserve edits before converting.")
                        create(stage / name, base)
                        shutil.copystat(path, stage / name)
                        changes[name] = initial
                continue
            base = attributes(root)
            if base is not None:
                separator = b"\n" if base.endswith(b"\n") else b"\n\n"
                if data != base + separator + block:
                    raise ValueError("Expected only the init append after HEAD in .gitattributes")
                create(stage / name, base)
                shutil.copystat(path, stage / name)
                changes[name] = initial
                continue
            if hashes.get(name) != template_hash(body) or data != block:
                continue  # Older init did not record ownership. Leave untracked bytes alone.
        elif name not in names:
            if (name == "AGENTS.md" and b"<!-- HEAP:" in data) or (
                    name.startswith((".codex/hooks", ".codex/agents/heap-", ".agents/skills/heap-"))
                    and (data == block or b".heap/" in data)) or (
                    name.startswith((".opencode/agents/heap-", ".opencode/commands/heap/",
                                     ".opencode/skills/heap-", ".opencode/plugins/"))
                    and (data == block or b".heap/" in data)):
                raise ValueError(f"Missing installation receipt for {name}")
            continue
        elif name == "AGENTS.md":
            assert body is not None
            remaining = agents_remaining(data, body, hashes[name], root, receipt)
            if remaining:
                create(stage / name, remaining)
                shutil.copystat(path, stage / name)
            changes[name] = initial
            continue
        elif not ((body is not None and hashes[name] == template_hash(body) and data == block)
                  or (historical.get(name) == sha(data) and hashes[name] == receipt_hash(data))):
            raise ValueError(f"Modified or unverified integration: {name}. Preserve edits before converting.")
        if name == ".gitattributes":
            assert block is not None
            if data.count(block) != 1:
                raise ValueError(f"Modified managed block in {name}")
            remaining = data.replace(block, b"", 1)
            if remaining:
                create(stage / name, remaining)
                shutil.copystat(path, stage / name)
        changes[name] = initial
    return changes


def shared(stage: Path, source: Path, state: Path, templates: dict,
           previous: Path | None, names: list[str], confirmed: list[str], business: Path) -> None:
    local = stage / ".heap"
    local.mkdir()
    knowledge(source, local, True, templates, confirmed)
    identity = developer(state)
    if identity:
        create(local / ".developer", identity)
    hashes = {}
    if previous and inspect_path(previous / ".heap/.gitignore", directory=False):
        create(local / ".gitignore", (previous / ".heap/.gitignore").read_bytes())
    if previous:
        # These were Shared update backups, not private knowledge. The caller
        # has already checked the complete saved .heap fingerprint.
        for backup in (previous / ".heap").iterdir():
            if not BACKUP_DIR.fullmatch(backup.name):
                continue
            expected = fingerprint(backup)
            require(expected and inspect_path(backup))
            shutil.copytree(backup, local / backup.name, copy_function=shutil.copy2)
            require(fingerprint(backup) == expected == fingerprint(local / backup.name))
    for name, body in templates["core"].items():
        if not (local / name).exists():
            create(local / name, body.encode(), name.endswith(".py") or name == "bin/heap")
        hashes[".heap/" + name] = template_hash(body)
    previous_hashes = {}
    previous_receipt = b""
    package_roots = None
    if previous:
        previous_receipt = (previous / ".heap" / RECEIPT).read_bytes()
        previous_record = json.loads(previous_receipt, object_pairs_hook=unique)
        require(isinstance(previous_record, dict) and previous_record.get("__version") == 2
                and isinstance(previous_record.get("hashes"), dict))
        previous_hashes = previous_record["hashes"]
        package_roots = package_spec_roots(previous_record)
    for name in names:
        body = templates["integrations"].get(name)
        if previous:
            original = previous / name
            require(inspect_path(original, directory=False))
            data = original.read_bytes()
            if name == "AGENTS.md":
                require(body is not None and name in previous_hashes)
                agents_remaining(data, body, previous_hashes[name], business, previous_receipt)
            elif name == ".gitattributes":
                base = attributes(business)
                if not (body is not None and body.encode() in data) and not (
                        base is not None and migrated_attributes(base) == data):
                    raise ValueError(f"Installed template changed for {name}")
            elif not ((body is not None and data == body.encode()
                        and previous_hashes.get(name) == template_hash(body))
                       or (templates["historical"].get(name) == sha(data)
                           and previous_hashes.get(name) == receipt_hash(data))):
                raise ValueError(f"Installed template changed for {name}")
            create(stage / name, data)
            shutil.copystat(original, stage / name)
        else:
            require(body is not None)
            data = body.encode()
            create(stage / name, data)
        if previous and name in previous_hashes:
            # A stale migration receipt was proved against the saved Shared
            # backup. Re-export can safely record its exact current document.
            if (name == "AGENTS.md" and body is not None
                    and previous_hashes[name] not in (receipt_hash(data), template_hash(body),
                                                       HISTORICAL_AGENTS_TEMPLATE)):
                hashes[name] = receipt_hash(data)
            else:
                hashes[name] = previous_hashes[name]
        elif body is not None and (name != ".gitattributes" or data == body.encode()):
            hashes[name] = template_hash(body)
    create(local / ".version", templates["version"].encode())
    record: dict[str, object] = {"__version": 2, "hashes": hashes}
    if package_roots is not None:
        record["packageSpecRoots"] = package_roots
    create(local / RECEIPT, (json.dumps(record, indent=2) + "\n").encode())
