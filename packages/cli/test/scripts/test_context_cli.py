"""Run the real document CLI with isolated identity, terminal and editor."""

from __future__ import annotations

import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).resolve().parents[2] / "src/templates/trellis/scripts"


class ContextCLI(unittest.TestCase):
    def setUp(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.root = self.home / "business"
        self.root.mkdir()
        self.heap = self.root / ".heap"
        self.project = self.heap / "context/PROJECT.md"
        self.env = dict(HOME=temp.name, USERPROFILE=temp.name, PATH=os.environ["PATH"],
                        NO_COLOR="1", PYTHONDONTWRITEBYTECODE="1")
        self.entry = [sys.executable, "-IS", str(SCRIPTS / "heap.py"), "--distribution"]

    def command(self, *args: str, code: int = 0, direct: bool = False) -> str:
        entry = [sys.executable, str(SCRIPTS / "get_context.py")] if direct else self.entry
        result = subprocess.run([*entry, *args], cwd=self.root, env=self.env,
                                input="", capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, code, result.stdout + result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        return result.stderr if code else result.stdout

    def test_help_legacy_and_exit_codes(self) -> None:
        self.assertIn("--mode", self.command("context", "--help"))
        self.assertIn("--target", self.command("context", "remember", "-h"))
        self.heap.mkdir()
        self.assertIn("--task requires", self.command("context", "--task", "x", code=2))
        self.command("context", "show", "../bad", code=2)
        self.command("context", "list", "--json", code=2)
        self.command("add", "PROJECT", "--yes", code=2, direct=True)
        self.command("remember", "--task", "bad", "--target", "MEMORY",
                     "--text", "test", code=1, direct=True)
        self.assertFalse(self.project.parent.exists())

    def test_sources_and_diagnostics(self) -> None:
        self.heap.mkdir()
        (self.root / "PROJECT.md").write_text("old")
        (self.root / "SECURITY.md").write_bytes(b"\xff")
        report = self.command("context", "doctor")
        self.assertIn("WORKSPACE missing", report)
        self.assertIn("ignored and untracked", report)
        self.assertIn("SECURITY.md unreadable", report)
        self.assertFalse(self.project.parent.exists())
        add = ("context", "add", "project", "--text", "old")
        self.command(*add, code=1)
        self.command(*add, "--source", "shared")
        self.assertIn("identical", self.command("context", "list", "project"))
        (self.root / "PROJECT.md").write_text("new")
        self.assertIn("different", self.command("context", "doctor", "project"))
        self.command("context", "edit", "project", code=1)
        self.command("context", "add", "project", "--source", "shared", "--text", "new", code=1)
        self.assertEqual(self.command("show", "project", "--source", ".heap/context/PROJECT.md",
                                      direct=True), "old")
        self.assertEqual(self.command("context", "show", "project", "--source", "repository"), "new")
        self.command("context", "add", "tasks", "--text", "shadow", code=1)
        self.assertIn("derived", self.command("context", "list", "tasks"))

    def test_private_copy(self) -> None:
        self.command("init-private", "tester")
        for kind in ("project", "workspace"):
            self.command("context", "add", kind, "--text", kind)
            self.assertEqual(self.command("context", "show", kind), kind)
        self.assertIn("private", self.command("context", "list", "project"))
        self.assertIn("workspace", self.command("context", "doctor", "workspace"))
        self.assertEqual(list(self.root.iterdir()), [])

    @unittest.skipUnless(os.name == "posix", "requires a PTY")
    def test_editor(self) -> None:
        import fcntl
        import pty
        import struct
        import termios

        self.heap.mkdir()
        self.command("context", "add", "project", "--text", "before")
        self.command("context", "edit", "project", code=1)
        editor = self.home / "trusted editor.py"
        marker = self.home / "injected"
        editor.write_text(
            "import sys, pathlib\n"
            "draft = pathlib.Path(sys.argv[-1])\n"
            "assert draft.read_text() == 'before'\n"
            "draft.write_text('after')\n"
        )

        def edit(answer: bytes, code: int, width: int = 40) -> None:
            master, slave = pty.openpty()
            try:
                fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, width, 0, 0))
                os.write(master, answer + b"\n")
                result = subprocess.run([*self.entry, "context", "edit", "project"],
                                        cwd=self.root, env=self.env, stdin=slave, stdout=slave,
                                        stderr=subprocess.PIPE, timeout=10)
                self.assertEqual(result.returncode, code, result.stderr)
                self.assertNotIn(b"\x1b", os.read(master, 4096))
            finally:
                os.close(master)
                os.close(slave)

        edit(b"y", 1)
        self.env["EDITOR"] = shlex.join([sys.executable, "-IS", "-c", "raise SystemExit(7)"])
        edit(b"y", 1)
        self.env["EDITOR"] = shlex.join([sys.executable, "-IS", str(editor)]) + f" ; touch {marker}"
        edit(b"", 1)
        self.assertEqual(self.project.read_text(), "before")
        self.assertFalse(marker.exists())
        edit(b"yes", 0, 80)
        self.assertEqual(self.project.read_text(), "after")
        editor.write_text("from pathlib import Path\nimport sys\n"
                          f"Path({str(self.project)!r}).write_text('concurrent')\n"
                          "Path(sys.argv[-1]).write_text('draft')\n")
        edit(b"yes", 1)
        self.assertEqual(self.project.read_text(), "concurrent")

    @unittest.skipUnless(os.name == "posix", "requires a PTY")
    def test_show_terminal_and_pipe(self) -> None:
        import pty

        self.project.parent.mkdir(parents=True)
        command = [*self.entry, "context", "show", "project"]
        for body in ("", "文档\r\n", "文档\x1b\x07\r\x9b\u202e"):
            self.project.write_bytes(body.encode())
            raw = subprocess.check_output(command, cwd=self.root, env=self.env, timeout=10)
            self.assertEqual(raw, body.encode())
            master, slave = pty.openpty()
            try:
                subprocess.run(command, cwd=self.root, env=self.env, stdout=slave,
                               check=True, timeout=10)
                os.close(slave)
                slave = None
                self.assertEqual(os.read(master, 4096), ("文档\r\n" if body else "\r\n").encode())
            finally:
                os.close(master)
                if slave is not None:
                    os.close(slave)

    @unittest.skipUnless(os.name == "posix", "requires a PTY and flock")
    def test_private_editor_can_use_registry(self) -> None:
        import pty

        self.command("init-private", "tester")
        editor = self.home / "editor.py"
        editor.write_text(
            "import fcntl, os, pathlib, sys\n"
            "fd = os.open(pathlib.Path.home() / '.heap', os.O_RDONLY)\n"
            "fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)\n"
            "pathlib.Path(sys.argv[-1]).write_text('saved')\n"
        )
        self.env["EDITOR"] = shlex.join([sys.executable, "-IS", str(editor)])
        master, slave = pty.openpty()
        try:
            os.write(master, b"yes\n")
            result = subprocess.run([*self.entry, "context", "add", "project"],
                                    cwd=self.root, env=self.env, stdin=slave, stdout=slave,
                                    stderr=subprocess.PIPE, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)
        finally:
            os.close(master)
            os.close(slave)
        self.assertEqual(self.command("context", "show", "project"), "saved")
