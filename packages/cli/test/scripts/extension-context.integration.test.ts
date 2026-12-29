import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseExtensionContextDescriptor } from "../../src/extensions/content.js";

const scripts = path.resolve("src/templates/trellis/scripts");

interface Workspace {
  home: string;
  root: string;
}

function withWorkspace(
  body: (workspace: Workspace) => void,
  options: { heap?: boolean } = {},
): void {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-extension-context-"));
  const root = path.join(home, "business");
  fs.mkdirSync(root, { recursive: true });
  if (options.heap !== false) {
    fs.mkdirSync(path.join(root, ".heap"), { recursive: true });
  }
  try {
    body({ home, root });
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

function env(home: string): NodeJS.ProcessEnv {
  return {
    HOME: home,
    USERPROFILE: home,
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: "1",
    PYTHONDONTWRITEBYTECODE: "1",
    NO_COLOR: "1",
  };
}

function runPython(workspace: Workspace, body: string): void {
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
from common import private_runtime
from common.context_files import (
    CONTEXT_TYPES, discover_context, discover_extension_context,
    read_extension_context, read_context, write_context,
)
from common.context_catalog import catalog, show
root = Path.cwd()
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
      cwd: workspace.root,
      env: env(workspace.home),
      stdio: "pipe",
    },
  );
}

function cli(
  workspace: Workspace,
  args: string[],
): { status: number; stdout: string; stderr: string } {
  const result = spawnSync(
    "python3",
    ["-IS", path.join(scripts, "heap.py"), "--distribution", ...args],
    {
      cwd: workspace.root,
      env: env(workspace.home),
      encoding: "utf8",
    },
  );
  return {
    status: result.status ?? -1,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function writeSharedDescriptor(root: string, body: string): void {
  const directory = path.join(root, ".heap", "context-types");
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, "adr.json"), body);
}

