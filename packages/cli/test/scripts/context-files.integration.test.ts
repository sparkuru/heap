import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { it } from "vitest";

const scripts = path.resolve("src/templates/trellis/scripts");

function check(body: string): void {
  const home = fs.mkdtempSync("/tmp/heap-context-files-");
  try {
    execFileSync(
      "python3",
      [
        "-ISB",
        "-c",
        `
import os, subprocess, sys
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
sys.path.insert(0, sys.argv[1])
from common import context_files as files, private_runtime
from common.context_files import discover_context, select_context, read_context, write_context
from common.project_identity import checked_write, manage

root = Path.cwd() / "checkout"
root.mkdir()
heap = root / ".heap"
fails = TestCase().assertRaises
def git(*args):
    subprocess.run(["git", *args], cwd=root, check=True)
def initialize(project):
    for directory in (project.knowledge_root, project.state_root):
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
${body}
`,
        scripts,
      ],
      {
        cwd: home,
        env: { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1" },
        stdio: "pipe",
      },
    );
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

it("discovers only registered slots and retains identical and conflicting repository sources", () => {
  check(String.raw`
heap.mkdir()
(root / "docs").mkdir()
(root / "docs/AGENTS.md").write_bytes(b"same\r\n")
(root / "AGENTS.md").write_bytes(b"same\r\n")
(root / "README.md").touch()
rows = discover_context(root)
assert {r.kind for r in rows} == set(
    "AGENTS DESIGN ARCHITECTURE REQUIREMENTS SPEC PLAN TASKS SECURITY TESTING "
    "CONTRIBUTING DECISIONS MEMORY PROJECT WORKSPACE GLOSSARY ROADMAP".split())
a, b = [r for r in rows if r.available]
assert a.digest == b.digest and a.scope == "project" and b.scope == "docs"
assert not a.writable and not b.writable and not list(heap.iterdir())
assert read_context(root, "agents", "docs/AGENTS.md") == "same\r\n"
with fails(ValueError):
    read_context(root, "AGENTS", "repository")
with fails(ValueError):
    write_context(root, "AGENTS", "new")
with fails(ValueError):
    write_context(root, "AGENTS", "new", "AGENTS.md", expected=a)
shared = write_context(root, "AGENTS", "different", "shared")
assert shared.digest != a.digest and (heap / "context/AGENTS.md").read_text() == "different"
assert (root / "AGENTS.md").read_bytes() == b"same\r\n"
for bad in ("../PROJECT", "DESIGN.md", "/tmp/X", "README", ""):
    with fails(ValueError):
        write_context(root, bad, "bad")
with fails(ValueError):
    write_context(root, "PROJECT", "bad", "../PROJECT.md")
`);
});

it("reuses legacy private instructions, rejects ambiguous edits and isolates attached copies", () => {
  check(String.raw`
git("init", "-q")
native = root / "AGENTS.md"
native.write_text("upstream")
git("add", "AGENTS.md")
protected = [native, root / ".git/index", root / ".git/info/exclude"]
before = [p.read_bytes() for p in protected]
project = manage("register", cwd=root)
other = root.parent / "second"
other.mkdir()
copy = manage("attach", project.project_id, cwd=other)
with checked_write(project, root):
    private_runtime.bind(project)
    initialize(project)
    legacy = project.knowledge_root / "AGENTS.md"
    legacy.write_text("legacy")
    assert read_context(root, "AGENTS", "repository") == "upstream"
    with fails(ValueError):
        write_context(root, "AGENTS", "new", "private")
    old = select_context(root, "AGENTS", "private")
    with fails(ValueError):
        write_context(root, "AGENTS", "new", expected=old)
    write_context(root, "AGENTS", "edited", "private", expected=old)
    assert legacy.read_text() == "edited" and not (project.knowledge_root / "context").exists()
    write_context(root, "project", "共享")
    write_context(root, "WORKSPACE", "docs")
    assert (project.state_root / "context/WORKSPACE.md").read_text() == "docs"
    assert not (project.knowledge_root / "context/WORKSPACE.md").exists()
    (project.knowledge_root / "context/AGENTS.md").write_text("second")
    with fails(ValueError):
        read_context(root, "AGENTS", "private")
    assert read_context(root, "AGENTS", ".heap/AGENTS.md") == "edited"
    with fails(ValueError):
        write_context(other, "PROJECT", "wrong")
with checked_write(copy, other):
    private_runtime.bind(copy)
    initialize(copy)
    assert read_context(other, "PROJECT") == "共享"
    with fails(ValueError):
        read_context(other, "WORKSPACE")
    write_context(other, "WORKSPACE", "dev")
    assert (copy.state_root / "context/WORKSPACE.md").read_text() == "dev"
assert [p.read_bytes() for p in protected] == before
assert not heap.exists() and not list(other.iterdir())
manage("detach", cwd=other)
with fails(ValueError):
    read_context(other, "PROJECT")
`);
});

it("requires ignored and untracked Shared workspace storage", () => {
  check(String.raw`
heap.mkdir()
git("init", "-q")
with fails(ValueError):
    write_context(root, "WORKSPACE", "private")
assert not list(heap.iterdir())
(heap / ".gitignore").write_text(".runtime/\n")
record = write_context(root, "workspace", "private")
target = heap / ".runtime/context/WORKSPACE.md"
assert target.read_text() == "private"
git("add", "-f", record.logical_path)
assert not select_context(root, "WORKSPACE").writable
with fails(ValueError):
    write_context(root, "WORKSPACE", "changed", expected=record)
assert target.read_text() == "private"
`);
});

it("rejects links, special files, nested repositories and invalid text without following them", () => {
  check(String.raw`
heap.mkdir()
outside = root.parent / "outside"
outside.mkdir()
secret = outside / "PROJECT.md"
secret.write_text("untouched")
folder = heap / "context"
folder.symlink_to(outside)
def denied():
    record = next(r for r in discover_context(root, "PROJECT") if r.source == "shared")
    assert record.status == "unreadable" and not record.writable
    with fails(ValueError):
        read_context(root, "PROJECT")
    with fails(ValueError):
        write_context(root, "PROJECT", "overwrite", "shared")
denied()
folder.unlink()
folder.mkdir()
target = folder / "PROJECT.md"
target.symlink_to(secret)
denied()
target.unlink()
os.link(secret, target)
denied()
target.unlink()
os.mkfifo(target)
denied()
target.unlink()
target.mkdir()
denied()
target.rmdir()
for data in (b"\xff", b"\0", b"x" * (files.MAX_BYTES + 1)):
    target.write_bytes(data)
    denied()
target.write_text("nested")
(folder / ".git").mkdir()
denied()
assert secret.read_text() == "untouched"
`);
});

it("refuses stale snapshots and cleans staging files on failed publication", () => {
  check(String.raw`
heap.mkdir()
first = write_context(root, "MEMORY", "first")
target = heap / "context/MEMORY.md"
target.write_text("external")
with fails(ValueError):
    write_context(root, "MEMORY", "mine", expected=first)
reviewed = select_context(root, "MEMORY")
with patch.object(os, "replace", side_effect=OSError("publish failed")), fails(OSError):
    write_context(root, "MEMORY", "mine", expected=reviewed)
assert target.read_text() == "external"
def race(*args, **kwargs):
    (target.parent / "PLAN.md").write_text("concurrent")
    return link(*args, **kwargs)
link = os.link
with patch.object(os, "link", race), fails(FileExistsError):
    write_context(root, "PLAN", "mine")
assert read_context(root, "PLAN") == "concurrent"
assert sorted(p.name for p in target.parent.iterdir()) == ["MEMORY.md", "PLAN.md"]
`);
});
