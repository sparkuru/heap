#!/usr/bin/env python3
"""Inspect or safely edit supported project configuration.

Usage:
    heap config [list] [--task DIR] [--json]
    heap config get <key> [--task DIR] [--json]
    heap config explain <key> [--task DIR] [--json]
    heap config set <key> <value> [--yes] [--json]
    heap config reset <key> [--yes] [--json]
"""

from __future__ import annotations

import argparse
from contextlib import redirect_stderr
from copy import deepcopy
import json
from io import StringIO
import os
from pathlib import Path
import re
import stat
import sys
from typing import NamedTuple, NoReturn

sys.dont_write_bytecode = True

from common import private_runtime
from common.config import (
    DEFAULT_CODEX_DISPATCH_MODE,
    DEFAULT_MAX_JOURNAL_LINES,
    DEFAULT_SESSION_AUTO_COMMIT,
    DEFAULT_SESSION_COMMIT_MESSAGE,
    DEFAULT_TASK_MODE,
    DEFAULT_TESTING_POLICY,
    TASK_MODES,
    TESTING_POLICIES,
    _get_config_path,
    parse_config_bool,
    resolve_codex_dispatch_mode,
    resolve_max_journal_lines,
    resolve_session_auto_commit,
    resolve_session_commit_message,
    resolve_task_mode,
    resolve_testing_policy,
)
from common.context_files import publish_document
from common.identity_files import inspect_path, require
from common.integration_store import FileState, metadata
from common.io import read_json_checked
from common.project_identity import Identity, checked_write, probe
from common.task_store import task_mode
from common.trellis_config import parse_simple_yaml

KEYS = (
    "task_mode",
    "testing_policy",
    "codex.dispatch_mode",
    "session_auto_commit",
    "session_commit_message",
    "max_journal_lines",
)
MAX_CONFIG_BYTES = 4 * 1024 * 1024
_BIDI = re.compile(r"[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]")


class QueryError(Exception):
    def __init__(
        self, code: str, message: str, status: int = 1, details: dict | None = None
    ):
        super().__init__(message)
        self.code = code
        self.status = status
        self.details = details


class ConfigArgumentParser(argparse.ArgumentParser):
    def error(self, message: str) -> NoReturn:
        raise QueryError("usage_error", "Invalid config command. Run `heap config --help`.", 2)


