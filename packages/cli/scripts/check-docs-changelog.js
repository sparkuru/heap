#!/usr/bin/env node
/**
 * Pre-release guard: the docs-site changelog for the target version MUST
 * exist before `release:beta` / `release:rc` / `release:promote` run.
 *
 * Background: release scripts tag + push in a single shell chain. Before
 * beta.10, if the AI operator skipped Step 7 of /trellis:create-manifest
 * (the docs-site MDX + docs.json wiring), the npm release would ship
 * without a user-facing changelog page and nobody would notice until a
 * user clicked the Changelog link and saw a 404. This script fails fast
 * with a clear message pointing at the missing files.
 *
 * Usage:
 *   node scripts/check-docs-changelog.js --type beta
 *   node scripts/check-docs-changelog.js --type rc
 *   node scripts/check-docs-changelog.js --type promote
 *
 * --type matches the release script variant: beta bumps the beta.N
 * counter, rc bumps the rc.N counter, promote strips the prerelease
 * suffix (0.5.0-rc.1 → 0.5.0).
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { computeNext } from "./bump-versions.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const DOCS_SITE = path.join(REPO_ROOT, "docs-site");

function readPackageVersion() {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(__dirname, "../package.json"), "utf-8"),
  );
  return pkg.version;
}

function isRegularFile(file) {
  try {
    return fs.lstatSync(file).isFile();
  } catch {
    return false;
  }
}

function main() {
  const args = process.argv.slice(2);
  const typeIdx = args.indexOf("--type");
  if (typeIdx === -1 || !args[typeIdx + 1]) {
    console.error("Error: --type <beta|rc|promote> required");
    process.exit(2);
  }
  const type = args[typeIdx + 1];
  if (!["beta", "rc", "promote"].includes(type)) {
    console.error(
      `Error: --type must be one of beta/rc/promote (got "${type}")`,
    );
    process.exit(2);
  }

  const current = readPackageVersion();
  const target = computeNext(current, type);

  const missing = [];
  const enPath = path.join(DOCS_SITE, "changelog", `v${target}.mdx`);
  const zhPath = path.join(DOCS_SITE, "zh", "changelog", `v${target}.mdx`);
  if (!isRegularFile(enPath)) missing.push(path.relative(REPO_ROOT, enPath));
  if (!isRegularFile(zhPath)) missing.push(path.relative(REPO_ROOT, zhPath));

  // docs.json should list both as pages. We check by string presence —
  // good enough to catch "forgot to wire the nav" without reimplementing
  // Mintlify's schema.
  const docsJsonPath = path.join(DOCS_SITE, "docs.json");
  if (!isRegularFile(docsJsonPath)) {
    missing.push("docs-site/docs.json");
  } else {
    const docsJson = fs.readFileSync(docsJsonPath, "utf-8");
    if (!docsJson.includes(`"changelog/v${target}"`)) {
      missing.push(
        `docs-site/docs.json (missing "changelog/v${target}" page entry)`,
      );
    }
    if (!docsJson.includes(`"zh/changelog/v${target}"`)) {
      missing.push(
        `docs-site/docs.json (missing "zh/changelog/v${target}" page entry)`,
      );
    }
  }

  if (missing.length > 0) {
    console.error(
      `\n❌ Cannot release v${target}: docs-site changelog is not wired up.\n`,
    );
    console.error("Missing:");
    for (const m of missing) console.error(`  - ${m}`);
    console.error(
      "\nRun /trellis:create-manifest Step 7 (docs-site changelogs) before\n" +
        "retrying the release. Commit the MDX files and docs.json in the\n" +
        "heap repository before running the release.\n",
    );
    process.exit(1);
  }

  const releasePaths = [enPath, zhPath, docsJsonPath].map((file) =>
    path.relative(REPO_ROOT, file).split(path.sep).join("/"),
  );
  const missingFromHead = releasePaths.filter((file) => {
    try {
      const entry = execFileSync("git", ["ls-tree", "-z", "HEAD", "--", file], {
        cwd: REPO_ROOT,
        encoding: "utf8",
      }).replace(/\0$/, "");
      const [metadata, recordedPath] = entry.split("\t", 2);
      if (
        recordedPath !== file ||
        !/^(100644|100755) blob [0-9a-f]+$/.test(metadata)
      ) {
        return true;
      }
      const headOid = metadata.split(" ")[2];
      const currentOid = execFileSync(
        "git",
        ["hash-object", `--path=${file}`, "--", file],
        { cwd: REPO_ROOT, encoding: "utf8" },
      ).trim();
      return currentOid !== headOid;
    } catch {
      return true;
    }
  });
  const dirty = execFileSync(
    "git",
    [
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
      "--",
      ...releasePaths,
    ],
    { cwd: REPO_ROOT },
  );
  if (missingFromHead.length > 0 || dirty.length > 0) {
    console.error(
      `❌ Cannot release v${target}: its changelog files and docs.json must ` +
        "be committed in heap before releasing.",
    );
    process.exit(1);
  }

  console.log(`✅ docs-site changelog wired for v${target}`);
}

main();
