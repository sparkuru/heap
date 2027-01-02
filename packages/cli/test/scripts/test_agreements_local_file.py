"""Synthetic file-entry and alias-only authorization regressions."""

from __future__ import annotations

import base64
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import select
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

SCRIPTS = Path(__file__).resolve().parents[2] / "src/templates/trellis/scripts"
sys.path.insert(0, str(SCRIPTS))
from common import agreements, local_values  # noqa: E402


def pin(byte: int) -> str:
    return "SHA256:" + base64.b64encode(bytes([byte]) * 32).decode().rstrip("=")


class LocalFileTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(prefix="heap-local-file-test-", dir="/tmp")
        self.home = Path(self.temp.name) / "home"
        self.home.mkdir(mode=0o700)
        self.config = self.home / "config"
        self.config.mkdir(mode=0o700)
        self.root = self.home / "project"
        self.root.mkdir()
        (self.root / ".heap").mkdir()
        self.source = self.home / "synthetic-source"
        self.source.mkdir()
        self.old_cwd = Path.cwd()
        os.chdir(self.root)
        self.environment = mock.patch.dict(os.environ, {"HOME": str(self.home), "PATH": "/usr/bin:/bin",
                                           "XDG_CONFIG_HOME": str(self.config), "HEAP_DEBUG": "1"}, clear=True)
        self.environment.start()
        self.machine = mock.patch.object(agreements, "_machine", return_value="synthetic-machine")
        self.machine.start()
        self.target = {"type": "remote-directory", "host": "private-fixture.invalid", "host_key": pin(7),
                       "user": "syntheticuser", "port": 2222, "path": "/synthetic/private-destination"}

    def tearDown(self) -> None:
        os.chdir(self.old_cwd)
        self.machine.stop()
        self.environment.stop()
        self.temp.cleanup()

    def cli(self, *args: str, input_text: str = "") -> subprocess.CompletedProcess[str]:
        runner = ("import sys;sys.path.insert(0,sys.argv[1]);"
                  "from common import agreements;agreements._machine=lambda:'synthetic-machine';"
                  "import heap;sys.exit(heap.main(['--distribution',*sys.argv[2:]]))")
        return subprocess.run([sys.executable, "-IS", "-B", "-c", runner, str(SCRIPTS), *args],
                              cwd=self.root, env=dict(os.environ), input=input_text,
                              capture_output=True, text=True, timeout=10, check=False)

    def assert_redacted(self, text: str) -> None:
        for name in ("host", "host_key", "user", "path"):
            self.assertNotIn(str(self.target[name]), text)
        self.assertNotIn('"port"', text)

    def prepare(self, alias: str = "builder") -> Path:
        result = self.cli("agreement", "local", "prepare", alias)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assert_redacted(result.stdout + result.stderr)
        item = json.loads(result.stdout)
        self.assertEqual((item["status"], item["alias"]), ("prepared", alias))
        self.assertTrue(item["input_file"].startswith("~/.heap/agreements/"))
        path = self.home / item["input_file"][2:]
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        return path

    def edit(self, path: Path, target: dict | None = None) -> None:
        # Simulate the human's independent editor using an in-place save.
        with path.open("w", encoding="utf-8") as stream:
            json.dump(target or self.target, stream)

    def import_target(self, alias: str = "builder") -> dict:
        result = self.cli("agreement", "local", "import", alias)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assert_redacted(result.stdout + result.stderr)
        item = json.loads(result.stdout)
        self.assertIn(item["status"], ("created", "updated"))
        self.assertEqual((item["value"], item["input_cleanup"]), ("redacted", "removed"))
        return item["agreement"]

    def request(self, alias: str = "builder", action: str = "sync", data: str = "source") -> dict:
        return {"operations": [{"target": {"type": "local-only", "alias": alias},
                                "source": {"type": "local-directory", "path": str(self.source)},
                                "action": action, "data": data}]}

    def rule(self, alias: str = "builder", **changes: object) -> dict:
        result = {"kind": "allow", "scope": "workspace", "privacy": "private",
                  "target": {"type": "local-only", "alias": alias},
                  "source": {"type": "local-directory", "path": str(self.source)},
                  "actions": ["sync"], "data": ["source"]}
        result.update(changes)
        return result

    def json_cli(self, action: str, body: object) -> dict:
        result = self.cli("agreement", action, "--json", input_text=json.dumps(body))
        self.assert_redacted(result.stdout + result.stderr)
        return json.loads(result.stdout)

    def test_local_file_import_and_alias_only_authorization_lifecycle(self) -> None:
        path = self.prepare()
        self.edit(path)
        definition = self.import_target()
        self.assertFalse(path.exists())
        self.assertEqual(self.json_cli("check", self.request())["status"], "missing")
        allow = self.json_cli("add", self.rule())["agreement"]
        self.assertEqual(self.json_cli("check", self.request())["status"], "allowed")
        self.assertEqual(self.json_cli("check", self.request(action="build"))["status"], "missing")
        self.assertEqual(self.json_cli("check", self.request(data="artifacts"))["status"], "missing")
        for record in (definition, allow):
            self.assert_redacted(json.dumps(self.json_cli("show", {"id": record["id"]})))
            self.assert_redacted(json.dumps(self.json_cli("history", {"id": record["id"]})))
        startup = self.cli("context", "--mode", "startup")
        self.assertEqual(startup.returncode, 0)
        self.assert_redacted(startup.stdout + startup.stderr)
        store = next((self.home / ".heap/agreements").glob("workspace-*.json"))
        self.assertEqual(store.stat().st_mode & 0o777, 0o600)
        for path in self.home.rglob("*"):
            if path.is_file() and path != store:
                self.assert_redacted(path.read_text(encoding="utf-8"))
        self.assertEqual(self.json_cli("revoke", {"id": allow["id"], "version": 1})["status"], "revoked")
        self.assertEqual(self.json_cli("check", self.request())["status"], "missing")
        self.assertEqual(self.json_cli("revoke", {"id": definition["id"], "version": 1})["status"], "revoked")
        self.assertEqual(self.json_cli("check", self.request())["status"], "unavailable")

    def test_replaced_identity_denials_across_aliases_and_expiry(self) -> None:
        path = self.prepare()
        self.edit(path)
        self.import_target()
        future = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
        allow = self.json_cli("add", self.rule(expires=future))["agreement"]
        path = self.prepare("alternate")
        self.edit(path, {**self.target, "host": "other-fixture.invalid", "path": "/other"})
        self.import_target("alternate")
        deny = self.json_cli("add", self.rule("alternate", kind="deny"))["agreement"]
        self.assertEqual(self.json_cli("check", self.request())["status"], "denied")
        self.json_cli("revoke", {"id": deny["id"], "version": 1})
        self.assertEqual(self.json_cli("check", self.request())["status"], "allowed")
        class Future(datetime):
            @classmethod
            def now(cls, tz: object = None) -> datetime:
                return datetime.now(timezone.utc) + timedelta(days=2)
        with mock.patch.object(agreements, "datetime", Future):
            self.assertEqual(agreements.check(self.request())["status"], "expired")
        path = self.prepare()
        self.edit(path, {**self.target, "host_key": pin(8), "user": "changed", "port": 2223,
                         "path": "/changed"})
        self.import_target()
        result = self.json_cli("check", self.request())
        self.assertEqual((result["status"], result["operations"][0]["reason"]),
                         ("unavailable", "target_identity_changed"))
        self.json_cli("revoke", {"id": allow["id"], "version": 1})

    def test_agent_input_is_ignored_and_embedded_values_are_rejected(self) -> None:
        path = self.prepare()
        forged = json.dumps(self.target)
        result = self.cli("agreement", "local", "import", "builder", input_text=forged)
        self.assertEqual(result.returncode, 1)
        self.assert_redacted(result.stdout + result.stderr)
        self.assertTrue(path.exists())
        self.edit(path)
        result = self.cli("agreement", "local", "import", "builder", input_text="agent-input-marker")
        self.assertEqual(result.returncode, 0)
        self.assertNotIn("agent-input-marker", result.stdout + result.stderr)
        self.assert_redacted(result.stdout + result.stderr)
        extra = self.rule()
        extra["target"]["host"] = self.target["host"]
        result = self.cli("agreement", "add", "--json", input_text=json.dumps(extra))
        self.assertEqual(result.returncode, 1)
        self.assert_redacted(result.stdout + result.stderr)
        result = self.cli("agreement", "local", "import", "builder", "agent-input-marker")
        self.assertEqual(result.returncode, 2)
        self.assertNotIn("agent-input-marker", result.stdout + result.stderr)

    def test_each_changed_private_target_field_requires_new_authorization(self) -> None:
        path = self.prepare()
        self.edit(path)
        self.import_target()
        self.json_cli("add", self.rule())
        for field, replacement in (("host", "changed.invalid"), ("host_key", pin(8)),
                                   ("user", "otheruser"), ("port", 2200), ("path", "/changed")):
            with self.subTest(field=field):
                prepared = local_values.run("prepare", "builder")
                path = self.home / prepared["input_file"][2:]
                self.edit(path, {**self.target, field: replacement})
                local_values.run("import", "builder")
                self.assertEqual(agreements.check(self.request())["status"], "unavailable")
                prepared = local_values.run("prepare", "builder")
                path = self.home / prepared["input_file"][2:]
                self.edit(path)
                local_values.run("import", "builder")
                self.assertEqual(agreements.check(self.request())["status"], "allowed")

    def test_unsafe_permissions_hard_links_and_replacement_are_rejected(self) -> None:
        path = self.prepare()
        self.edit(path)
        path.chmod(0o644)
        self.assertEqual(self.cli("agreement", "local", "import", "builder").returncode, 1)
        path.chmod(0o600)
        path.parent.chmod(0o755)
        self.assertEqual(self.cli("agreement", "local", "import", "builder").returncode, 1)
        path.parent.chmod(0o700)
        extra_link = self.home / "extra-link"
        os.link(path, extra_link)
        self.assertEqual(self.cli("agreement", "local", "import", "builder").returncode, 1)
        extra_link.unlink()
        replacement = path.parent / "replacement"
        replacement.write_text(json.dumps(self.target), encoding="utf-8")
        replacement.chmod(0o600)
        os.replace(replacement, path)
        self.assertEqual(self.cli("agreement", "local", "import", "builder").returncode, 1)
        self.assertTrue(path.exists())
        self.assertEqual(self.cli("agreement", "local", "discard", "builder").returncode, 1)

    def test_symlinks_and_metadata_tampering_are_rejected(self) -> None:
        path = self.prepare()
        victim = self.home / "victim"
        victim.write_text(json.dumps(self.target), encoding="utf-8")
        before = victim.read_bytes()
        path.unlink()
        path.symlink_to(victim)
        self.assertEqual(self.cli("agreement", "local", "import", "builder").returncode, 1)
        self.assertEqual(victim.read_bytes(), before)
        self.assertTrue(path.is_symlink())

    def test_unsafe_metadata_and_credential_fields_are_rejected(self) -> None:
        path = self.prepare()
        self.edit(path, {**self.target, "password": "synthetic-forbidden-value"})
        result = self.cli("agreement", "local", "import", "builder")
        self.assertEqual(result.returncode, 1)
        self.assertNotIn("synthetic-forbidden-value", result.stdout + result.stderr)
        self.edit(path)
        marker = path.with_suffix(".meta")
        marker.chmod(0o644)
        self.assertEqual(self.cli("agreement", "local", "import", "builder").returncode, 1)
        marker.chmod(0o600)
        metadata = json.loads(marker.read_text(encoding="utf-8"))
        metadata["alias"] = "another"
        marker.write_text(json.dumps(metadata), encoding="utf-8")
        self.assertEqual(self.cli("agreement", "local", "import", "builder").returncode, 1)
        self.assertTrue(path.exists())

    def test_pending_input_blocks_clear_and_discard_is_scoped(self) -> None:
        path = self.prepare()
        self.edit(path)
        self.assertEqual(agreements.manage("clear", {})["reason"], "local_input_pending")
        self.assertEqual(self.cli("agreement", "local", "discard", "wrong").returncode, 1)
        self.assertTrue(path.exists())
        result = self.cli("agreement", "local", "discard", "builder")
        self.assertEqual((result.returncode, json.loads(result.stdout)["status"]), (0, "discarded"))
        self.assertFalse(path.exists())

    def test_recreated_workspace_and_unavailable_owner_fail_closed(self) -> None:
        path = self.prepare()
        self.edit(path)
        real_uid = os.geteuid()
        with mock.patch.object(local_values.os, "geteuid", return_value=real_uid + 1):
            with self.assertRaises(ValueError):
                local_values._read_checked(path)
            with self.assertRaises(ValueError):
                local_values.run("import", "builder")
        old_root = self.home / "old-project"
        self.root.rename(old_root)
        self.root.mkdir()
        (self.root / ".heap").mkdir()
        os.chdir(self.root)
        with self.assertRaises(ValueError):
            local_values.run("import", "builder")
        self.assertTrue(path.exists())

    def test_legacy_store_without_copy_ownership_cannot_supply_local_alias(self) -> None:
        value = json.dumps({"schema": 1, "target": {**self.target, "alias": "builder"}},
                           ensure_ascii=True, separators=(",", ":"))
        record = {"id": "a" * 32, "version": 1, "kind": "fact", "scope": "workspace",
                  "privacy": "local-only", "status": "active", "created": agreements._time(),
                  "expires": None, "target": None, "actions": [], "data": [],
                  "subject": "builder", "setting": None, "task": None, "local_value": value}
        with agreements._access(write=True) as (_, directory, workspace, _):
            self.assertIsNotNone(directory)
            legacy = agreements._empty("workspace")
            legacy["records"].append(record)
            legacy["events"].append({"id": record["id"], "event": "created",
                                     "time": agreements._time(), "version": 1})
            agreements._publish(directory, workspace, legacy)
        result = self.json_cli("check", self.request())
        self.assertEqual(result["status"], "unavailable")
        self.assertEqual(self.cli("agreement", "local", "prepare", "builder").returncode, 1)
        self.assertFalse(list((self.home / ".heap/agreements").glob("local-input-*")))

    def test_publish_failure_preserves_input_and_existing_store(self) -> None:
        path = self.prepare()
        self.edit(path)
        before = path.read_bytes()
        with mock.patch.object(agreements, "_publish", side_effect=OSError("synthetic failure")):
            with self.assertRaises(OSError):
                local_values.run("import", "builder")
        self.assertEqual(path.read_bytes(), before)
        self.assertFalse(list((self.home / ".heap/agreements").glob("workspace-*.json")))
        self.assertEqual(local_values.run("discard", "builder")["status"], "discarded")

    def test_prepare_and_cleanup_failures_report_without_exposing_values(self) -> None:
        with mock.patch.object(local_values, "_create_metadata", side_effect=OSError("synthetic failure")):
            with self.assertRaises(OSError):
                local_values.run("prepare", "builder")
        directory = self.home / ".heap/agreements"
        self.assertFalse(list(directory.glob("local-input-*")))
        path = self.prepare()
        self.edit(path)
        with mock.patch.object(local_values, "_remove", side_effect=OSError("synthetic failure")):
            result = local_values.run("import", "builder")
        self.assertEqual((result["status"], result["input_cleanup"]), ("created", "required"))
        self.assert_redacted(json.dumps(result))
        self.assertTrue(path.exists())
        self.assertEqual(local_values.run("discard", "builder")["status"], "discarded")

    def test_input_replaced_during_import_is_not_published(self) -> None:
        path = self.prepare()
        self.edit(path)
        original_check = local_values._unchanged
        replaced = False

        def replace_after_marker(current: Path, snapshot: tuple, identity: list[int]) -> None:
            nonlocal replaced
            original_check(current, snapshot, identity)
            if current.name.endswith(".meta") and not replaced:
                replacement = path.parent / "replaced-during-import"
                replacement.write_text(json.dumps(self.target), encoding="utf-8")
                replacement.chmod(0o600)
                os.replace(replacement, path)
                replaced = True

        with mock.patch.object(local_values, "_unchanged", side_effect=replace_after_marker):
            with self.assertRaises(ValueError):
                local_values.run("import", "builder")
        self.assertTrue(replaced)
        self.assertFalse(list((self.home / ".heap/agreements").glob("workspace-*.json")))
        self.assertTrue(path.exists())

    def test_alias_authorization_keeps_task_scope(self) -> None:
        path = self.prepare()
        self.edit(path)
        self.import_target()
        tasks = self.root / ".heap/tasks"
        task = tasks / "synthetic-task"
        task.mkdir(parents=True)
        (task / "task.json").write_text('{"status":"in_progress"}', encoding="utf-8")
        sessions = self.root / ".heap/.runtime/sessions"
        sessions.mkdir(parents=True)
        (sessions / "synthetic.json").write_text('{"current_task":".heap/tasks/synthetic-task"}', encoding="utf-8")
        os.environ["HEAP_CONTEXT_ID"] = "synthetic"
        self.json_cli("add", self.rule(scope="task"))
        self.assertEqual(self.json_cli("check", self.request())["status"], "allowed")
        del os.environ["HEAP_CONTEXT_ID"]
        self.assertEqual(self.json_cli("check", self.request())["status"], "unavailable")

    @unittest.skipUnless(sys.platform.startswith("linux"), "PTY reproduction requires Linux")
    def test_import_on_agent_controlled_pty_never_displays_private_fields(self) -> None:
        import errno
        import pty

        path = self.prepare()
        self.edit(path)
        runner = ("import sys;sys.path.insert(0,sys.argv[1]);"
                  "from common import agreements;agreements._machine=lambda:'synthetic-machine';"
                  "import heap;sys.exit(heap.main(['--distribution',*sys.argv[2:]]))")
        pid, master = pty.fork()
        if pid == 0:
            os.chdir(self.root)
            os.execve(sys.executable, [sys.executable, "-IS", "-B", "-c", runner, str(SCRIPTS),
                                      "agreement", "local", "import", "builder"], dict(os.environ))
        output = bytearray()
        deadline = time.monotonic() + 10
        try:
            while time.monotonic() < deadline:
                ready, _, _ = select.select([master], [], [], 0.5)
                if not ready:
                    continue
                try:
                    chunk = os.read(master, 8192)
                except OSError as exc:
                    if exc.errno == errno.EIO:
                        break
                    raise
                if not chunk:
                    break
                output.extend(chunk)
            else:
                self.fail("terminal command timed out")
            _, status = os.waitpid(pid, 0)
            pid = 0
            self.assertEqual(os.waitstatus_to_exitcode(status), 0)
            rendered = output.decode()
            self.assert_redacted(rendered)
            self.assertEqual(json.loads(rendered.splitlines()[-1])["value"], "redacted")
        finally:
            os.close(master)
            if pid:
                os.kill(pid, signal.SIGKILL)
                os.waitpid(pid, 0)


if __name__ == "__main__":
    unittest.main()
