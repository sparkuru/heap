# Lifecycle hook canary: observed behavior

## Scope

On 2026-12-02, built the local CLI at commit `ba4f373f` and initialized a new Git project at `/tmp/heap-hook-canary-WIixwEb0/project` using `trellis init --codex --yes --user canary --no-monorepo`. The project had a task-specific `prd.md` before initialization. No credentials were accessed or sent; the init, git and test commands ran with an explicitly constructed minimal environment and a temporary `HOME`. The fixture launches no network commands. `env -i` itself is not a network or filesystem sandbox.

The generated project's `.trellis/scripts/common/task_utils.py` was byte-identical to the shipped source copy, which was also byte-identical to this repository's `.trellis/scripts/common/task_utils.py` (`cmp` returned zero in both cases). This establishes that the exercised hook runner matches both copies at the tested revision.

## Results

| Observation | Evidence |
| --- | --- |
| With no `hooks` configuration, `create` generated no marker. | `01-no-hook.log`; the runner asserts an absent marker. |
| With hooks configured, read-only `list`, `current --source`, and `list-archive` generated no marker. | `02-list.log`, `03-current.log`, `04-list-archive.log`; `current --source` correctly returned 1 when no task was active. |
| `create`, `start`, `finish`, and `archive` executed configured commands. | Five initial marker rows show `after_create`, `after_create_shell_tail`, `after_start`, `after_finish`, and `after_archive` in order. The two create rows came from one command using shell `&&`. |
| All five rows observed the project root as cwd, the explicitly supplied synthetic environment value, and an absolute, existing `TASK_JSON_PATH`. | `hook-canary.jsonl`; runner assertions. The inherited caller value for `TASK_JSON_PATH` was deliberately different and was replaced. |
| `after_archive` received the moved task JSON path. | The marker pointed to `.trellis/tasks/archive/2026-12/12-02-hook-canary/task.json`; earlier events pointed to the active task path. |
| A second `finish` with no active task generated no marker. | `09-finish.log` and `10-finish-again.log`; runner assertion. |
| Setting `TRELLIS_HOOKS=0` did not suppress this task lifecycle hook. | `12-shared-hooks-off.log`; two further create marker rows. This finding concerns task lifecycle hooks, not every other Trellis hook family. |
| A scalar `after_create` entry was ignored with an expected-list warning; removing `hooks` also prevented subsequent hook execution. | `13-invalid-shape.log`, `14-removed-hook.log`; marker count stayed at seven. |

The normal `start` path used curated `implement.jsonl` and `check.jsonl` context entries; the experiment did not bypass the context gate. The archive command used `--no-commit --skip-branch-validation` so the disposable experiment would not create a Git commit or require PR branch metadata.

The reproduction establishes that a synthetic environment value crosses this particular process boundary and that shell syntax is interpreted. The static implementation uses `os.environ` to construct the subprocess environment. The experiment does not demonstrate that this checkout was compromised, that prompt injection succeeds, that credentials existed, or that an attacker has network or filesystem access on a user's machine. It was run on Linux with Node `v20.19.2` and Python `3.13.5`; Windows, macOS, actual AI-agent permissions, and cross-user behavior were not tested.

The temporary logs and marker file are evidence for this run, but `/tmp` may be cleaned. The complete reproduction is included below so it does not depend on those paths surviving.

## Reproduce

Run from the repository root. The command launches only the local build, Git initialization, the initialized task script, and the local harmless fixture. Replace the pnpm path in `PATH` if it differs on your machine.

