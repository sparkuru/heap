"""Validate the installed init-private stdin contract before registration."""

from __future__ import annotations

import json
from pathlib import Path, PureWindowsPath
import sys
import unicodedata

from .identity_files import inspect_path, require
from .identity_registry import unique
from .private_history_git import managed
from .private_runtime import developer_name
from .types import TaskData

LIMIT = 16 * 1024 * 1024
BOOTSTRAP = "00-bootstrap-guidelines"
# Keep generated YAML plain and unambiguous for the dependency-free parser.
YAML_BREAKERS = set("/\\:*?#&!{}[],'`|<>\"")


def text(value: object) -> str:
    require(isinstance(value, str) and "\0" not in value)
    value.encode("utf-8")  # Reject unpaired surrogates from JSON escapes.
    return value


def component(value: str) -> None:
    require(len(value.encode("utf-8")) <= 255 and not PureWindowsPath(value).is_reserved()
            and not any(c in '<>"|?*' for c in value))


def validate_spec(spec: dict) -> None:
    require(isinstance(spec, dict))
    names = set()
    parents = set()
    for path, content in spec.items():
        require(managed("spec/" + path) and path.lower().endswith(".md"))
        parts = path.split("/")
        require(len(parts) <= 128 and len(path.encode("utf-8")) <= 3072)
        for part in parts:
            component(part)
        key = unicodedata.normalize("NFC", path).casefold()
        require(key not in names)
        names.add(key)
        parents.update(key[:i] for i, char in enumerate(key) if char == "/")
        text(content)
    require(names.isdisjoint(parents))


def _safe_chars(value: str) -> bool:
    return all(
        unicodedata.category(char)[0] != "C"
        and (char == " " or not char.isspace())
        and char.isprintable()
        and char not in YAML_BREAKERS
        for char in value
    )


def package_name(value: object) -> str:
    name = text(value)
    require(bool(name) and name == name.strip() and name not in (".", ".."))
    require(not name.startswith(".") and not name.endswith("."))
    component(name)
    require(_safe_chars(name))
    normalized = unicodedata.normalize("NFC", name).casefold()
    require(normalized != "guides")
    return name


def package_path(value: object) -> str:
    path = text(value)
    require(bool(path) and len(path.encode("utf-8")) <= 3072)
    parts = path.split("/")
    require(len(parts) <= 128)
    for part in parts:
        require(bool(part) and part not in (".", ".."))
        require(part == part.strip() and not part.startswith(".") and not part.endswith("."))
        require(part.casefold() != ".git")
        component(part)
        require(_safe_chars(part))
    return path


def validate_packages(plan: dict) -> None:
    if "packages" not in plan and "defaultPackage" not in plan:
        return
    require("packages" in plan and "defaultPackage" in plan)
    packages = plan["packages"]
    require(isinstance(packages, list) and packages)
    names = set()
    exact_names = set()
    paths = set()
    for entry in packages:
        require(
            isinstance(entry, dict)
            and set(entry) == {"name", "path", "isSubmodule", "isGitRepo"}
        )
        name = package_name(entry["name"])
        path = package_path(entry["path"])
        require(type(entry["isSubmodule"]) is bool and type(entry["isGitRepo"]) is bool)
        require(not (entry["isSubmodule"] and entry["isGitRepo"]))
        name_key = unicodedata.normalize("NFC", name).casefold()
        path_key = unicodedata.normalize("NFC", path).casefold()
        require(name_key not in names)
        require(path_key not in paths)
        names.add(name_key)
        exact_names.add(name)
        paths.add(path_key)
    default = text(plan["defaultPackage"])
    require(default in exact_names)
    # The caller supplies the complete spec map; it may only target declared
    # packages or shared guides, never arbitrary spec roots.
    require("spec" in plan and isinstance(plan["spec"], dict))
    for spec_path in plan["spec"]:
        top = spec_path.split("/", 1)[0]
        require(top in exact_names or top == "guides")


def config_template(templates: Path) -> str:
    source = templates / "trellis/config.yaml"
    require(inspect_path(source, directory=False))
    return source.read_text(encoding="utf-8")


def config_text(plan: dict, template: str) -> str:
    """Render the private knowledge config from validated package fields."""
    require("packages" in plan and "defaultPackage" in plan)
    lines = ["# Auto-detected monorepo packages", "packages:"]
    for entry in plan["packages"]:
        lines.append(f"  {entry['name']}:")
        lines.append(f"    path: {entry['path']}")
        if entry["isSubmodule"]:
            lines.append("    type: submodule")
        elif entry["isGitRepo"]:
            lines.append("    git: true")
    lines.append(f"default_package: {plan['defaultPackage']}")
    section = "\n".join(lines)
    body = template.rstrip()
    return f"{body}\n\n{section}\n" if body else f"{section}\n"


def validate_bootstrap(value: dict) -> None:
    require(isinstance(value, dict) and set(value) == {"task", "prd"})
    text(value["prd"])
    task = value["task"]
    require(isinstance(task, dict) and set(task) == set(TaskData.__annotations__))
    require(task["id"] == task["name"] == BOOTSTRAP and task["status"] == "planning")
    require(task["meta"] == {} and task["subtasks"] == task["children"] == [])
    require(isinstance(task["relatedFiles"], list))
    for path in task["relatedFiles"]:
        require(managed("spec/" + text(path)))
    for field in ("title", "description", "priority", "creator", "assignee", "createdAt", "notes"):
        text(task[field])
    for field in ("dev_type", "scope", "package"):
        if task[field] is not None:
            text(task[field])
    for field in ("branch", "base_branch", "worktree_path", "commit", "pr_url", "parent", "completedAt"):
        require(task[field] is None)


def parse(args: list[str]) -> dict:
    if args != ["--plan"]:
        require(len(args) <= 1 and "--plan" not in args)
        return {"user": developer_name(args[0])} if args else {}

    raw = sys.stdin.buffer.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("Private init plan exceeds 16 MiB")
    plan = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    require(isinstance(plan, dict) and type(plan.get("version")) is int and plan["version"] == 1)
    require(set(plan) <= {"version", "user", "spec", "workflow", "mainline", "bootstrap", "append",
                          "packages", "defaultPackage"})
    require(isinstance(plan.get("append", False), bool))
    component(developer_name(text(plan.get("user", "local"))))
    validate_spec(plan.get("spec", {}))
    validate_packages(plan)
    for key in ("workflow", "mainline"):
        if key in plan:
            text(plan[key])
    if "bootstrap" in plan:
        validate_bootstrap(plan["bootstrap"])
    return plan
