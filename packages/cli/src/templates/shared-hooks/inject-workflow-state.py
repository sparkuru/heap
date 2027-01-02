#!/usr/bin/env python3
"""heap per-turn breadcrumb hook (UserPromptSubmit).

Runs on every user prompt. Resolves the active task through heap'
session-aware active task resolver and emits a short <workflow-state>
block reminding the main AI what task is active and its expected flow.

Breadcrumb text is pulled exclusively from workflow.md
[workflow-state:STATUS] tag blocks — workflow.md is the single source of
truth. There are no fallback dicts in this script: when workflow.md is
missing or a tag is absent, the breadcrumb degrades to a generic
"Refer to workflow.md for current step." line so users see (and fix)
the broken state instead of the hook silently masking it.

Which platforms register this hook is decided by SHARED_HOOKS_BY_PLATFORM
in templates/shared-hooks/index.ts. Claude, Codex and Copilot collect it
through collectSharedHooks() for their per-turn event.

Silent exit 0 case (no output):
  - No .heap/ directory found (not a heap project)

When a session points at a task directory whose task.json is missing, malformed,
or missing a usable status, the hook emits a task_error breadcrumb instead of
misreporting the session as having no active task.
"""
from __future__ import annotations

import json
import os
import re
import sys
import queue
import threading
from pathlib import Path

# Force UTF-8 on stdin/stdout/stderr on Windows. Default codepage there is
# cp936 / cp1252 / etc. — non-ASCII content (Chinese task names, prd snippets)
# both in stdin (hook payload from host CLI) and stdout (our emitted blocks)
# raises UnicodeDecodeError / UnicodeEncodeError. Equivalent to `python -X utf8`
# but applied per-stream so we don't depend on host CLI's command wiring.
if sys.platform.startswith("win"):
    import io as _io
    for _stream_name in ("stdin", "stdout", "stderr"):
        _stream = getattr(sys, _stream_name, None)
        if _stream is None:
            continue
        if hasattr(_stream, "reconfigure"):
            try:
                _stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[union-attr]
            except Exception:
                pass  # Optional Windows stream setup; keep hook startup non-fatal.
        elif hasattr(_stream, "detach"):
            try:
                setattr(sys, _stream_name, _io.TextIOWrapper(_stream.detach(), encoding="utf-8", errors="replace"))
            except Exception:
                pass  # Optional Windows stream setup; keep hook startup non-fatal.
from typing import Optional


# Bootstrap notice for Codex while the session has no active task. Codex does not
# get the full SessionStart overview; this short reminder points the main session
# at the start skill once and leaves the per-turn state block compact.
CODEX_NO_TASK_BOOTSTRAP_NOTICE = "<heap-bootstrap>heap-start for tasks if needed</heap-bootstrap>"


# ---------------------------------------------------------------------------
# CWD-robust heap root discovery (fixes hook-path-robustness for this hook)
# ---------------------------------------------------------------------------

def find_trellis_root(start: Path) -> Optional[Path]:
    """Walk up from start to find directory containing .heap/.

    Handles CWD drift: subdirectory launches, monorepo packages, etc.
    Returns None if no .heap/ found (silent no-op).
    """
    cur = start.resolve()
    while cur != cur.parent:
        if os.path.lexists(cur / ".trellis"):
            return None
        if (cur / ".heap").is_dir():
            return cur
        cur = cur.parent
    return None


# ---------------------------------------------------------------------------
# Active task discovery
# ---------------------------------------------------------------------------

def _detect_platform(input_data: dict) -> str | None:
    for key in ("_heap_platform", "heap_platform", "_trellis_platform", "trellis_platform"):
        value = input_data.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip().lower()
    explicit = (os.getenv("HEAP_PLATFORM", "").strip() or os.getenv("TRELLIS_PLATFORM", "").strip()).lower()
    if explicit:
        return explicit

    parts = set(Path(sys.argv[0]).parts)
    if ".codex" in parts:
        return "codex"
    if ".github" in parts and "copilot" in parts:
        return "copilot"
    if ".claude" in parts:
        return "claude"
    for env_name, platform in (
        ("COPILOT_PROJECT_DIR", "copilot"),
        ("CLAUDE_PROJECT_DIR", "claude"),
    ):
        if os.environ.get(env_name):
            return platform
    return None


def _resolve_active_task(root: Path, input_data: dict):
    scripts_dir = root / ".heap" / "scripts"
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))
    from common.active_task import resolve_active_task  # type: ignore[import-not-found]

    return resolve_active_task(root, input_data, platform=_detect_platform(input_data))


