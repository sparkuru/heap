"""Offline CLI acceptance on disposable business repositories."""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
CLI = HERE.parents[1] / "packages/cli/bin/heap.js"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def environment(home):
    env = {"PATH": os.environ["PATH"], "HOME": str(home), "USERPROFILE": str(home),
           "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null",
           "GIT_ATTR_NOSYSTEM": "1", "GIT_OPTIONAL_LOCKS": "0",
           "PYTHONDONTWRITEBYTECODE": "1", "LANG": "C.UTF-8", "NO_COLOR": "1"}
    for key in ("XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME",
                "XDG_RUNTIME_DIR", "CODEX_HOME", "CLAUDE_CONFIG_DIR", "TMPDIR",
                "GIT_TEMPLATE_DIR"):
        directory = home / key.lower()
        directory.mkdir(parents=True)
        env[key] = str(directory)
    return env


def run(cwd, env, *args):
    result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True,
                            stdin=subprocess.DEVNULL, timeout=60)
    with (root / "commands.jsonl").open("a") as log:
        print(json.dumps([str(cwd), env["HOME"], env.get("CODEX_THREAD_ID"),
                          list(map(str, args)), result.returncode,
                          result.stdout, result.stderr]), file=log)
    require(result.returncode == 0, f"{args}: {result.stderr or result.stdout}")
    return result.stdout.strip()


def git(repo, *args):
    return run(repo, owner, "git", *args)


def heap(repo, *args, session="owner"):
    return run(repo, dict(owner, CODEX_THREAD_ID=session), "node", CLI, *args)


def seed(repo):
    repo.mkdir()
    git(repo, "init", "-q")
    (repo / "src").mkdir()
    (repo / "src/ledger.py").write_bytes((HERE / "ledger.py").read_bytes())
    data = repo / "loans.json"
    data.write_text('{"drill":"Ada","saw":"Bo"}\n')
    git(repo, "add", ".")
    git(repo, "-c", "user.name=Workshop", "-c", "user.email=shop@example.invalid",
        "commit", "-qm", "List workshop loans")
    git(repo, "remote", "add", "origin", str(root / "offline.git"))
    data.write_text('{"drill":"Ada"}\n')
    git(repo, "add", "loans.json")
    data.write_text('{"drill":"Ada","level":"Cy"}\n')
    (repo / "notes.txt").write_text("count shelves\n")
    hook = repo / ".git/hooks/pre-push"
    hook.parent.mkdir(exist_ok=True)
    hook.write_text("#!/bin/sh\nexit 1\n")
    hook.chmod(0o700)


def snapshot(repo, label):
    paths = [p for p in repo.rglob("*") if ".git" not in p.relative_to(repo).parts]
    paths += [repo / ".git" / name for name in
              ("config", "index", "info/exclude", "hooks/pre-push")]
    files = {}
    for path in paths:
        require(not path.is_symlink(), f"unexpected link {path}")
        digest = hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None
        files[str(path.relative_to(repo))] = [path.stat().st_mode, digest] if path.exists() else None
    result = {"files": files, "head": git(repo, "rev-parse", "HEAD"),
              "remote": git(repo, "remote", "-v"), "index": git(repo, "ls-files", "-s"),
              "status": git(repo, "status", "--porcelain=v2")}
    (root / f"{repo.name}-{label}.json").write_text(json.dumps(result, indent=2, sort_keys=True))
    return result


