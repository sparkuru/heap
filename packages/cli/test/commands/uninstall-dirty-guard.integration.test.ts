/**
 * Integration tests for the uninstall uncommitted-data guard (audit 🔴-7).
 *
 * `heap uninstall` deletes the whole .heap/ tree — including
 * user-authored specs, task PRDs, and journals — with no backup. When those
 * hold uncommitted work, a scripted `--yes` run must fail closed rather than
 * silently destroy them.
 *
 * Uses real git + real python (no child_process mock) because the guard
 * shells out to `git status` and init shells out to `python3 --version`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import inquirer from "inquirer";

vi.mock("figlet", () => ({
  default: { textSync: vi.fn(() => "TRELLIS") },
}));
vi.mock("inquirer", () => ({
  default: { prompt: vi.fn() },
}));

import { init } from "../../src/commands/init.js";
import {
  uninstall,
  collectUncommittedTrellisData,
} from "../../src/commands/uninstall.js";

function has(cmd: string, args: string[]): boolean {
  try {
    execFileSync(cmd, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
const canRun = has("git", ["--version"]) && has("python3", ["--version"]);

// eslint-disable-next-line @typescript-eslint/no-empty-function
const noop = () => {};

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-C", cwd, ...args], { stdio: "ignore" });
}

describe.skipIf(!canRun)("uninstall uncommitted-data guard", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "trellis-dirty-")),
    );
    git(tmpDir, "init", "-q", "-b", "main");
    git(tmpDir, "config", "user.email", "t@example.com");
    git(tmpDir, "config", "user.name", "Test");
    vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
    vi.spyOn(console, "log").mockImplementation(noop);
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
    vi.mocked(inquirer.prompt).mockResolvedValue({ proceed: true });
    Object.defineProperty(process.stdin, "isTTY", {
      configurable: true,
      value: true,
    });
    delete process.env.TRELLIS_ALLOW_DIRTY_UNINSTALL;
    await init({ yes: true, claude: true, force: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.TRELLIS_ALLOW_DIRTY_UNINSTALL;
  });

  describe.each(["todo", "fork", "blueprints", ".runtime/unattended"])("%s records", (dir) => {
    it.each(["modified", "staged", "untracked", "ignored", "no git"])(
      "protects %s data from --yes",
      async (mode) => {
        const records = path.join(tmpDir, ".heap", dir);
        const record = path.join(records, "private-plan", "done.json");
        fs.mkdirSync(path.dirname(record), { recursive: true });
        if (mode === "modified") {
          fs.writeFileSync(record, "original");
          git(tmpDir, "add", "-f", "--", record);
        }
        if (mode === "untracked" && dir.startsWith(".runtime")) {
          fs.appendFileSync(path.join(tmpDir, ".heap/.gitignore"), "\n!.runtime/\n");
        }
        git(tmpDir, "add", "-A");
        git(tmpDir, "commit", "-q", "-m", "baseline");
        if (mode === "ignored") {
          fs.appendFileSync(path.join(tmpDir, ".git/info/exclude"), "\n/.heap/\n");
        }
        if (mode === "no git") {
          fs.renameSync(path.join(tmpDir, ".git"), path.join(tmpDir, "git-off"));
        }
        if (mode === "untracked") git(tmpDir, "config", "status.showUntrackedFiles", "no");
        fs.writeFileSync(record, "private");
        if (mode === "staged") git(tmpDir, "add", "-f", "--", record);
        vi.spyOn(process, "exit").mockImplementation(() => {
          throw new Error("refused");
        });
        await expect(uninstall({ yes: true })).rejects.toThrow("refused");
        expect(fs.readFileSync(record, "utf8")).toBe("private");
        expect(console.log).toHaveBeenCalledWith(expect.stringMatching(new RegExp(dir + ".*permanently deleted")));
        for (const output of [console.log, console.warn, console.error]) {
          expect(output).not.toHaveBeenCalledWith(expect.stringContaining("private-plan"));
        }
        expect(console.error).not.toHaveBeenCalledWith(expect.stringMatching(/commit or stash/i));
        expect(console.warn).not.toHaveBeenCalledWith(expect.stringMatching(/commit or stash/i));
      },
    );
  });

  it("ignores ordinary runtime session files", () => {
    git(tmpDir, "add", "-A");
    git(tmpDir, "commit", "-q", "-m", "baseline");
    const runtime = path.join(tmpDir, ".heap/.runtime");
    fs.mkdirSync(runtime, { recursive: true });
    fs.writeFileSync(path.join(runtime, "session.json"), "{}");
    expect(collectUncommittedTrellisData(tmpDir)).toEqual([]);
  });

  it("accepts interactive confirmation for a new inbox before the first commit", async () => {
    fs.mkdirSync(path.join(tmpDir, ".heap/todo"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, ".heap/todo/item.md"), "idea");
    await uninstall({});
    expect(inquirer.prompt).toHaveBeenCalled();
    expect(fs.existsSync(path.join(tmpDir, ".heap"))).toBe(false);
  });

  it("detects a newly added spec file once the tree is committed", () => {
    // Commit the init'd tree first so git reports the new file individually
    // (an entirely-untracked .heap collapses to the dir name instead).
    git(tmpDir, "add", "-A");
    git(tmpDir, "commit", "-q", "-m", "trellis");

    const specFile = path.join(tmpDir, ".heap", "spec", "my-rules.md");
    fs.mkdirSync(path.dirname(specFile), { recursive: true });
    fs.writeFileSync(specFile, "my custom spec");

    const dirty = collectUncommittedTrellisData(tmpDir);
    expect(dirty.some((p) => p.includes("spec/my-rules.md"))).toBe(true);
  });

  it("reports nothing once the .heap tree is committed", () => {
    git(tmpDir, "add", "-A");
    git(tmpDir, "commit", "-q", "-m", "trellis");
    expect(collectUncommittedTrellisData(tmpDir)).toEqual([]);
  });

  it("refuses --yes uninstall while user data is uncommitted, leaving .heap intact", async () => {
    const specFile = path.join(tmpDir, ".heap", "spec", "my-rules.md");
    fs.mkdirSync(path.dirname(specFile), { recursive: true });
    fs.writeFileSync(specFile, "unsaved work");

    const exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation(((code?: number) => {
        throw new Error(`process.exit(${code ?? 0})`);
      }) as never);

    await expect(uninstall({ yes: true })).rejects.toThrow("process.exit(1)");
    expect(exitSpy).toHaveBeenCalledWith(1);
    // Nothing was deleted — the spec and the tree survive.
    expect(fs.existsSync(specFile)).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, ".heap"))).toBe(true);
  });

  it("TRELLIS_ALLOW_DIRTY_UNINSTALL=1 overrides the guard", async () => {
    const specFile = path.join(tmpDir, ".heap", "spec", "my-rules.md");
    fs.mkdirSync(path.dirname(specFile), { recursive: true });
    fs.writeFileSync(specFile, "unsaved work");
    fs.mkdirSync(path.join(tmpDir, ".heap/todo"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, ".heap/todo/item.md"), "idea");
    process.env.TRELLIS_ALLOW_DIRTY_UNINSTALL = "1";

    await uninstall({ yes: true });

    // Override honored — the tree is removed.
    expect(fs.existsSync(path.join(tmpDir, ".heap"))).toBe(false);
  });

  it("committed user data does not block --yes uninstall", async () => {
    fs.mkdirSync(path.join(tmpDir, ".heap/todo"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, ".heap/todo/item.md"), "idea");
    fs.mkdirSync(path.join(tmpDir, ".heap/fork"));
    fs.writeFileSync(path.join(tmpDir, ".heap/fork/history.json"), "[]");
    git(tmpDir, "add", "-A");
    git(tmpDir, "commit", "-q", "-m", "trellis");

    await uninstall({ yes: true });

    expect(fs.existsSync(path.join(tmpDir, ".heap"))).toBe(false);
  });
});