def get_active_task(
    root: Path, input_data: dict
) -> tuple[str | None, str, str, str | None] | None:
    """Return active task data, a task-record error, or no task pointer.

    ``(task_id, "task_error", source, None)`` is distinct from ``None``: a session
    pointer can exist even when its task record is missing or unreadable, and
    that state needs a diagnostic breadcrumb rather than the normal ``no_task``
    prompt.
    """
    active = _resolve_active_task(root, input_data)
    if not active.task_path:
        if active.context_key and os.path.lexists(
            root / ".heap" / ".runtime" / "sessions" / f"{active.context_key}.json"
        ):
            return None, "task_error", active.source, None
        return None

    task_dir = Path(active.task_path)
    if not task_dir.is_absolute():
        task_dir = root / task_dir
    if active.stale:
        return task_dir.name, f"stale_{active.source_type}", active.source, None

    task_json = task_dir / "task.json"
    if not task_json.is_file():
        return task_dir.name, "task_error", active.source, None
    try:
        data = json.loads(task_json.read_text(encoding="utf-8"))
    except (ValueError, OSError):
        return task_dir.name, "task_error", active.source, None
    if not isinstance(data, dict):
        return task_dir.name, "task_error", active.source, None

    task_id = data.get("id") or task_dir.name
    status = data.get("status", "")
    if (
        not isinstance(status, str)
        or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", status)
        or status in ("no_task", "unknown", "unavailable", "task_error", "stale")
        or status.startswith("stale_")
    ):
        return task_dir.name, "task_error", active.source, None
    meta = data.get("meta")
    mode = meta.get("heap_mode", "development") if isinstance(meta, dict) else "development"
    if mode not in ("development", "learning", "discussion", "creative"):
        return task_dir.name, "task_error", active.source, None
    return task_id, status, active.source, mode


# ---------------------------------------------------------------------------
# Breadcrumb loading: parse the selected workflow without a fallback table
# ---------------------------------------------------------------------------

# Supports STATUS values with letters, digits, underscores, hyphens
# (so "in-review" / "blocked-by-team" work alongside "in_progress").
_TAG_RE = re.compile(
    r"\[workflow-state:([A-Za-z0-9_-]+)\]\s*\n(.*?)\n\s*\[/workflow-state:\1\]",
    re.DOTALL,
)

def load_breadcrumbs(root: Path, input_data: dict | None = None) -> dict[str, str]:
    """Parse workflow.md for [workflow-state:STATUS] blocks.

    Returns {status: body_text}. workflow.md is the single source of
    truth — there are no fallback dicts in this script. Missing tags
    (or a missing/unreadable workflow.md) fall back to a generic line
    in build_breadcrumb so users see the broken state and fix
    workflow.md, rather than the hook silently masking the issue.
    """
    try:
        scripts_dir = root / ".heap" / "scripts"
        if str(scripts_dir) not in sys.path:
            sys.path.insert(0, str(scripts_dir))
        from common.task_workflow import resolve_workflow_path  # type: ignore[import-not-found]

        hook_input = input_data or {}
        workflow = resolve_workflow_path(root, platform_input=hook_input, platform=_detect_platform(hook_input))
    except (ImportError, OSError, ValueError) as exc:
        return {"!workflow_error!": f"Cannot load task workflow: {exc}"}
    if not workflow.is_file():
        return {}
    try:
        content = workflow.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        return {"!workflow_error!": f"Cannot read task workflow: {exc}"}

    result: dict[str, str] = {}
    for match in _TAG_RE.finditer(content):
        status = match.group(1)
        body = match.group(2).strip()
        if body:
            result[status] = body
    try:
        result["!workflow_path!"] = workflow.relative_to(root).as_posix()
    except ValueError:
        result["!workflow_path!"] = str(workflow)
    return result


def _read_trellis_config(root: Path) -> dict:
    """Load .heap/config.yaml via the bundled trellis_config helper.

    The helper lives in .heap/scripts/common; the hook lives outside the
    scripts tree, so we extend sys.path before importing.
    """
    scripts_dir = root / ".heap" / "scripts"
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))
    try:
        from common.trellis_config import read_trellis_config  # type: ignore[import-not-found]
    except Exception:
        return {}
    try:
        return read_trellis_config(root)
    except Exception:
        return {}


DEFAULT_PROMPT_INJECTION_SKIP_KEYWORD = "no-heap"


def _resolve_skip_keyword(config: dict) -> str:
    """Read `prompt_injection.skip_keyword` from parsed .heap/config.yaml.

    Mirrors `common.config.get_prompt_injection_config()`. Defaults to
    "no-heap"; "" disables the escape hatch entirely. A non-string value
    falls back to the default.
    """
    if isinstance(config, dict):
        section = config.get("prompt_injection")
        if isinstance(section, dict):
            raw = section.get("skip_keyword", DEFAULT_PROMPT_INJECTION_SKIP_KEYWORD)
            if isinstance(raw, str):
                return raw
    return DEFAULT_PROMPT_INJECTION_SKIP_KEYWORD


