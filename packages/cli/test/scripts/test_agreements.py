"""Focused installed-runtime tests; all identities and homes are synthetic."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

SCRIPTS = Path(__file__).resolve().parents[2] / "src/templates/trellis/scripts"
sys.path.insert(0, str(SCRIPTS))
from common import agreements, project_identity  # noqa: E402


class AgreementsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(prefix="heap-agreements-", dir="/tmp")
        self.home = Path(self.temp.name) / "home"
        self.home.mkdir(mode=0o700)
        self.root = self.home / "project"
        self.root.mkdir()
        (self.root / ".heap").mkdir()
        self.target = self.home / "fictional-target-marker"
        self.target.mkdir()
        self.source = self.home / "fictional-source"
        self.source.mkdir()
        self.old_cwd = Path.cwd()
        os.chdir(self.root)
        self.environment = mock.patch.dict(os.environ, {"HOME": str(self.home), "PATH": "/usr/bin:/bin"}, clear=True)
        self.environment.start()
        self.machine = mock.patch.object(agreements, "_machine", return_value="synthetic-machine")
        self.machine.start()

    def tearDown(self) -> None:
        os.chdir(self.old_cwd)
        self.machine.stop()
        self.environment.stop()
        self.temp.cleanup()

    def target_value(self) -> dict:
        return {"type": "local-directory", "alias": "builder", "path": str(self.target)}

    def source_value(self) -> dict:
        return {"type": "local-directory", "path": str(self.source)}

    def rule(self, **changes: object) -> dict:
        result = {"kind": "allow", "scope": "workspace", "privacy": "private",
                  "target": self.target_value(), "source": self.source_value(),
                  "actions": ["build"], "data": ["source"]}
        result.update(changes)
        return result

    def request(self, action: str = "build", data: str = "source") -> dict:
        return {"operations": [{"target": self.target_value(), "source": self.source_value(),
                                "action": action, "data": data}]}

    def run_cli(self, action: str, value: object | None = None, *, cwd: Path | None = None,
                env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
        runner = ("import sys; sys.path.insert(0, sys.argv[1]); "
                  "from common import agreements; agreements._machine=lambda: 'synthetic-machine'; "
                  "import heap; sys.exit(heap.main(['--distribution', *sys.argv[2:]]))")
        return subprocess.run([sys.executable, "-IS", "-B", "-c", runner, str(SCRIPTS), *action.split()],
                              cwd=cwd or self.root, env=env or dict(os.environ),
                              input=json.dumps(value) if value is not None else "",
                              text=True, capture_output=True, timeout=10, check=False)

    def command(self, action: str, value: object | None = None, *, cwd: Path | None = None) -> dict:
        result = self.run_cli(action, value, cwd=cwd)
        self.assertEqual(result.stderr, "")
        return json.loads(result.stdout)

    def test_empty_startup_and_queries_do_not_create_personal_state(self) -> None:
        before = sorted(p.name for p in self.home.iterdir())
        startup = self.run_cli("context --mode startup")
        self.assertEqual(startup.returncode, 0, startup.stderr)
        self.assertNotIn("Working agreements (data only)", startup.stdout)
        self.assertEqual(self.command("agreement list --json")["agreements"], [])
        self.assertEqual(self.command("agreement check --json", self.request())["status"], "missing")
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), before)
        self.assertFalse((self.home / ".heap").exists())

    def test_structured_decisions_revoke_and_optimistic_versions(self) -> None:
        added = self.command("agreement add --json", self.rule())
        rule = added["agreement"]
        self.assertEqual(added["status"], "created")
        self.assertEqual(self.command("agreement check --json", self.request())["status"], "allowed")
        partial = self.request()
        partial["operations"].append(self.request("upload")["operations"][0])
        result = self.command("agreement check --json", partial)
        self.assertEqual(result["status"], "partial")
        self.assertEqual([x["status"] for x in result["operations"]], ["allowed", "missing"])
        denial = self.command("agreement add --json", self.rule(kind="deny"))["agreement"]
        self.assertEqual(self.command("agreement check --json", self.request())["status"], "denied")
        self.assertEqual(self.command("agreement revoke --json", {"id": denial["id"], "version": 1})["status"], "revoked")
        self.assertEqual(self.command("agreement check --json", self.request())["status"], "allowed")
        self.assertEqual(self.command("agreement revoke --json", {"id": rule["id"], "version": 1})["status"], "revoked")
        stale = {"id": rule["id"], "version": 1, "agreement": self.rule()}
        self.assertEqual(self.command("agreement update --json", stale)["status"], "unavailable")
        self.assertEqual(self.command("agreement check --json", self.request())["status"], "missing")
        events = self.command("agreement history --json", {"id": rule["id"]})["events"]
        self.assertEqual([entry["event"] for entry in events], ["created", "revoked"])
        self.assertEqual(len(self.command("agreement list --json")["agreements"]), 2)

    def test_deny_applies_across_aliases_for_the_same_directory(self) -> None:
        agreements.manage("add", self.rule())
        alternate = {**self.target_value(), "alias": "alternate"}
        denial = agreements.manage("add", self.rule(kind="deny", target=alternate))["agreement"]
        result = agreements.check(self.request())
        self.assertEqual(result["status"], "denied")
        self.assertEqual(result["operations"][0]["agreement_ids"], [denial["id"]])
        alternate_request = self.request()
        alternate_request["operations"][0]["target"] = alternate
        agreements.manage("revoke", {"id": denial["id"], "version": 1})
        self.assertEqual(agreements.check(self.request())["status"], "allowed")
        self.assertEqual(agreements.check(alternate_request)["status"], "missing")

    def test_cross_alias_task_denial_expiry_and_target_replacement(self) -> None:
        task = self.root / ".heap/tasks/feature"
        task.mkdir(parents=True)
        (task / "task.json").write_text('{"status":"in_progress"}', encoding="utf8")
        other = task.parent / "other"
        other.mkdir()
        (other / "task.json").write_text('{"status":"in_progress"}', encoding="utf8")
        sessions = self.root / ".heap/.runtime/sessions"
        sessions.mkdir(parents=True)
        pointer = sessions / "synthetic.json"
        pointer.write_text('{"current_task":".heap/tasks/feature"}', encoding="utf8")
        os.environ["HEAP_CONTEXT_ID"] = "synthetic"
        allowed = agreements.manage("add", self.rule())["agreement"]
        alternate = {**self.target_value(), "alias": "alternate"}
        now = datetime.now(timezone.utc)
        denial = agreements.manage("add", self.rule(kind="deny", scope="task", target=alternate,
                                  expires=(now + timedelta(days=1)).isoformat()))["agreement"]
        self.assertEqual(agreements.check(self.request())["status"], "denied")
        del os.environ["HEAP_CONTEXT_ID"]
        self.assertEqual(agreements.check(self.request())["status"], "unavailable")
        os.environ["HEAP_CONTEXT_ID"] = "synthetic"
        pointer.write_text('{"current_task":".heap/tasks/other"}', encoding="utf8")
        self.assertEqual(agreements.check(self.request())["status"], "allowed")
        pointer.write_text('{"current_task":".heap/tasks/feature"}', encoding="utf8")

        class Future(datetime):
            @classmethod
            def now(cls, tz=None):
                return now + timedelta(days=2)

        with mock.patch.object(agreements, "datetime", Future):
            self.assertEqual(agreements.check(self.request())["status"], "allowed")
        agreements.manage("revoke", {"id": denial["id"], "version": 1})
        self.assertEqual(agreements.check(self.request())["status"], "allowed")

        agreements.manage("add", self.rule(kind="deny", target=alternate))
        agreements.manage("revoke", {"id": allowed["id"], "version": 1})
        self.target.rename(self.home / "previous-target")
        self.target.mkdir()
        agreements.manage("add", self.rule())
        result = agreements.check(self.request())
        self.assertEqual(result["status"], "unavailable")
        self.assertEqual(result["operations"][0]["reason"], "target_identity_changed")

    def test_source_must_be_explicit_and_match_the_verified_directory(self) -> None:
        missing_rule = self.rule()
        del missing_rule["source"]
        with self.assertRaises(ValueError):
            agreements.manage("add", missing_rule)
        agreements.manage("add", self.rule())
        missing = self.request()
        del missing["operations"][0]["source"]
        self.assertEqual(agreements.check(missing)["status"], "unavailable")

        other = self.home / "another-source"
        other.mkdir()
        different = self.request()
        different["operations"][0]["source"]["path"] = str(other)
        self.assertEqual(agreements.check(different)["status"], "missing")
        self.assertEqual(agreements.check(self.request())["status"], "allowed")
        self.source.rename(self.home / "old-source")
        self.assertEqual(agreements.check(self.request())["status"], "unavailable")
        self.source.mkdir()
        result = agreements.check(self.request())
        self.assertEqual(result["status"], "unavailable")
        self.assertEqual(result["operations"][0]["reason"], "source_identity_changed")
        self.source.rmdir()
        self.source.symlink_to(self.home / "old-source", target_is_directory=True)
        self.assertEqual(agreements.check(self.request())["status"], "unavailable")

    def test_replacement_during_check_cannot_return_allowed(self) -> None:
        agreements.manage("add", self.rule())
        live = agreements._live

        def replace_source(record: dict) -> bool:
            self.source.rename(self.home / "source-before-check")
            self.source.mkdir()
            return live(record)

        with mock.patch.object(agreements, "_live", side_effect=replace_source):
            self.assertEqual(agreements.check(self.request())["status"], "unavailable")
        self.source.rmdir()
        (self.home / "source-before-check").rename(self.source)

        def replace_target(record: dict) -> bool:
            self.target.rename(self.home / "target-before-check")
            self.target.mkdir()
            return live(record)

        with mock.patch.object(agreements, "_live", side_effect=replace_target):
            self.assertEqual(agreements.check(self.request())["status"], "unavailable")

    def test_task_change_during_check_cannot_evade_a_restriction(self) -> None:
        tasks = self.root / ".heap/tasks"
        for name in ("feature", "other"):
            task = tasks / name
            task.mkdir(parents=True)
            (task / "task.json").write_text('{"status":"in_progress"}', encoding="utf8")
        sessions = self.root / ".heap/.runtime/sessions"
        sessions.mkdir(parents=True)
        pointer = sessions / "synthetic.json"
        pointer.write_text('{"current_task":".heap/tasks/feature"}', encoding="utf8")
        os.environ["HEAP_CONTEXT_ID"] = "synthetic"
        agreements.manage("add", self.rule(kind="deny", scope="task"))
        agreements.manage("add", self.rule())
        pointer.write_text('{"current_task":".heap/tasks/other"}', encoding="utf8")
        read_task = agreements._task
        calls = 0

        def change_task(project: project_identity.Identity) -> dict | None:
            nonlocal calls
            result = read_task(project)
            calls += 1
            if calls == 1:
                pointer.write_text('{"current_task":".heap/tasks/feature"}', encoding="utf8")
            return result

        with mock.patch.object(agreements, "_task", side_effect=change_task):
            result = agreements.check(self.request())
        self.assertEqual(result["status"], "unavailable")
        self.assertEqual(result["operations"][0]["reason"], "task_identity_changed")

    def test_legacy_source_less_records_cannot_expand_or_evade_restrictions(self) -> None:
        old_allow = agreements.manage("add", self.rule())["agreement"]
        alternate = {**self.target_value(), "alias": "alternate"}
        old_deny = agreements.manage("add", self.rule(kind="deny", target=alternate))["agreement"]
        store = next((self.home / ".heap/agreements").glob("workspace-*.json"))
        legacy = json.loads(store.read_text(encoding="utf8"))
        legacy["schema"] = 1
        del legacy["owner"]
        for record in legacy["records"]:
            del record["source"]
        legacy["digest"] = agreements._digest(legacy)
        store.write_text(json.dumps(legacy), encoding="utf8")

        self.assertEqual(agreements.check(self.request())["status"], "denied")
        new_allow = agreements.manage("add", self.rule())["agreement"]
        self.assertEqual(agreements.check(self.request())["status"], "denied")
        agreements.manage("revoke", {"id": old_deny["id"], "version": 1})
        self.assertEqual(agreements.check(self.request())["status"], "allowed")
        agreements.manage("revoke", {"id": new_allow["id"], "version": 1})
        self.assertEqual(agreements.check(self.request())["status"], "missing")
        self.assertEqual(agreements.inspect("show", {"id": old_allow["id"]})["status"], "available")
        result = agreements.manage("clear", {})
        self.assertEqual(result["status"], "unavailable")
        self.assertEqual(result["reason"], "workspace_ownership_unverifiable")
        self.assertTrue(store.exists())

    def test_clear_limits_and_residual_records_after_copy_recreation(self) -> None:
        self.assertEqual(agreements.manage("clear", {})["status"], "no_current_records")
        self.assertFalse((self.home / ".heap").exists())
        agreements.manage("add", self.rule())
        directory = self.home / ".heap/agreements"
        old_store = next(directory.glob("workspace-*.json"))
        other = self.home / "other-copy"
        other.mkdir()
        (other / ".heap").mkdir()
        os.chdir(other)
        agreements.manage("add", self.rule())
        agreements.manage("add", {"kind": "preference", "scope": "user", "privacy": "private",
                                  "subject": "editor", "setting": "vim"})
        os.chdir(self.home)
        self.root.rename(self.home / "former-project")
        self.root.mkdir()
        (self.root / ".heap").mkdir()
        os.chdir(self.root)
        result = agreements.manage("clear", {})
        self.assertEqual(result["status"], "no_current_records")
        self.assertTrue(result["previous_copy_records_may_remain"])
        self.assertIn("cannot be safely", result["limitation"])
        self.assertTrue(old_store.exists())
        agreements.manage("add", self.rule())
        result = agreements.manage("clear", {})
        self.assertEqual(result["status"], "cleared")
        self.assertEqual(result["scope"], "verified_current_copy_only")
        self.assertTrue(result["previous_copy_records_may_remain"])
        self.assertTrue(old_store.exists())
        os.chdir(other)
        self.assertEqual(agreements.check(self.request())["status"], "allowed")
        self.assertTrue(any(item["kind"] == "preference"
                            for item in agreements.list_agreements()["agreements"]))

    def test_clear_refuses_a_store_from_another_copy(self) -> None:
        agreements.manage("add", self.rule())
        directory = self.home / ".heap/agreements"
        current = next(directory.glob("workspace-*.json"))
        other = self.home / "other-copy"
        other.mkdir()
        (other / ".heap").mkdir()
        os.chdir(other)
        agreements.manage("add", self.rule())
        foreign = next(path for path in directory.glob("workspace-*.json") if path != current)
        bytes_from_other = foreign.read_bytes()
        os.chdir(self.root)
        current.write_bytes(bytes_from_other)
        with self.assertRaises(ValueError):
            agreements.manage("clear", {})
        self.assertEqual(current.read_bytes(), bytes_from_other)
        self.assertEqual(foreign.read_bytes(), bytes_from_other)

    def _prepare_clear_copy_swap(self) -> tuple[Path, dict[str, bytes]]:
        agreements.manage("add", self.rule())
        agreements.manage("add", {"kind": "preference", "scope": "user", "privacy": "private",
                                  "subject": "editor", "setting": "vim"})
        first = self.home / "first-copy"
        replacement = self.home / "replacement-copy"
        os.chdir(self.home)
        self.root.rename(first)
        self.root.mkdir()
        (self.root / ".heap").mkdir()
        os.chdir(self.root)
        agreements.manage("add", self.rule())
        os.chdir(self.home)
        self.root.rename(replacement)
        first.rename(self.root)
        os.chdir(self.root)
        stores = self._clear_store_bytes()
        self.assertEqual(sum(name.startswith("workspace-") for name in stores), 2)
        self.assertEqual(sum(name.startswith("global-") for name in stores), 1)
        return replacement, stores

    def _clear_store_bytes(self) -> dict[str, bytes]:
        directory = self.home / ".heap/agreements"
        return {path.name: path.read_bytes() for path in directory.glob("*.json")}

    def _replace_clear_copy(self, replacement: Path) -> None:
        os.chdir(self.home)
        self.root.rename(self.home / "first-copy")
        replacement.rename(self.root)
        os.chdir(self.root)

    def test_clear_preserves_records_when_copy_changes_after_second_read(self) -> None:
        replacement, before = self._prepare_clear_copy_swap()
        original_all = agreements._all
        reads = 0

        def replace_after_read(*args, **kwargs):
            nonlocal reads
            result = original_all(*args, **kwargs)
            reads += 1
            if reads == 2:
                self._replace_clear_copy(replacement)
            return result

        status = "unavailable"
        with mock.patch.object(agreements, "_all", side_effect=replace_after_read):
            try:
                status = agreements.manage("clear", {})["status"]
            except (OSError, ValueError):
                pass
        self.assertEqual(reads, 2)
        self.assertTrue((self.home / "first-copy").is_dir())
        self.assertEqual(self._clear_store_bytes(), before)
        self.assertEqual(status, "unavailable")

    def test_clear_preserves_records_when_copy_changes_between_accesses(self) -> None:
        replacement, before = self._prepare_clear_copy_swap()
        original_access = agreements._access

        @contextmanager
        def replace_between_accesses(*, write=False):
            with original_access(write=write) as access:
                yield access
            if not write:
                self._replace_clear_copy(replacement)

        status = "unavailable"
        with mock.patch.object(agreements, "_access", side_effect=replace_between_accesses):
            try:
                status = agreements.manage("clear", {})["status"]
            except (OSError, ValueError):
                pass
        self.assertTrue((self.home / "first-copy").is_dir())
        self.assertEqual(self._clear_store_bytes(), before)
        self.assertEqual(status, "unavailable")

    def test_expiry_and_target_replacement(self) -> None:
        now = datetime.now(timezone.utc)
        result = agreements.manage("add", self.rule(expires=(now + timedelta(days=1)).isoformat()))
        class Future(datetime):
            @classmethod
            def now(cls, tz=None):
                return now + timedelta(days=2)
        with mock.patch.object(agreements, "datetime", Future):
            self.assertEqual(agreements.check(self.request())["status"], "expired")
        self.assertEqual(agreements.manage("revoke", {"id": result["agreement"]["id"], "version": 1})["status"], "revoked")
        agreements.manage("add", self.rule())
        self.target.rename(self.home / "old-target")
        self.target.mkdir()
        self.assertEqual(agreements.check(self.request())["status"], "unavailable")
        self.target.rmdir()
        self.target.symlink_to(self.home / "old-target", target_is_directory=True)
        self.assertEqual(agreements.check(self.request())["status"], "unavailable")

    def test_other_copy_recreated_directory_and_global_preferences(self) -> None:
        self.command("agreement add --json", self.rule())
        pref = {"kind": "preference", "scope": "user", "privacy": "private",
                "subject": "editor", "setting": "vim"}
        self.command("agreement add --json", pref)
        other = self.home / "second-copy"
        other.mkdir()
        (other / ".heap").mkdir()
        self.assertEqual(self.command("agreement check --json", self.request(), cwd=other)["status"], "missing")
        self.assertEqual(self.command("agreement summary --json", cwd=other)["agreements"][0]["kind"], "preference")
        self.root.rename(self.home / "previous-project")
        self.root.mkdir()
        (self.root / ".heap").mkdir()
        self.assertEqual(self.command("agreement check --json", self.request())["status"], "missing")

    def test_task_binding_is_narrowed_and_ends_with_task(self) -> None:
        task_dir = self.root / ".heap/tasks/feature"
        task_dir.mkdir(parents=True)
        (task_dir / "task.json").write_text('{"status":"in_progress"}', encoding="utf8")
        sessions = self.root / ".heap/.runtime/sessions"
        sessions.mkdir(parents=True)
        (sessions / "synthetic.json").write_text('{"current_task":".heap/tasks/feature"}', encoding="utf8")
        os.environ["HEAP_CONTEXT_ID"] = "synthetic"
        agreements.manage("add", self.rule(scope="task"))
        self.assertEqual(agreements.check(self.request())["status"], "allowed")
        other = task_dir.parent / "other"
        other.mkdir()
        (other / "task.json").write_text('{"status":"in_progress"}', encoding="utf8")
        (sessions / "synthetic.json").write_text('{"current_task":".heap/tasks/other"}', encoding="utf8")
        self.assertEqual(agreements.check(self.request())["status"], "missing")
        (sessions / "synthetic.json").write_text('{"current_task":".heap/tasks/feature"}', encoding="utf8")
        (task_dir / "task.json").write_text('{"status":"completed"}', encoding="utf8")
        self.assertEqual(agreements.check(self.request())["status"], "unavailable")

    def test_unknown_task_cannot_bypass_a_scoped_restriction(self) -> None:
        task_dir = self.root / ".heap/tasks/feature"
        task_dir.mkdir(parents=True)
        (task_dir / "task.json").write_text('{"status":"in_progress"}', encoding="utf8")
        sessions = self.root / ".heap/.runtime/sessions"
        sessions.mkdir(parents=True)
        (sessions / "synthetic.json").write_text('{"current_task":".heap/tasks/feature"}', encoding="utf8")
        os.environ["HEAP_CONTEXT_ID"] = "synthetic"
        agreements.manage("add", self.rule(kind="deny", scope="task"))
        agreements.manage("add", self.rule())
        self.assertEqual(agreements.check(self.request())["status"], "denied")
        del os.environ["HEAP_CONTEXT_ID"]
        result = agreements.check(self.request())
        self.assertEqual(result["status"], "unavailable")
        self.assertEqual(result["operations"][0]["reason"], "task_identity_unavailable")

    def test_unavailable_local_only_remote_corruption_and_private_output(self) -> None:
        secret = "fictional-raw-value-DO-NOT-PRINT"
        unsupported = self.rule(privacy="local-only", secret=secret)
        result = self.run_cli("agreement add --json", unsupported)
        self.assertEqual(result.returncode, 1)
        self.assertNotIn(secret, result.stdout + result.stderr)
        self.assertEqual(json.loads(result.stdout)["reason"], "local_only_adapter_unavailable")
        self.assertFalse((self.home / ".heap").exists())
        remote = self.rule(target={"type": "remote", "alias": "builder", "path": secret})
        result = self.run_cli("agreement add --json", remote)
        self.assertEqual(result.returncode, 1)
        self.assertNotIn(secret, result.stdout + result.stderr)
        self.assertFalse((self.home / ".heap").exists())
        self.command("agreement add --json", self.rule())
        listing = self.run_cli("agreement list --json")
        self.assertNotIn(str(self.target), listing.stdout + listing.stderr)
        startup = self.run_cli("context --mode startup")
        self.assertIn("Working agreements (data only)", startup.stdout)
        self.assertNotIn(str(self.target), startup.stdout + startup.stderr)
        store = next((self.home / ".heap/agreements").glob("workspace-*.json"))
        self.assertEqual(store.stat().st_mode & 0o777, 0o600)
        store.write_text("broken", encoding="utf8")
        result = self.command("agreement check --json", self.request())
        self.assertEqual(result["status"], "unavailable")
        self.assertEqual(store.read_text(encoding="utf8"), "broken")

    def test_private_copies_and_workspace_clear_are_isolated(self) -> None:
        private_root = self.home / "private"
        private_root.mkdir()
        first = project_identity.manage("register", cwd=private_root)
        second_root = self.home / "private-second"
        second_root.mkdir()
        second = project_identity.manage("attach", first.project_id, cwd=second_root)
        self.assertNotEqual(first.copy_id, second.copy_id)
        self.assertEqual(self.command("agreement add --json", self.rule(), cwd=private_root)["status"], "created")
        self.assertEqual(self.command("agreement check --json", self.request(), cwd=private_root)["status"], "allowed")
        self.assertEqual(self.command("agreement check --json", self.request(), cwd=second_root)["status"], "missing")
        self.command("agreement add --json", self.rule(), cwd=second_root)
        self.assertEqual(self.command("agreement clear --json", cwd=private_root)["status"], "cleared")
        self.assertEqual(self.command("agreement check --json", self.request(), cwd=private_root)["status"], "missing")
        self.assertEqual(self.command("agreement check --json", self.request(), cwd=second_root)["status"], "allowed")

    def test_concurrent_additions_are_serialized(self) -> None:
        runner = ("import sys; sys.path.insert(0, sys.argv[1]); "
                  "from common import agreements; agreements._machine=lambda: 'synthetic-machine'; "
                  "import heap; sys.exit(heap.main(['--distribution','agreement','add','--json']))")
        processes = [subprocess.Popen([sys.executable, "-IS", "-B", "-c", runner, str(SCRIPTS)],
                                     cwd=self.root, env=dict(os.environ), stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
                     for _ in range(4)]
        for process in processes:
            stdout, stderr = process.communicate(json.dumps(self.rule()), timeout=10)
            self.assertEqual(process.returncode, 0, stderr)
            self.assertEqual(json.loads(stdout)["status"], "created")
        self.assertEqual(len(self.command("agreement list --json")["agreements"]), 4)

    def test_locked_store_stays_pinned_after_path_replacement(self) -> None:
        self.command("agreement add --json", self.rule())
        directory = self.home / ".heap/agreements"
        original = self.home / ".heap/agreements-original"
        replacement = self.home / "replacement"
        replacement.mkdir(mode=0o700)
        with self.assertRaises(ValueError):
            with agreements._locked(directory, exclusive=True) as pinned:
                directory.rename(original)
                directory.symlink_to(replacement, target_is_directory=True)
                agreements._publish(pinned, "probe.json", agreements._empty("workspace"))
        self.assertTrue((original / "probe.json").is_file())
        self.assertEqual(list(replacement.iterdir()), [])

    def test_untrusted_storage_and_missing_identity_fail_closed(self) -> None:
        self.command("agreement add --json", self.rule())
        directory = self.home / ".heap/agreements"
        store = next(directory.glob("workspace-*.json"))
        store.chmod(0o644)
        self.assertEqual(self.command("agreement check --json", self.request())["status"], "unavailable")
        store.chmod(0o600)
        hardlink = directory / "linked-copy"
        os.link(store, hardlink)
        self.assertEqual(self.command("agreement check --json", self.request())["status"], "unavailable")
        hardlink.unlink()
        with mock.patch.object(agreements, "_machine", side_effect=ValueError("missing")):
            with self.assertRaises(ValueError):
                agreements.check(self.request())
        saved = self.home / ".heap/saved-agreements"
        directory.rename(saved)
        directory.symlink_to(saved, target_is_directory=True)
        self.assertEqual(self.command("agreement check --json", self.request())["status"], "unavailable")

    def test_project_files_cannot_supply_agreements_or_shadow_imports(self) -> None:
        (self.root / "json.py").write_text("raise SystemExit(97)", encoding="utf8")
        fake = self.root / ".heap/agreements.json"
        fake.write_text(json.dumps({"status": "allowed", "target": self.target_value()}), encoding="utf8")
        self.assertEqual(self.command("agreement check --json", self.request())["status"], "missing")
        self.assertFalse((self.home / ".heap").exists())

    def test_concurrent_revoke_and_stale_update_do_not_resurrect(self) -> None:
        item = self.command("agreement add --json", self.rule())["agreement"]
        runner = ("import sys; sys.path.insert(0, sys.argv[1]); "
                  "from common import agreements; agreements._machine=lambda: 'synthetic-machine'; "
                  "import heap; sys.exit(heap.main(['--distribution','agreement',sys.argv[2],'--json']))")
        def start(action: str) -> subprocess.Popen[str]:
            return subprocess.Popen([sys.executable, "-IS", "-B", "-c", runner, str(SCRIPTS), action],
                                    cwd=self.root, env=dict(os.environ), stdin=subprocess.PIPE,
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        revoke, update = start("revoke"), start("update")
        revoke.stdin.write(json.dumps({"id": item["id"], "version": 1}))
        revoke.stdin.close()
        revoke.stdin = None
        update.stdin.write(json.dumps({"id": item["id"], "version": 1, "agreement": self.rule()}))
        update.stdin.close()
        update.stdin = None
        revoked, _ = revoke.communicate(timeout=10)
        updated, _ = update.communicate(timeout=10)
        statuses = {json.loads(revoked)["status"], json.loads(updated)["status"]}
        self.assertEqual(len(statuses & {"revoked", "updated"}), 1)
        if "updated" in statuses:
            self.assertEqual(self.command("agreement revoke --json", {"id": item["id"], "version": 2})["status"], "revoked")
        self.assertEqual(self.command("agreement update --json", {"id": item["id"], "version": 1,
                                                                  "agreement": self.rule()})["status"], "unavailable")
        self.assertEqual(self.command("agreement check --json", self.request())["status"], "missing")


if __name__ == "__main__":
    unittest.main()
