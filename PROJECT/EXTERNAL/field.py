"""Run a trusted argv inside a verify.py --manual fixture."""

import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys

CLI = Path(__file__).resolve().parents[2] / "packages/cli/bin/heap.js"
SITES = {"A/src": "A/src", "B/src": "B/src", "Clone/src": "bob/shop/src"}
HOST_KEYS = {
    "codex": ("OPENCODE_API_KEY",),
    "claude": ("ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_MODEL"),
    "opencode": ("OPENCODE_API_KEY",),
}
DIRECTORIES = (
    "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME",
    "XDG_RUNTIME_DIR", "CODEX_HOME", "CLAUDE_CONFIG_DIR", "TMPDIR", "GIT_TEMPLATE_DIR",
)


def require(ok):
    if not ok:
        raise ValueError


def directory(path):
    require(not path.is_symlink() and path.is_dir() and path.stat().st_uid == os.getuid())
    return path


def check_path(path, root):
    require(isinstance(path, str) and path == os.environ.get("PATH"))
    for entry in path.split(os.pathsep):
        folder = Path(entry)
        require(folder.anchor == "/" and ".." not in folder.parts)
        require(not folder.is_relative_to(root))
        # Only allow the standard merged-/usr alias, without intermediate links.
        if folder == Path("/bin") and folder.is_symlink():
            require(os.readlink(folder) in ("usr/bin", "/usr/bin"))
            folder = Path("/usr/bin")
        for component in (*reversed(folder.parents), folder):
            mode = component.lstat().st_mode
            require(stat.S_ISDIR(mode) and mode & 0o022 == 0)


def environment(home, path):
    env = {
        "HOME": str(home), "USERPROFILE": str(home), "PATH": path,
        "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null",
        "GIT_ATTR_NOSYSTEM": "1", "GIT_OPTIONAL_LOCKS": "0",
        "PYTHONDONTWRITEBYTECODE": "1", "LANG": "C.UTF-8", "NO_COLOR": "1",
    }
    for key in DIRECTORIES:
        env[key] = str(home / key.lower())
    return env


def opencode_args(args):
    result = ["--standalone", "--log-level", "none"]
    pending = iter(args)
    for arg in pending:
        option, sep, value = arg.partition("=")
        require(option not in ("--print-logs", "--server", "--standalone"))
        if option == "--log-level":
            require((value if sep else next(pending, None)) == "none")
        else:
            result.append(arg)
    return result


def main(args):
    if len(args) < 4 or args[1] not in SITES or args[2] != "--" or not args[3]:
        sys.exit("usage: python3 -I field.py ROOT A/src|B/src|Clone/src -- COMMAND ...")
    raw, site, _, *argv = args
    require(re.fullmatch(r"/tmp/heap-external-[a-zA-Z0-9_-]+", raw))
    root = directory(Path(raw))
    require(root.stat().st_mode & 0o077 == 0)
    manifest = root / "environment.json"
    require(not manifest.is_symlink() and manifest.is_file())
    saved = json.loads(manifest.read_text(encoding="utf-8"))
    require(isinstance(saved, dict))
    path = saved.get("PATH")
    check_path(path, root)
    require(saved == environment(root / "alice", path))

    cwd = root
    for part in SITES[site].split("/"):
        cwd = directory(cwd / part)
    home = directory(root / ("bob" if site == "Clone/src" else "alice"))
    env = environment(home, path)
    for key in DIRECTORIES:
        folder = Path(env[key])
        if site == "Clone/src":
            folder.mkdir(exist_ok=True)
        directory(folder)

    bindir = home / "bin"
    bindir.mkdir(exist_ok=True)
    require((home.stat().st_mode | bindir.lstat().st_mode) & 0o022 == 0)
    link = directory(bindir) / "heap"
    if not link.is_symlink():
        link.symlink_to(CLI)
    require(Path(os.readlink(link)) == CLI and CLI.is_file() and os.access(CLI, os.X_OK))
    env["PATH"] = str(bindir) + os.pathsep + path
    if os.getenv("HEAP_INTEGRATION_DISABLE") == "1":
        env["HEAP_INTEGRATION_DISABLE"] = "1"
    command = argv[0]
    if command in HOST_KEYS:
        if command == "opencode":
            argv[1:] = opencode_args(argv[1:])
            env["OPENCODE_PRINT_LOGS"] = "0"
        executable = shutil.which(command, path=path)
        require(executable and executable == shutil.which(command))
        argv[0] = executable
        for key in HOST_KEYS[command]:
            if key in os.environ:
                env[key] = os.environ[key]
    os.chdir(cwd)
    os.execvpe(argv[0], argv, env)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        main(sys.argv[1:])
    except (OSError, ValueError, RuntimeError):
        sys.exit("field: invalid fixture, unsafe option or unavailable command")
