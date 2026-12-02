import { execFileSync } from "node:child_process";

const EXCLUDED_PATHS = [
  ":(top,exclude)docs-site",
  ":(top,exclude)marketplace",
  ":(top,exclude).trellis",
];

/** Stage and commit release inputs without sweeping unrelated project data. */
export function stageAndCommitPreRelease(cwd) {
  execFileSync("git", ["add", "-A", "--", ...EXCLUDED_PATHS], {
    cwd,
    stdio: "inherit",
  });

  const staged = execFileSync(
    "git",
    ["diff", "--cached", "--name-only", "-z", "--", ...EXCLUDED_PATHS],
    { cwd },
  );
  if (staged.length === 0) return false;

  execFileSync(
    "git",
    ["commit", "-m", "chore: pre-release updates", "--", ...EXCLUDED_PATHS],
    { cwd, stdio: "inherit" },
  );
  return true;
}

/** Commit only the two package versions, leaving other staged work untouched. */
export function commitVersionFiles(cwd, version) {
  const files = ["package.json", "../core/package.json"];
  execFileSync("git", ["add", "--", ...files], { cwd, stdio: "inherit" });
  execFileSync("git", ["commit", "-m", version, "--", ...files], {
    cwd,
    stdio: "inherit",
  });
}