def _parser() -> ConfigArgumentParser:
    parser = ConfigArgumentParser(
        prog="heap config",
        description="Read or change supported project configuration.",
        allow_abbrev=False,
        epilog=(
            "Supported keys: " + ", ".join(KEYS) + ".\n"
            "Use `set <key> <value>` to change one project default and `reset <key>` "
            "to remove its explicit override. Writes reject --task. Risky changes "
            "need an interactive confirmation or --yes.\n"
            "Personal preferences and comparisons require the installed CLI: "
            "`heap config --user` or `heap config explain <key> --compare-user`."
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--task", help="Compare one exact task directory name")
    parser.add_argument("--json", action="store_true", help="Output one JSON object")
    parser.add_argument(
        "--yes", action="store_true", help="Confirm the impact of a config change"
    )
    subparsers = parser.add_subparsers(dest="action")

    list_parser = subparsers.add_parser("list", help="List the six supported settings")
    get_parser = subparsers.add_parser("get", help="Get one effective value")
    get_parser.add_argument("key")
    explain_parser = subparsers.add_parser("explain", help="Explain one setting")
    explain_parser.add_argument("key")
    set_parser = subparsers.add_parser("set", help="Set one project default")
    set_parser.add_argument("key")
    set_parser.add_argument("value")
    reset_parser = subparsers.add_parser("reset", help="Remove one project override")
    reset_parser.add_argument("key")

    for child in (list_parser, get_parser, explain_parser, set_parser, reset_parser):
        child.add_argument(
            "--task",
            default=argparse.SUPPRESS,
            help="Compare one exact task directory name (read commands only)",
        )
        child.add_argument(
            "--json",
            action="store_true",
            default=argparse.SUPPRESS,
            help="Output one JSON object",
        )
    for child in (set_parser, reset_parser):
        child.add_argument(
            "--yes",
            action="store_true",
            default=argparse.SUPPRESS,
            help="Confirm the displayed impact for this change",
        )
    return parser


def _load_project_config(root: Path) -> dict:
    path = _get_config_path(root)
    try:
        info = path.lstat()
    except FileNotFoundError:
        return {}
    except OSError:
        raise QueryError(
            "config_unreadable", "Project config.yaml cannot be inspected."
        ) from None
    if not stat.S_ISREG(info.st_mode):
        raise QueryError(
            "config_unreadable", "Project config.yaml is not a regular readable file."
        )
    try:
        content = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        raise QueryError(
            "config_undecodable", "Project config.yaml is not valid UTF-8."
        ) from None
    except OSError:
        raise QueryError("config_unreadable", "Project config.yaml cannot be read.") from None

    return _parse_project_config(content)


def _parse_project_config(content: str) -> dict:
    """Parse only the supported subset and reject partial parser recovery."""

    diagnostics = StringIO()
    try:
        with redirect_stderr(diagnostics):
            parsed = parse_simple_yaml(content, source="project config.yaml")
    except (IndexError, OverflowError, RecursionError, TypeError, ValueError):
        raise QueryError(
            "config_invalid", "Project config.yaml cannot be parsed reliably."
        ) from None
    if diagnostics.getvalue():
        raise QueryError(
            "config_unsupported",
            "Project config.yaml contains unsupported YAML syntax; inspection "
            "stopped to avoid reporting defaults as configured values.",
        )
    if not isinstance(parsed, dict):
        raise QueryError("config_invalid", "Project config.yaml is not a mapping.")
    return parsed


class ConfigEditError(ValueError):
    """The supported YAML subset cannot represent this edit without ambiguity."""


def _line_parts(line: str) -> tuple[str, str]:
    if line.endswith("\r\n"):
        return line[:-2], "\r\n"
    if line.endswith(("\n", "\r")):
        return line[:-1], line[-1:]
    return line, ""


def _line_ending(content: str) -> str:
    endings = re.findall(r"\r\n|\r|\n", content)
    if not endings:
        return "\n"
    counts = {ending: endings.count(ending) for ending in set(endings)}
    return max(counts, key=lambda ending: (counts[ending], -endings.index(ending)))


def _mapping_entries(content: str) -> dict[tuple[str, ...], tuple[int, int, str, int]]:
    """Index supported mapping lines without reserializing the user's document."""
    entries: dict[tuple[str, ...], tuple[int, int, str, int]] = {}
    stack: list[tuple[int, str]] = []
    for index, line in enumerate(content.splitlines(keepends=True)):
        body, _ending = _line_parts(line)
        if not body.strip() or body.lstrip(" ").startswith("#"):
            continue
        leading = body[:len(body) - len(body.lstrip(" \t"))]
        if "\t" in leading:
            raise ConfigEditError("Tabs in YAML indentation are ambiguous.")
        indent = len(leading)
        stripped = body[indent:]
        if stripped.startswith("- "):
            continue
        if ":" not in stripped:
            raise ConfigEditError("Unsupported YAML mapping line.")
        while stack and indent <= stack[-1][0]:
            stack.pop()
        key, _separator, raw_value = stripped.partition(":")
        key = key.strip()
        if not key or "\t" in key:
            raise ConfigEditError("Unsupported YAML mapping key.")
        path = tuple(parent for _parent_indent, parent in stack) + (key,)
        if path in entries:
            raise ConfigEditError("Duplicate YAML mapping key.")
        colon = indent + stripped.index(":")
        entries[path] = (index, indent, raw_value, colon)
        comment_index = _inline_comment_index(raw_value)
        mapping_value = (
            raw_value[:comment_index] if comment_index is not None else raw_value
        )
        if not mapping_value.strip():
            stack.append((indent, key))
    return entries


def _target_path(key: str) -> tuple[str, ...]:
    return tuple(key.split("."))


def _entry_for_edit(
    content: str, key: str
) -> tuple[dict[tuple[str, ...], tuple[int, int, str, int]],
           tuple[int, int, str, int] | None]:
    entries = _mapping_entries(content)
    target = _target_path(key)
    if key == "codex.dispatch_mode":
        parent = entries.get(("codex",))
        parent_value = parent[2] if parent is not None else ""
        parent_comment = _inline_comment_index(parent_value)
        if parent_comment is not None:
            parent_value = parent_value[:parent_comment]
        if parent is not None and parent_value.strip():
            raise ConfigEditError("codex must be a mapping to edit dispatch_mode.")
        if parent is not None and _has_direct_list_value(content, parent[0], parent[1]):
            raise ConfigEditError("codex must be a mapping to edit dispatch_mode.")
    entry = entries.get(target)
    if entry is not None and _has_direct_list_value(content, entry[0], entry[1]):
        raise ConfigEditError("The selected setting is a sequence, not a scalar.")
    if entry is not None and any(
        path[:len(target)] == target and len(path) > len(target)
        for path in entries
    ):
        raise ConfigEditError("The selected setting is a mapping, not a scalar.")
    return entries, entry


def _has_direct_list_value(content: str, index: int, indent: int) -> bool:
    lines = content.splitlines(keepends=True)
    for line in lines[index + 1:]:
        body, _ending = _line_parts(line)
        if not body.strip() or body.lstrip(" ").startswith("#"):
            continue
        child_indent = len(body) - len(body.lstrip(" "))
        if child_indent <= indent:
            return False
        child = body[child_indent:]
        return child == "-" or child.startswith("- ")
    return False


def _inline_comment_index(value: str) -> int | None:
    quote_start = len(value) - len(value.lstrip(" \t"))
    if quote_start >= len(value) or value[quote_start] not in ("'", '"'):
        for index, char in enumerate(value):
            if char == "#" and (index == 0 or value[index - 1].isspace()):
                return index
        return None

    quote = value[quote_start]
    index = quote_start + 1
    while index < len(value):
        char = value[index]
        if quote == "'" and char == "'":
            if index + 1 < len(value) and value[index + 1] == "'":
                index += 2
                continue
            index += 1
            quote = ""
            break
        if quote == '"' and char == "\\":
            index += 2
            continue
        if char == quote:
            index += 1
            quote = ""
            break
        index += 1
    if quote:
        raise ConfigEditError("Unterminated quoted YAML scalar.")
    for comment_index in range(index, len(value)):
        if value[comment_index] == "#" and (
            comment_index == 0 or value[comment_index - 1].isspace()
        ):
            return comment_index
    return None


def _replace_entry_line(line: str, colon: int, value: str) -> str:
    body, ending = _line_parts(line)
    tail = body[colon + 1:]
    comment_index = _inline_comment_index(tail)
    comment = tail[comment_index:] if comment_index is not None else ""
    before_comment = tail[:comment_index] if comment_index is not None else tail
    leading = before_comment[:len(before_comment) - len(before_comment.lstrip(" \t"))]
    trailing = before_comment[len(before_comment.rstrip(" \t")):]
    return body[:colon + 1] + leading + value + trailing + comment + ending


def _remove_entry_line(line: str, indent: int, colon: int) -> str | None:
    body, ending = _line_parts(line)
    tail = body[colon + 1:]
    comment_index = _inline_comment_index(tail)
    if comment_index is None:
        return None
    before_comment = tail[:comment_index]
    spacing = before_comment[len(before_comment.rstrip(" \t")):]
    prefix = body[:indent]
    return prefix + spacing + tail[comment_index:] + ending


def _append_line(content: str, addition: str, ending: str) -> str:
    if not content:
        return addition + ending
    separator = "" if content.endswith(("\n", "\r")) else ending
    final_ending = ending if content.endswith(("\n", "\r")) else ""
    return content + separator + addition + final_ending


def _edit_config_text(content: str, key: str, encoded_value: str | None) -> str:
    entries, entry = _entry_for_edit(content, key)
    lines = content.splitlines(keepends=True)
    ending = _line_ending(content)
    if entry is not None:
        index, indent, _raw_value, colon = entry
        if encoded_value is None:
            remove_lines = [(index, indent, colon)]
            if key == "codex.dispatch_mode":
                parent = entries.get(("codex",))
                other_children = [
                    item for path, item in entries.items()
                    if path[:1] == ("codex",) and len(path) == 2
                    and path != ("codex", "dispatch_mode")
                ]
                if parent is not None and not other_children:
                    remove_lines.append((parent[0], parent[1], parent[3]))
            for remove_index, remove_indent, remove_colon in sorted(
                remove_lines, reverse=True
            ):
                replacement = _remove_entry_line(
                    lines[remove_index], remove_indent, remove_colon
                )
                if replacement is None:
                    del lines[remove_index]
                else:
                    lines[remove_index] = replacement
        else:
            lines[index] = _replace_entry_line(lines[index], colon, encoded_value)
        return "".join(lines)
    if encoded_value is None:
        return content

    if key == "codex.dispatch_mode":
        parent = entries.get(("codex",))
        children = [entry for path, entry in entries.items()
                    if path[:1] == ("codex",) and len(path) == 2]
        child_indent = children[0][1] if children else (parent[1] + 2 if parent else 2)
        child = " " * child_indent + "dispatch_mode: " + encoded_value
        if parent is None:
            result = _append_line(content, "codex:", ending)
            if not result.endswith(("\n", "\r")):
                result += ending
            child_ending = ending if not content or content.endswith(("\n", "\r")) else ""
            return result + child + child_ending
        parent_index = parent[0]
        body, parent_ending = _line_parts(lines[parent_index])
        if not parent_ending:
            lines[parent_index] = body + ending
            child_ending = ""
        else:
            child_ending = ending
        lines.insert(parent_index + 1, child + child_ending)
        return "".join(lines)

    return _append_line(content, key + ": " + encoded_value, ending)


def _without_target(config: dict, key: str) -> dict:
    result = deepcopy(config)
    if key == "codex.dispatch_mode":
        parent = result.get("codex")
        if isinstance(parent, dict):
            parent.pop("dispatch_mode", None)
            if not parent:
                result.pop("codex", None)
    else:
        result.pop(key, None)
    return result


def _setting_matches(config: dict, key: str, value: object) -> bool:
    if key == "task_mode":
        return config.get(key) == value
    if key == "testing_policy":
        return config.get(key) == value
    if key == "codex.dispatch_mode":
        codex = config.get("codex")
        raw = codex.get("dispatch_mode") if isinstance(codex, dict) else None
        if not isinstance(raw, str):
            return False
        mode = raw.strip().lower()
        return (mode in ("auto", "sub-agent") and value == "auto") or mode == value
    if key == "session_auto_commit":
        return parse_config_bool(config.get(key)) is value
    if key == "session_commit_message":
        return isinstance(config.get(key), str) and config[key] == value
    if key == "max_journal_lines":
        raw = config.get(key)
        if not isinstance(raw, (str, int, float)) or isinstance(raw, bool):
            return False
        try:
            return int(raw) == value
        except (TypeError, ValueError, OverflowError):
            return False
    return False


def _project_info() -> tuple[Identity, Path, str]:
    project = probe()
    if project.status not in ("shared", "private", "legacy-private"):
        if project.status == "unmanaged":
            raise QueryError(
                "no_project", "No Heap project was found from the current directory."
            )
        raise QueryError(
            "project_unavailable", "Heap project identity is unavailable or conflicting."
        )
    if project.business_root is None:
        raise QueryError("project_unavailable", "Heap project root is unavailable.")
    if project.status == "private":
        if project.knowledge_root is None:
            raise QueryError(
                "project_unavailable", "External Private knowledge root is unavailable."
            )
        private_runtime.identity = project
        return project, project.business_root, "external-private"
    return project, project.business_root, project.status


def _project() -> tuple[Path, str]:
    project, root, project_mode = _project_info()
    if project.status == "private":
        # Select the already-verified read root in memory. Do not lock, bind,
        # repair, or create any project or session state for a query.
        private_runtime.identity = project
    return root, project_mode


def _task_data(
    root: Path, name: str | None, keys: tuple[str, ...]
) -> tuple[dict | None, str | None]:
    if name is None:
        return None, None
    from task import _testing_state, _testing_task

    try:
        task_dir = _testing_task(root, name)
    except (OSError, ValueError):
        raise QueryError(
            "invalid_task",
            "Expected an existing task using its exact directory name and valid task.json.",
        ) from None
    if task_dir is None:
        raise QueryError(
            "invalid_task", "Expected an existing task using its exact directory name."
        )
    result: dict = {}
    if "task_mode" in keys:
        data, _reason = read_json_checked(task_dir / "task.json")
        if not isinstance(data, dict):
            raise QueryError("invalid_task", "The selected task.json cannot be read reliably.")
        try:
            result["mode"] = task_mode(data)
        except ValueError:
            raise QueryError(
                "invalid_task", "The selected task has invalid mode metadata."
            ) from None
        result["mode_source"] = "task_snapshot"
    override = None
    if "testing_policy" in keys:
        try:
            state = _testing_state(task_dir / "testing.json")
        except (AttributeError, OSError, ValueError):
            raise QueryError(
                "invalid_task", "The selected task testing policy cannot be read reliably."
            ) from None
        override = state.get("override")
        if override is not None and override not in TESTING_POLICIES:
            raise QueryError(
                "invalid_task", "The selected task has an invalid testing policy override."
            )
    return result, override


def _source(config: dict, key: str) -> str:
    return "project" if key in config else "default"


def _resolve_item(
    key: str,
    config: dict,
    root: Path,
    project_mode: str,
    task_data: dict | None,
    testing_override: str | None,
) -> tuple[dict, list[str]]:
    warnings: list[str] = []

    if key == "task_mode":
        try:
            value = resolve_task_mode(config)
        except ValueError:
            raise QueryError(
                "invalid_configuration",
                "Invalid task_mode; expected development, learning, discussion, "
                "or creative.",
            ) from None
        project_value: object = value
        project_source = _source(config, key)
        source = project_source
        if task_data is not None:
            value = task_data["mode"]
            source = task_data["mode_source"]
        default: object = DEFAULT_TASK_MODE
    elif key == "testing_policy":
        try:
            value, project_source = resolve_testing_policy(config)
        except ValueError:
            raise QueryError(
                "invalid_configuration",
                "Invalid testing_policy; expected normal, focused, or skip.",
            ) from None
        project_value = value
        source = project_source
        if testing_override is not None:
            value = testing_override
            source = "task_override"
        default = DEFAULT_TESTING_POLICY
    elif key == "codex.dispatch_mode":
        codex = config.get("codex")
        if isinstance(codex, dict):
            project_source = "project" if "dispatch_mode" in codex else "default"
            raw = codex.get("dispatch_mode", DEFAULT_CODEX_DISPATCH_MODE)
        elif codex is None:
            project_source = "default"
            raw = DEFAULT_CODEX_DISPATCH_MODE
        else:
            project_source = "project"
            raw = "<invalid>"
        value = resolve_codex_dispatch_mode(config, warn=False)
        project_value = raw if isinstance(raw, (str, bool, int, float)) else "<invalid>"
        source = project_source
        if (
            project_source == "project"
            and value == "inline"
            and str(raw).strip().lower() != "inline"
        ):
            source = "fallback"
            warnings.append(
                "codex.dispatch_mode is invalid; the runtime falls back to inline."
            )
        elif (
            project_source == "project"
            and str(raw).strip().lower() == "sub-agent"
        ):
            value = "auto"
        default = DEFAULT_CODEX_DISPATCH_MODE
    elif key == "session_auto_commit":
        project_source = _source(config, key)
        raw = config.get(key, DEFAULT_SESSION_AUTO_COMMIT)
        project_value = raw if isinstance(raw, (str, bool, int, float)) else "<invalid>"
        marker = _get_config_path(root).parent / ".private"
        try:
            marker.lstat()
            private_marker = True
        except FileNotFoundError:
            private_marker = False
        except OSError:
            raise QueryError(
                "config_unreadable", "Project auto-commit marker cannot be inspected."
            ) from None
        value = resolve_session_auto_commit(config, private_marker=private_marker, warn=False)
        source = "private_marker" if private_marker else project_source
        parsed = parse_config_bool(raw)
        if parsed is not None:
            project_value = parsed
        if not private_marker and project_source == "project" and parsed is None:
            source = "fallback"
            warnings.append("session_auto_commit is invalid; the runtime falls back to true.")
        elif not private_marker:
            project_value = value if project_source == "project" else DEFAULT_SESSION_AUTO_COMMIT
        default = DEFAULT_SESSION_AUTO_COMMIT
    elif key == "session_commit_message":
        project_source = _source(config, key)
        value = resolve_session_commit_message(config)
        if not isinstance(value, str):
            raise QueryError(
                "invalid_configuration",
                "Invalid session_commit_message; expected a string.",
            )
        project_value = value
        source = project_source
        default = DEFAULT_SESSION_COMMIT_MESSAGE
    elif key == "max_journal_lines":
        project_source = _source(config, key)
        raw = config.get(key, DEFAULT_MAX_JOURNAL_LINES)
        if isinstance(raw, (dict, list)):
            raise QueryError(
                "invalid_configuration",
                "Invalid max_journal_lines; expected an integer.",
            ) from None
        value = resolve_max_journal_lines(config)
        project_value = value
        source = project_source
        if project_source == "project":
            try:
                int(raw)
            except (TypeError, ValueError):
                project_value = raw if isinstance(raw, (str, bool, int, float)) else "<invalid>"
                source = "fallback"
                warnings.append("max_journal_lines is invalid; the runtime uses 2000.")
        default = DEFAULT_MAX_JOURNAL_LINES
    else:
        raise QueryError(
            "unknown_key",
            "Unknown key. Supported keys: " + ", ".join(KEYS) + ".",
            2,
        )

    return ({
        "key": key,
        "default": default,
        "projectValue": project_value,
        "projectSource": project_source,
        "value": value,
        "source": source,
    }, warnings)


def _session_auto_commit_scope(project_mode: str) -> str:
    if project_mode == "shared":
        context = (
            "Journal and Shared development-task archive operations target the "
            "project Git repository; Shared archives for other task modes skip "
            "the auto-commit path."
        )
    elif project_mode == "external-private":
        context = (
            "Journal and task archives target the External Private knowledge "
            "Git repository; all task modes can enter the archive auto-commit path."
        )
    else:
        context = "The legacy .private marker forces automatic Journal and archive commits off."
    return (
        context
        + " journal --no-commit and task archive --no-commit skip only that command."
        + " The setting is shared by Journal and archive."
    )


def _explanation(key: str, project_mode: str) -> dict[str, str]:
    explanations = {
        "task_mode": {
            "effectiveTime": (
                "Used when a new task is created. Existing tasks keep their stored mode."
            ),
            "scope": (
                "Sets the default for new tasks only. With --task, value is that "
                "task's saved mode."
            ),
            "adjustment": (
                "Use heap config set/reset task_mode for the project default. "
                "task create --mode overrides it, and task mode --set can change "
                "a planning task."
            ),
        },
        "testing_policy": {
            "effectiveTime": (
                "Used when task testing policy is resolved; a task override "
                "takes precedence."
            ),
            "scope": (
                "Applies to test planning and recording. skip does not remove "
                "explicit user requests, review, lint, type checks, or CI."
            ),
            "adjustment": (
                "Use heap config set/reset testing_policy for the project default, "
                "or use task testing "
                "--set focused|normal|skip and task testing --set inherit."
            ),
        },
        "codex.dispatch_mode": {
            "effectiveTime": "Used by the next Codex workflow dispatch.",
            "scope": (
                "Only affects dispatch preference. auto and the legacy sub-agent "
                "alias prefer sub-agent dispatch; inline keeps work in the main "
                "session. This value does not establish host capability or authorization."
            ),
            "adjustment": (
                "Use heap config set codex.dispatch_mode auto|inline, or "
                "heap config reset codex.dispatch_mode to restore auto."
            ),
        },
        "session_auto_commit": {
            "effectiveTime": (
                "Used when a journal or task archive command decides whether to "
                "stage and commit."
            ),
            "scope": _session_auto_commit_scope(project_mode),
            "adjustment": (
                "Use heap config set session_auto_commit true|false, or reset it "
                "to restore the built-in true default. Resetting false may enable "
                "commits again."
            ),
        },
        "session_commit_message": {
            "effectiveTime": "Used for the next automatic journal commit.",
            "scope": "Journal commits only. Task archive uses its own commit message.",
            "adjustment": (
                "Use heap config set/reset session_commit_message to set or restore "
                "the built-in message."
            ),
        },
        "max_journal_lines": {
            "effectiveTime": (
                "Used during the next journal write that checks whether to "
                "rotate a journal file."
            ),
            "scope": (
                "Controls journal file rotation; it does not rewrite existing "
                "journals or affect task archives."
            ),
            "adjustment": (
                "Use heap config set max_journal_lines <positive-integer>, or "
                "heap config reset max_journal_lines to restore 2000."
            ),
        },
    }
    return explanations[key]


def _write_value(key: str, raw: str) -> tuple[object, str]:
    if key == "task_mode" and raw in TASK_MODES:
        return raw, raw
    if key == "testing_policy" and raw in TESTING_POLICIES:
        return raw, raw
    if key == "codex.dispatch_mode" and raw in ("auto", "inline"):
        return raw, raw
    if key == "session_auto_commit" and raw in ("true", "false"):
        return raw == "true", raw
    if key == "session_commit_message":
        if raw.strip() and not any(ord(char) < 32 or 0x7f <= ord(char) <= 0x9f for char in raw):
            return raw, "'" + raw.replace("'", "''") + "'"
    if key == "max_journal_lines" and re.fullmatch(r"[1-9][0-9]*", raw):
        try:
            value = int(raw)
        except (ValueError, OverflowError):
            value = 0
        if value > 0:
            return value, str(value)
    raise QueryError(
        "invalid_value",
        "Invalid value for " + key + ". Expected " + {
            "task_mode": "development, learning, discussion, or creative",
            "testing_policy": "normal, focused, or skip",
            "codex.dispatch_mode": "auto or inline",
            "session_auto_commit": "true or false",
            "session_commit_message": "a non-empty single-line message",
            "max_journal_lines": "a positive integer",
        }[key] + ".",
        2,
    )


class ConfigSnapshot(NamedTuple):
    content: str | None
    file_state: FileState | None
    parent_state: tuple[int, int, int, int, int]


def _config_parent_state(
    project: Identity, path: Path
) -> tuple[int, int, int, int, int]:
    if project.business_root is None:
        raise ValueError("Missing project root")
    if project.status == "private":
        parent = project.knowledge_root
        if parent is None:
            raise ValueError("Missing External Private knowledge root")
        expected = parent / "config.yaml"
        private_root = True
    elif project.status in ("shared", "legacy-private"):
        parent = project.business_root / ".heap"
        expected = parent / "config.yaml"
        private_root = False
    else:
        raise ValueError("Unsupported project config root")
    if path.absolute() != expected.absolute():
        raise ValueError("Config path is outside the selected project root")
    info = inspect_path(parent, private=private_root)
    if info is None:
        raise ValueError("Missing project config root")
    return info.st_dev, info.st_ino, info.st_uid, info.st_gid, info.st_mode


def _config_snapshot(project: Identity, path: Path) -> ConfigSnapshot:
    """Read the selected project file without personal integration source rules."""
    try:
        require(probe() == project)
        parent_state = _config_parent_state(project, path)
        info = inspect_path(path, directory=False)
        if info is None:
            require(inspect_path(path, directory=False) is None)
            require(_config_parent_state(project, path) == parent_state)
            require(probe() == project)
            return ConfigSnapshot(None, None, parent_state)
        require(info.st_size <= MAX_CONFIG_BYTES)
        flags = (
            os.O_RDONLY
            | getattr(os, "O_NOFOLLOW", 0)
            | getattr(os, "O_NONBLOCK", 0)
            | getattr(os, "O_BINARY", 0)
        )
        with os.fdopen(os.open(path, flags), "rb") as stream:
            state = metadata(stream.fileno())
            require(state.matches(info))
            content = stream.read(MAX_CONFIG_BYTES + 1)
            after = os.fstat(stream.fileno())
            require(
                len(content) <= MAX_CONFIG_BYTES
                and state == metadata(stream.fileno())
                and after.st_size == len(content)
                and after.st_mtime_ns == info.st_mtime_ns
                and after.st_ctime_ns == info.st_ctime_ns
            )
            final_info = inspect_path(path, directory=False)
            require(final_info is not None and os.path.samestat(info, final_info))
            require(_config_parent_state(project, path) == parent_state)
            require(probe() == project)
            require(b"\0" not in content)
            return ConfigSnapshot(content.decode("utf-8"), state, parent_state)
    except (OSError, UnicodeDecodeError, ValueError, OverflowError, RecursionError):
        raise QueryError(
            "config_unreadable", "Project config.yaml is unsafe or cannot be read."
        ) from None


def _snapshot_config(snapshot: tuple) -> tuple[str, dict]:
    content = snapshot[0]
    if content is None:
        return "", {}
    return content, _parse_project_config(content)


def _item_for_change(
    key: str, config: dict, root: Path, project_mode: str
) -> dict:
    try:
        item, _warnings = _resolve_item(key, config, root, project_mode, None, None)
        return item
    except QueryError as error:
        if error.code != "invalid_configuration":
            raise
        default = {
            "task_mode": DEFAULT_TASK_MODE,
            "testing_policy": DEFAULT_TESTING_POLICY,
            "codex.dispatch_mode": DEFAULT_CODEX_DISPATCH_MODE,
            "session_auto_commit": DEFAULT_SESSION_AUTO_COMMIT,
            "session_commit_message": DEFAULT_SESSION_COMMIT_MESSAGE,
            "max_journal_lines": DEFAULT_MAX_JOURNAL_LINES,
        }[key]
        return {
            "key": key,
            "default": default,
            "projectValue": "<invalid>",
            "projectSource": "project",
            "value": "<invalid>",
            "source": "project",
        }


def _change_impact(key: str, before: dict, after: dict) -> list[str]:
    if before["value"] == after["value"]:
        return []
    if key == "session_auto_commit" and after["value"] is True:
        return ["Enables automatic commits for later eligible journal and archive operations."]
    if key == "testing_policy" and after["value"] == "skip":
        return ["Future task testing policy resolution may skip automatic testing."]
    if key == "codex.dispatch_mode" and after["value"] == "auto":
        return ["Future Codex workflows may dispatch to sub-agents automatically."]
    return []


def _encoded_value(key: str, value: object) -> str:
    if key == "session_commit_message":
        assert isinstance(value, str)
        return "'" + value.replace("'", "''") + "'"
    if key == "session_auto_commit":
        return "true" if value is True else "false"
    return str(value)


def _target_exists(config: dict, key: str) -> bool:
    if key == "codex.dispatch_mode":
        codex = config.get("codex")
        return isinstance(codex, dict) and "dispatch_mode" in codex
    return key in config


def _private_history_start(project: Identity) -> tuple[Path, Path, str]:
    from common.identity_files import inspect_path, require
    from common.private_history_git import execute, repository

    root, state = project.knowledge_root, project.state_root
    if root is None or state is None:
        raise QueryError("history_unavailable", "Private history is unavailable.")
    require(inspect_path(root, private=True) and inspect_path(state, private=True))
    repository(root)
    pending = state / "history-pending.json"
    if inspect_path(pending, directory=False, private=True):
        raise QueryError(
            "history_pending", "Resolve pending Private history with `heap history retry` first."
        )
    refs = execute(root, ["for-each-ref", "--format=%(objectname)", "refs/heads/main"]).splitlines()
    if len(refs) > 1:
        raise QueryError("history_unavailable", "Private history cannot be checked safely.")
    return root, state, refs[0].decode() if refs else ""


def _private_head(root: Path) -> str:
    from common.private_history_git import execute

    refs = execute(root, ["for-each-ref", "--format=%(objectname)", "refs/heads/main"]).splitlines()
    if len(refs) > 1:
        raise ValueError("Private history reference is ambiguous")
    return refs[0].decode() if refs else ""


def _commit_private_config(
    project: Identity, path: Path, candidate: str, before_head: str
) -> bool:
    """Commit only config.yaml; complete a post-ref interruption when possible."""
    from common.identity_files import inspect_path
    from common.private_history import commit_managed, digest, retry, tree

    root, state = project.knowledge_root, project.state_root
    if root is None or state is None:
        raise QueryError("history_unavailable", "Private history is unavailable.")
    try:
        commit_managed(project, ["config.yaml"], "Update project config")
        return False
    except (OSError, RuntimeError, TypeError, ValueError):
        pending = state / "history-pending.json"
        try:
            pending_info = inspect_path(pending, directory=False, private=True)
        except (OSError, ValueError):
            raise QueryError(
                "history_pending", "Private history failed; run `heap history status`."
            ) from None
        try:
            head = _private_head(root)
        except (OSError, RuntimeError, ValueError):
            raise QueryError(
                "history_pending", "Private history failed; config.yaml needs history recovery."
            ) from None
        if pending_info is None:
            if head != before_head:
                try:
                    current = _config_snapshot(project, path)
                    if (current[0] == candidate
                            and tree(root, "HEAD").get("config.yaml") == digest(
                                candidate.encode("utf-8")
                            )):
                        return True
                except (OSError, ValueError, QueryError):
                    pass
            raise QueryError("history_failed", "Private history commit failed.") from None
        try:
            record = json.loads(pending.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            raise QueryError(
                "history_pending", "Private history failed; config.yaml needs history recovery."
            ) from None
        expected = digest(candidate.encode("utf-8"))
        snapshot = record.get("snapshot") if isinstance(record, dict) else None
        if (not isinstance(record, dict) or record.get("paths") != ["config.yaml"]
                or not isinstance(snapshot, dict) or snapshot.get("config.yaml") != expected):
            raise QueryError(
                "history_pending", "Private history failed; config.yaml needs history recovery."
            ) from None
        if head == before_head:
            if not os.path.samestat(pending_info, pending.lstat()):
                raise QueryError(
                    "history_pending", "Private history failed; run `heap history retry`."
                ) from None
            try:
                pending.unlink()
            except OSError:
                raise QueryError(
                    "history_pending", "Private history failed; run `heap history retry`."
                ) from None
            raise QueryError("history_failed", "Private history commit failed.") from None
        if record.get("target") == head:
            try:
                retry(project)
                return True
            except (OSError, RuntimeError, TypeError, ValueError):
                raise QueryError(
                    "history_pending", "Private history failed; run `heap history retry`."
                ) from None
        raise QueryError(
            "history_pending", "Private history failed; run `heap history retry`."
        ) from None


def _restore_config(
    project: Identity,
    path: Path,
    expected: tuple,
    original: tuple,
) -> None:
    def validate() -> None:
        if probe() != project or _config_snapshot(project, path) != expected:
            raise ValueError("Config changed during rollback.")

    data = original[0].encode("utf-8") if original[0] is not None else None
    publish_document(path, data, True, validate)


def _publish_change(
    project: Identity,
    path: Path,
    original: tuple,
    candidate: str,
    key: str,
    action: str,
) -> tuple:
    def validate() -> None:
        if probe() != project or _config_snapshot(project, path) != original:
            raise ValueError("Project identity or config changed during confirmation.")

    publish_document(
        path,
        candidate.encode("utf-8"),
        original[0] is not None,
        validate,
    )
    written = _config_snapshot(project, path)
    if written[0] != candidate:
        try:
            _restore_config(project, path, written, original)
        except (OSError, ValueError, QueryError):
            raise QueryError(
                "rollback_failed", "Config verification failed; inspect .heap/config.yaml before retrying."
            ) from None
        raise QueryError("write_failed", "Config verification failed; the previous file was restored.")
    try:
        before_config = _snapshot_config(original)
        after_config = _snapshot_config(written)
        if _without_target(before_config[1], key) != _without_target(after_config[1], key):
            raise ValueError("Unrelated config setting changed.")
        if _target_exists(after_config[1], key) != (action == "set"):
            raise ValueError("Target setting was not written.")
    except (QueryError, ValueError):
        try:
            _restore_config(project, path, written, original)
        except (OSError, ValueError, QueryError):
            raise QueryError(
                "rollback_failed", "Config verification failed; inspect .heap/config.yaml before retrying."
            ) from None
        raise QueryError("write_failed", "Config verification failed; the previous file was restored.") from None
    return written


def _mutate(args: argparse.Namespace, action: str, key: str) -> int:
    if getattr(args, "task", None) is not None:
        raise QueryError("usage_error", "--task is only supported by config read commands.", 2)
    if key not in KEYS:
        raise QueryError(
            "unknown_key", "Unknown key. Supported keys: " + ", ".join(KEYS) + ".", 2
        )
    value: object | None = None
    encoded: str | None = None
    if action == "set":
        value, encoded = _write_value(key, args.value)

    project, root, project_mode = _project_info()
    path = _get_config_path(root)
    original = _config_snapshot(project, path)
    content, config = _snapshot_config(original)
    _entry_for_edit(content, key)
    before_item = _item_for_change(key, config, root, project_mode)

    if action == "reset" and not _target_exists(config, key):
        candidate = content
    elif action == "set" and _target_exists(config, key) and _setting_matches(config, key, value):
        candidate = content
    else:
        candidate = _edit_config_text(content, key, encoded)
    changed = candidate != content
    after_config = _parse_project_config(candidate) if changed else config
    if _without_target(config, key) != _without_target(after_config, key):
        raise QueryError("config_ambiguous", "The edit would change unrelated config values.")
    after_item = _item_for_change(key, after_config, root, project_mode)
    impact = _change_impact(key, before_item, after_item)
    explanation = _explanation(key, project_mode)
    result = {
        "schemaVersion": 1,
        "projectMode": project_mode,
        "operation": action,
        "key": key,
        "before": {"value": before_item["value"], "source": before_item["source"]},
        "after": {"value": after_item["value"], "source": after_item["source"]},
        "changed": changed,
        "scope": explanation["scope"],
        "effectiveTime": explanation["effectiveTime"],
        "impact": impact,
    }
    if action == "set" and changed and not _setting_matches(after_config, key, value):
        raise QueryError("config_ambiguous", "The config reader did not recover the requested value.")
    if impact and not args.yes:
        if args.json or not (sys.stdin.isatty() and sys.stdout.isatty()):
            raise QueryError(
                "confirmation_required",
                "This change has a side effect. Review it and rerun with --yes to confirm.",
                3,
                {"change": result},
            )
        print(f"Before: {_safe_value(result['before']['value'])} ({result['before']['source']})")
        print(f"After:  {_safe_value(result['after']['value'])} ({result['after']['source']})")
        print("Scope: " + result["scope"])
        print("Effective time: " + result["effectiveTime"])
        for note in impact:
            print("Impact: " + note)
        try:
            answer = input("Apply this change? [y/N] ")
        except EOFError:
            answer = ""
        if answer.strip().lower() not in ("y", "yes"):
            raise QueryError("cancelled", "Cancelled; config.yaml was not changed.", 1)

    if changed:
        try:
            if project.status == "private":
                with checked_write(project):
                    private_runtime.bind(project)
                    head = _private_history_start(project)[2]
                    written = _publish_change(project, path, original, candidate, key, action)
                    latest = _config_snapshot(project, path)
                    if latest != written:
                        raise QueryError("concurrent_change", "Config changed before Private history was recorded.")
                    try:
                        _commit_private_config(project, path, candidate, head)
                    except QueryError as error:
                        latest = _config_snapshot(project, path)
                        if error.code == "history_pending":
                            raise
                        if latest != written:
                            raise QueryError(
                                "concurrent_change", "Config changed during Private history recording."
                            ) from None
                        _restore_config(project, path, written, original)
                        raise
            else:
                _publish_change(project, path, original, candidate, key, action)
        except QueryError:
            raise
        except (OSError, ValueError, RuntimeError, RecursionError):
            raise QueryError(
                "write_failed", "Config was not changed because a safe write could not be completed."
            ) from None
    if args.json:
        print(_json_text(result, indent=2))
    else:
        print(f"Key: {key}")
        print(f"Before: {_safe_value(result['before']['value'])} ({result['before']['source']})")
        print(f"After:  {_safe_value(result['after']['value'])} ({result['after']['source']})")
        print(f"Changed: {str(changed).lower()}")
        print("Scope: " + result["scope"])
        print("Effective time: " + result["effectiveTime"])
        for note in impact:
            print("Impact: " + note)
        if project.status == "private" and changed:
            print("Private history: config.yaml recorded in the External Private knowledge Git repository.")
    return 0


def _safe_value(value: object) -> str:
    rendered = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    return _BIDI.sub(lambda match: "\\u%04x" % ord(match.group(0)), rendered)


def _json_text(value: object, *, indent: int | None = None) -> str:
    rendered = json.dumps(value, indent=indent, ensure_ascii=False)
    return _BIDI.sub(lambda match: "\\u%04x" % ord(match.group(0)), rendered)


def _payload(project_mode: str, task_name: str | None, items: list[dict]) -> dict:
    result = {"schemaVersion": 1, "projectMode": project_mode}
    if task_name is not None:
        result["task"] = task_name
    result["items"] = items
    return result


def _print_human(
    action: str, project_mode: str, task_name: str | None, items: list[dict]
) -> None:
    if action == "get":
        value = items[0]["value"]
        rendered = _safe_value(value)
        print(rendered[1:-1] if isinstance(value, str) else rendered)
        return
    print(f"Project mode: {project_mode}")
    if task_name is not None:
        print(f"Task: {task_name}")
    if action == "list":
        print(
            "KEY                      PROJECT VALUE                    "
            "EFFECTIVE VALUE                  SOURCE"
        )
        for item in items:
            print(
                f"{item['key']:<24} {_safe_value(item['projectValue']):<32} "
                f"{_safe_value(item['value']):<32} {item['source']}"
            )
        return
    item = items[0]
    print(f"Key: {item['key']}")
    print(f"Value: {_safe_value(item['value'])} (source: {item['source']})")
    print(
        f"Project value: {_safe_value(item['projectValue'])} "
        f"(source: {item['projectSource']})"
    )
    if action == "explain":
        print(f"Default: {_safe_value(item['default'])}")
        for label, value in _explanation(item["key"], project_mode).items():
            print(f"{label}: {value}")


def _emit_error(json_mode: bool, error: QueryError) -> int:
    if json_mode:
        payload = {
            "schemaVersion": 1,
            "error": {"code": error.code, "message": str(error)},
        }
        if error.details:
            payload.update(error.details)
        print(_json_text(payload))
    else:
        change = (error.details or {}).get("change")
        if isinstance(change, dict):
            print(
                f"Before: {_safe_value(change['before']['value'])} "
                f"({change['before']['source']})",
                file=sys.stderr,
            )
            print(
                f"After: {_safe_value(change['after']['value'])} "
                f"({change['after']['source']})",
                file=sys.stderr,
            )
            print("Scope: " + change["scope"], file=sys.stderr)
            print("Effective time: " + change["effectiveTime"], file=sys.stderr)
            for note in change["impact"]:
                print("Impact: " + note, file=sys.stderr)
        print(f"heap config: {error}", file=sys.stderr)
    return error.status


def main(argv: list[str] | None = None) -> int:
    args_list = list(sys.argv[1:] if argv is None else argv)
    json_requested = "--json" in args_list
    try:
        args = _parser().parse_args(args_list)
    except QueryError as error:
        return _emit_error(json_requested, error)

    action = args.action or "list"
    key = getattr(args, "key", None)
    if action in ("get", "explain", "set", "reset") and key not in KEYS:
        return _emit_error(
            args.json,
            QueryError(
                "unknown_key", "Unknown key. Supported keys: " + ", ".join(KEYS) + ".", 2
            ),
        )
    if action in ("set", "reset"):
        if not isinstance(key, str):
            return _emit_error(
                args.json,
                QueryError(
                    "unknown_key", "A supported key is required.", 2
                ),
            )
        try:
            return _mutate(args, action, key)
        except QueryError as error:
            return _emit_error(args.json, error)
        except ConfigEditError as error:
            return _emit_error(
                args.json, QueryError("config_ambiguous", str(error))
            )
        except (IndexError, OSError, OverflowError, RecursionError,
                TypeError, ValueError, RuntimeError):
            return _emit_error(
                args.json,
                QueryError(
                    "write_failed",
                    "Config was not changed because a safe edit could not be completed.",
                ),
            )
    if args.yes:
        return _emit_error(
            args.json,
            QueryError("usage_error", "--yes is only valid with config set or reset.", 2),
        )
    if action not in ("list", "get", "explain"):
        return _emit_error(
            args.json,
            QueryError(
                "usage_error", "Invalid config command. Run `heap config --help`.", 2
            ),
        )
    if action == "list":
        keys = KEYS
    elif isinstance(key, str):
        keys = (key,)
    else:
        return _emit_error(
            args.json, QueryError("unknown_key", "A supported key is required.", 2)
        )

    try:
        root, project_mode = _project()
        task_data, testing_override = _task_data(root, args.task, keys)
        config = _load_project_config(root)
        items: list[dict] = []
        warnings: list[str] = []
        for item_key in keys:
            item, item_warnings = _resolve_item(
                item_key, config, root, project_mode, task_data, testing_override
            )
            items.append(item)
            warnings.extend(item_warnings)
        for warning in warnings:
            print(f"heap config: warning: {warning}", file=sys.stderr)

        if args.json:
            payload = _payload(project_mode, args.task, items)
            if action == "explain":
                if not isinstance(key, str):
                    raise QueryError(
                        "unknown_key", "A supported key is required.", 2
                    )
                items[0]["explanation"] = _explanation(key, project_mode)
            print(_json_text(payload, indent=2))
        else:
            _print_human(action, project_mode, args.task, items)
        return 0
    except QueryError as error:
        return _emit_error(args.json, error)
    except (IndexError, OSError, OverflowError, RecursionError, TypeError, ValueError):
        return _emit_error(
            args.json,
            QueryError(
                "inspection_failed",
                "Configuration or task data could not be inspected reliably.",
            ),
        )


if __name__ == "__main__":
    sys.exit(main())
