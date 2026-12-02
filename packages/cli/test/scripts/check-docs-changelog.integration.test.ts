import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let repo: string;
const version = "1.2.4-beta.0";

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
}

function write(relative: string, content: string): void {
  const file = path.join(repo, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function check(): ReturnType<typeof spawnSync> {
  return spawnSync(
    process.execPath,
    ["packages/cli/scripts/check-docs-changelog.js", "--type", "beta"],
    { cwd: repo, encoding: "utf8" },
  );
}

describe("release changelog guard", () => {
  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "heap-docs-guard-"));
    git("init", "-q");
    git("config", "user.name", "Release Docs Test");
    git("config", "user.email", "release-docs@example.invalid");
    git("config", "commit.gpgsign", "false");
    const hooks = path.join(repo, "empty-hooks");
    fs.mkdirSync(hooks);
    git("config", "core.hooksPath", hooks);
    write("packages/cli/package.json", '{"type":"module","version":"1.2.3"}\n');
    for (const script of ["check-docs-changelog.js", "bump-versions.js"]) {
      const target = path.join(repo, "packages/cli/scripts", script);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.resolve(__dirname, "../../scripts", script), target);
    }
    write(`docs-site/changelog/v${version}.mdx`, "English changelog\n");
    write(`docs-site/zh/changelog/v${version}.mdx`, "Chinese changelog\n");
    write(
      "docs-site/docs.json",
      JSON.stringify([`changelog/v${version}`, `zh/changelog/v${version}`]),
    );
    git("add", "-A");
    git("commit", "-q", "-m", "baseline");
  });

  afterEach(() => {
    fs.rmSync(repo, { recursive: true, force: true });
  });

  it("accepts changelogs and navigation committed in the main repository", () => {
    expect(check().status).toBe(0);
  });

  it("rejects unstaged and staged release docs until they are committed", () => {
    const english = `docs-site/changelog/v${version}.mdx`;
    write(english, "new content\n");
    let result = check();
    expect(result.status).toBe(1);
    expect(result.stderr?.toString()).toContain("must be committed");
    git("add", "--", english);
    result = check();
    expect(result.status).toBe(1);
    expect(result.stderr?.toString()).toContain("must be committed");
  });

  it("rejects an untracked release document even when its content exists", () => {
    const english = `docs-site/changelog/v${version}.mdx`;
    git("rm", "-q", "--cached", "--", english);
    git("commit", "-q", "-m", "remove tracked changelog");
    const result = check();
    expect(result.status).toBe(1);
    expect(result.stderr?.toString()).toContain("must be committed");
  });

  it("reports a missing docs navigation file", () => {
    fs.unlinkSync(path.join(repo, "docs-site/docs.json"));
    const result = check();
    expect(result.status).toBe(1);
    expect(result.stderr?.toString()).toContain("docs-site/docs.json");
  });

  it("rejects a committed directory whose name matches a changelog file", () => {
    const english = `docs-site/changelog/v${version}.mdx`;
    fs.unlinkSync(path.join(repo, english));
    write(`${english}/nested.txt`, "not a changelog\n");
    git("add", "-A", "--", english);
    git("commit", "-q", "-m", "replace changelog with directory");

    const result = check();
    expect(result.status).toBe(1);
    expect(result.stderr?.toString()).toContain(english);
  });

  it.each(["--assume-unchanged", "--skip-worktree"])(
    "rejects a changed file hidden from status by %s",
    (flag) => {
      const english = `docs-site/changelog/v${version}.mdx`;
      git("update-index", flag, "--", english);
      write(english, "uncommitted content\n");
      expect(git("status", "--porcelain", "--", english)).toBe("");

      const result = check();
      expect(result.status).toBe(1);
      expect(result.stderr?.toString()).toContain("must be committed");
    },
  );
});
