"""Installed-only private setup and session lookup."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from common import private_runtime as private
from common.identity_files import inspect_path, require
from common.project_identity import checked_write, manage, probe


def render_workflow(content: str) -> str:
    """Keep the native phase index and steps, using only installed launchers."""
    start = content.index("### Project commands")
    end = content.index("### Project ideas", start)
    content = content[:start] + """### Private project commands

Use the installed `heap` command from the business project. Run `heap probe`
to locate the knowledge and state directories. Logical `.heap/` references
in tasks and specs are relative to `knowledge_root`. Session pointers and
developer identity live under `state_root`. Journal and archive commits go
to private history. Use `heap history status` to review pending changes.
Fork, blueprint and unattended commands require a project-local installation.

""" + content[end:]
    content = content.replace("./.heap/bin/heap", "heap")
    content = content.replace(".heap/.runtime/", "<state_root>/")
    content = content.replace(".heap/.developer", "<state_root>/.developer")
    for script, command in (("init_developer", "developer"), ("task", "task"),
                            ("get_context", "context"), ("add_session", "session")):
        for prefix in ("python3 ./.heap/scripts/", "python3 .heap/scripts/"):
            content = content.replace(prefix + script + ".py", "heap " + command)
    return content


def initialize(args: list[str]) -> int:
    from common.developer import init_developer
    from common.io import write_text_atomic
    from common.private_history import initialize as initialize_history

    name = private.developer_name(args[0] if args else "local")
    project = manage("register")
    with checked_write(project):
        private.bind(project)
        root = project.business_root
        knowledge = project.knowledge_root
        state = project.state_root
        for directory in (knowledge.parent.parent, knowledge.parent, knowledge, state.parent, state):
            directory.mkdir(mode=0o700, exist_ok=True)
            require(inspect_path(directory, private=True))
        private.check_tree(knowledge)
        private.check_tree(state)
        for folder in ("tasks", "workspace", "spec", "todo"):
            (knowledge / folder).mkdir(exist_ok=True)
        templates = Path(__file__).resolve().parents[2]
        spec = templates / "markdown/spec"
        files = [(templates / "trellis/workflow.md", knowledge / "workflow.md")]
        files.extend((src, knowledge / "spec" / src.relative_to(spec).with_suffix(""))
                     for src in spec.rglob("*.md.txt"))
        require(len(files) > 1)
        for source, target in files:
            if not inspect_path(target, directory=False):
                target.parent.mkdir(parents=True, exist_ok=True)
                content = source.read_text(encoding="utf-8")
                if target == knowledge / "workflow.md":
                    content = render_workflow(content)
                require(write_text_atomic(target, content))
        developer = private.developer_file(root)
        if not developer.exists():
            require(init_developer(name, root))
        try:
            initialize_history(project)
        except ValueError as exc:
            raise ValueError(f"Check heap history status and run heap history retry before repeating heap init --private: {exc}") from exc
        print(f"Private knowledge: {knowledge}")
    return 0


def minimal(args: list[str]) -> int:
    from common.active_task import resolve_context_key

    parser = argparse.ArgumentParser(prog="heap context", allow_abbrev=False)
    parser.add_argument("--minimal", action="store_true", required=True)
    parser.add_argument("--json", action="store_true", required=True)
    parser.add_argument("--host", required=True)
    parser.add_argument("--session", required=True)
    options = parser.parse_args(args)
    project = probe()
    result = dict(status=project.status, bound=False, phase="no_task")
    if project.status == "private" and options.host and options.session:
        private.bind(project)
        host = "claude" if options.host == "claude-code" else options.host
        key = resolve_context_key({"session_id": options.session}, host,
                                  allow_environment_context=False)
        if key:
            try:
                phase = session_phase(project, key)
                if phase in ("planning", "in_progress", "review", "completed"):
                    result.update(bound=True, phase=phase)
            except (ValueError, OSError, RecursionError):
                result["status"] = "unavailable"
    print(json.dumps(result))
    return 0


def session_phase(project, key: str) -> str | None:
    """Inspect only the requested native pointer and its live task."""
    sessions = project.state_root / "sessions"
    pointer = sessions / (key + ".json")
    if not inspect_path(sessions) or not inspect_path(pointer, directory=False):
        return None
    context = json.loads(pointer.read_bytes())
    ref = context.get("current_task") if isinstance(context, dict) else None
    if not isinstance(ref, str) or not ref.startswith(".heap/tasks/"):
        return None
    tasks = project.knowledge_root / "tasks"
    name = ref.removeprefix(".heap/tasks/")
    if not name or Path(name).name != name or name in (".", "..", "archive"):
        return None
    folder = tasks / name
    path = folder / "task.json"
    if not (inspect_path(tasks) and inspect_path(folder) and inspect_path(path, directory=False)):
        return None
    data = json.loads(path.read_bytes())
    return data.get("status") if isinstance(data, dict) else None