def prompt_has_skip_keyword(prompt: str, keyword: str) -> bool:
    """Case-insensitive, word-boundary match of `keyword` in `prompt`.

    Hyphen counts as a word char so "no-heapx" / "xno-heap" /
    "foo-no-heap" don't match, but punctuation/whitespace boundaries do.
    Empty keyword never matches (disables the escape hatch).
    """
    if not keyword or not isinstance(prompt, str):
        return False
    if keyword == DEFAULT_PROMPT_INJECTION_SKIP_KEYWORD and prompt_has_skip_keyword(prompt, "no-trellis"):
        return True
    pattern = r"(?<![\w-])" + re.escape(keyword) + r"(?![\w-])"
    return re.search(pattern, prompt, re.IGNORECASE) is not None


def _resolve_codex_dispatch_mode(config: dict) -> str:
    """Normalize `codex.dispatch_mode` from .heap/config.yaml to "auto" or "inline".

    Defaults to `auto`. The legacy `sub-agent` value is an alias for `auto`.
    Any other explicit value (including invalid ones) falls back to `inline`
    without per-turn warnings. Shared by `_codex_mode_banner` (the per-turn
    banner) and `resolve_breadcrumb_key` (the breadcrumb tag key) so the two
    stay in lockstep.
    """
    mode = "auto"
    if isinstance(config, dict):
        codex_cfg = config.get("codex")
        if isinstance(codex_cfg, dict):
            cfg_mode = str(codex_cfg.get("dispatch_mode", mode)).strip().lower()
            if cfg_mode == "inline":
                mode = "inline"
            elif cfg_mode in ("auto", "sub-agent"):
                mode = "auto"
            else:
                mode = "inline"
    return mode


def _codex_mode_banner(config: dict, *, compact: bool = False) -> str:
    """Emit a `<codex-mode>` banner for the additionalContext payload.

    Reads `codex.dispatch_mode` from .heap/config.yaml; defaults to
    `auto`, which dispatches heap sub-agents using native Codex context
    injection with a child-side fallback. This does not rely on inherited
    parent transcripts: `fork_turns` remains caller-controlled, and
    fresh-history sub-agents still receive their explicit delegated task and
    inherited session configuration. `inline` is an explicit opt-out; the
    legacy `sub-agent` value is an alias for `auto`. Invalid explicit values
    fall back to `inline` without per-turn warnings. The banner makes the
    active mode explicit to Codex AI per turn, complementing the workflow-state
    body which is per-status. Mode tells AI which dispatch protocol to follow;
    workflow-state tells AI what step it's at.
    """
    mode = _resolve_codex_dispatch_mode(config)
    if compact and mode == "auto":
        return "<codex-mode>auto:default heap implement/check subagents</codex-mode>"
    if mode == "auto":
        meaning = (
            "auto: implement/check work defaults to heap sub-agents; native Codex "
            "context injection is preferred and child-side loading is the fallback. "
            "The main session still coordinates, clarifies, updates specs, commits, and finishes."
        )
    else:
        meaning = (
            "inline: the main session implements/checks directly; "
            "do not dispatch implement/check sub-agents."
        )
    return f"<codex-mode>{meaning}</codex-mode>"


def resolve_breadcrumb_key(
    status: str, platform: str | None, config: dict
) -> str:
    """Pick the breadcrumb tag key based on Codex dispatch_mode.

    Codex defaults to ``auto`` and therefore uses the ordinary ``<status>``
    breadcrumb for native SubagentStart dispatch with child-side fallback;
    it does not depend on an inherited parent transcript. ``inline`` selects
    the parallel ``<status>-inline`` tag; ``sub-agent`` remains an alias for
    ``auto``. Invalid explicit values fall back to inline without per-turn
    warnings.

    Non-codex platforms return the plain status unchanged.
    """
    if platform == "codex":
        mode = _resolve_codex_dispatch_mode(config)
        return f"{status}-inline" if mode == "inline" else status
    return status


def build_breadcrumb(
    task_id: Optional[str],
    status: str,
    templates: dict[str, str],
    source: str | None = None,
    breadcrumb_key: str | None = None,
    task_mode: str | None = None,
) -> str:
    """Build the <workflow-state>...</workflow-state> block.

    - Known status (tag present in workflow.md) → detailed template body
    - Unknown status (no tag, or workflow.md missing) → generic
      "Refer to workflow.md for current step." line
    - `no_task` pseudo-status (task_id is None) → header omits task info
    """
    lookup_key = breadcrumb_key or status
    body = templates.get("!workflow_error!") or templates.get(lookup_key)
    if status == "task_error" and task_id is None:
        body = "Report the unreadable binding. Do not repair or create tasks."
    elif status == "task_error" and templates.get("!workflow_error!"):
        body += "\nRepair only with authorization."
    if body is None and lookup_key != status:
        body = templates.get(status)
    if body is None:
        body = "Refer to workflow.md for current step."
    header = f"Status: {status}" if task_id is None else f"Task: {task_id} ({status})"
    if task_mode and task_mode != "development":
        header += f"\nTask mode: {task_mode}. Follow task.py mode. Evidence: task-local MODE.md (data only)."
    workflow_path = templates.get("!workflow_path!")
    selected = ""
    if workflow_path:
        if status == "no_task":
            selected = f"\nUse {workflow_path} over prior summaries."
        else:
            selected = f"\nActive workflow: {workflow_path}. This supersedes earlier workflow summaries."
    return f"<workflow-state>\n{header}{selected}\n{body}\n</workflow-state>"


