"""Exercise the remember parser and real archive in isolated project roots."""

from __future__ import annotations

import argparse
from contextlib import redirect_stderr, redirect_stdout
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src/templates/trellis/scripts"))
from common import context_memory, private_runtime
from common.private_history import roots
from common.project_identity import checked_write, manage
from common.task_store import cmd_archive


class Remember(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir="/tmp")
        self.addCleanup(temp.cleanup)
        home = Path(temp.name)
        self.root = home / "business"
        self.root.mkdir()
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(self.root)
        env = patch.dict(os.environ, {"HOME": str(home), "PATH": os.environ["PATH"]}, clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.parser = argparse.ArgumentParser()
        context_memory.configure(self.parser.add_subparsers())
        self.name = "12-27-example"

    def archive(self):
        self.base = private_runtime.knowledge(self.root)
        task = self.base / "tasks" / self.name
        task.mkdir(parents=True)
        (task / "task.json").write_text('{"status":"in_progress","title":"hidden note"}')
        (task / "prd.md").write_text(str(self.root))
        out, err = io.StringIO(), io.StringIO()
        with redirect_stderr(err), redirect_stdout(out):
            result = cmd_archive(argparse.Namespace(name=self.name, no_commit=True))
        self.assertEqual(result, 0, err.getvalue())
        self.assertIn("heap context remember", err.getvalue())
        self.ref = out.getvalue().strip()
        self.metadata = private_runtime.reference(self.root, self.ref) / "task.json"
        self.assertTrue(self.metadata.is_file())
        self.context = self.base / "context"
        self.assertFalse(self.context.exists())

    def remember(self, answer="yes", *, code=0, kind="MEMORY", task=None, text="持久结论", extra=()):
        args = self.parser.parse_args([
            "remember", "--task", task or self.name, "--target", kind, "--text", text, *extra,
        ])
        output = io.StringIO()
        with redirect_stdout(output), redirect_stderr(output), patch(
            "builtins.input", side_effect=answer if callable(answer) else [answer]
        ):
            result = context_memory.run(self.root, args)
        self.assertEqual(result, code, output.getvalue())
        return output.getvalue()

    def exercise(self):
        self.archive()
        original = self.metadata.read_bytes()
        preview = self.remember("n")
        self.assertIn("持久结论", preview)
        self.assertIn(self.ref, preview)
        self.assertFalse(self.context.exists())
        self.remember(task=self.ref)
        dest = self.context / "MEMORY.md"
        first = dest.read_bytes()
        self.assertIn(self.ref, first.decode())
        self.assertNotIn("hidden note", first.decode())
        self.assertNotIn(str(self.root.parent), first.decode())
        self.assertIn("Already recorded", self.remember())
        self.assertEqual(dest.read_bytes(), first)
        self.remember(kind="DECISIONS")
        self.assertIn("持久结论", (self.context / "DECISIONS.md").read_text())

        def concurrent_edit(prompt):
            dest.write_bytes(b"other edit\r\n")
            return "y"

        self.remember(concurrent_edit, code=1, text="new")
        self.assertEqual(dest.read_bytes(), b"other edit\r\n")
        self.remember(text="new")
        self.assertTrue(dest.read_bytes().startswith(b"other edit\r\n"))
        self.assertEqual(original, self.metadata.read_bytes())

        def invalidate(prompt):
            self.metadata.write_text('{"status":"in_progress"}')
            return "y"

        before = dest.read_bytes()
        self.remember(invalidate, code=1, text="stale")
        self.assertEqual(dest.read_bytes(), before)
        self.assertTrue(self.metadata.exists())

    def test_shared(self):
        self.exercise()

    def test_private(self):
        project = manage("register")
        with patch.object(private_runtime, "identity", project):
            with checked_write(project):
                roots(project)
            self.exercise()
            self.assertEqual(list(self.root.iterdir()), [])

    def test_unsafe_or_ambiguous_sources(self):
        self.archive()
        self.remember(task="../example", code=1)
        second = self.base / "tasks/archive/2000-01" / self.name
        second.mkdir(parents=True)
        (second / "task.json").write_bytes(self.metadata.read_bytes())
        self.remember(code=1)
        repo = self.root / "MEMORY.md"
        repo.write_text("repository")
        self.assertIn("read-only", self.remember(task=self.ref, code=1))
        self.assertFalse(self.context.exists())
        self.remember(task=self.ref, extra=("--source", "shared"))
        self.assertEqual(repo.read_text(), "repository")
        second.joinpath("task.json").unlink()
        second.joinpath("task.json").symlink_to(self.metadata)
        self.remember(task="2000-01/" + self.name, code=1, extra=("--source", "shared"))


if __name__ == "__main__":
    unittest.main()
