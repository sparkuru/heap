"""Isolated regressions for context publication, history and human output."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src/templates/trellis/scripts"))
import heap_history
from common import context_files as files, private_history as history
from common.context_catalog import show
from common.context_summary import render_context_summary
from common.project_identity import checked_write, manage


class ContextStorage(unittest.TestCase):
    def setUp(self) -> None:
        temp = tempfile.TemporaryDirectory(dir="/tmp")
        self.addCleanup(temp.cleanup)
        env = patch.dict(os.environ, HOME=temp.name, USERPROFILE=temp.name)
        env.start()
        self.addCleanup(env.stop)
        self.root = Path(temp.name) / "checkout"
        self.root.mkdir()
        self.heap = self.root / ".heap"

    def test_sparse_managed_document_is_not_a_free_slot(self) -> None:
        def git(*args: str) -> None:
            subprocess.run(["git", "-c", "user.name=Test", "-c", "user.email=t@example.org", *args],
                           cwd=self.root, check=True)

        git("init", "-q")
        path = self.heap / "context/PROJECT.md"
        path.parent.mkdir(parents=True)
        path.write_text("original")
        (self.heap / "workflow.md").touch()
        git("add", ".heap")
        git("commit", "-qm", "base")
        git("sparse-checkout", "set", "--no-cone", "/.heap/workflow.md")
        index = self.root / ".git/index"
        before = index.read_bytes()
        with self.assertRaisesRegex(ValueError, "sparse"):
            files.write_context(self.root, "PROJECT", "replacement")
        self.assertFalse(path.parent.exists())
        self.assertEqual(index.read_bytes(), before)

    @unittest.skipUnless(os.name == "posix", "POSIX access metadata")
    def test_edit_preserves_access_and_refuses_read_only_directory(self) -> None:
        self.heap.mkdir()
        record = files.write_context(self.root, "DESIGN", "draft")
        path = self.root / record.logical_path
        path.chmod(0o640)
        if hasattr(os, "setxattr"):
            os.setxattr(path, "user.test", b"preserve")
        before = files.select_context(self.root, "DESIGN")
        files.write_context(self.root, "DESIGN", "final", expected=before)
        self.assertEqual(path.stat().st_mode & 0o777, 0o640)
        if hasattr(os, "getxattr"):
            self.assertEqual(os.getxattr(path, "user.test"), b"preserve")
        path.parent.chmod(0o500)
        try:
            self.assertFalse(files.select_context(self.root, "DESIGN").writable)
        finally:
            path.parent.chmod(0o700)

    def test_terminal_output_does_not_change_source_or_forge_task_rows(self) -> None:
        task = self.heap / "tasks/one"
        task.mkdir(parents=True)
        text = "目的\x1b[2J\u202e\rhidden" + "🌍" * 1500 + "\r\n"
        (self.root / "PROJECT.md").write_bytes(text.encode())
        (task / "task.json").write_text(json.dumps({"title": "title\n- forged\x07"}))
        summary = render_context_summary(self.root)
        self.assertLessEqual(len(summary.encode()), 2048)
        self.assertIn("…", summary)
        self.assertNotRegex(summary + show(self.root, "PROJECT"), "[\x1b\u202e]")
        self.assertEqual(files.read_context(self.root, "PROJECT"), text)
        self.assertNotRegex(show(self.root, "TASKS"), "\n- forged|\x07")

    def test_restore_mode_and_reject_retry_after_sibling_commit(self) -> None:
        project = manage("register", cwd=self.root)
        other = self.root.parent / "sibling"
        other.mkdir()
        sibling = manage("attach", project.project_id, cwd=other)
        with checked_write(project, self.root):
            root, _ = history.roots(project)
            (root / "workflow.md").write_text("workflow")
            history.initialize(project)
            path = root / "AGENTS.md"
            for content in ("one", "two"):
                path.write_text(content)
                history.commit_managed(project, [path.name], content)
            path.chmod(0o640)
            args = argparse.Namespace(paths=[path.name], revision="HEAD~1", apply=True)
            heap_history.restore(project, root, args)
            self.assertEqual(path.read_text(), "one")
            self.assertEqual(path.stat().st_mode & 0o777, 0o640)
            lock = root / ".git/index.lock"
            lock.touch()
            path.write_text("three")
            with self.assertRaisesRegex(ValueError, "locked"):
                history.commit_managed(project, [path.name], "pending")
            lock.unlink()
        with checked_write(sibling, other):
            (root / "workflow.md").write_text("sibling edit")
            history.commit_managed(sibling, ["workflow.md"], "other")
        with checked_write(project, self.root):
            with self.assertRaisesRegex(ValueError, "HEAD changed"):
                history.retry(project)
            self.assertEqual(path.read_text(), "three")


if __name__ == "__main__":
    unittest.main()
