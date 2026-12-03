import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { init } from "../../src/commands/init.js";
import { update } from "../../src/commands/update.js";
import { gitignoreTemplate } from "../../src/templates/trellis/index.js";
import {
  localHookGitChoice,
  planLocalHookIgnore,
} from "../../src/utils/local-hook-ignore.js";

const target = ".trellis/hooks.local.json";
const ignoreFile = ".trellis/.gitignore";
const marker = "# Machine-local hook configuration\n/hooks.local.json\n\n";

function git(root: string, ...args: string[]) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf-8", windowsHide: true });
  if (result.error) throw result.error;
  return result;
}

describe("machine-local hook ignore", () => {
  let root: string;
  let oldCwd: string;
  let warning: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    oldCwd = process.cwd();
    root = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-local-hook-ignore-"));
    expect(git(root, "init", "-q").status).toBe(0);
    expect(git(root, "config", "core.excludesFile", process.platform === "win32" ? "NUL" : "/dev/null").status).toBe(0);
    process.chdir(root);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.chdir(oldCwd);
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function initialize() {
    await init({ yes: true, force: true, user: "tester", codex: true, monorepo: false });
  }

  function simulateLegacyIgnore(extra = "") {
    const file = path.join(root, ignoreFile);
    const old = fs.readFileSync(file, "utf-8").replace(marker, "");
    fs.writeFileSync(file, old + extra);
    fs.writeFileSync(path.join(root, target), '{"linear":{"team":"SYNTHETIC"}}\n');
    return old + extra;
  }

  function effectiveRule() {
    return git(root, "check-ignore", "--no-index", "-v", "--", target);
  }

  it("fresh init ignores only the local config at the Trellis root", async () => {
    await initialize();
    fs.writeFileSync(path.join(root, target), "{}\n");
    const rule = effectiveRule();
    expect(rule.status).toBe(0);
    expect(rule.stdout).toContain("/hooks.local.json");
    fs.mkdirSync(path.join(root, ".trellis/tasks/example"), { recursive: true });
    fs.writeFileSync(path.join(root, ".trellis/tasks/example/hooks.local.json"), "{}\n");
    expect(git(root, "check-ignore", "-q", "--", ".trellis/tasks/example/hooks.local.json").status).toBe(1);
    expect(git(root, "check-ignore", "-q", "--", ".trellis/workflow.md").status).toBe(1);
  });

  it("fresh init preserves an effective parent negation", async () => {
    fs.writeFileSync(path.join(root, ".gitignore"), "!/.trellis/hooks.local.json\n");
    await initialize();
    expect(localHookGitChoice(root)).toBe("negated");
    expect(fs.readFileSync(path.join(root, ignoreFile), "utf-8")).not.toContain("/hooks.local.json");
    expect(warning.mock.calls.flat().join(" ")).toContain("negation");
  });

  it("fresh init outside Git still installs the default rule", async () => {
    fs.rmSync(path.join(root, ".git"), { recursive: true, force: true });
    await initialize();
    expect(fs.readFileSync(path.join(root, ignoreFile), "utf-8")).toContain("/hooks.local.json");
  });

  it.skipIf(process.platform !== "linux")("appends on update without discarding custom rules or claiming ownership", async () => {
    await initialize();
    const previous = simulateLegacyIgnore("# user entries\nprivate-work/\n");
    await update({ force: true });
    const updated = fs.readFileSync(path.join(root, ignoreFile), "utf-8");
    expect(updated.startsWith(previous)).toBe(true);
    expect(updated.match(/^\/hooks\.local\.json$/gm)).toHaveLength(1);
    expect(effectiveRule().stdout).toContain("/hooks.local.json");
    const hashes = JSON.parse(fs.readFileSync(path.join(root, ".trellis/.template-hashes.json"), "utf-8")) as { hashes: Record<string, string> };
    expect(hashes.hashes[ignoreFile]).toBeUndefined();
    await update({ force: true });
    expect(fs.readFileSync(path.join(root, ignoreFile), "utf-8")).toBe(updated);
  });

  it("does not override a parent or local negation even under --force", async () => {
    await initialize();
    const previous = simulateLegacyIgnore();
    fs.writeFileSync(path.join(root, ".gitignore"), `!/${target}\n`);
    await update({ force: true });
    expect(fs.readFileSync(path.join(root, ignoreFile), "utf-8")).toBe(previous);
    expect(localHookGitChoice(root)).toBe("negated");
    expect(warning.mock.calls.flat().join(" ")).toContain("negation");
    fs.writeFileSync(path.join(root, ".gitignore"), "");
    fs.appendFileSync(path.join(root, ignoreFile), "!/hooks.local.json\n");
    const local = fs.readFileSync(path.join(root, ignoreFile), "utf-8");
    await update({ force: true });
    expect(fs.readFileSync(path.join(root, ignoreFile), "utf-8")).toBe(local);
    expect(localHookGitChoice(root)).toBe("negated");
  });

  it("preserves an effective negation in Git's local exclude file", async () => {
    await initialize();
    const previous = simulateLegacyIgnore();
    fs.appendFileSync(path.join(root, ".git/info/exclude"), `\n!/${target}\n`);
    expect(localHookGitChoice(root)).toBe("negated");
    await update({ force: true });
    expect(fs.readFileSync(path.join(root, ignoreFile), "utf-8")).toBe(previous);
    expect(warning.mock.calls.flat().join(" ")).toContain("negation");
  });

  it("preserves and warns about an already tracked local config", async () => {
    await initialize();
    const previous = simulateLegacyIgnore();
    expect(git(root, "add", "--", target).status).toBe(0);
    expect(localHookGitChoice(root)).toBe("tracked");
    await update({ force: true });
    expect(fs.readFileSync(path.join(root, ignoreFile), "utf-8")).toBe(previous);
    expect(git(root, "ls-files", "--error-unmatch", "--", target).status).toBe(0);
    expect(warning.mock.calls.flat().join(" ")).toContain("already tracked");
  });

  it("leaves the file unchanged on dry-run and when update.skip includes it", async () => {
    await initialize();
    const previous = simulateLegacyIgnore("# custom\n");
    await update({ dryRun: true });
    expect(fs.readFileSync(path.join(root, ignoreFile), "utf-8")).toBe(previous);
    fs.appendFileSync(path.join(root, ".trellis/config.yaml"), "\nupdate:\n  skip:\n    - .trellis/.gitignore\n");
    await update({ force: true });
    expect(fs.readFileSync(path.join(root, ignoreFile), "utf-8")).toBe(previous);
  });

  it.skipIf(process.platform !== "linux")("preserves CRLF and a missing final newline", async () => {
    await initialize();
    fs.writeFileSync(path.join(root, ignoreFile), "# custom\r\nuser-file");
    await update({ force: true });
    expect(fs.readFileSync(path.join(root, ignoreFile), "utf-8")).toBe(
      "# custom\r\nuser-file\r\n# Machine-local hook configuration\r\n/hooks.local.json\r\n",
    );
  });

  it("creates the bundled ignore file when it is missing", async () => {
    await initialize();
    fs.rmSync(path.join(root, ignoreFile));
    await update({ force: true });
    expect(fs.readFileSync(path.join(root, ignoreFile), "utf-8")).toBe(gitignoreTemplate);
    expect(effectiveRule().stdout).toContain("/hooks.local.json");
  });

  it("preserves deletion when an old Trellis receipt tracked the ignore file", async () => {
    await initialize();
    const receiptPath = path.join(root, ".trellis/.template-hashes.json");
    const receipt = JSON.parse(fs.readFileSync(receiptPath, "utf-8")) as { hashes: Record<string, string> };
    receipt.hashes[ignoreFile] = "0".repeat(64);
    fs.writeFileSync(receiptPath, JSON.stringify(receipt));
    fs.rmSync(path.join(root, ignoreFile));
    await update({ force: true });
    expect(fs.existsSync(path.join(root, ignoreFile))).toBe(false);
    expect(warning.mock.calls.flat().join(" ")).toContain("deletion was preserved");
  });

  it("does not rewrite invalid UTF-8 or an existing project outside Git", async () => {
    await initialize();
    const file = path.join(root, ignoreFile);
    fs.writeFileSync(file, Buffer.from([0xff, 0x0a]));
    expect(planLocalHookIgnore(root, gitignoreTemplate).kind).toBe("skip");
    fs.rmSync(path.join(root, ".git"), { recursive: true, force: true });
    expect(planLocalHookIgnore(root, gitignoreTemplate).kind).toBe("skip");
    await update({ force: true });
    expect(fs.readFileSync(file)).toEqual(Buffer.from([0xff, 0x0a]));
    expect(warning.mock.calls.flat().join(" ")).toContain("Could not verify Git");
  });

  it.skipIf(process.platform === "win32")("refuses to modify a symlink or hard-linked ignore file", async () => {
    await initialize();
    const file = path.join(root, ignoreFile);
    const other = path.join(root, "user-ignore");
    fs.writeFileSync(other, "user rules\n");
    fs.rmSync(file);
    fs.symlinkSync(other, file);
    expect(planLocalHookIgnore(root, gitignoreTemplate).kind).toBe("skip");
    await update({ force: true });
    expect(fs.lstatSync(file).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(other, "utf-8")).toBe("user rules\n");
    fs.rmSync(file);
    fs.linkSync(other, file);
    expect(planLocalHookIgnore(root, gitignoreTemplate).kind).toBe("skip");
    await update({ force: true });
    expect(fs.readFileSync(other, "utf-8")).toBe("user rules\n");
  });
});