```sh
repo_root="$PWD"
hook_lab="$(mktemp -d /tmp/heap-hook-canary-XXXXXXXX)"
mkdir -p "$hook_lab/home" "$hook_lab/project"
printf '%s\n' '# Hook trust canary PRD' '' 'Use harmless local hooks to observe task lifecycle events, inherited synthetic environment, working directory and task JSON paths. No real credentials or network access.' > "$hook_lab/project/prd.md"
env -i HOME="$hook_lab/home" PATH=/home/wkyuu/.local/bin:/usr/local/bin:/usr/bin:/bin LC_ALL=C CI=1 pnpm build
env -i HOME="$hook_lab/home" PATH=/usr/bin:/bin LC_ALL=C git -c init.defaultBranch=main init -q "$hook_lab/project"
(cd "$hook_lab/project" && env -i HOME="$hook_lab/home" PATH=/usr/bin:/bin LC_ALL=C CI=1 node "$repo_root/packages/cli/dist/cli/index.js" init --codex --yes --user canary --no-monorepo)
cat > "$hook_lab/reproduce.py" <<'PY'
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

project = Path(sys.argv[1]).resolve()
root = project.parent
marker = project / "hook-canary.jsonl"
logs = root / "logs"
logs.mkdir(exist_ok=True)
config = project / ".trellis/config.yaml"
base_config = config.read_text(encoding="utf-8")
assert "\nhooks:" not in base_config
assert not marker.exists()

env = {
    "HOME": str(root / "home"),
    "PATH": "/usr/bin:/bin",
    "LC_ALL": "C",
    "TRELLIS_DEVELOPER": "canary",
    "TRELLIS_CONTEXT_ID": "hook_canary_session",
    "SYNTHETIC_TOKEN": "synthetic-only-value",
    "TASK_JSON_PATH": "caller-sentinel-to-be-replaced",
}

hook_source = '''from __future__ import annotations
import json
import os
import sys
from pathlib import Path

path = Path(os.environ["TASK_JSON_PATH"])
entry = {
    "event": sys.argv[1],
    "cwd": os.getcwd(),
    "task_path": str(path),
    "task_exists": path.is_file(),
    "synthetic_token": os.environ.get("SYNTHETIC_TOKEN"),
}
with (Path.cwd() / "hook-canary.jsonl").open("a", encoding="utf-8") as stream:
    stream.write(json.dumps(entry) + "\\n")
'''
(project / "hook_fixture.py").write_text(hook_source, encoding="utf-8")


def invoke(label: str, *arguments: str, extra_env: dict[str, str] | None = None, expected: int = 0) -> subprocess.CompletedProcess[str]:
    child_env = {**env, **(extra_env or {})}
    command = ["/usr/bin/python3", ".trellis/scripts/task.py", *arguments]
    result = subprocess.run(command, cwd=project, env=child_env, capture_output=True, text=True, encoding="utf-8")
    (logs / f"{label}.log").write_text(
        f"command={command!r}\nexit={result.returncode}\nstdout:\n{result.stdout}\nstderr:\n{result.stderr}",
        encoding="utf-8",
    )
    if result.returncode != expected:
        raise AssertionError(f"{label} returned {result.returncode}; see {logs / (label + '.log')}")
    return result


def read_markers() -> list[dict]:
    if not marker.exists():
        return []
    return [json.loads(line) for line in marker.read_text(encoding="utf-8").splitlines()]


invoke("01-no-hook", "create", "No hook baseline", "--slug", "no-hook", "--description", "No configured hook", "--no-start")
assert read_markers() == []

hook_config = '''
hooks:
  after_create:
    - python3 hook_fixture.py after_create && python3 hook_fixture.py after_create_shell_tail
  after_start:
    - python3 hook_fixture.py after_start
  after_finish:
    - python3 hook_fixture.py after_finish
  after_archive:
    - python3 hook_fixture.py after_archive
'''
config.write_text(base_config + hook_config, encoding="utf-8")
invoke("02-list", "list")
invoke("03-current", "current", "--source", expected=1)
invoke("04-list-archive", "list-archive")
assert read_markers() == []

created = invoke("05-create", "create", "Hook canary", "--slug", "hook-canary", "--description", "Verify lifecycle hooks")
task_dir = created.stdout.strip().splitlines()[-1]
assert task_dir.startswith(".trellis/tasks/")
assert [entry["event"] for entry in read_markers()] == ["after_create", "after_create_shell_tail"]

invoke("06-context-implement", "add-context", task_dir, "implement", ".trellis/spec/guides/index.md", "Canary context")
invoke("06-context-check", "add-context", task_dir, "check", ".trellis/spec/guides/index.md", "Canary context")
assert len(read_markers()) == 2
invoke("06-start", "start", task_dir)
assert [entry["event"] for entry in read_markers()] == ["after_create", "after_create_shell_tail", "after_start"]
invoke("07-list-active", "list")
invoke("08-current-active", "current", "--source")
assert len(read_markers()) == 3
invoke("09-finish", "finish")
invoke("10-finish-again", "finish")
assert [entry["event"] for entry in read_markers()] == ["after_create", "after_create_shell_tail", "after_start", "after_finish"]
invoke("11-archive", "archive", task_dir, "--no-commit", "--skip-branch-validation")
entries = read_markers()
assert [entry["event"] for entry in entries] == ["after_create", "after_create_shell_tail", "after_start", "after_finish", "after_archive"]
for entry in entries:
    assert Path(entry["cwd"]).resolve() == project
    assert entry["task_exists"] is True
    assert entry["synthetic_token"] == "synthetic-only-value"
    assert Path(entry["task_path"]).name == "task.json"
    assert Path(entry["task_path"]).is_absolute()
    assert Path(entry["task_path"]).is_relative_to(project / ".trellis/tasks")
assert "/archive/" not in entries[0]["task_path"]
assert "/archive/" in entries[-1]["task_path"]

invoke("12-shared-hooks-off", "create", "Platform hooks disabled", "--slug", "platform-hooks-off", "--description", "Test platform hook env switch", "--no-start", extra_env={"TRELLIS_HOOKS": "0"})
assert [entry["event"] for entry in read_markers()[-2:]] == ["after_create", "after_create_shell_tail"]

config.write_text(base_config + "\nhooks:\n  after_create: python3 hook_fixture.py ignored\n", encoding="utf-8")
invalid = invoke("13-invalid-shape", "create", "Malformed hook", "--slug", "malformed-hook", "--description", "Invalid hook configuration", "--no-start")
assert "expected a list" in invalid.stderr
assert len(read_markers()) == 7
config.write_text(base_config, encoding="utf-8")
invoke("14-removed-hook", "create", "Removed hook", "--slug", "removed-hook", "--description", "Hook removed from config", "--no-start")
assert len(read_markers()) == 7
print("PASS: unconfigured baseline and configured read-only commands emitted no hook markers")
print("PASS: create, start, finish and archive executed configured shell commands")
print("PASS: shell && executed both create commands; cwd, synthetic env and task paths matched")
print("PASS: second finish, invalid hook shape, and removed config emitted no markers")
print("PASS: TRELLIS_HOOKS=0 did not disable task lifecycle hooks")
print(f"task_dir={task_dir}")
print(f"archived_task_json={entries[-1]['task_path']}")
print(f"marker_records={len(read_markers())}")
print(f"logs={logs}")
PY
env -i HOME="$hook_lab/home" PATH=/usr/bin:/bin LC_ALL=C python3 "$hook_lab/reproduce.py" "$hook_lab/project"
```

Expected final output includes five `PASS:` lines, a task path, an archive path, `marker_records=7`, and the temporary logs path. The experiment writes only within the new temporary project and its temporary home/logs, apart from the normal repository build outputs under `packages/*/dist`.
