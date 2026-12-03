import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const sourceScripts = path.resolve(__dirname, "../../scripts");

describe.skipIf(process.platform === "win32")(
  "release without a docs site",
  () => {
    let repo: string;
    let cli: string;
    let log: string;
    let bin: string;

    beforeEach(() => {
      repo = fs.mkdtempSync(path.join(os.tmpdir(), "heap-release-no-docs-"));
      cli = path.join(repo, "packages/cli");
      const scripts = path.join(cli, "scripts");
      bin = path.join(repo, "bin");
      log = path.join(repo, "commands.log");
      fs.mkdirSync(scripts, { recursive: true });
      fs.mkdirSync(bin);
      fs.writeFileSync(path.join(cli, "package.json"), '{"type":"module"}\n');
      for (const name of ["release.js", "pre-release-stage.js"]) {
        fs.copyFileSync(
          path.join(sourceScripts, name),
          path.join(scripts, name),
        );
      }

      fs.writeFileSync(
        path.join(bin, "git"),
        `#!/bin/sh
set -eu
printf 'git %s\\n' "$*" >> "$HEAP_RELEASE_LOG"
case "$1" in
  rev-parse) printf '%s\\n' "$HEAP_RELEASE_BRANCH" ;;
  diff|add|commit|tag|push|fetch|merge-base) ;;
  *) exit 91 ;;
esac
`,
        { mode: 0o755 },
      );
      fs.writeFileSync(
        path.join(bin, "node"),
        `#!/bin/sh
set -eu
printf 'node %s\\n' "$*" >> "$HEAP_RELEASE_LOG"
case "$*" in
  'scripts/check-manifest-continuity.js') [ "$HEAP_FAIL_MANIFEST" != 1 ] ;;
  'scripts/bump-versions.js '*) printf '9.9.9\\n' ;;
  'scripts/release-preflight.js check-versions') ;;
  *) exit 92 ;;
esac
`,
        { mode: 0o755 },
      );
      fs.writeFileSync(
        path.join(bin, "pnpm"),
        `#!/bin/sh
set -eu
printf 'pnpm %s\\n' "$*" >> "$HEAP_RELEASE_LOG"
`,
        { mode: 0o755 },
      );
    });

    afterEach(() => {
      fs.rmSync(repo, { recursive: true, force: true });
    });

    function release(type: string, branch: string, failManifest = false) {
      return spawnSync(
        process.execPath,
        [path.join(cli, "scripts/release.js"), type],
        {
          cwd: cli,
          encoding: "utf8",
          env: {
            PATH: bin,
            HEAP_RELEASE_LOG: log,
            HEAP_RELEASE_BRANCH: branch,
            HEAP_FAIL_MANIFEST: failManifest ? "1" : "0",
          },
        },
      );
    }

    it.each([
      ["patch", "main"],
      ["minor", "main"],
      ["major", "main"],
      ["beta", "release-test"],
      ["rc", "release-test"],
      ["promote", "main"],
    ])("runs the %s release gates without a docs directory", (type, branch) => {
      expect(fs.existsSync(path.join(repo, "docs-site"))).toBe(false);
      const result = release(type, branch);
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);

      const commands = fs.readFileSync(log, "utf8").trim().split("\n");
      expect(commands.filter((line) => line.startsWith("node "))).toEqual([
        "node scripts/check-manifest-continuity.js",
        `node scripts/bump-versions.js ${type}`,
        "node scripts/release-preflight.js check-versions",
      ]);
      expect(commands).toContain("pnpm --filter @mindfoldhq/trellis-core test");
      expect(commands).toContain("pnpm test");
      expect(commands).toContain(`git push origin HEAD:${branch} --tags`);
    });

    it("stops before tests and release writes when manifest continuity fails", () => {
      const result = release("beta", "release-test", true);
      expect(result.status).not.toBe(0);
      expect(fs.readFileSync(log, "utf8").trim().split("\n")).toEqual([
        "git rev-parse --abbrev-ref HEAD",
        "node scripts/check-manifest-continuity.js",
      ]);
    });

    it("rejects a prerelease on main before running any release gates", () => {
      const result = release("beta", "main");
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("beta releases do not come from main");
      expect(fs.readFileSync(log, "utf8").trim()).toBe(
        "git rev-parse --abbrev-ref HEAD",
      );
    });
  },
);
