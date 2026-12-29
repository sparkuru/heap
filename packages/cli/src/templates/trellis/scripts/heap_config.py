#!/usr/bin/env python3
"""Inspect supported project configuration without changing project state.

Usage:
    heap config [list] [--task DIR] [--json]
    heap config get <key> [--task DIR] [--json]
    heap config explain <key> [--task DIR] [--json]
"""

from __future__ import annotations

import argparse
import json
from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path
import re
import stat
import sys
from typing import NoReturn

sys.dont_write_bytecode = True

from common import private_runtime
from common.config import (
    DEFAULT_CODEX_DISPATCH_MODE,
    DEFAULT_MAX_JOURNAL_LINES,
    DEFAULT_SESSION_AUTO_COMMIT,
    DEFAULT_SESSION_COMMIT_MESSAGE,
    DEFAULT_TASK_MODE,
    DEFAULT_TESTING_POLICY,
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
from common.io import read_json_checked
from common.project_identity import probe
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
_BIDI = re.compile(r"[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]")


class QueryError(Exception):
    def __init__(self, code: str, message: str, status: int = 1):
        super().__init__(message)
        self.code = code
        self.status = status


class ConfigArgumentParser(argparse.ArgumentParser):
    def error(self, message: str) -> NoReturn:
        raise QueryError("usage_error", "Invalid config command. Run `heap config --help`.", 2)


def _parser() -> ConfigArgumentParser:
    parser = ConfigArgumentParser(
        prog="heap config",
        description="Read supported project configuration and effective task values.",
        allow_abbrev=False,
        epilog=(
            "Supported keys: " + ", ".join(KEYS) + ".\n"
            "This command reads project configuration and optional task policy files only."
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--task", help="Compare one exact task directory name")
    parser.add_argument("--json", action="store_true", help="Output one JSON object")
    subparsers = parser.add_subparsers(dest="action")

    list_parser = subparsers.add_parser("list", help="List the six supported settings")
    get_parser = subparsers.add_parser("get", help="Get one effective value")
    get_parser.add_argument("key")
    explain_parser = subparsers.add_parser("explain", help="Explain one setting")
    explain_parser.add_argument("key")

    for child in (list_parser, get_parser, explain_parser):
        child.add_argument(
            "--task",
            default=argparse.SUPPRESS,
            help="Compare one exact task directory name",
        )
        child.add_argument(
            "--json",
            action="store_true",
            default=argparse.SUPPRESS,
            help="Output one JSON object",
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


def _project() -> tuple[Path, str]:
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
        # Select the already-verified read root in memory. Do not lock, bind,
        # repair, or create any project or session state for a query.
        private_runtime.identity = project
        return project.business_root, "external-private"
    return project.business_root, project.status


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
                "Set task_mode in project config.yaml; task create --mode overrides "
                "it, and task mode --set can change a planning task."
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
                "Set testing_policy in project config.yaml, or use task testing "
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
                "Set codex.dispatch_mode to auto or inline; remove the key to "
                "restore auto."
            ),
        },
        "session_auto_commit": {
            "effectiveTime": (
                "Used when a journal or task archive command decides whether to "
                "stage and commit."
            ),
            "scope": _session_auto_commit_scope(project_mode),
            "adjustment": (
                "Set session_auto_commit to true or false; remove it to restore "
                "the built-in true default. Removing false may enable commits again."
            ),
        },
        "session_commit_message": {
            "effectiveTime": "Used for the next automatic journal commit.",
            "scope": "Journal commits only. Task archive uses its own commit message.",
            "adjustment": (
                "Set session_commit_message in project config.yaml; remove it "
                "to restore the built-in message."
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
                "Set max_journal_lines to an integer; remove it to restore 2000."
            ),
        },
    }
    return explanations[key]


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
        print(
            _json_text(
                {
                    "schemaVersion": 1,
                    "error": {"code": error.code, "message": str(error)},
                }
            )
        )
    else:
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
    if action in ("get", "explain") and key not in KEYS:
        return _emit_error(
            args.json,
            QueryError(
                "unknown_key", "Unknown key. Supported keys: " + ", ".join(KEYS) + ".", 2
            ),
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
