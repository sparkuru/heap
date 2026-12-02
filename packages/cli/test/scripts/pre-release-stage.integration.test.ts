import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  commitVersionFiles,
  stageAndCommitPreRelease,
} from "../../scripts/pre-release-stage.js";

let repo: string;

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
}

function write(relative: string, content: string): void {
  const file = path.join(repo, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

describe("pre-release commit scope", () => {
  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "heap-release-scope-"));
    git("init", "-q");
    git("config", "user.name", "Release Scope Test");
    git("config", "user.email", "release-scope@example.invalid");
    git("config", "commit.gpgsign", "false");
    const hooks = path.join(repo, "empty-hooks");
    fs.mkdirSync(hooks);
    git("config", "core.hooksPath", hooks);
    for (const file of [
      "packages/cli/changed.js",
      "packages/cli/deleted.js",
      "packages/cli/package.json",
      "packages/core/package.json",
      "docs-site/changelog.mdx",
      "marketplace/workflow.md",
      ".trellis/tasks/task/prd.md",
    ]) {
      write(file, "baseline\n");
    }
    git("add", "-A");
    git("commit", "-q", "-m", "baseline");
  });

  afterEach(() => {
    fs.rmSync(repo, { recursive: true, force: true });
  });

  it("commits only release inputs and preserves staged and unstaged excluded files", () => {
    const excluded = ["docs-site", "marketplace", ".trellis"];
    for (const file of [
      "docs-site/changelog.mdx",
      "marketplace/workflow.md",
      ".trellis/tasks/task/prd.md",
    ]) {
      write(file, "staged\n");
    }
    git("add", "--", ...excluded);
    write("docs-site/changelog.mdx", "staged\nunstaged\n");
    write("marketplace/new.md", "untracked\n");
    write("packages/cli/changed.js", "release\n");
    write("packages/cli/new.js", "new\n");
    fs.unlinkSync(path.join(repo, "packages/cli/deleted.js"));

    const stagedBefore = git("diff", "--cached", "--binary", "--", ...excluded);
    const unstagedBefore = git("diff", "--binary", "--", ...excluded);
    expect(stageAndCommitPreRelease(path.join(repo, "packages/cli"))).toBe(
      true,
    );

    expect(
      git("show", "--format=", "--name-only", "HEAD").split("\n").sort(),
    ).toEqual([
      "packages/cli/changed.js",
      "packages/cli/deleted.js",
      "packages/cli/new.js",
    ]);
    expect(git("diff", "--cached", "--binary", "--", ...excluded)).toBe(
      stagedBefore,
    );
    expect(git("diff", "--binary", "--", ...excluded)).toBe(unstagedBefore);
    expect(git("status", "--porcelain", "--", "marketplace/new.md")).toContain(
      "??",
    );
  });

  it("does not create a commit when only excluded paths have changes", () => {
    const originalHead = git("rev-parse", "HEAD");
    write("docs-site/changelog.mdx", "staged\n");
    git("add", "--", "docs-site/changelog.mdx");

    expect(stageAndCommitPreRelease(path.join(repo, "packages/cli"))).toBe(
      false,
    );
    expect(git("rev-parse", "HEAD")).toBe(originalHead);
    expect(git("diff", "--cached", "--name-only")).toBe(
      "docs-site/changelog.mdx",
    );
  });

  it("commits only version files even when unrelated changes were already staged", () => {
    write("docs-site/changelog.mdx", "staged docs\n");
    write("packages/cli/changed.js", "staged unrelated code\n");
    git("add", "--", "docs-site/changelog.mdx", "packages/cli/changed.js");
    const stagedBefore = git("diff", "--cached", "--binary");
    write("packages/cli/package.json", "cli version\n");
    write("packages/core/package.json", "core version\n");

    commitVersionFiles(path.join(repo, "packages/cli"), "1.2.3");

    expect(
      git("show", "--format=", "--name-only", "HEAD").split("\n").sort(),
    ).toEqual(["packages/cli/package.json", "packages/core/package.json"]);
    expect(git("diff", "--cached", "--binary")).toBe(stagedBefore);
  });
});
