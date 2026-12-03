import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../../../..");
const require = createRequire(import.meta.url);
const lintStagedDir = path.dirname(require.resolve("lint-staged/package.json"));
const lintStagedBin = path.join(lintStagedDir, "bin/lint-staged.js");
const hookPath = path.join(repoRoot, ".husky/pre-commit");

function commandAvailable(command: string, args: string[]): boolean {
  const result = spawnSync(command, args, { stdio: "ignore" });
  return !result.error && result.status === 0;
}

const available =
  commandAvailable("git", ["--version"]) &&
  commandAvailable("sh", ["-c", "exit 0"]);

describe.skipIf(!available)("root pre-commit config isolation", () => {
  let repo: string;
  let env: NodeJS.ProcessEnv;

  function run(command: string, args: string[]) {
    const result = spawnSync(command, args, {
      cwd: repo,
      env,
      encoding: "utf8",
    });
    if (result.error) throw result.error;
    return result;
  }

  function git(...args: string[]): string {
    const result = run("git", args);
    if (result.status !== 0) {
      throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
    }
    return result.stdout;
  }

  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "heap-pre-commit-config-"));
    const bin = path.join(repo, "bin");
    const home = path.join(repo, "home");
    const nestedPackage = path.join(repo, "nested-package");
    const emptyHooks = path.join(repo, "empty-hooks");
    for (const dir of [bin, home, nestedPackage, emptyHooks]) {
      fs.mkdirSync(dir);
    }
    env = {
      PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
      HOME: home,
      GIT_CONFIG_GLOBAL: path.join(home, "gitconfig"),
      GIT_CONFIG_NOSYSTEM: "1",
      LC_ALL: "C",
      CI: "1",
      HEAP_NODE: process.execPath,
      HEAP_LINT_STAGED_BIN: lintStagedBin,
      HEAP_HOOK_LOG: path.join(repo, "hook-calls.log"),
      HEAP_LINT_STATUS: path.join(repo, "lint-staged-status"),
    };
    for (const key of ["SYSTEMROOT", "COMSPEC", "PATHEXT"]) {
      if (process.env[key]) env[key] = process.env[key];
    }

    fs.writeFileSync(
      path.join(bin, "pnpm"),
      `#!/bin/sh\ncase "$1" in\n  lint-staged)\n    printf '%s\\n' lint-staged >> "$HEAP_HOOK_LOG"\n    shift\n    "$HEAP_NODE" "$HEAP_LINT_STAGED_BIN" "$@"\n    status=$?\n    printf '%s\\n' "$status" > "$HEAP_LINT_STATUS"\n    exit "$status"\n    ;;\n  test)\n    printf '%s\\n' test >> "$HEAP_HOOK_LOG"\n    exit 0\n    ;;\n  *) exit 97 ;;\nesac\n`,
      { mode: 0o755 },
    );
    fs.copyFileSync(
      path.join(repoRoot, ".lintstagedrc"),
      path.join(repo, ".lintstagedrc"),
    );
    fs.writeFileSync(
      path.join(nestedPackage, "package.json"),
      JSON.stringify({
        "lint-staged": { "*.md": "node nested-formatter.cjs" },
      }),
    );
    fs.writeFileSync(
      path.join(nestedPackage, "nested-formatter.cjs"),
      `const fs = require("node:fs");\nconst path = require("node:path");\nfs.appendFileSync(process.argv.at(-1), "nested formatter ran\\n");\nfs.writeFileSync(path.join(__dirname, "nested-ran"), "yes");\n`,
    );
    fs.writeFileSync(path.join(nestedPackage, "guide.md"), "# Baseline\n");

    git("init", "-q");
    git("config", "user.name", "Pre-commit Fixture");
    git("config", "user.email", "pre-commit@example.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.autocrlf", "false");
    git("config", "core.hooksPath", emptyHooks);
    git("add", "--", ".lintstagedrc", "nested-package");
    git("commit", "-q", "-m", "baseline");
  });

  afterEach(() => {
    if (repo) fs.rmSync(repo, { recursive: true, force: true });
  });

  it("uses the root config without invoking a nested package formatter", () => {
    const guide = path.join(repo, "nested-package/guide.md");
    const marker = path.join(repo, "nested-package/nested-ran");
    const content = "# Distinct heading  \n\n  Keep this spacing.  \n";
    fs.writeFileSync(guide, content);
    git("add", "--", "nested-package/guide.md");

    // Without the explicit root config, lint-staged discovers the nested
    // package configuration and actually rewrites this staged Markdown file.
    const control = run(process.execPath, [lintStagedBin]);
    expect(control.status, control.stderr).toBe(0);
    expect(fs.existsSync(marker)).toBe(true);
    expect(fs.readFileSync(guide, "utf8")).toBe(
      `${content}nested formatter ran\n`,
    );
    expect(git("show", ":nested-package/guide.md")).toBe(
      `${content}nested formatter ran\n`,
    );

    fs.unlinkSync(marker);
    fs.writeFileSync(guide, content);
    git("add", "--", "nested-package/guide.md");

    const hook = run("sh", [hookPath]);
    expect(hook.status, `${hook.stdout}\n${hook.stderr}`).toBe(0);
    expect(fs.readFileSync(path.join(repo, "hook-calls.log"), "utf8")).toBe(
      "lint-staged\ntest\n",
    );
    expect(fs.readFileSync(path.join(repo, "lint-staged-status"), "utf8")).toBe(
      "0\n",
    );
    expect(fs.existsSync(marker)).toBe(false);
    expect(fs.readFileSync(guide, "utf8")).toBe(content);
    expect(git("show", ":nested-package/guide.md")).toBe(content);
  });

  it("stops before tests when lint-staged fails", () => {
    const content = "# Failing lint fixture\n";
    fs.writeFileSync(path.join(repo, "nested-package/guide.md"), content);
    fs.writeFileSync(
      path.join(repo, ".lintstagedrc"),
      JSON.stringify({ "*.md": "node failing-linter.cjs" }),
    );
    fs.writeFileSync(
      path.join(repo, "failing-linter.cjs"),
      `require("node:fs").writeFileSync("failing-linter-ran", "yes");\nprocess.exit(23);\n`,
    );
    git("add", "--", ".lintstagedrc", "nested-package/guide.md");

    const hook = run("sh", [hookPath]);
    expect(hook.status, `${hook.stdout}\n${hook.stderr}`).not.toBe(0);
    expect(fs.existsSync(path.join(repo, "failing-linter-ran"))).toBe(true);
    expect(fs.readFileSync(path.join(repo, "hook-calls.log"), "utf8")).toBe(
      "lint-staged\n",
    );
    expect(
      fs.readFileSync(path.join(repo, "lint-staged-status"), "utf8"),
    ).not.toBe("0\n");
    expect(
      fs.readFileSync(path.join(repo, "nested-package/guide.md"), "utf8"),
    ).toBe(content);
    expect(git("show", ":nested-package/guide.md")).toBe(content);
  });
});
