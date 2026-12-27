"""Exercise persisted commands using independent copies of the distribution."""

from __future__ import annotations

import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from uuid import uuid4

SCRIPTS = Path(__file__).resolve().parents[2] / "src/templates/trellis/scripts"
ENTRY = Path("dist/templates/trellis/scripts/heap.py")
PACKAGE = '{"name":"@sparkuru/heap","version":"0.6.17"}'


class RuntimeTest(unittest.TestCase):
    def setUp(self) -> None:
        temp = tempfile.TemporaryDirectory(dir="/tmp", prefix="heap runtime ")
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.cwd = self.home / "business"
        self.cwd.mkdir()
        self.env = dict(HOME=temp.name, PATH=os.environ["PATH"], CODEX_THREAD_ID="native")
        self.checkout = self.home / "repo"
        self.dist = self.checkout / "debug/dist"
        self.dist.mkdir(parents=True)
        subprocess.run(["git", "init", "-q"], cwd=self.checkout, env=self.env, check=True)
        (self.checkout / "debug/pack.mjs").touch()
        (self.checkout / "packages/cli").mkdir(parents=True)
        (self.checkout / "packages/cli/package.json").write_text(PACKAGE)
        self.a = self.dist / "aaaaaaaaaaaa-123456"
        self.b = self.dist / "bbbbbbbbbbbb-123456"
        self.current = self.dist / "current"
        self.user = self.home / ".local/bin/heap"
        self.user.parent.mkdir(parents=True)
        self.user.symlink_to(self.current / "bin/heap")
        self.package(self.a)
        self.package(self.b)
        self.current.symlink_to(self.a.name)
        self.owner = self.home / ".heap/integrations/codex.owner.json"
        self.config = self.home / ".codex/hooks.json"

    def package(self, root: Path) -> None:
        shutil.copytree(SCRIPTS, (root / ENTRY).parent)
        (root / "package.json").write_text(PACKAGE)
        (root / "BUILD_ID").write_text(root.name.split("-")[0])
        (root / "bin").mkdir()
        (root / "bin/heap.js").touch(mode=0o755)
        (root / "bin/heap").symlink_to("heap.js")
        (root / "dist/cli").mkdir()
        (root / "dist/cli/index.js").touch()
        # Observe both the host process and its internal context subprocess.
        entry = root / ENTRY
        entry.write_text(entry.read_text().replace('if __name__ == "__main__":', '''
with (Path.home() / "calls").open("a") as log:
    print(sys.argv[0], (SCRIPTS.parents[3] / "BUILD_ID").read_text(), file=log)
if __name__ == "__main__":'''))

    def call(self, root: Path, *args: str, code: int = 0, **env: str) -> str:
        result = subprocess.run([sys.executable, "-IS", root / ENTRY, "--distribution", *args],
                                cwd=self.cwd, env={**self.env, **env}, capture_output=True,
                                text=True, timeout=10)
        self.assertEqual(result.returncode, code, result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        return result.stdout

    def trigger(self, current: Path, version: Path) -> None:
        command = json.loads(self.owner.read_text())["command"]
        calls = self.home / "calls"
        calls.write_text("")
        payload = dict(cwd=str(self.cwd), session_id="native", hook_event_name="SessionStart")
        result = subprocess.run(shlex.split(command), cwd=self.cwd, env=self.env,
                                input=json.dumps(payload), capture_output=True, text=True, timeout=10)
        self.assertIn("hookSpecificOutput", result.stdout, result.stderr)
        build = (version / "BUILD_ID").read_text()
        self.assertEqual(calls.read_text().splitlines(),
                         [f"{root / ENTRY} {build}" for root in (current, version)])

    def test_promotion_and_legacy_update(self) -> None:
        self.call(self.a, "project", "register")
        files = {"codex": self.config, "claude": self.home / ".claude/settings.json",
                 "opencode": self.home / ".config/opencode/plugins/heap-private.js",
                 "bash": self.home / ".bashrc", "zsh": self.home / ".zshrc"}
        for host, file in files.items():
            self.call(self.a, "shell" if host in ("bash", "zsh") else "integration", "install", host)
            self.assertIn(str(self.current / ENTRY), file.read_text())
        self.trigger(self.current, self.a)
        original = {file: file.read_bytes() for file in files.values()}
        self.current.unlink()
        self.current.symlink_to(self.b.name)
        self.trigger(self.current, self.b)
        for host, file in files.items():
            self.call(self.b, "shell" if host in ("bash", "zsh") else "integration", "doctor", host)
            self.assertEqual(file.read_bytes(), original[file])
        receipt = self.owner.read_text()
        for file in (self.config, self.owner):
            file.write_text(file.read_text().replace(str(self.current), str(self.a)))
        self.call(self.b, "integration", "install", "codex", code=1)
        self.call(self.b, "integration", "update", "codex")
        self.assertEqual(self.config.read_bytes(), original[self.config])
        self.assertEqual(self.owner.read_text(), receipt)

    def test_current_cannot_escape_to_standalone_package(self) -> None:
        standalone = self.home / "standalone"
        self.package(standalone)
        # Exercise the unmodified dispatcher, including its argv rewrite.
        shutil.copyfile(SCRIPTS / "heap.py", standalone / ENTRY)
        self.current.unlink()
        self.current.symlink_to(standalone)
        template = self.home / "template.json"
        template.write_text(json.dumps(dict(host="demo", config=".demo/hooks.json",
                                            events=["SessionStart"], merge="hooks")))
        template.chmod(0o600)
        for args in (("integration", "install", "codex"),
                     ("integration", "register", str(template)), ("shell", "install", "bash")):
            with self.subTest(args=args):
                self.call(self.current, *args, code=1)
        self.assertFalse((self.home / ".heap").exists())
        self.assertFalse(self.config.exists())
        self.assertFalse((self.home / ".bashrc").exists())
        self.call(standalone, "integration", "install", "codex")
        self.assertIn(str(standalone / ENTRY), self.config.read_text())

    def test_rejects_foreign_and_invalid_links(self) -> None:
        self.call(self.a, "integration", "install", "codex")
        for file in (self.config, self.owner):
            file.write_text(file.read_text().replace(str(self.current), str(self.home / "foreign")))
        before = self.config.read_bytes(), self.owner.read_bytes()
        self.call(self.a, "integration", "update", "codex", code=1)
        self.assertEqual(before, (self.config.read_bytes(), self.owner.read_bytes()))
        self.current.unlink()
        self.current.symlink_to(self.b.name)
        self.call(self.a, "shell", "install", "bash", code=1)
        self.user.unlink()
        self.user.symlink_to(self.b / "bin/heap")
        self.call(self.b, "shell", "install", "bash", code=1)
        self.assertFalse((self.home / ".bashrc").exists())
        self.user.unlink()
        self.user.symlink_to(self.current / "bin/heap")
        (self.b / "BUILD_ID").write_text("aaaaaaaaaaaa")
        self.call(self.b, "integration", "install", "claude", code=1)
        self.assertFalse((self.home / ".claude").exists())

    def test_managed_staging_upgrade_and_rollback(self) -> None:
        self.call(self.a, "project", "register")
        self.call(self.a, "integration", "install", "codex")
        prefix = self.home / "custom prefix"
        current = prefix / "current"
        first, second = [prefix / "versions" / f"heap-{uuid4()}" for _ in range(2)]
        for version in (first, second):
            self.package(version)
            (version / "BUILD_ID").write_text(version.name)
        self.call(first, "integration", "install", "codex", HEAP_MANAGED_PREFIX=str(self.home), code=1)
        self.call(first, "integration", "install", "codex", code=1)
        for version in (first, second, first):
            self.call(version, "integration", "install", "codex", HEAP_MANAGED_PREFIX=str(prefix))
            self.assertIn(str(current / ENTRY), self.config.read_text())
            current.unlink(missing_ok=True)
            current.symlink_to(version.relative_to(prefix))
            state = dict(format=1, prefix=str(prefix), home=str(self.home),
                         versions=[dict(id=version.name, buildId=version.name)])
            (prefix / ".heap-installer.json").write_text(json.dumps(state))
            (prefix / ".heap-installer.json").chmod(0o600)
            self.trigger(current, version)
        self.call(self.a, "integration", "update", "codex", code=1)
        self.call(self.a, "integration", "uninstall", "codex", code=1)
        self.trigger(current, first)