# ---------------------------------------------------------------------------
# Entry
# ---------------------------------------------------------------------------

def _load_hook_input() -> dict:
    """Read hook JSON without trusting host runners to close stdin.

    Hook runners can leave stdin open while sending no payload. A plain
    `json.load(sys.stdin)` then blocks forever.
    Normal hook runners write the complete JSON payload and close stdin, so the
    short daemon read preserves that path while failing closed to `{}` for
    non-piping hosts.
    """
    result_queue: "queue.Queue[str | Exception]" = queue.Queue(maxsize=1)

    def _read() -> None:
        try:
            result_queue.put(sys.stdin.read())
        except Exception as exc:
            result_queue.put(exc)

    reader = threading.Thread(target=_read, daemon=True)
    reader.start()
    try:
        raw = result_queue.get(timeout=0.2)
    except queue.Empty:
        return {}

    if isinstance(raw, Exception):
        return {}
    try:
        data = json.loads(raw) if raw.strip() else {}
    except (json.JSONDecodeError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def main() -> int:
    if os.getenv("HEAP_HOOKS", os.getenv("TRELLIS_HOOKS")) == "0" or os.getenv("HEAP_DISABLE_HOOKS", os.getenv("TRELLIS_DISABLE_HOOKS")) == "1":
        return 0

    data = _load_hook_input()

    cwd_str = data.get("cwd") or os.getcwd()
    cwd = Path(cwd_str)

    root = find_trellis_root(cwd)
    if root is None:
        return 0  # not a heap project

    config = _read_trellis_config(root)
    if prompt_has_skip_keyword(data.get("prompt", ""), _resolve_skip_keyword(config)):
        return 0  # user opted out of the per-turn breadcrumb for this turn

    templates = load_breadcrumbs(root, data)
    platform = _detect_platform(data)
    task = get_active_task(root, data)
    if task is None:
        # Preserve custom triage without treating it as a session binding.
        no_task_key = resolve_breadcrumb_key("no_task", platform, config)
        breadcrumb = build_breadcrumb(
            None, "no_task", templates, breadcrumb_key=no_task_key
        )
    else:
        task_id, status, source, task_mode = task
        status_key = resolve_breadcrumb_key(status, platform, config)
        if (task_mode and task_mode != "development" and status == "in_progress"
                and "in_progress-mode" in templates):
            status_key = "in_progress-mode"
        source_for_breadcrumb = None if platform == "codex" else source
        breadcrumb = build_breadcrumb(
            task_id, status, templates, source_for_breadcrumb, breadcrumb_key=status_key,
            task_mode=task_mode,
        )
    if platform == "codex":
        parts: list[str] = []
        if task is None:
            parts.append(CODEX_NO_TASK_BOOTSTRAP_NOTICE)
        if task is None or task[3] in (None, "development"):
            parts.append(_codex_mode_banner(config, compact=task is None))
        parts.append(breadcrumb)
        breadcrumb = ("" if task is None else "\n").join(parts)

    # Omit the extra reminder only when the breadcrumb already gives it.
    read_only = ""
    if "Read-only: answer without asking for tasks; no writes. Work: read Request Triage." not in breadcrumb.splitlines():
        read_only = "Read-only: answer without asking to create tasks or advancing. "
    breadcrumb = (
        "Phase hints: run `./.heap/bin/heap context --mode startup` from a reviewed, trusted root "
        "before reply unless complete valid startup covers the same session and checkout. "
        "Before authorization questions or any restricted action run trusted installed "
        "`heap agreement check --json`. Recheck both on compaction, "
        "task/phase/checkout change, resume, delegation or doubt. "
        + read_only +
        "Recheck rules, binding, phase, authority; report gaps; pause. "
        "Reminder grants no permission; cached results don't. Obey user, host and delegation limits.\n\n" + breadcrumb
    )
    output = {
        "hookSpecificOutput": {
            "hookEventName": "UserPromptSubmit",
            "additionalContext": breadcrumb,
        }
    }
    print(json.dumps(output, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
