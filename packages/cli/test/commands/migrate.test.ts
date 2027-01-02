import fs from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stageCreation } from "../../src/utils/migrate-publish.js";
import { migrate } from "../../src/commands/migrate.js";
import { localTemplates, receipt } from "../../src/utils/migrate-plan.js";
import { computeHash } from "../../src/utils/template-hash.js";
import { fingerprintPath, projectKey } from "../../src/utils/ablation-store.js";

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});

describe.skipIf(process.platform !== "linux")("explicit migration", () => {
  // Trellis 0.6.17 managed scripts (independent baseline sample from package init).
  const TRELLIS_0617_SCRIPTS = new Set([
    ".trellis/scripts/__init__.py",
    ".trellis/scripts/add_session.py",
    ".trellis/scripts/common/__init__.py",
    ".trellis/scripts/common/active_task.py",
    ".trellis/scripts/common/cli_adapter.py",
    ".trellis/scripts/common/config.py",
    ".trellis/scripts/common/developer.py",
    ".trellis/scripts/common/git.py",
    ".trellis/scripts/common/git_context.py",
    ".trellis/scripts/common/io.py",
    ".trellis/scripts/common/log.py",
    ".trellis/scripts/common/packages_context.py",
    ".trellis/scripts/common/paths.py",
    ".trellis/scripts/common/safe_commit.py",
    ".trellis/scripts/common/session_context.py",
    ".trellis/scripts/common/task_context.py",
    ".trellis/scripts/common/task_queue.py",
    ".trellis/scripts/common/task_store.py",
    ".trellis/scripts/common/task_utils.py",
    ".trellis/scripts/common/tasks.py",
    ".trellis/scripts/common/trellis_config.py",
    ".trellis/scripts/common/types.py",
    ".trellis/scripts/common/workflow_phase.py",
    ".trellis/scripts/get_context.py",
    ".trellis/scripts/get_developer.py",
    ".trellis/scripts/hooks/linear_sync.py",
    ".trellis/scripts/init_developer.py",
    ".trellis/scripts/task.py",
  ]);
  let tmp: string, root: string, state: string;
  const file = (name: string): string => path.join(root, name);
  const put = (name: string, text: string): void => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(file(name), text);
  };
  const read = (name: string): string => fs.readFileSync(file(name), "utf8");
  const task = ".trellis/scripts/task.py";
  const context = ".trellis/tasks/demo/implement.jsonl";
  const hook = ".codex/hooks/session-start.py";
  const session = ".trellis/.runtime/sessions/demo.json";
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "heap-migrate-"));
    root = path.join(tmp, "project");
    vi.spyOn(process, "cwd").mockReturnValue(root);
    vi.spyOn(os, "homedir").mockReturnValue(tmp);
    vi.stubEnv("TRELLIS_ABLATION_STATE_ROOT", path.join(tmp, "ablations"));
    put(".trellis/.version", "0.6.17");
    state = path.join(tmp, ".heap", "migrations", projectKey(root));
    const hashes: Record<string, string> = {};
    for (const [name, text] of localTemplates()) {
      if (name.startsWith(".trellis/scripts/") && !TRELLIS_0617_SCRIPTS.has(name))
        continue;
      if (!name.startsWith(".trellis/scripts/") && name !== hook) continue;
      const old =
        name === task || name === hook ? "raise Exception('legacy')" : text;
      put(name, old);
      hashes[name] = computeHash(old);
    }
    put(
      receipt,
      JSON.stringify({
        __version: 2,
        hashes,
        packageSpecRoots: [".trellis/spec/cli"],
      }),
    );
    put(
      context,
      '{"file":".trellis/spec/a.md","reason":".trellis/explanation"}\n',
    );
    put(session, '{"current_task":".trellis/tasks/demo"}');
    put(".trellis/tasks/archive/demo/check.jsonl", "historical .trellis/");
    put(".trellis/workspace/dev/log.md", "keep .trellis/");
    put(".trellis/config.yaml", "custom: true\n");
    put(".git/index", "unchanged");
    put(".codex/local", "private");
    fs.chmodSync(file(task), 0o751);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("preserves history, remaps active pointers, preflights all conflicts and restores exactly", () => {
    const before = fingerprintPath(root);
    migrate();
    migrate();
    expect(read(".heap/tasks/demo/implement.jsonl")).toContain(
      '".heap/spec/a.md","reason":".trellis/explanation"',
    );
    expect(read(".heap/.runtime/sessions/demo.json")).toContain(
      ".heap/tasks/demo",
    );
    expect(read(".heap/.template-hashes.json")).toContain(".heap/spec/cli");
    expect(read(".heap/tasks/archive/demo/check.jsonl")).toBe(
      "historical .trellis/",
    );
    expect(read(".heap/config.yaml")).toBe("custom: true\n");
    expect(read(".git/index")).toBe("unchanged");
    expect(read(".codex/local")).toBe("private");
    expect(fs.statSync(file(".heap/scripts/task.py")).mode & 0o777).toBe(0o751);
    expect(fs.statSync(state).mode & 0o777).toBe(0o700);
    const saved = read(hook);
    put(hook, "new edit");
    const edited = fingerprintPath(root);
    expect(() => migrate({ rollback: true })).toThrow(
      /conflict.*session-start/,
    );
    expect(fingerprintPath(root)).toEqual(edited);
    put(hook, saved);
    migrate({ rollback: true });
    migrate({ rollback: true });
    expect(fingerprintPath(root)).toEqual(before);
  }, 20000);

  it("converts a Trellis 0.6.17 block and rolls back the original bytes", () => {
    const legacy = "<!-- TRELLIS:START -->\n# Trellis Instructions\n\nThese instructions are for AI assistants working in this project.\n\nThis project is managed by Trellis. The working knowledge you need lives under `.trellis/`:\n\n- `.trellis/workflow.md` — project default for development phases, task creation, and skill routing; a task may bind its own `workflow.md`\n- `.trellis/spec/` — package- and layer-scoped coding guidelines (read before writing code in a given layer)\n- `.trellis/workspace/` — per-developer journals and session traces\n- `.trellis/tasks/` — active and archived tasks (PRDs, research, jsonl context)\n\nIf a Trellis command is available on your platform (e.g. `/trellis:finish-work`, `/trellis:continue`), prefer it over manual steps. Not every platform exposes every command.\n\nIf you're using Codex or another agent-capable tool, additional project-scoped helpers may live in:\n- `.agents/skills/` — reusable Trellis skills\n- `.codex/agents/` — optional custom subagents\n\nManaged by Trellis. Edits outside this block are preserved; edits inside may be overwritten by a future `trellis update`.\n\n<!-- TRELLIS:END -->\n";
    const metadata = JSON.parse(read(receipt));
    metadata.hashes["AGENTS.md"] = computeHash(legacy);
    put(receipt, JSON.stringify(metadata));
    put("AGENTS.md", "prefix\r\n" + legacy + "suffix");
    const before = fingerprintPath(root);
    migrate();
    const migrated = read("AGENTS.md");
    expect(migrated).toMatch(/^prefix\r\n<!-- HEAP:START -->[\s\S]*\/heap:continue[\s\S]*<!-- HEAP:END -->\n\nsuffix$/);
    const start = migrated.indexOf("<!-- HEAP:START -->");
    const end = migrated.indexOf("<!-- HEAP:END -->") + "<!-- HEAP:END -->\n".length;
    const written = JSON.parse(read(".heap/.template-hashes.json"));
    expect(written.hashes["AGENTS.md"]).toBe(computeHash(migrated.slice(start, end)));
    expect(written.hashes["AGENTS.md"]).not.toBe(computeHash(migrated));
    migrate({ rollback: true });
    expect(fingerprintPath(root)).toEqual(before);
  });

  it("installs the P11 runtime on a legacy project and restores it exactly", () => {
    const scripts = [
      "common/conversion.py",
      "common/conversion_files.py",
      "common/identity_files.py",
      "common/identity_registry.py",
      "common/integration_config.py",
      "common/integration_store.py",
      "common/private_convert.py",
      "common/private_history.py",
      "common/private_history_git.py",
      "common/private_init_plan.py",
      "common/private_init_transaction.py",
      "common/private_runtime.py",
      "common/project_identity.py",
      "heap_history.py",
      "heap_integration.py",
      "heap_private_convert.py",
      "heap_probe.py",
      "heap_project.py",
      "private_runtime_entry.py",
    ];
    const metadata = JSON.parse(read(receipt));
    for (const script of scripts) {
      const name = ".trellis/scripts/" + script;
      fs.rmSync(file(name), { force: true });
      Reflect.deleteProperty(metadata.hashes, name);
    }
    put(receipt, JSON.stringify(metadata));
    const before = fingerprintPath(root);
    migrate();
    const templates = localTemplates();
    const { hashes } = JSON.parse(read(".heap/.template-hashes.json"));
    for (const script of scripts) {
      const name = ".heap/scripts/" + script;
      const content = read(name);
      expect(content).toBe(templates.get(".trellis/scripts/" + script));
      expect(hashes[name]).toBe(computeHash(content));
    }
    migrate({ rollback: true });
    expect(fingerprintPath(root)).toEqual(before);
  });

  it("recovers a partially applied migration without replaying old scripts", () => {
    const before = fingerprintPath(root);
    const rename = fs.renameSync;
    const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (to === file(".heap/.template-hashes.json"))
        throw new Error("interrupted");
      rename(from, to);
    });
    expect(() => migrate()).toThrow("interrupted");
    spy.mockRestore();
    expect(() => migrate()).toThrow(/rollback/);
    const restore = vi
      .spyOn(fs, "renameSync")
      .mockImplementation((from, to) => {
        if (to === file(".trellis")) throw new Error("restore interrupted");
        rename(from, to);
      });
    expect(() => migrate({ rollback: true })).toThrow("restore interrupted");
    restore.mockRestore();
    migrate({ rollback: true });
    expect(fingerprintPath(root)).toEqual(before);
  }, 20000);

  it("records inherited ACLs and publishes both new files without hard links", () => {
    const acl = spawnSync(
      "setfacl",
      ["-m", "d:u::rwx,d:g::---,d:o::---", file(".trellis/scripts/common")],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    if (acl.error) throw acl.error;
    expect(acl.status).toBe(0);
    const before = fingerprintPath(root);
    const links = vi.spyOn(fs, "linkSync").mockImplementation(() => {
      throw new Error("unexpected link");
    });
    migrate();
    const added = file(".heap/scripts/common/task_workflow.py");
    expect(fs.statSync(added).mode & 0o777).toBe(0o600);
    expect(fs.statSync(added).nlink).toBe(1);
    expect(fs.statSync(path.join(state, fs.readdirSync(state)[0])).nlink).toBe(
      1,
    );
    fs.chmodSync(added, 0o640);
    expect(() => migrate({ rollback: true })).toThrow(
      /conflict.*task_workflow/,
    );
    fs.chmodSync(added, 0o600);
    migrate({ rollback: true });
    expect(links).not.toHaveBeenCalled();
    expect(fingerprintPath(root)).toEqual(before);
  }, 20000);

  it("changes only path tokens while retaining exact numbers and nested prose", () => {
    const meta =
      '"externalId":9007199254740993, "nested":{"file":".trellis/no"}';
    const row = '{"file":".trellis/spec/a.md", ' + meta + "}\r\n";
    const data =
      '{\n "relatedFiles": [".trellis/spec/a.md"], ' +
      meta +
      ', "notes":"[{}]"}\n';
    put(".trellis/tasks/demo/task.json", data);
    put(context, row);
    migrate();
    expect(read(".heap/tasks/demo/task.json")).toBe(
      data.replace(".trellis/spec", ".heap/spec"),
    );
    expect(read(".heap/tasks/demo/implement.jsonl")).toBe(
      row.replace(".trellis/spec", ".heap/spec"),
    );
    migrate({ rollback: true });
    expect(read(context)).toBe(row);
  }, 20000);

  it.each(["ENOENT", "EACCES"])("reports flock %s before writing", (code) => {
    vi.mocked(spawnSync).mockReturnValueOnce({
      error: Object.assign(new Error(code), { code }),
      status: null,
      signal: null,
      pid: 0,
      output: [],
      stdout: Buffer.alloc(0),
      stderr: Buffer.alloc(0),
    });
    expect(() => migrate()).toThrow(new RegExp("flock.*" + code));
    expect(fs.existsSync(state)).toBe(false);
  });

  it("never overwrites a destination created during staging", () => {
    const target = file("neighbor");
    expect(() =>
      stageCreation(target, "managed", 0o600, (_, publish) => {
        fs.writeFileSync(target, "mine");
        publish();
      }),
    ).toThrow(/FileExistsError/);
    expect(read("neighbor")).toBe("mine");
  });

  it("recovers after publication before the project rename and refuses foreign links", () => {
    const before = fingerprintPath(root);
    const rename = fs.renameSync;
    const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (to === file(".heap"))
        throw new Error("interrupted before root rename");
      rename(from, to);
    });
    expect(() => migrate()).toThrow("interrupted before root rename");
    spy.mockRestore();
    const added = file(".trellis/scripts/common/task_workflow.py");
    const alias = path.join(tmp, "alias");
    fs.linkSync(added, alias);
    expect(() => migrate({ rollback: true })).toThrow(/Unsafe path/);
    fs.unlinkSync(alias);
    migrate({ rollback: true });
    expect(fingerprintPath(root)).toEqual(before);
  }, 20000);

  it("holds the project lock until the operation exits", () => {
    const fd = fs.openSync(root, fs.constants.O_DIRECTORY);
    try {
      expect(
        spawnSync("/usr/bin/flock", ["-n", "3"], {
          stdio: ["ignore", "ignore", "ignore", fd],
        }).status,
      ).toBe(0);
      expect(() => migrate()).toThrow(/lock/);
      expect(fs.existsSync(state)).toBe(false);
    } finally {
      fs.closeSync(fd);
    }
  });

  it("rejects damaged private backups before rollback", () => {
    migrate();
    const saved = fingerprintPath(root);
    const backup = path.join(state, fs.readdirSync(state)[0]);
    fs.appendFileSync(backup, " ");
    expect(() => migrate({ rollback: true })).toThrow(/Damaged/);
    expect(fingerprintPath(root)).toEqual(saved);
  }, 20000);

  it.each([
    "mixed",
    "link",
    "hardlink",
    "script",
    "version",
    "receipt",
    "ancestor",
    "state link",
    "ablation",
  ])("refuses %s before changing project", (kind) => {
    if (kind === "mixed") put(".heap/file", "mine");
    if (kind === "link") fs.symlinkSync("missing", file(".trellis/link"));
    if (kind === "hardlink") fs.linkSync(file(task), file(".trellis/alias"));
    if (kind === "script") put(task, "custom script");
    if (kind === "version") put(".trellis/.version", "0.6.16");
    if (kind === "receipt")
      put(
        receipt,
        '{"__version":2,"hashes":{"../x":"' + "0".repeat(64) + '"}}',
      );
    if (kind === "ancestor") {
      fs.renameSync(file(".codex"), path.join(tmp, "other"));
      fs.symlinkSync(path.join(tmp, "other"), file(".codex"));
    }
    if (kind === "state link") {
      fs.mkdirSync(path.join(tmp, ".heap"), { recursive: true });
      fs.symlinkSync(root, path.dirname(state));
    }
    if (kind === "ablation")
      fs.mkdirSync(path.join(tmp, "ablations", projectKey(root)), {
        recursive: true,
      });
    const before = fingerprintPath(root);
    expect(() => migrate()).toThrow(kind === "script" ? /task\.py/ : undefined);
    expect(fingerprintPath(root)).toEqual(before);
  });

  it("adds the six context modules missing from an original 0.6.17 project", () => {
    const before = fingerprintPath(root);
    const modules = [
      "common/context_catalog.py",
      "common/context_cli.py",
      "common/context_files.py",
      "common/context_memory.py",
      "common/context_summary.py",
      "common/startup_context.py",
    ];
    for (const mod of modules) {
      expect(fs.existsSync(file(".trellis/scripts/" + mod))).toBe(false);
    }
    migrate();
    migrate();
    const templates = localTemplates();
    const { hashes } = JSON.parse(read(".heap/.template-hashes.json"));
    for (const mod of modules) {
      const name = ".heap/scripts/" + mod;
      const content = read(name);
      expect(content).toBe(templates.get(".trellis/scripts/" + mod));
      expect(hashes[name]).toBe(computeHash(content));
    }
    migrate({ rollback: true });
    expect(fingerprintPath(root)).toEqual(before);
  });

  it("rejects a missing original 0.6.17 required script", () => {
    fs.unlinkSync(file(".trellis/scripts/common/paths.py"));
    expect(() => migrate()).toThrow(
      "Missing managed file .trellis/scripts/common/paths.py",
    );
  });

  it("rejects an untracked same-name script", () => {
    const metadata = JSON.parse(read(receipt));
    Reflect.deleteProperty(metadata.hashes, ".trellis/scripts/common/paths.py");
    put(receipt, JSON.stringify(metadata));
    expect(() => migrate()).toThrow(
      "Untracked script .trellis/scripts/common/paths.py",
    );
  });

  it("rejects rollback when a receipted script is missing", () => {
    migrate();
    fs.unlinkSync(file(".heap/scripts/task.py"));
    expect(() => migrate({ rollback: true })).toThrow(/Migration conflict/);
  }, 20000);

  it("rejects a recovery entry that adds a non-runtime file without a preimage", () => {
    migrate();
    const saved = fingerprintPath(root);
    const name = fs.readdirSync(state).find((f) => f.startsWith("applied."));
    if (!name) throw new Error("missing transaction");
    const txPath = path.join(state, name);
    const tx = JSON.parse(fs.readFileSync(txPath, "utf8"));
    tx.changes.push({
      name: "AGENTS.md",
      after: "0".repeat(64),
      createdAccess: "1".repeat(64),
    });
    const raw = JSON.stringify(tx);
    const digest = createHash("sha256").update(raw).digest("hex");
    const bad = path.join(state, "applied." + digest + ".json");
    fs.rmSync(txPath);
    fs.writeFileSync(bad, raw, { mode: 0o600 });
    expect(() => migrate({ rollback: true })).toThrow(
      /Invalid recovery entry AGENTS.md/,
    );
    expect(fingerprintPath(root)).toEqual(saved);
  }, 20000);
});
