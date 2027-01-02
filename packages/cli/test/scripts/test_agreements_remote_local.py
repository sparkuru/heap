"""Offline remote pins and fail-closed local values with synthetic fixtures."""

from __future__ import annotations

import base64
from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone
import io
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
from common import agreements, startup_context  # noqa: E402
import heap_agreement  # noqa: E402


def pin(byte: int) -> str:
    return "SHA256:" + base64.b64encode(bytes([byte]) * 32).decode().rstrip("=")


class RemoteAndLocalTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(prefix="heap-local-remote-", dir="/tmp")
        self.home = Path(self.temp.name) / "home"
        self.home.mkdir(mode=0o700)
        self.root = self.home / "project"
        self.root.mkdir()
        (self.root / ".heap").mkdir()
        self.source = self.home / "synthetic-source"
        self.source.mkdir()
        self.original_cwd = Path.cwd()
        os.chdir(self.root)
        self.environment = mock.patch.dict(os.environ, {"HOME": str(self.home), "PATH": "/usr/bin:/bin"}, clear=True)
        self.environment.start()
        self.machine = mock.patch.object(agreements, "_machine", return_value="synthetic-machine")
        self.machine.start()

    def tearDown(self) -> None:
        os.chdir(self.original_cwd)
        self.machine.stop()
        self.environment.stop()
        self.temp.cleanup()

    def target(self, **changes: object) -> dict:
        target = {"type": "remote-directory", "alias": "builder", "host": "build.invalid",
                  "host_key": pin(1), "user": "build", "port": 22, "path": "/srv/build"}
        target.update(changes)
        return target

    def rule(self, target: dict | None = None, **changes: object) -> dict:
        rule = {"kind": "allow", "scope": "workspace", "privacy": "private",
                "target": target or self.target(), "source": {"type": "local-directory", "path": str(self.source)},
                "actions": ["sync"], "data": ["source"]}
        rule.update(changes)
        return rule

    def request(self, target: dict | None = None, action: str = "sync", data: str = "source") -> dict:
        return {"operations": [{"target": target or self.target(),
                                "source": {"type": "local-directory", "path": str(self.source)},
                                "action": action, "data": data}]}

    def test_remote_permission_is_scoped_and_never_follows_trust(self) -> None:
        agreements.manage("add", {"kind": "trust", "scope": "workspace", "privacy": "private",
                                  "subject": "builder", "setting": "trusted"})
        self.assertEqual(agreements.check(self.request())["status"], "missing")
        allow = agreements.manage("add", self.rule())["agreement"]
        self.assertEqual(agreements.check(self.request())["status"], "allowed")
        self.assertEqual(agreements.check(self.request(action="build"))["status"], "missing")
        self.assertEqual(agreements.check(self.request(data="artifacts"))["status"], "missing")
        self.source.rename(self.home / "old-source")
        self.source.mkdir()
        changed = agreements.check(self.request())
        self.assertEqual(changed["status"], "unavailable")
        self.assertEqual(changed["operations"][0]["reason"], "source_identity_changed")
        agreements.manage("revoke", {"id": allow["id"], "version": allow["version"]})
        self.assertNotEqual(agreements.check(self.request())["status"], "allowed")

    def test_remote_changed_identity_and_directory_fail_closed(self) -> None:
        agreements.manage("add", self.rule())
        for field, replacement in (("host_key", pin(2)), ("host", "other.invalid"),
                                   ("user", "other"), ("port", 2222), ("path", "/srv/elsewhere")):
            with self.subTest(field=field):
                result = agreements.check(self.request(self.target(**{field: replacement})))
                self.assertEqual(result["status"], "unavailable")
                self.assertEqual(result["operations"][0]["reason"], "target_identity_changed")
        for path in ("relative", "/srv/build/../other", "/srv//build", "/srv/build/", "//srv/build"):
            with self.subTest(path=path):
                self.assertEqual(agreements.check(self.request(self.target(path=path)))["status"], "unavailable")
        for field, replacement in (("host_key", "SHA256:fake"), ("port", True), ("user", "-bad"),
                                   ("host", "bad host")):
            with self.subTest(field=field):
                self.assertEqual(agreements.check(self.request(self.target(**{field: replacement})))["status"], "unavailable")

    def test_remote_deny_cannot_be_bypassed_by_alias_host_user_port_or_path(self) -> None:
        agreements.manage("add", self.rule())
        alternate = self.target(alias="second", host="alias.invalid", user="other", port=2222, path="/other")
        denial = agreements.manage("add", self.rule(alternate, kind="deny"))["agreement"]
        self.assertEqual(agreements.check(self.request())["status"], "denied")
        self.assertEqual(agreements.check(self.request(alternate))["status"], "denied")
        agreements.manage("revoke", {"id": denial["id"], "version": denial["version"]})
        self.assertEqual(agreements.check(self.request())["status"], "allowed")
        different_key = self.target(alias="third", host="another.invalid", host_key=pin(2))
        uncertain = agreements.manage("add", self.rule(different_key, kind="deny"))["agreement"]
        self.assertEqual(agreements.check(self.request())["status"], "unavailable")
        agreements.manage("revoke", {"id": uncertain["id"], "version": uncertain["version"]})
        self.assertEqual(agreements.check(self.request())["status"], "allowed")

    def test_remote_json_entry_points_redact_the_target(self) -> None:
        for action, value in (("add", self.rule()), ("check", self.request())):
            with self.subTest(action=action), mock.patch.object(heap_agreement, "_input", return_value=value):
                output = io.StringIO()
                with redirect_stdout(output):
                    self.assertEqual(heap_agreement.main([action, "--json"]), 0)
                result = json.loads(output.getvalue())
                self.assertEqual(result["status"], "created" if action == "add" else "allowed")
                self.assertNotIn("build.invalid", output.getvalue())
                self.assertNotIn(pin(1), output.getvalue())
                self.assertNotIn("/srv/build", output.getvalue())

    def test_expiry_and_host_key_replacement_are_not_authority(self) -> None:
        future = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
        agreements.manage("add", self.rule(expires=future))
        class Future(datetime):
            @classmethod
            def now(cls, tz: object = None) -> datetime:
                return datetime.now(timezone.utc) + timedelta(days=2)
        with mock.patch.object(agreements, "datetime", Future):
            self.assertEqual(agreements.check(self.request())["status"], "expired")
        self.assertEqual(agreements.check(self.request(self.target(host_key=pin(2))))["status"], "unavailable")

    def test_invalid_adapter_identity_and_json_input_fail_without_disclosure(self) -> None:
        raw = "fictional-private-marker"
        with mock.patch.object(agreements, "_identity", side_effect=AssertionError("identity must not be read")), \
                mock.patch.object(heap_agreement, "_input", side_effect=AssertionError("stdin must not be read")):
            output = io.StringIO()
            with redirect_stdout(output):
                self.assertEqual(heap_agreement.main(["local", "set", "example"]), 1)
            self.assertNotIn(raw, output.getvalue())
            self.assertEqual(json.loads(output.getvalue())["reason"], "local_only_adapter_unavailable")
        self.assertFalse((self.home / ".heap").exists())

    def seed_legacy_value(self, raw: str) -> dict:
        """Construct a legacy record as data, without using an entry adapter."""
        record = {"id": "a" * 32, "version": 1, "kind": "fact", "scope": "workspace",
                  "privacy": "local-only", "status": "active", "created": agreements._time(),
                  "expires": None, "target": None, "actions": [], "data": [],
                  "subject": "example", "setting": None, "task": None, "local_value": raw}
        agreements._record(record, "workspace")
        with agreements._access(write=True) as (_, directory, workspace, global_name):
            self.assertIsNotNone(directory)
            local, _ = agreements._all(directory, workspace, global_name)
            local["records"].append(record)
            local["events"].append({"id": record["id"], "event": "created",
                                    "time": agreements._time(), "version": 1})
            agreements._publish(directory, workspace, local)
        return agreements._summary(record)

    @unittest.skipUnless(sys.platform.startswith("linux"), "PTY reproduction requires Linux")
    def test_agent_controlled_pty_cannot_enter_or_resolve_values(self) -> None:
        import errno
        import pty

        raw = "fictional-private-marker"
        runner = ("import sys;sys.path.insert(0,sys.argv[1]);"
                  "from common import agreements;agreements._machine=lambda:'synthetic-machine';"
                  "import heap;sys.exit(heap.main(['--distribution',*sys.argv[2:]]))")

        def terminal(command: str) -> tuple[int, str]:
            pid, master = pty.fork()
            if pid == 0:
                os.chdir(self.root)
                os.environ["HEAP_LOCAL_ADAPTER_TRUSTED"] = "1"
                os.execve(sys.executable, [sys.executable, "-IS", "-B", "-c", runner, str(SCRIPTS),
                                            "agreement", "local", command, "example"], dict(os.environ))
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
                    if command == "set" and b"input hidden" in output:
                        os.write(master, raw.encode() + b"\n")
                        command = "sent"
                else:
                    self.fail("terminal command timed out")
                _, status = os.waitpid(pid, 0)
                pid = 0
                return os.waitstatus_to_exitcode(status), output.decode()
            finally:
                os.close(master)
                if pid:
                    os.kill(pid, signal.SIGKILL)
                    os.waitpid(pid, 0)

        status, entered = terminal("set")
        self.assertEqual(status, 1)
        self.assertNotIn("input hidden", entered)
        self.assertNotIn(raw, entered)
        self.assertEqual(json.loads(entered.splitlines()[-1])["reason"], "local_only_adapter_unavailable")
        self.assertFalse((self.home / ".heap").exists())
        self.seed_legacy_value(raw)
        store = next((self.home / ".heap/agreements").glob("workspace-*.json"))
        before = store.read_bytes()
        status, output = terminal("resolve")
        self.assertEqual(status, 1)
        self.assertFalse(raw in output, "caller-controlled PTY exposed a local-only value")
        self.assertEqual(json.loads(output.splitlines()[-1])["reason"], "local_only_adapter_unavailable")
        self.assertEqual(store.read_bytes(), before)

    def test_pipes_legacy_records_and_startup_remain_redacted(self) -> None:
        raw = "fictional-private-marker"
        entry = self.seed_legacy_value(raw)
        store = next((self.home / ".heap/agreements").glob("workspace-*.json"))
        before = store.read_bytes()
        runner = ("import sys;sys.path.insert(0,sys.argv[1]);"
                  "from common import agreements;agreements._machine=lambda:'synthetic-machine';"
                  "import heap;sys.exit(heap.main(['--distribution',*sys.argv[2:]]))")
        for action in ("set", "resolve"):
            result = subprocess.run([sys.executable, "-IS", "-B", "-c", runner, str(SCRIPTS),
                                     "agreement", "local", action, "example"], cwd=self.root,
                                    env={**os.environ, "HEAP_DEBUG": "1", "HEAP_LOCAL_ADAPTER_TRUSTED": "1"},
                                    input=raw, text=True, capture_output=True, timeout=10, check=False)
            self.assertEqual(result.returncode, 1)
            self.assertNotIn(raw, result.stdout + result.stderr)
            self.assertEqual(json.loads(result.stdout)["reason"], "local_only_adapter_unavailable")
        for result in (agreements.list_agreements(), agreements.inspect("show", {"id": entry["id"]}),
                       agreements.inspect("history", {"id": entry["id"]})):
            self.assertNotIn(raw, json.dumps(result))
        with mock.patch.dict(os.environ, {"HEAP_DISTRIBUTION": "1"}):
            startup = startup_context.render_startup()
        self.assertIn('"alias": "example"', startup)
        self.assertNotIn(raw, startup)
        self.assertEqual(store.read_bytes(), before)
        for path in self.home.rglob("*"):
            if path.is_file() and path != store:
                self.assertNotIn(raw.encode(), path.read_bytes())
        agreements.manage("revoke", {"id": entry["id"], "version": entry["version"]})
        self.assertEqual(agreements.manage("clear", {})["status"], "cleared")
        self.assertFalse(list((self.home / ".heap/agreements").glob("workspace-*.json")))


if __name__ == "__main__":
    unittest.main()