def private_flow(repo, head):
    work = repo / "src"
    info = json.loads(heap(work, "probe"))
    knowledge = Path(info["knowledge_root"]).resolve()
    require(knowledge.is_relative_to(root / "alice/.heap/projects") and
            (knowledge / ".git").is_dir() and not git(knowledge, "remote"), "private Git")
    initial = git(knowledge, "rev-parse", "HEAD")
    task = heap(work, "task", "create", "field-loan", "--description", "Return a tool")
    heap(work, "task", "start", task, "--allow-empty-context")
    heap(work, "handoff")

    def check(session, bound):
        state = json.loads(heap(work, "context", "--minimal", "--json", "--host",
                                "codex", "--session", session, session=session))
        phase = "in_progress" if bound else "no_task"
        require(state == dict(status="private", phase=phase, bound=bound), str(state))

    check("owner", True)
    check("fresh", False)
    require("field-loan" in heap(work, "continue"), "handoff missing")
    check("owner", True)
    heap(work, "session", "--title", "field-journal")
    journal = git(knowledge, "rev-parse", "HEAD")
    require(initial != journal and "field-journal" in git(
        knowledge, "grep", "field-journal", "HEAD", "--", "workspace"), "journal missing")
    heap(work, "task", "archive", task, "--skip-branch-validation")
    check("owner", False)
    changes = git(knowledge, "diff", "--name-only", journal, "HEAD")
    require(any(p.startswith("tasks/archive/") and "field-loan" in p
                and p.endswith("/task.json") for p in changes.splitlines()), "archive missing")
    history = heap(work, "history", "log", session="fresh")
    require(history.count("Business-HEAD:") >= 3 and head in history, "history linkage")


def clone(repo, head):
    peer = environment(root / "bob")
    dest = root / "bob/shop"
    run(root / "bob", peer, "git", "clone", "--no-local", repo, dest)
    paths = {str(p.relative_to(dest)) for p in dest.rglob("*")
             if ".git" not in p.relative_to(dest).parts}
    require(paths == {"src", "src/ledger.py", "loans.json"}, str(paths))
    require(not (dest / ".git/hooks/pre-push").exists() and
            run(dest, peer, "git", "ls-tree", "-r", "--name-only", "HEAD").splitlines()
            == ["loans.json", "src/ledger.py"], "unexpected clone tree")
    require(run(dest, peer, "git", "rev-list", "--all") == head and
            not run(dest, peer, "git", "status", "--porcelain") and
            not (dest / ".git/heap").exists() and not (dest / ".git/objects/info/alternates").exists()
            and not (root / "bob/.heap").exists(), "peer contamination")
    require(run(dest, peer, "python3", "src/ledger.py", "loans.json") ==
            "drill\tAda\nsaw\tBo", "peer business output")


def main():
    a, b = root / "A", root / "B"
    for repo in (a, b):
        seed(repo)
    baseline = {repo: snapshot(repo, "before") for repo in (a, b)}
    require(all("1 MM " in s["status"] for s in baseline.values()), "dirty baseline")
    heap(a, "init", "--private", "-y", "-u", "fixture")
    require(snapshot(a, "registered") == baseline[a], "registration changed A")
    if sys.argv[1:] == ["--manual"]:
        (root / "environment.json").write_text(json.dumps(owner, indent=2))
        print("MANUAL fixture ready")
        return
    head = baseline[a]["head"]
    failures = []
    for name, action in [
        ("private", lambda: private_flow(a, head)),
        ("unregistered", lambda: require(json.loads(heap(b, "context", "--minimal", "--json",
            "--host", "codex", "--session", "owner"))["status"] == "unmanaged", "B inherited A")),
        ("snapshot A", lambda: require(snapshot(a, "after") == baseline[a], "A changed")),
        ("snapshot B", lambda: require(snapshot(b, "after") == baseline[b], "B changed")),
        ("clone", lambda: clone(a, head)),
    ]:
        try:
            action()
            print("PASS", name)
        except Exception as error:
            failures.append(f"{name}: {error}")
            print("FAIL", failures[-1])
    require(not failures, f"first failure: {failures[:1]}")


if __name__ == "__main__":
    if sys.argv[1:] not in ([], ["--manual"]):
        sys.exit("usage: verify.py [--manual]")
    os.umask(0o077)
    root = Path(tempfile.mkdtemp(prefix="heap-external-", dir="/tmp"))
    print(root, flush=True)
    owner = environment(root / "alice")
    main()
