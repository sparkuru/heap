import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { init } from "../../src/commands/init.js";
import { update } from "../../src/commands/update.js";
import { migrate } from "../../src/commands/migrate.js";
import { runtimeTemplates } from "../../src/templates/trellis/index.js";
import { VERSION } from "../../src/constants/version.js";
import { computeHash } from "../../src/utils/template-hash.js";
import {
  localTemplates,
  receipt,
  runtimeAddition,
} from "../../src/utils/migrate-plan.js";

describe("project runtime distribution", () => {
  let tmp: string, root: string;
  const file = (name: string) => path.join(root, ".heap", name);
  const read = (name: string) => fs.readFileSync(file(name), "utf8");
  const run = () =>
    spawnSync(file("bin/heap"), ["workflow"], {
      cwd: path.join(root, "nested"),
      encoding: "utf8",
      env: { ...process.env, PYTHONPATH: root },
    });

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "heap-runtime-"));
    root = path.join(tmp, "offline project");
    fs.mkdirSync(path.join(root, "nested"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "prd.md"),
      "Verify offline runtime distribution and recovery.",
    );
    fs.writeFileSync(
      path.join(root, "sitecustomize.py"),
      "raise SystemExit(99)",
    );
    vi.spyOn(process, "cwd").mockReturnValue(root);
    vi.spyOn(os, "homedir").mockReturnValue(tmp);
    vi.stubEnv("TRELLIS_ABLATION_STATE_ROOT", path.join(tmp, "ablations"));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.spyOn(console, "log").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  function verify() {
    const hashes = JSON.parse(read(".template-hashes.json")).hashes;
    const files: Record<string, string> = {};
    for (const entry of fs.readdirSync(file("scripts"), {
      recursive: true,
      encoding: "utf8",
    })) {
      if (!entry.endsWith(".py")) continue;
      const name = entry.split(path.sep).join("/");
      const content = read("scripts/" + name);
      files[name] = createHash("sha256").update(content).digest("hex");
      expect(hashes[".heap/scripts/" + name]).toBe(computeHash(content));
    }
    expect(files["heap.py"]).toBeDefined();
    expect(read(".gitattributes")).toContain("eol=lf");
    expect(JSON.parse(read("scripts/runtime.json"))).toEqual({
      schema: 1,
      version: VERSION,
      files,
    });
    for (const name of ["bin/heap", "bin/heap.cmd", "scripts/runtime.json"]) {
      expect(hashes[".heap/" + name]).toBe(computeHash(read(name)));
    }
    if (process.platform !== "win32") {
      const result = run();
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout.trim()).toBe(read("workflow.md").trim());
    }
  }

  it("renders the release version and stable manifest from CRLF sources", () => {
    const templates = runtimeTemplates((source) =>
      source
        .replace(/^VERSION = ".*"$/m, 'VERSION = "obsolete"')
        .replace(/\r?\n/g, "\r\n"),
    );
    expect(templates.get("scripts/heap.py")).toContain(
      `VERSION = "${VERSION}"`,
    );
    const names = Object.keys(
      JSON.parse(templates.get("scripts/runtime.json") ?? "").files,
    );
    expect(names).toEqual([...names].sort());
    expect(templates).toEqual(runtimeTemplates((source) => source));
  });

  it.skipIf(process.platform === "win32")(
    "runs after an autocrlf checkout and diagnoses missing Python",
    async () => {
      await init({ yes: true, force: true, codex: true });
      const git = (...args: string[]) =>
        execFileSync(
          "git",
          [
            "-c",
            "core.autocrlf=true",
            "-c",
            "core.hooksPath=/dev/null",
            ...args,
          ],
          { cwd: root, stdio: "pipe" },
        );
      git("init", "-q");
      git(
        "add",
        "-f",
        "--",
        ".heap/.gitattributes",
        ".heap/bin",
        ".heap/scripts",
      );
      for (const name of ["bin", "scripts"])
        fs.rmSync(file(name), { recursive: true });
      git("checkout-index", "--all");
      verify();
      const missing = spawnSync(file("bin/heap"), [], {
        cwd: root,
        encoding: "utf8",
        env: { PATH: tmp },
      });
      expect(missing.status).toBe(127);
      expect(missing.stderr).toMatch(/Python 3\.9\+.*PATH/);
      const custom = "*.txt -text\n";
      fs.writeFileSync(file(".gitattributes"), custom);
      await update({ force: true });
      expect(read(".gitattributes")).toBe(custom);
    },
    30000,
  );

  it("installs and backfills a same-version project without trusting local edits", async () => {
    await init({ yes: true, force: true, codex: true });
    verify();
    const metadata = JSON.parse(read(".template-hashes.json"));
    for (const name of [
      ".gitattributes",
      "bin/heap",
      "bin/heap.cmd",
      "scripts/runtime.json",
      "scripts/heap.py",
    ]) {
      fs.unlinkSync(file(name));
      Reflect.deleteProperty(metadata.hashes, ".heap/" + name);
    }
    const legacy = "# legacy managed script";
    fs.writeFileSync(file("scripts/task.py"), legacy);
    metadata.hashes[".heap/scripts/task.py"] = computeHash(legacy);
    fs.writeFileSync(file(".template-hashes.json"), JSON.stringify(metadata));
    await update({ skipAll: true });
    verify();
    const script = "scripts/task.py";
    const original = read(script);
    fs.writeFileSync(file(script), "# custom");
    await update({ skipAll: true });
    expect(read(script)).toBe("# custom");
    if (process.platform !== "win32") {
      expect(run().stderr).toContain("task.py");
      fs.writeFileSync(file(script), original);
      fs.writeFileSync(file(".version"), "0.6.16");
      expect(run().stderr).toMatch(/version/i);
    }
  }, 30000);

  it.skipIf(process.platform !== "linux")(
    "migrates a legacy receipt and rolls back every addition",
    () => {
      const hashes: Record<string, string> = {};
      const put = (name: string, content: string) => {
        const dest = path.join(root, name);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, content);
      };
      put(".trellis/.version", VERSION);
      for (const [name, content] of localTemplates()) {
        if (
          (name.startsWith(".trellis/scripts/") && !runtimeAddition(name)) ||
          name === ".trellis/workflow.md"
        ) {
          put(name, content);
          hashes[name] = computeHash(content);
        }
      }
      put(receipt, JSON.stringify({ __version: 2, hashes }));
      const before = fs.readdirSync(root, { recursive: true }).sort();
      migrate();
      verify();
      migrate({ rollback: true });
      expect(fs.readdirSync(root, { recursive: true }).sort()).toEqual(before);
    },
    30000,
  );
});