describe("extension context discovery", () => {
  it("handles zero, one, and multiple live matches with explicit selection", () => {
    withWorkspace((workspace) => {
      writeSharedDescriptor(
        workspace.root,
        '{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}',
      );
      const zeroList = cli(workspace, ["context", "list", "adr"]);
      expect(zeroList.status).toBe(0);
      expect(zeroList.stdout).toContain("unmatched");
      expect(zeroList.stdout).toContain("read-only");
      expect(zeroList.stdout).toContain("docs/adr/*.md");
      expect(zeroList.stdout).not.toContain("Create with heap context add");
      const zeroDoctor = cli(workspace, ["context", "doctor", "adr"]);
      expect(zeroDoctor.status).toBe(0);
      expect(zeroDoctor.stdout).toContain("unmatched");
      expect(zeroDoctor.stdout).toContain("read-only");
      expect(zeroDoctor.stdout).toContain("docs/adr/*.md");
      expect(zeroDoctor.stdout).not.toContain("Create with heap context add");
      const zeroAll = cli(workspace, ["context", "list"]);
      expect(zeroAll.status).toBe(0);
      expect(zeroAll.stdout).toContain("adr");
      expect(zeroAll.stdout).toContain("docs/adr/*.md");
      expect(zeroAll.stdout).not.toContain("Create with heap context add");
      const emptyShow = cli(workspace, ["context", "show", "adr"]);
      expect(emptyShow.status).toBe(1);
      expect(emptyShow.stderr).toContain("No matching context source");

      const adr = path.join(workspace.root, "docs", "adr");
      fs.mkdirSync(adr, { recursive: true });
      fs.writeFileSync(path.join(adr, "001.md"), "first");
      const single = cli(workspace, ["context", "show", "adr"]);
      expect(single.status).toBe(0);
      expect(single.stdout).toBe("first");
      expect(fs.existsSync(path.join(workspace.root, ".heap", "context"))).toBe(false);

      fs.writeFileSync(path.join(adr, "001.md"), "edited live");
      expect(cli(workspace, ["context", "show", "adr"]).stdout).toBe("edited live");

      fs.writeFileSync(path.join(adr, "002.md"), "second");
      const ambiguous = cli(workspace, ["context", "show", "adr"]);
      expect(ambiguous.status).toBe(1);
      expect(ambiguous.stderr).toContain("Ambiguous context");
      expect(ambiguous.stderr).toContain("docs/adr/001.md");
      expect(ambiguous.stderr).toContain("docs/adr/002.md");

      const listed = cli(workspace, ["context", "list", "adr"]);
      expect(listed.status).toBe(0);
      expect(listed.stdout.indexOf("docs/adr/001.md")).toBeLessThan(
        listed.stdout.indexOf("docs/adr/002.md"),
      );
      expect(cli(workspace, ["context", "show", "adr", "--source", "docs/adr/002.md"]).stdout)
        .toBe("second");
      expect(cli(workspace, ["context", "doctor", "adr"]).stdout).toContain("different");
      expect(fs.readdirSync(adr).sort()).toEqual(["001.md", "002.md"]);
    });
  });

  it("rejects strict descriptor violations and isolates a corrupt type", () => {
    withWorkspace((workspace) => {
      runPython(
        workspace,
        String.raw`
types = root / ".heap/context-types"
types.mkdir()
files = root / "docs"
files.mkdir()
(files / "adr").mkdir()
(files / "adr/ok.md").write_text("ok")
descriptor = types / "adr.json"
invalid = [
    b'{"schema":1,"schema":1,"name":"adr","paths":["docs/adr/*.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/adr/*.md"],"extra":true}',
    b'{"schema":1,"name":"adr"}',
    b'{"schema":2,"name":"adr","paths":["docs/adr/*.md"]}',
    b'{"schema":true,"name":"adr","paths":["docs/adr/*.md"]}',
    b'{"schema":1,"name":"rules","paths":["docs/adr/*.md"]}',
    b'{"schema":1,"name":"ADR","paths":["docs/adr/*.md"]}',
    b'{"schema":1,"name":"project","paths":["docs/adr/*.md"]}',
    b'{"schema":1,"name":"derived","paths":["docs/adr/*.md"]}',
    b'{"schema":1,"name":"con","paths":["docs/adr/*.md"]}',
    b'\xff',
    b'\xef\xbb\xbf{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}',
    b'{"schema":1,"name":"adr","paths":[]}',
    b'{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}   ' + b" " * 17000,
    b'{"schema":1,"name":"adr","paths":["docs/adr/ok.md","docs/adr/ok.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/adr/ok.md","DOCS/adr/ok.md"]}',
    b'{"schema":1,"name":"adr","paths":["../x.md"]}',
    b'{"schema":1,"name":"adr","paths":["/abs.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs\\\\adr\\\\x.md"]}',
    b'{"schema":1,"name":"adr","paths":["C:/x.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs//x.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/./x.md"]}',
    b'{"schema":1,"name":"adr","paths":[".hidden/x.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/.hidden/x.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/.git/x.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/node_modules/x.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/CON.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/a./b.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/AGENTS.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/CLAUDE.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/GEMINI.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/PROJECT.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/README.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/adr/*.MD"]}',
    b'{"schema":1,"name":"adr","paths":["*.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/**/*.md"]}',
    b'{"schema":1,"name":"adr","paths":["docs/adr/*.txt"]}',
    b'{"schema":1,"name":"adr","paths":["docs/adr/a.txt"]}',
    b'{"schema":1,"name":"adr","paths":["docs/adr/"]}',
    '{"schema":1,"name":"adr","paths":["docs/é.md"]}'.encode(),
    ('{"schema":1,"name":"adr","paths":["docs/' + "a" * 253 + '.md"]}').encode(),
    ('{"schema":1,"name":"adr","paths":[' + ",".join(
        f'"docs/adr/{i:02}.md"' for i in range(17)) + ']}').encode(),
]
for index, data in enumerate(invalid):
    descriptor.write_bytes(data)
    with fails(ValueError):
        read_extension_context(root, "adr")
    rows = discover_extension_context(root, "adr")
    assert rows and all(row.status == "unreadable" for row in rows), index
    assert descriptor.read_bytes() == data

descriptor.write_text('{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}')
(types / "rules.json").write_bytes(b'{"schema":')
rows = discover_extension_context(root, "adr")
assert [row.logical_path for row in rows if row.available] == ["docs/adr/ok.md"]
assert read_extension_context(root, "adr", "docs/adr/ok.md") == "ok"
bad = discover_extension_context(root, "rules")
assert len(bad) == 1 and bad[0].status == "unreadable"
assert (types / "rules.json").read_bytes() == b'{"schema":'
assert {row.kind for row in discover_context(root)} == set(CONTEXT_TYPES)
assert "adr" not in {row.kind.lower() for row in discover_context(root)}
`,
      );
      expect(cli(workspace, ["context", "list", "adr"]).stdout).toContain("docs/adr/ok.md");
      const doctor = cli(workspace, ["context", "doctor"]);
      expect(doctor.status).toBe(0);
      expect(doctor.stdout).toContain("rules");
      expect(doctor.stdout).toContain("unreadable");
      expect(doctor.stdout).toContain("Invalid context descriptor");
      const showBad = cli(workspace, ["context", "show", "rules"]);
      expect(showBad.status).toBe(1);
      expect(showBad.stderr).toContain("Invalid context descriptor");
      expect(fs.readFileSync(path.join(workspace.root, ".heap", "context-types", "rules.json"), "utf8"))
        .toBe('{"schema":');
    });
  });

  it("rejects unsafe matches and reports every runtime limit explicitly", () => {
    withWorkspace((workspace) => {
      runPython(
        workspace,
        String.raw`
types = root / ".heap/context-types"
types.mkdir()
adr = root / "docs/adr"
adr.mkdir(parents=True)
(adr / "b.md").write_text("b")
(adr / "a.md").write_text("a")
(adr / ".hidden.md").write_text("hidden")
(adr / "bad name.md").write_text("space")
(adr / "CLAUDE.md").write_text("native")
(adr / "AGENTS.md").write_text("native")
(adr / "PROJECT.md").write_text("builtin")
(adr / "skip.txt").write_text("text")
(adr / "nested").mkdir()
(adr / "nested/deep.md").write_text("deep")
outside = root.parent / "outside"
outside.mkdir()
(outside / "secret.md").write_text("SECRET")
(adr / "link.md").symlink_to(outside / "secret.md")
(types / "adr.json").write_text('{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}')
rows = discover_extension_context(root, "adr")
assert [row.logical_path for row in rows if row.available] == [
    "docs/adr/a.md", "docs/adr/b.md"]
with fails(ValueError):
    read_extension_context(root, "adr", "docs/adr/link.md")
assert "SECRET" not in "".join(row.error or "" for row in rows)

linked = root / "docs/linked"
(adr / "unused").mkdir()
linked.symlink_to(outside)
(types / "adr.json").write_text('{"schema":1,"name":"adr","paths":["docs/linked/*.md"]}')
bad = discover_extension_context(root, "adr")
assert len(bad) == 1 and bad[0].status == "unreadable" and "symlink" in (bad[0].error or "").lower()
assert not any(row.available for row in bad)

(adr / "big.md").write_bytes(b"x" * (1024 * 1024 + 1))
(types / "adr.json").write_text('{"schema":1,"name":"adr","paths":["docs/adr/big.md"]}')
big = discover_extension_context(root, "adr")
assert len(big) == 1 and big[0].status == "unreadable"
assert "1 MiB" in (big[0].error or "") or "1048576" in (big[0].error or "")
with fails(ValueError):
    read_extension_context(root, "adr")

many = root / "docs/many"
many.mkdir(parents=True)
for index in range(33):
    (many / f"{index:02}.md").write_text(str(index))
(types / "adr.json").write_text('{"schema":1,"name":"adr","paths":["docs/many/*.md"]}')
limit = discover_extension_context(root, "adr")
assert len(limit) == 1 and limit[0].status == "unreadable"
assert "match limit exceeded (32" in (limit[0].error or "")

wide = root / "docs/wide"
wide.mkdir(parents=True)
for index in range(513):
    (wide / f"f{index:04}.md").touch()
(types / "adr.json").write_text('{"schema":1,"name":"adr","paths":["docs/wide/*.md"]}')
scan = discover_extension_context(root, "adr")
assert len(scan) == 1 and scan[0].status == "unreadable"
assert "scan limit exceeded (512" in (scan[0].error or "")

for name, count in (("r1", 16), ("r2", 16), ("r3", 1)):
    paths = [f"docs/rules/{name}-{index}.md" for index in range(count)]
    (types / f"{name}.json").write_text(
        '{"schema":1,"name":"' + name + '","paths":[' + ",".join(
            '"' + item + '"' for item in paths) + "]}")
rules = root / "docs/rules"
rules.mkdir(parents=True)
rules.joinpath("r3-0.md").write_text("late")
all_rows = discover_extension_context(root, None)
r3 = [row for row in all_rows if row.kind == "r3"]
assert len(r3) == 1 and r3[0].status == "unreadable"
assert "rule limit exceeded (32" in (r3[0].error or "")
assert "docs/rules/r3-0.md" not in [row.logical_path for row in all_rows if row.available]

cased = root / "docs/case"
cased.mkdir(parents=True)
(cased / "A.md").write_text("upper")
(cased / "a.md").write_text("lower")
(types / "adr.json").write_text(
    '{"schema":1,"name":"adr","paths":["docs/case/*.md","docs/case/a.md"]}')
rows = discover_extension_context(root, "adr")
assert [row.logical_path for row in rows if row.available] == [
    "docs/case/A.md", "docs/case/a.md"]
with fails(ValueError):
    read_extension_context(root, "adr")
assert read_extension_context(root, "adr", "docs/case/A.md") == "upper"
assert read_extension_context(root, "adr", "docs/case/a.md") == "lower"
`,
      );
      writeSharedDescriptor(
        workspace.root,
        '{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}',
      );
      const doctor = cli(workspace, ["context", "doctor"]);
      expect(doctor.status).toBe(0);
      expect(doctor.stdout).toContain("r3");
      expect(doctor.stdout).toContain("rule limit exceeded (32");
      expect(cli(workspace, ["context", "show", "adr"]).status).toBe(1);
    });
  });

  it("keeps startup, built-in discovery, and writes isolated from extension rules", () => {
    withWorkspace((workspace) => {
      runPython(
        workspace,
        String.raw`
types = root / ".heap/context-types"
types.mkdir()
adr = root / "docs/adr"
adr.mkdir(parents=True)
(adr / "secret.md").write_text("CUSTOM ADR SECRET")
(types / "adr.json").write_text('{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}')
(types / "rules.json").write_text('{"schema":1,"name":"rules","paths":["docs/adr/*.md"]}')
from common.context_summary import render_context_summary
summary = render_context_summary(root)
assert "CUSTOM ADR SECRET" not in summary
assert "adr" not in summary.lower()
builtins = discover_context(root)
assert {row.kind for row in builtins} == set(CONTEXT_TYPES)
for kind in ("adr", "rules"):
    with fails(ValueError):
        discover_context(root, kind)
    with fails(ValueError):
        write_context(root, kind, "mutated")
    with fails(ValueError):
        read_context(root, kind)
assert sorted(path.name for path in types.iterdir()) == ["adr.json", "rules.json"]
assert not (root / ".heap/context").exists()
`,
      );
      const add = cli(workspace, ["context", "add", "adr", "--text", "mutated"]);
      expect(add.status).toBe(2);
      expect(fs.existsSync(path.join(workspace.root, ".heap", "context"))).toBe(false);
      const startup = cli(workspace, ["context", "--mode", "startup"]);
      expect(startup.status).toBe(0);
      expect(startup.stdout).not.toContain("CUSTOM ADR SECRET");
      expect(startup.stdout).not.toContain("docs/adr/secret.md");
    });
  });

  it("bounds descriptor directory scans and sanitizes filenames in diagnostics", () => {
    withWorkspace((workspace) => {
      const directory = path.join(workspace.root, ".heap", "context-types");
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(
        path.join(directory, "adr.json"),
        '{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}',
      );
      for (let index = 0; index < 512; index += 1) {
        fs.writeFileSync(path.join(directory, `f${index}.txt`), "");
      }
      const listed = cli(workspace, ["context", "list", "adr"]);
      expect(listed.status).toBe(0);
      expect(listed.stdout).toContain("read-only");
      const doctor = cli(workspace, ["context", "doctor", "adr"]);
      expect(doctor.status).toBe(0);
      expect(doctor.stdout).toContain("scan limit exceeded (512");
      expect(fs.existsSync(path.join(directory, "adr.json"))).toBe(true);
    });
    withWorkspace((workspace) => {
      const directory = path.join(workspace.root, ".heap", "context-types");
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(path.join(directory, "evil\u001b[31m.json"), "{}");
      const doctor = cli(workspace, ["context", "doctor"]);
      expect(doctor.status).toBe(0);
      expect(doctor.stdout).not.toContain("\u001b");
      expect(doctor.stdout).toContain("evil");
    });
  });

  it("keeps TypeScript and Python descriptor validation aligned", () => {
    const cases: { expected: string; text: string; valid: boolean }[] = [
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}',
        valid: true,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/adr/A.md","docs/adr/z.md"]}',
        valid: true,
      },
      {
        expected: "project",
        text: '{"schema":1,"name":"project","paths":["docs/adr/*.md"]}',
        valid: false,
      },
      {
        expected: "derived",
        text: '{"schema":1,"name":"derived","paths":["docs/adr/*.md"]}',
        valid: false,
      },
      {
        expected: "common",
        text: '{"schema":1,"name":"common","paths":["docs/adr/*.md"]}',
        valid: false,
      },
      {
        expected: "con",
        text: '{"schema":1,"name":"con","paths":["docs/adr/*.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"schema":1,"name":"adr","paths":["docs/adr/*.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/adr/*.md"],"extra":true}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/AGENTS.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/CLAUDE.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/PROJECT.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/node_modules/x.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/.hidden/x.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/CON.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/a./x.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/x.txt"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["../x.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/**/*.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["*.md"]}',
        valid: false,
      },
      {
        expected: "adr",
        text: '{"schema":1,"name":"adr","paths":["docs/adr/*.MD"]}',
        valid: false,
      },
    ];
    const tsAccepted = cases.map((item) => {
      try {
        parseExtensionContextDescriptor(
          item.text,
          item.expected,
          "cross-language regression",
        );
        return true;
      } catch {
        return false;
      }
    });
    const pythonAccepted = JSON.parse(
      execFileSync(
        "python3",
        [
          "-ISB",
          "-c",
          `
import json, sys
sys.path.insert(0, sys.argv[1])
from common.context_files import _parse_extension_descriptor
cases = json.loads(sys.argv[2])
results = []
for item in cases:
    try:
        _parse_extension_descriptor(item["text"].encode("utf-8"), item["expected"])
        results.append(True)
    except (OSError, ValueError, RecursionError):
        results.append(False)
print(json.dumps(results))
`,
          scripts,
          JSON.stringify(cases),
        ],
        {
          env: {
            HOME: os.tmpdir(),
            PATH: process.env.PATH,
            PYTHONDONTWRITEBYTECODE: "1",
          },
        },
      ).toString(),
    ) as boolean[];
    expect(pythonAccepted).toEqual(tsAccepted);
    expect(tsAccepted).toEqual(cases.map((item) => item.valid));
  });

  it("keeps Private descriptors in the external knowledge root and docs in the business root", () => {
    withWorkspace((workspace) => {
      runPython(
        workspace,
        String.raw`
git("init", "-q")
from common.project_identity import checked_write, manage
project = manage("register", cwd=root)
with checked_write(project, root):
    private_runtime.bind(project)
    initialize(project)
    types = project.knowledge_root / "context-types"
    types.mkdir()
    adr = root / "docs/adr"
    adr.mkdir(parents=True)
    (adr / "001.md").write_text("private doc")
    (types / "adr.json").write_text('{"schema":1,"name":"adr","paths":["docs/adr/*.md"]}')
    rows = discover_extension_context(root, "adr")
    assert [row.logical_path for row in rows if row.available] == ["docs/adr/001.md"]
    assert read_extension_context(root, "adr", "docs/adr/001.md") == "private doc"
    assert not (root / ".heap/context-types").exists()
    assert not (project.knowledge_root / "docs").exists()
    assert sorted(path.name for path in project.knowledge_root.iterdir()
                  if path.name == "context-types") == ["context-types"]
`,
      );
      const listed = cli(workspace, ["context", "list", "adr"]);
      expect(listed.status).toBe(0);
      expect(listed.stdout).toContain("docs/adr/001.md");
      expect(cli(workspace, ["context", "show", "adr", "--source", "docs/adr/001.md"]).stdout)
        .toBe("private doc");
      expect(fs.existsSync(path.join(workspace.root, ".heap", "context-types"))).toBe(false);
    }, { heap: false });
  });
});
