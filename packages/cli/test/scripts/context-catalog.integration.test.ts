import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, it } from "vitest";

let home: string;
let root: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-catalog-"));
  root = path.join(home, "checkout");
  fs.cpSync(
    path.resolve(__dirname, "../../src/templates/trellis/scripts"),
    path.join(root, ".heap/scripts"),
    { recursive: true },
  );
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function verify(script: string): void {
  execFileSync(
    "python3",
    [
      "-B",
      "-c",
      `
import json
import os
import sys
from pathlib import Path
from unittest import TestCase

sys.path.insert(0, ".heap/scripts")
from common.context_catalog import catalog, show
root = Path.cwd()
check = TestCase()

def put(name, text):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode())
    return path

${script}
`,
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        HEAP_CONTEXT_ID: "catalog-test",
      },
    },
  );
}

it("round-trips all document types and preserves duplicate sources and bytes", () => {
  verify(`
types = """PROJECT WORKSPACE AGENTS DESIGN ARCHITECTURE REQUIREMENTS SPEC PLAN
TASKS SECURITY TESTING CONTRIBUTING DECISIONS MEMORY GLOSSARY ROADMAP""".split()
for kind in types:
    prefix = ".heap/.runtime/context/" if kind == "WORKSPACE" else ""
    put(prefix + kind + ".md", kind + " 数据\\r\\n").chmod(0o444)
put("docs/DESIGN.md", "different")
put(".heap/context/SECURITY.md", "SECURITY 数据\\r\\n")
before = set(root.rglob("*"))
rows = catalog(root)
check.assertEqual(rows, catalog(root))
check.assertEqual({r.kind for r in rows}, set(types))
check.assertEqual({r.kind for r in rows if r.source == "derived"}, {"SPEC","PLAN","TASKS"})
for row in rows:
    if row.source == "derived":
        check.assertFalse(row.writable)
        check.assertEqual(show(root, row.kind.lower()), show(root, row.kind, row.logical_path))
    elif row.scope != "docs":
        check.assertEqual(show(root, row.kind.lower(), row.logical_path), row.kind + " 数据\\r\\n")
        check.assertEqual((root / row.logical_path).read_bytes(), (row.kind + " 数据\\r\\n").encode())
check.assertEqual(show(root, "design", "docs/DESIGN.md"), "different")
with check.assertRaisesRegex(ValueError, "Ambiguous"):
    show(root, "design")
check.assertEqual(len(catalog(root, "Security")), 2)
check.assertEqual(set(root.rglob("*")), before)
`);
});

it("rebuilds the indexes from live knowledge and only the matching session", () => {
  verify(`
put(".heap/spec/cli/backend/index.md", "spec")
put(".heap/mainline.md", "stage")
put("TASKS.md", "handwritten")
task = ".heap/tasks/feature"
data = put(task + "/task.json", json.dumps(dict(title="First", status="planning")))
put(".heap/tasks/archive/old/task.json", '{"title":"Archived"}')
for doc in ("prd.md", "design.md", "implement.md"):
    put(task + "/" + doc, "task only")
put(".heap/.runtime/sessions/catalog-test.json", json.dumps(dict(current_task=task)))
check.assertIn(".heap/spec/cli/backend/index.md", show(root, "spec"))
plan = show(root, "Plan", "derived")
for ref in (".heap/mainline.md", task + "/prd.md", task + "/design.md", task + "/implement.md"):
    check.assertIn(ref, plan)
check.assertEqual(catalog(root, "design"), [])
os.environ["HEAP_CONTEXT_ID"] = "other"
check.assertNotIn(task, show(root, "PLAN"))
check.assertIn("[planning] First", show(root, "tasks"))
data.write_text('{"title":"Second","status":"in_progress"}')
live = show(root, "Tasks", "derived")
check.assertIn("[in_progress] Second", live)
check.assertNotIn("Archived", live)
check.assertEqual(show(root, "tasks", "repository"), "handwritten")
data.unlink()
check.assertNotIn("Second", show(root, "tasks"))
`);
});

it("reports oversized files and excludes missing files and linked task records", () => {
  verify(`
put("TESTING.md", "x" * (1024 * 1024 + 1))
row, = catalog(root, "testing")
check.assertEqual(row.status, "unreadable")
with check.assertRaises(ValueError):
    show(root, "testing")
with check.assertRaises(ValueError):
    show(root, "../spec", "derived")
with check.assertRaises(ValueError):
    show(root, "glossary")
if os.name == "posix":
    tasks = root / ".heap/tasks"
    tasks.mkdir()
    put("outside/task.json", '{"title":"secret"}')
    (tasks / "link").symlink_to(root / "outside")
    check.assertNotIn("secret", show(root, "tasks"))
`);
});

it("leaves sparse exclusions, the index and absent root files untouched", () => {
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
  git("init", "-q");
  fs.mkdirSync(path.join(root, "docs"));
  fs.writeFileSync(path.join(root, "docs/ROADMAP.md"), "visible");
  fs.writeFileSync(path.join(root, "ROADMAP.md"), "hidden");
  git("add", "docs", "ROADMAP.md");
  git(
    "-c",
    "user.name=test",
    "-c",
    "user.email=test@example.org",
    "commit",
    "-qm",
    "base",
  );
  git("sparse-checkout", "set", "--no-cone", "/docs/");
  verify(`
files = [root / ".git" / f for f in ("index", "info/sparse-checkout", "info/exclude")]
before = [p.read_bytes() for p in files]
check.assertFalse((root / "ROADMAP.md").exists())
check.assertEqual([r.logical_path for r in catalog(root, "roadmap")], ["docs/ROADMAP.md"])
check.assertEqual(show(root, "roadmap"), "visible")
check.assertFalse((root / "ROADMAP.md").exists())
check.assertEqual([p.read_bytes() for p in files], before)
`);
});
