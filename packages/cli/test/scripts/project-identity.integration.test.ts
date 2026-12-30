import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { isRuntimeCommand } from "../../src/cli/runtime.js";

const entry = path.resolve("src/templates/trellis/scripts/heap.py");
let home: string;
let root: string;
let env: NodeJS.ProcessEnv;

beforeEach(() => {
  home = fs.mkdtempSync("/tmp/heap-identity-");
  root = path.join(home, "secret project");
  fs.mkdirSync(root);
  env = { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1" };
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function git(cwd: string, ...args: string[]) {
  execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args],
    { cwd, env },
  );
}

function run(cwd: string, ...args: string[]) {
  return spawnSync("python3", ["-IS", entry, "--distribution", ...args], {
    cwd,
    env,
    encoding: "utf8",
  });
}

function json(cwd: string, ...args: string[]) {
  const result = run(cwd, ...args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as Record<string, string>;
}

it("probes read-only and distinguishes local modes without loading project code", () => {
  expect(["probe", "project", "config"].every(isRuntimeCommand)).toBe(true);
  fs.writeFileSync(path.join(root, "json.py"), "raise SystemExit(77)");
  expect(json(root, "probe").status).toBe("unmanaged");
  expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
  const local = path.join(root, ".heap");
  fs.mkdirSync(local);
  expect(json(root, "probe").status).toBe("shared");
  fs.writeFileSync(path.join(local, ".private"), "");
  expect(json(root, "probe").status).toBe("legacy-private");
  expect(run(root, "project", "register").status).toBe(1);
});

it("offers conditional, read-only recovery for unmanaged startup", () => {
  const canonical = run(root, "context", "--mode", "startup");
  expect(canonical.status).toBe(1);
  expect(canonical.stdout).toBe("");
  expect(canonical.stderr).toMatch(
    /^heap: No \.heap project found \(unmanaged\)\. Check heap probe\./,
  );
  expect(canonical.stderr).not.toContain(root);
  const lines = canonical.stderr.trimEnd().split("\n");
  expect(lines[1]).toMatch(
    /no fresh.*host hint.*this directory.*this turn.*stop.*do not ask/i,
  );
  expect(lines[2]).toMatch(/^otherwise\b.*user.*this query/i);
  expect(lines.slice(2).join(" ")).toMatch(/ask once and wait/i);
  expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(
    100,
  );
  for (const args of [
    ["-m", "startup"],
    ["--mode=startup"],
    ["-mstartup"],
    ["-m=startup"],
  ]) {
    const result = run(root, "context", ...args);
    expect(result.status).toBe(canonical.status);
    expect(result.stdout).toBe(canonical.stdout);
    expect(result.stderr).toBe(canonical.stderr);
  }
  expect(fs.readdirSync(root)).toEqual([]);
  expect(fs.readdirSync(home)).toEqual([path.basename(root)]);
});

it("keeps non-startup and machine-readable unmanaged results unchanged", () => {
  for (const args of [
    ["context"],
    ["context", "--mode", "phase"],
    ["context", "--mode", "startup", "--json"],
    ["context", "-j", "-m", "startup"],
    ["context", "-m=startup", "--json"],
    ["context", "add", "project", "--mode", "startup"],
    ["context", "edit", "project", "--mode", "startup"],
    ["context", "--mode", "startup", "--mode", "default"],
    ["task", "list"],
  ]) {
    const result = run(root, ...args);
    expect(result.status, args.join(" ")).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe(
      "heap: No .heap project found (unmanaged). Check heap probe.\n",
    );
  }
  const minimal = run(
    root,
    "context",
    "--minimal",
    "--json",
    "--host",
    "codex",
    "--session",
    "other",
  );
  expect(minimal.status).toBe(0);
  expect(minimal.stderr).toBe("");
  expect(JSON.parse(minimal.stdout)).toEqual({
    status: "unmanaged",
    bound: false,
    phase: "no_task",
  });
  expect(fs.readdirSync(root)).toEqual([]);
  expect(fs.readdirSync(home)).toEqual([path.basename(root)]);
});

it("keeps conflicting and unavailable identities on their existing error paths", () => {
  const marker = path.join(root, ".git/heap/project-id");
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, "unregistered-private-identity");
  const conflict = run(root, "context", "--mode", "startup");
  expect(conflict.status).toBe(1);
  expect(conflict.stderr).toBe(
    "heap: No .heap project found (conflict). Check heap probe.\n",
  );

  const registry = path.join(home, ".heap/registry.json");
  fs.mkdirSync(path.dirname(registry), { mode: 0o700 });
  fs.writeFileSync(registry, "invalid registry", { mode: 0o600 });
  const unavailable = run(root, "context", "--mode", "startup");
  expect(unavailable.status).toBe(1);
  expect(unavailable.stderr).toBe(
    "heap: No .heap project found (unavailable). Check heap probe.\n",
  );
  expect(fs.readFileSync(registry, "utf8")).toBe("invalid registry");
});

it("does not infer a parent across empty or real Git boundaries or a copied identity", () => {
  git(root, "init", "-q");
  json(root, "project", "register", "--git-marker");
  const registry = path.join(home, ".heap/registry.json");
  const marker = path.join(root, ".git/heap/project-id");
  const beforeRegistry = fs.readFileSync(registry);
  const beforeMarker = fs.readFileSync(marker);
  const nested = path.join(root, "nested");
  fs.mkdirSync(nested);
  env.HEAP_CONTEXT_ID = "older-session";
  expect(json(nested, "probe").status).toBe("private");
  fs.mkdirSync(path.join(nested, ".git"), { mode: 0o555 });
  const emptyMarker = run(nested, "context", "--mode", "startup");
  fs.chmodSync(path.join(nested, ".git"), 0o755);
  git(nested, "init", "-q");
  env.HEAP_CONTEXT_ID = "different-session";
  const nestedRepo = run(nested, "context", "--mode", "startup");
  for (const result of [emptyMarker, nestedRepo]) {
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("(unmanaged)");
    expect(result.stderr).not.toContain(root);
    expect(result.stderr).not.toContain(beforeMarker.toString("utf8").trim());
  }
  const copy = path.join(home, "copy");
  fs.cpSync(root, copy, { recursive: true });
  const conflict = run(copy, "context", "--mode", "startup");
  expect(conflict.status).toBe(1);
  expect(conflict.stderr).toBe(
    "heap: No .heap project found (conflict). Check heap probe.\n",
  );
  expect(fs.readFileSync(registry)).toEqual(beforeRegistry);
  expect(fs.readFileSync(marker)).toEqual(beforeMarker);
});

it("relocates a read-only directory, rejects recreation and preserves detached knowledge", () => {
  fs.chmodSync(root, 0o555);
  const first = json(root, "project", "register");
  expect(fs.readdirSync(root)).toEqual([]);
  const moved = path.join(home, "moved");
  fs.renameSync(root, moved);
  expect(json(moved, "probe")).toMatchObject({
    relocated: true,
    project_id: first.project_id,
  });
  expect(json(moved, "project", "relocate").copy_id).toBe(first.copy_id);
  fs.rmdirSync(moved);
  fs.mkdirSync(moved);
  expect(json(moved, "probe")).toEqual({ status: "conflict" });
  const attached = json(moved, "project", "attach", first.project_id);
  expect(attached.copy_id).not.toBe(first.copy_id);
  expect(attached.knowledge_root).toBe(first.knowledge_root);
  json(moved, "project", "detach");
  expect(json(moved, "probe").status).toBe("unmanaged");
  expect(json(moved, "project", "list").projects).toEqual([
    { project_id: first.project_id, roots: [] },
  ]);
});

it("rejects copied and forged IDs, separates attached sessions and honors nested boundaries", () => {
  git(root, "init", "-q");
  const first = json(root, "project", "register", "--git-marker");
  const marker = ".git/heap/project-id";
  expect(fs.readFileSync(path.join(root, marker), "utf8").trim()).toBe(
    first.project_id,
  );
  const copy = path.join(home, "copy");
  fs.cpSync(root, copy, { recursive: true });
  expect(json(copy, "probe")).toEqual({ status: "conflict" });
  const second = json(copy, "project", "attach", first.project_id);
  expect(second.state_root).not.toBe(first.state_root);
  expect(second.knowledge_root).toBe(first.knowledge_root);
  const session = (id: string) =>
    json(copy, "probe", "--host", "codex", "--session", id).session_root;
  expect(session("../1")).not.toBe(session("2"));
  json(copy, "project", "detach");
  expect(fs.existsSync(path.join(copy, marker))).toBe(false);
  git(root, "init", "-q", "nested");
  const nested = path.join(root, "nested");
  expect(json(nested, "probe").status).toBe("unmanaged");
  fs.mkdirSync(path.join(nested, ".git/heap"));
  fs.writeFileSync(path.join(nested, marker), first.project_id);
  expect(json(nested, "probe")).toEqual({ status: "conflict" });
  fs.mkdirSync(path.join(root, ".heap"));
  expect(json(root, "probe")).toEqual({ status: "conflict" });
});

it("checks separate Git storage, linked worktrees, re-clones and swapped metadata", () => {
  git(root, "init", "-q", "--separate-git-dir", path.join(home, "meta"));
  git(root, "commit", "-q", "--allow-empty", "-m", "initial");
  const first = json(root, "project", "register", "--git-marker");
  const tree = path.join(home, "tree");
  git(root, "worktree", "add", "-q", tree);
  expect(json(tree, "probe").status).toBe("unmanaged");
  expect(
    json(tree, "project", "attach", first.project_id, "--git-marker").copy_id,
  ).not.toBe(first.copy_id);
  const clone = path.join(home, "clone");
  git(home, "clone", "-q", root, clone);
  expect(json(clone, "probe").status).toBe("unmanaged");
  json(clone, "project", "register");
  fs.renameSync(path.join(clone, ".git"), path.join(home, "previous"));
  git(clone, "init", "-q");
  expect(json(clone, "probe")).toEqual({ status: "conflict" });
  fs.renameSync(clone, path.join(home, "old"));
  git(home, "clone", "-q", root, clone);
  expect(json(clone, "probe")).toEqual({ status: "conflict" });
});

it("refuses linked paths and preserves a corrupt registry", () => {
  const first = json(root, "project", "register");
  fs.symlinkSync(root, path.join(home, ".heap/projects"));
  expect(json(root, "probe")).toEqual({ status: "unavailable" });
  fs.unlinkSync(path.join(home, ".heap/projects"));
  const file = path.join(home, ".heap/registry.json");
  fs.writeFileSync(file, '{"schema":1,"projects":{},"projects":{}}');
  expect(run(root, "project", "attach", first.project_id).status).toBe(1);
  expect(json(root, "probe")).toEqual({ status: "unavailable" });
  expect(fs.readFileSync(file, "utf8")).toContain('"projects":{},"projects"');
});

it("serializes concurrent registrations and rejects offline ambiguity and stale writes", () => {
  execFileSync(
    "python3",
    [
      "-ISB",
      "-c",
      `
import concurrent.futures, subprocess, sys
from pathlib import Path
sys.path.insert(0,str(Path(sys.argv[1]).parent))
from common.project_identity import probe, checked_write, manage
from common import identity_registry
def register(i):
    folder = Path.cwd()/str(i)
    folder.mkdir()
    subprocess.run([sys.executable,"-IS",sys.argv[1],"--distribution","project","register"],cwd=folder,check=True)
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    list(pool.map(register,range(6)))
assert len(identity_registry.load()) == 6
folder = Path.cwd()/"0"
before = probe(folder)
with checked_write(before,folder):
    pass
manage("detach",cwd=folder)
try:
    with checked_write(before,folder):
        raise AssertionError()
except ValueError:
    pass
from unittest.mock import patch
other = Path.cwd()/"1"
other.rename(folder/"moved")
with patch("common.project_identity.missing_on_same_device",side_effect=PermissionError):
    assert probe(folder/"moved").public()=={"status":"unavailable"}
with patch("common.project_identity.missing_on_same_device",return_value=False):
    assert probe(folder/"moved").public()=={"status":"conflict"}
`,
      entry,
    ],
    { cwd: root, env },
  );
});

it.each([true, false])(
  "rejects a copied gitfile without changing the original (marked=%s)",
  (marked) => {
    const meta = path.join(home, "meta");
    git(root, "init", "-q", "--separate-git-dir", meta);
    const first = json(
      root,
      "project",
      "register",
      ...(marked ? ["--git-marker"] : []),
    );
    const registry = path.join(home, ".heap/registry.json");
    const before = fs.readFileSync(registry);
    const copy = path.join(home, "copied");
    fs.cpSync(root, copy, { recursive: true });
    expect(json(copy, "probe")).toEqual({ status: "conflict" });
    for (const args of [
      ["attach", first.project_id],
      ["attach", first.project_id, "--git-marker"],
      ["register"],
      ["register", "--git-marker"],
      ["detach"],
    ]) {
      expect(run(copy, "project", ...args).status).toBe(1);
      expect(fs.readFileSync(registry)).toEqual(before);
    }
    const marker = path.join(meta, "heap/project-id");
    if (marked)
      expect(fs.readFileSync(marker, "utf8").trim()).toBe(first.project_id);
    else expect(fs.existsSync(marker)).toBe(false);
    expect(json(root, "probe")).toEqual(first);
    const moved = path.join(home, "renamed");
    fs.renameSync(root, moved);
    expect(json(moved, "project", "relocate").copy_id).toBe(first.copy_id);
  },
);

it("does not report an empty ancestor .git as a business root", () => {
  fs.mkdirSync(path.join(root, ".git"));
  const child = path.join(root, "ordinary");
  fs.mkdirSync(child);
  expect(json(child, "probe")).toEqual({ status: "unmanaged" });
  expect(json(child, "project", "register").business_root).toBe(child);
});

it.each(["gitdir", "commondir"])(
  "blocks private %s before discovery or writes",
  (kind) => {
    const knowledge = path.join(
      home,
      ".heap/projects/12345678-1234-4321-8123-123456789abc/knowledge",
    );
    fs.mkdirSync(knowledge, { recursive: true, mode: 0o700 });
    git(knowledge, "init", "-q");
    const meta = path.join(knowledge, ".git");
    if (kind === "gitdir") {
      fs.writeFileSync(path.join(root, ".git"), "gitdir: " + meta + "\n");
    } else {
      git(root, "init", "-q");
      fs.writeFileSync(path.join(root, ".git/commondir"), meta + "\n");
    }
    expect(json(root, "probe")).toEqual({ status: "unavailable" });
    expect(run(root, "project", "register", "--git-marker").status).toBe(1);
    expect(fs.existsSync(path.join(meta, "heap"))).toBe(false);
    expect(fs.existsSync(path.join(home, ".heap/registry.json"))).toBe(false);
  },
);

it("keeps the original marker when the registry directory becomes read-only", () => {
  git(root, "init", "-q");
  const original = json(root, "project", "register", "--git-marker");
  const base = path.join(home, ".heap");
  const before = fs.readFileSync(path.join(base, "registry.json"));
  fs.chmodSync(base, 0o500);
  try {
    expect(run(root, "project", "detach").status).toBe(1);
  } finally {
    fs.chmodSync(base, 0o700);
  }
  expect(fs.readFileSync(path.join(base, "registry.json"))).toEqual(before);
  expect(json(root, "probe")).toEqual(original);
});

it("rolls back creation, upgrade and detach on late registry failure", () => {
  git(root, "init", "-q");
  execFileSync(
    "python3",
    [
      "-ISB",
      "-c",
      `
import sys
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(sys.argv[1]).parent))
from common.project_identity import manage, probe
from common import identity_registry
marker = Path(".git/heap/project-id")
registry = Path.home()/".heap/registry.json"
def snapshot():
    return (registry.read_bytes() if registry.exists() else None,
            (marker.read_bytes(), marker.stat().st_ino) if marker.exists() else None, probe())
def fail(action):
    before = snapshot()
    with patch.object(identity_registry, "save", side_effect=OSError("full")) as save:
        try:
            manage(action, git_marker=action=="register")
        except OSError:
            pass
        else:
            raise AssertionError()
        save.assert_called_once()
    assert snapshot()==before
fail("register")
manage("register")
fail("register")
manage("register",git_marker=True)
fail("detach")
`,
      entry,
    ],
    { cwd: root, env },
  );
});

it("recognizes scriptless Shared HOME only outside private storage", () => {
  const base = path.join(home, ".heap");
  fs.mkdirSync(base, { mode: 0o700 });
  fs.writeFileSync(path.join(base, "workflow.md"), "offline");
  expect(json(home, "probe").status).toBe("unmanaged");
  fs.mkdirSync(path.join(base, "spec"));
  expect(json(home, "probe")).toEqual({
    status: "shared",
    business_root: home,
  });

  const registry = path.join(base, "registry.json");
  fs.writeFileSync(registry, '{"schema":1,"projects":{}}', { mode: 0o600 });
  expect(json(home, "probe").status).toBe("unmanaged");
  fs.unlinkSync(registry);
  const knowledge = path.join(base, "projects/example/knowledge");
  fs.mkdirSync(path.join(knowledge, "spec"), { recursive: true });
  fs.writeFileSync(path.join(knowledge, "workflow.md"), "private");
  expect(json(home, "probe").status).toBe("unmanaged");
  expect(json(knowledge, "probe")).toEqual({ status: "unmanaged" });
});
