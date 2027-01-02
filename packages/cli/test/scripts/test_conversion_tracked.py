"""Focused Git and provenance checks for tracked guidance conversion."""

from __future__ import annotations

import base64
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

REPO = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO / "packages/cli/src/templates/trellis/scripts"))

from common import conversion, conversion_files as files, identity_registry as registry  # noqa: E402


class TrackedMigrationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory(prefix="heap-tracked-")
        self.addCleanup(self.temp.cleanup)
        self.home = Path(self.temp.name)
        self.root = self.home / "business"
        self.root.mkdir()
        self.old_home = os.environ.get("HOME")
        os.environ["HOME"] = str(self.home)
        self.addCleanup(self.restore_home)
        self.git("init", "-q")
        legacy = (REPO / "packages/cli/test/fixtures/migrate-private/trellis-0.6.17-agents.md").read_bytes()
        self.body = "<!-- HEAP:START -->\n# Heap Instructions\n<!-- HEAP:END -->\n"
        self.prefix = b"Use `.trellis/workflow.md`.\n"
        self.suffix = b"\nCustom guidance remains.\n"
        self.original = self.prefix + legacy + self.suffix
        (self.root / "AGENTS.md").write_bytes(self.original)
        self.attributes = b".trellis/workspace/*/journal-*.md merge=union\n*.png binary\n"
        (self.root / ".gitattributes").write_bytes(self.attributes)
        self.git("add", "--", "AGENTS.md", ".gitattributes")
        self.git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-qm", "original")
        self.migrated = self.prefix.replace(b".trellis/", b".heap/") + self.body.encode() + b"\n" + self.suffix
        (self.root / "AGENTS.md").write_bytes(self.migrated)
        (self.root / ".gitattributes").write_bytes(self.attributes.replace(b".trellis/", b".heap/"))
        self.core = {
            "workflow.md": (REPO / "packages/cli/src/templates/trellis/workflow.md").read_text(),
            "bin/heap": "#!/bin/sh\nexit 0\n", "scripts/heap.py": "# fixture runtime\n",
        }
        self.codex_name = ".codex/hooks/inject-workflow-state.py"
        self.codex_body = "# installed Codex hook\n"
        self.opencode_name = ".opencode/plugins/inject-workflow-state.js"
        self.opencode_body = (REPO / "packages/cli/test/fixtures/migrate-private/opencode-workflow-state.js").read_bytes()
        for name, data in ((self.codex_name, self.codex_body.encode()), (self.opencode_name, self.opencode_body)):
            target = self.root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        local = self.root / ".heap"
        for name, body in self.core.items():
            target = local / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(body, encoding="utf-8")
        knowledge = local / "spec/custom/guidance.md"
        knowledge.parent.mkdir(parents=True)
        knowledge.write_text("project knowledge\n", encoding="utf-8")
        backup = local / ".backup-2027-01-02T01-02-03/previous.txt"
        backup.parent.mkdir()
        backup.write_text("update backup\n", encoding="utf-8")
        self.receipt = json.dumps({"__version": 2, "hashes": {
            "AGENTS.md": files.template_hash(self.body),
            ".heap/bin/heap": files.sha(self.core["bin/heap"].encode()),
            ".heap/scripts/heap.py": files.sha(self.core["scripts/heap.py"].encode()),
            self.codex_name: files.template_hash(self.codex_body),
            self.opencode_name: files.receipt_hash(self.opencode_body),
        }, "packageSpecRoots": [".heap/spec/custom"]}).encode()
        (local / files.RECEIPT).write_bytes(self.receipt)
        old_receipt = json.dumps({"__version": 2, "hashes": {"AGENTS.md": files.receipt_hash(legacy)}}).encode()
        self.tx = {
            "version": 2, "root": str(self.root.resolve()),
            "backup": [
                {"name": "AGENTS.md", "mode": (self.root / "AGENTS.md").stat().st_mode & 0o7777,
                 "bytes": base64.b64encode(self.original).decode()},
                {"name": ".trellis/.template-hashes.json", "mode": 0o644, "bytes": base64.b64encode(old_receipt).decode()},
            ],
            "changes": [
                {"name": "AGENTS.md", "after": files.sha(self.migrated), "access": "0" * 64},
                {"name": ".trellis/.template-hashes.json", "after": files.sha(self.receipt), "access": "1" * 64},
            ],
            "moves": [], "createdDirs": [],
        }
        directory = self.home / ".heap" / "migrations" / files.sha(str(self.root.resolve()).encode())
        directory.mkdir(mode=0o700, parents=True)
        (self.home / ".heap").chmod(0o700)
        (self.home / ".heap/migrations").chmod(0o700)
        self.directory = directory
        self.save_transaction()

    def restore_home(self) -> None:
        if self.old_home is None:
            os.environ.pop("HOME", None)
        else:
            os.environ["HOME"] = self.old_home

    def git(self, *args: str) -> bytes:
        env = dict(os.environ, GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull, GIT_OPTIONAL_LOCKS="0")
        return subprocess.run(["git", "-c", "core.hooksPath=" + os.devnull, "-c", "core.fsmonitor=false", *args],
                              cwd=self.root, env=env, check=True, capture_output=True).stdout

    def save_transaction(self) -> None:
        for path in self.directory.iterdir():
            path.unlink()
        raw = json.dumps(self.tx).encode()
        self.transaction = self.directory / f"applied.{hashlib.sha256(raw).hexdigest()}.json"
        self.transaction.write_bytes(raw)
        self.transaction.chmod(0o600)

    def prove(self, receipt: bytes | None = None) -> dict:
        baseline = files.git_baseline(self.root, "AGENTS.md")
        self.assertIsNotNone(baseline)
        metadata, blob = baseline
        files.prove_tracked_agents(self.root, blob, (self.root / "AGENTS.md").read_bytes(), self.body,
                                   self.receipt if receipt is None else receipt)
        return metadata

    def test_proven_migration_keeps_the_index_and_rejects_other_tracked_paths(self) -> None:
        index = (self.root / ".git/index").read_bytes()
        head = self.git("rev-parse", "HEAD")
        metadata = self.prove()
        conversion.protect(self.root, ["AGENTS.md"], None, metadata)
        self.assertEqual((self.root / ".git/index").read_bytes(), index)
        self.assertEqual(self.git("rev-parse", "HEAD"), head)
        self.assertEqual(self.git("show", ":AGENTS.md"), self.original)
        (self.root / "foreign").write_text("tracked", encoding="utf-8")
        self.git("add", "--", "foreign")
        with self.assertRaisesRegex(ValueError, "Tracked or sparse"):
            conversion.protect(self.root, ["AGENTS.md", "foreign"], None, metadata)

    def test_rejects_staged_sparse_and_assume_unchanged_entries(self) -> None:
        for option in ("--skip-worktree", "--assume-unchanged"):
            with self.subTest(option=option):
                self.git("update-index", option, "AGENTS.md")
                with self.assertRaises(ValueError):
                    files.git_baseline(self.root, "AGENTS.md")
                self.git("update-index", option.replace("--", "--no-"), "AGENTS.md")
        self.git("config", "core.sparseCheckout", "true")
        with self.assertRaisesRegex(ValueError, "Sparse checkout"):
            files.git_baseline(self.root, "AGENTS.md")
        self.git("config", "core.sparseCheckout", "false")
        self.git("add", "--", "AGENTS.md")
        with self.assertRaisesRegex(ValueError, "Staged"):
            files.git_baseline(self.root, "AGENTS.md")

    def test_rechecks_recorded_head_and_index(self) -> None:
        metadata = self.prove()
        self.git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "--allow-empty", "-qm", "next")
        with self.assertRaisesRegex(ValueError, "Changed AGENTS.md HEAD or index"):
            conversion.protect(self.root, ["AGENTS.md"], None, metadata)

    def convert(self, target: str | None = None, *, rollback: bool = False, resume: bool = False) -> dict:
        templates = {"core": self.core, "integrations": {
            "AGENTS.md": self.body,
            ".gitattributes": (REPO / "packages/cli/src/templates/trellis/gitattributes.txt").read_text(),
            self.codex_name: self.codex_body,
        }, "historical": {self.opencode_name: files.sha(self.opencode_body)}, "version": "0.6.17"}
        options = argparse.Namespace(to=target, rollback=rollback, resume=resume, yes=True, export_context=[])
        with registry.locked() as projects:
            return conversion.transaction(self.root, projects, templates, options)

    def test_conversion_reexport_and_rollback_keep_the_git_baseline(self) -> None:
        index = (self.root / ".git/index").read_bytes()
        head = self.git("rev-parse", "HEAD")
        result = self.convert("private")
        self.assertEqual(result["status"], "private")
        self.assertEqual((self.root / "AGENTS.md").read_bytes(), self.prefix.replace(b".trellis/", b".heap/") + b"\n" + self.suffix)
        self.assertEqual((self.root / ".gitattributes").read_bytes(), self.attributes)
        self.assertFalse((self.root / self.codex_name).exists())
        self.assertFalse((self.root / self.opencode_name).exists())
        knowledge = self.home / ".heap/projects" / result["project_id"] / "knowledge/spec/custom/guidance.md"
        self.assertEqual(knowledge.read_text(), "project knowledge\n")
        self.assertEqual((Path(result["backup"]) / ".heap/.backup-2027-01-02T01-02-03/previous.txt").read_text(), "update backup\n")
        self.convert("shared")
        self.assertEqual((self.root / "AGENTS.md").read_bytes(), self.migrated)
        self.assertEqual((self.root / self.codex_name).read_text(), self.codex_body)
        self.assertEqual((self.root / self.opencode_name).read_bytes(), self.opencode_body)
        self.assertEqual((self.root / ".heap/spec/custom/guidance.md").read_text(), "project knowledge\n")
        self.assertEqual((self.root / ".heap/.backup-2027-01-02T01-02-03/previous.txt").read_text(), "update backup\n")
        exported = json.loads((self.root / ".heap" / files.RECEIPT).read_bytes())
        self.assertEqual(exported["packageSpecRoots"], [".heap/spec/custom"])
        self.convert("private")
        self.convert(rollback=True)
        self.convert(rollback=True)
        self.convert(rollback=True)
        self.assertEqual((self.root / "AGENTS.md").read_bytes(), self.migrated)
        self.assertEqual((self.root / ".gitattributes").read_bytes(), self.attributes.replace(b".trellis/", b".heap/"))
        self.assertEqual((self.root / ".git/index").read_bytes(), index)
        self.assertEqual(self.git("rev-parse", "HEAD"), head)

    def test_modified_hosts_are_rejected_even_with_matching_receipt(self) -> None:
        for name in (self.codex_name, self.opencode_name):
            with self.subTest(name=name):
                target = self.root / name
                original = target.read_bytes()
                target.write_bytes(original + b"user modification\n")
                receipt = json.loads(self.receipt)
                receipt["hashes"][name] = files.receipt_hash(target.read_bytes())
                (self.root / ".heap" / files.RECEIPT).write_text(json.dumps(receipt), encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "Modified or unverified integration"):
                    self.convert("private")
                self.assertTrue(target.read_bytes().endswith(b"user modification\n"))
                target.write_bytes(original)
                (self.root / ".heap" / files.RECEIPT).write_bytes(self.receipt)

    def recover_interrupted_publication(self, *, resume: bool) -> None:
        with mock.patch.object(registry, "save", side_effect=OSError("interrupted publication")):
            with self.assertRaisesRegex(ValueError, "interrupted publication"):
                self.convert("private")
        remaining = (self.root / "AGENTS.md").read_bytes()
        (self.root / "AGENTS.md").write_bytes(remaining + b"later edit\n")
        with self.assertRaisesRegex(ValueError, "conflict"):
            self.convert(resume=resume, rollback=not resume)
        (self.root / "AGENTS.md").write_bytes(remaining)
        self.git("update-index", "--assume-unchanged", "AGENTS.md")
        with self.assertRaisesRegex(ValueError, "assume-unchanged"):
            self.convert(resume=resume, rollback=not resume)
        self.git("update-index", "--no-assume-unchanged", "AGENTS.md")
        index = (self.root / ".git/index").read_bytes()
        self.convert(resume=resume, rollback=not resume)
        if resume:
            self.convert(rollback=True)
        self.assertEqual((self.root / "AGENTS.md").read_bytes(), self.migrated)
        self.assertEqual((self.root / ".git/index").read_bytes(), index)

    def test_resume_after_interrupted_publication(self) -> None:
        self.recover_interrupted_publication(resume=True)

    def test_rollback_after_interrupted_publication(self) -> None:
        self.recover_interrupted_publication(resume=False)

    def test_rechecks_git_baseline_immediately_before_publication(self) -> None:
        real_slot = conversion.slot
        changed = False

        def interfere(root: Path, tx: Path, name: str, expected: list):
            nonlocal changed
            result = real_slot(root, tx, name, expected)
            if name == "AGENTS.md" and not changed:
                self.git("update-index", "--skip-worktree", "AGENTS.md")
                changed = True
            return result

        with mock.patch.object(conversion, "slot", side_effect=interfere):
            with self.assertRaisesRegex(ValueError, "skip-worktree"):
                self.convert("private")
        self.assertTrue(changed)
        self.git("update-index", "--no-skip-worktree", "AGENTS.md")
        self.convert(resume=True)
        self.convert(rollback=True)
        self.assertEqual((self.root / "AGENTS.md").read_bytes(), self.migrated)

    def test_older_conversion_plan_without_agents_baseline_can_rollback(self) -> None:
        self.git("rm", "--cached", "--", "AGENTS.md")
        self.git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-qm", "untrack guidance")
        self.convert("private")
        pointer = registry.home() / "conversions" / files.digest({"root": str(self.root)})
        current = json.loads(pointer.read_bytes())
        plan_path = pointer.parent / current["id"] / "plan"
        plan = json.loads(plan_path.read_bytes())
        del plan["agents_baseline"]
        conversion.save(plan_path, plan)
        current["hash"] = files.digest(plan)
        conversion.save(pointer, current)
        self.convert(rollback=True)
        self.assertEqual((self.root / "AGENTS.md").read_bytes(), self.migrated)

    def test_historical_stale_receipt_survives_reexport(self) -> None:
        historical = (REPO / "packages/cli/test/fixtures/migrate-private/agents-2027-01-02.md").read_bytes().rstrip(b"\n")
        first = self.original.index(b"<!-- TRELLIS:START -->")
        last = self.original.index(b"<!-- TRELLIS:END -->") + len(b"<!-- TRELLIS:END -->")
        preimage = self.original[:first] + historical + self.original[last:]
        self.migrated = preimage.replace(b".trellis/workflow.md", b".heap/workflow.md")
        (self.root / "AGENTS.md").write_bytes(self.migrated)
        receipt = json.loads(self.receipt)
        receipt["hashes"]["AGENTS.md"] = files.receipt_hash(preimage)
        self.receipt = json.dumps(receipt).encode()
        (self.root / ".heap" / files.RECEIPT).write_bytes(self.receipt)
        self.tx["changes"][0]["after"] = files.sha(self.migrated)
        self.tx["changes"][1]["after"] = files.sha(self.receipt)
        self.save_transaction()
        self.prove()
        self.convert("private")
        self.convert("shared")
        restored = json.loads((self.root / ".heap" / files.RECEIPT).read_bytes())
        self.assertEqual(restored["hashes"]["AGENTS.md"], files.receipt_hash(self.migrated))
        self.convert("private")
        self.convert(rollback=True)
        self.assertEqual((self.root / "AGENTS.md").read_bytes(), self.migrated)

    def test_historical_catalog_matches_the_pinned_111_entries(self) -> None:
        source = (REPO / "packages/cli/src/commands/conversion-history.ts").read_text()
        actual = json.loads(source[source.index("{"):source.rindex("}") + 1])
        expected = json.loads((REPO / "packages/cli/test/fixtures/migrate-private/prior-rendered-receipt.json").read_bytes())
        self.assertEqual(len(actual), 111)
        self.assertEqual(actual, expected)

    def test_original_block_catalog_matches_both_migration_paths(self) -> None:
        patterns = (
            ("packages/cli/src/utils/migrate-plan.ts", "legacyTrellisAgentsHashes"),
            ("packages/cli/src/utils/managed-paths.ts", "legacyHeapBlocks"),
        )
        expected = set()
        for name, variable in patterns:
            source = (REPO / name).read_text()
            match = re.search(rf"const {variable} = new Set\(\[(.*?)\]\);", source, re.S)
            self.assertIsNotNone(match)
            expected.update(re.findall(r'"([0-9a-f]{64})"', match.group(1)))
        self.assertEqual(len(expected), 6)
        self.assertEqual(files.LEGACY_AGENTS_BLOCKS, expected)

    def test_rejects_unproven_document_receipt_and_original(self) -> None:
        modified = self.migrated + b"later edit\n"
        (self.root / "AGENTS.md").write_bytes(modified)
        self.tx["changes"][0]["after"] = files.sha(modified)
        self.save_transaction()
        with self.assertRaisesRegex(ValueError, "provenance"):
            self.prove()
        (self.root / "AGENTS.md").write_bytes(self.migrated)
        self.tx["changes"][0]["after"] = files.sha(self.migrated)
        self.save_transaction()
        forged = json.dumps({"__version": 2, "hashes": {"AGENTS.md": files.receipt_hash(self.migrated)}}).encode()
        with self.assertRaisesRegex(ValueError, "provenance"):
            self.prove(forged)
        self.tx["backup"][0]["bytes"] = base64.b64encode(self.original + b"changed").decode()
        self.save_transaction()
        with self.assertRaisesRegex(ValueError, "provenance"):
            self.prove()

    def test_rejects_ambiguous_or_corrupt_transaction(self) -> None:
        (self.directory / "other").write_text("ambiguous", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "provenance"):
            self.prove()
        (self.directory / "other").unlink()
        self.transaction.write_bytes(self.transaction.read_bytes() + b" ")
        with self.assertRaisesRegex(ValueError, "provenance"):
            self.prove()
        self.save_transaction()
        self.transaction.unlink()
        with self.assertRaisesRegex(ValueError, "provenance"):
            self.prove()
        self.tx["root"] += "-other"
        self.save_transaction()
        with self.assertRaisesRegex(ValueError, "provenance"):
            self.prove()

    def test_rejects_a_changed_head_blob_even_when_head_equals_index(self) -> None:
        (self.root / "AGENTS.md").write_bytes(self.original + b"changed HEAD\n")
        self.git("add", "--", "AGENTS.md")
        self.git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-qm", "changed")
        (self.root / "AGENTS.md").write_bytes(self.migrated)
        with self.assertRaisesRegex(ValueError, "provenance"):
            self.prove()


if __name__ == "__main__":
    unittest.main()
