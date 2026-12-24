"""Offline integration checks for the installed Python entry points."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).resolve().parents[2] / "src/templates/trellis/scripts"


class OfflineGit(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.root = self.home / "project"
        shutil.copytree(SCRIPTS, self.root / ".heap/scripts")
        (self.root / ".heap/config.yaml").write_text("session_auto_commit: true\n")
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env.update(
            HOME=str(self.home),
            GIT_CONFIG_NOSYSTEM="1",
            GIT_ALLOW_PROTOCOL="",
            PYTHONDONTWRITEBYTECODE="1",
            GIT_CEILING_DIRECTORIES=str(self.home),
        )
        self.script("init_developer", "tester")

    def command(self, *args, code=0, **env):
        result = subprocess.run(
            args,
            cwd=self.root,
            env={**self.env, **env},
            capture_output=True,
            text=True,
            timeout=20,
        )
        self.assertEqual(result.returncode, code, result.stderr)
        return result

    def git(self, *args):
        return self.command("git", *args).stdout.strip()

    def script(self, name, *args, **opts):
        return self.command(sys.executable, f".heap/scripts/{name}.py", *args, **opts)

    def context(self, **env):
        return json.loads(self.script("get_context", "--json", **env).stdout)["git"]

    def task(self, slug, **env):
        result = self.script(
            "task", "create", slug, "--slug", slug, "--description", "offline", **env
        )
        task = next(self.root.glob(f".heap/tasks/*-{slug}/task.json"))
        return json.loads(task.read_text())["base_branch"], result.stderr

    def record(self, title, **opts):
        result = self.script(
            "add_session", "--title", title, "--summary", "offline", **opts
        )
        journal = self.root / ".heap/workspace/tester/journal-1.md"
        self.assertIn(title, journal.read_text())
        return result.stderr

    def init(self):
        self.git("init", "-q", "-b", "topic/work")
        self.git("config", "user.name", "Tester")
        self.git("config", "user.email", "tester@example.org")

    def seed(self):
        self.init()
        (self.root / "tracked").write_text("base")
        self.git("add", ".")
        self.git("commit", "-qm", "seed")

    def snapshot(self):
        return (self.git("rev-parse", "HEAD"), (self.root / ".git/index").read_bytes())

    def test_no_repo_and_missing_git(self):
        self.assertFalse(self.context()["isRepo"])
        self.assertIn("unverified", self.task("outside")[1])
        self.assertIn("Not a git repository", self.record("outside"))
        self.assertIn("Cannot run Git", self.context(PATH="")["error"])

    def test_unborn_and_detached(self):
        self.init()
        self.assertEqual(self.context()["headState"], "unborn")
        self.git("add", ".")
        self.git("commit", "-qm", "seed")
        self.git("checkout", "--detach", "-q")
        info = self.context()
        self.assertEqual(info["headState"], "detached")
        self.assertEqual(info["head"], self.git("rev-parse", "HEAD"))
        self.assertIn("unverified", self.task("detached")[1])

    def test_local_default_and_dangling_target(self):
        self.seed()
        target = "refs/remotes/origin/release/v1"
        self.git("symbolic-ref", "refs/remotes/origin/HEAD", target)
        trace = self.home / "trace"
        self.assertEqual(self.task("dangling", GIT_TRACE=str(trace))[0], "topic/work")
        self.assertNotIn("remote show", trace.read_text())
        self.git("update-ref", target, "HEAD")
        self.assertEqual(self.task("resolved")[0], "release/v1")
        self.assertIn("Auto-committed", self.record("ordinary"))

    def test_dirty_and_private(self):
        self.seed()
        # A clean tracked file with stale stat data makes optional index writes observable.
        stable = self.root / ".heap/config.yaml"
        os.utime(stable, (1000000000, 1000000000))
        tracked = self.root / "tracked"
        tracked.write_text("stage")
        self.git("add", "tracked")
        tracked.write_text("local")
        folder = self.root / "extra"
        folder.mkdir()
        for name in ("one", "two"):
            (folder / name).write_text(name)
        before = self.snapshot()
        self.assertEqual(self.context(GIT_OPTIONAL_LOCKS="1")["uncommittedChanges"], 3)
        self.assertEqual(self.snapshot(), before)
        (self.root / ".heap/.private").touch()
        self.assertIn("skipping git", self.record("private"))
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(tracked.read_text(), "local")
        self.assertEqual((folder / "two").read_text(), "two")

    def test_linked(self):
        self.seed()
        before = self.snapshot()
        linked = self.home / "linked"
        self.git("worktree", "add", "-qb", "linked/topic", str(linked))
        main, self.root = self.root, linked
        self.assertEqual(self.context()["branch"], "linked/topic")
        self.assertIn("Auto-committed", self.record("linked"))
        self.root = main
        self.assertEqual(self.snapshot(), before)

    def test_overrides(self):
        self.seed()
        before = self.snapshot()
        alternate = self.home / "secret-index"
        for key in (
            "GIT_DIR",
            "GIT_WORK_TREE",
            "GIT_COMMON_DIR",
            "GIT_OBJECT_DIRECTORY",
            "GIT_CONFIG_COUNT",
            "GIT_GLOB_PATHSPECS",
        ):
            self.assertIn(key, self.context(**{key: ""})["error"])
        env = {"GIT_INDEX_FILE": str(alternate)}
        self.assertIn("GIT_INDEX_FILE", self.task("restricted", **env)[1])
        warning = self.record("restricted", **env)
        self.assertIn("GIT_INDEX_FILE", warning)
        self.assertNotIn(str(alternate), warning)
        task = next(self.root.glob(".heap/tasks/*-restricted"))
        result = self.script("task", "archive", task.name, **env)
        self.assertIn("GIT_INDEX_FILE", result.stderr)
        archived = next(self.root.glob(f".heap/tasks/archive/*/{task.name}/task.json"))
        self.assertTrue(archived.is_file())
        self.assertFalse(alternate.exists())
        self.assertEqual(self.snapshot(), before)

    @unittest.skipIf(os.name == "nt" or os.getuid() == 0, "requires POSIX mode checks")
    def test_read_only_git(self):
        self.seed()
        before = self.snapshot()
        metadata = self.root / ".git"
        mode = metadata.stat().st_mode
        metadata.chmod(0o555)
        try:
            self.assertTrue(self.context()["isClean"])
            self.assertEqual(self.task("readonly")[0], "topic/work")
            self.assertIn("Permission denied", self.record("readonly", code=1))
            self.assertEqual(self.snapshot(), before)
        finally:
            metadata.chmod(mode)
        self.assertIn("Auto-committed", self.record("readonly"))


if __name__ == "__main__":
    unittest.main()
