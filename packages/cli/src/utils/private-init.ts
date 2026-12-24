import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { captureFileAccessSnapshot, writeFileAtomic } from "./atomic-write.js";

import { isTemplateModified, loadHashes } from "./template-hash.js";

function inspect(root: string, name: string, directory = false): boolean {
  const parts = name.split("/");
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!stat) return false;
    if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink !== 1))
      throw new Error(`Unsafe link: ${current}`);
    if (directory || current !== path.join(root, name)) {
      if (!stat.isDirectory())
        throw new Error(`Expected directory: ${current}`);
    } else if (!stat.isFile())
      throw new Error(`Expected regular file: ${current}`);
  }
  return true;
}

export function isPrivateProject(cwd: string): boolean {
  // Ordinary projects may share a workflow root. Never follow it into private mode.
  const heap = path.join(cwd, ".heap");
  if (
    fs.lstatSync(heap, { throwIfNoEntry: false })?.isSymbolicLink() &&
    !fs.lstatSync(path.join(heap, ".private"), { throwIfNoEntry: false })
  ) {
    return false;
  }
  return inspect(cwd, ".heap/.private");
}

function checkTree(root: string, dir: string): void {
  for (const item of fs.readdirSync(path.join(root, dir), {
    withFileTypes: true,
  })) {
    const name = dir + "/" + item.name;
    if (item.name.toLowerCase() === ".git")
      throw new Error(`Nested repository: ${name}`);
    inspect(root, name, item.isDirectory());
    if (item.name.toLowerCase() === ".gitignore") {
      const rules = fs.readFileSync(path.join(root, name), "utf8");
      if (/^\uFEFF?!/m.test(rules))
        throw new Error(`Negated ignore rule in ${name}`);
    }
    if (item.isDirectory()) checkTree(root, name);
  }
}

function git(cwd: string, args: string[], input?: string): string | null {
  const result = spawnSync("git", args, {
    cwd,
    input,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_OPTIONAL_LOCKS: "0" },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (
      result.status === 1 &&
      !result.stderr &&
      ["check-ignore", "rev-parse"].includes(args[0])
    )
      return null;
    if (
      args[0] === "rev-parse" &&
      result.status === 128 &&
      result.stderr.startsWith("fatal: not a git repository") &&
      !fs.existsSync(path.join(cwd, ".git"))
    )
      return null;
    throw new Error(`git ${args[0]} failed: ${result.stderr || result.signal}`);
  }
  if (result.stderr) throw new Error(result.stderr);
  return result.stdout;
}

function validate(name: string): void {
  const parts = name.split("/");
  if (
    !name ||
    /[\p{Cc}\\:*?"<>|[\]]/u.test(name) ||
    parts.some(
      (p) => !p || /[. ]$/.test(p) || /^\.git(?:ignore|attributes)?$/i.test(p),
    ) ||
    /^\.(heap|trellis)$/i.test(parts[0])
  ) {
    throw new Error(`Unsafe generated path: ${JSON.stringify(name)}`);
  }
}

/** Call before writing any project files, with every external output as a POSIX relative filename. */
export function preparePrivateInit(
  cwd: string,
  generatedPaths: readonly string[],
): void {
  const root = path.resolve(cwd);
  if (fs.realpathSync(root) !== root)
    throw new Error(`Unsafe linked root: ${root}`);
  const files = [...new Set(generatedPaths)];
  files.forEach(validate);
  const repeat = isPrivateProject(root);
  const existing = files.filter((file) => inspect(root, file));
  if (inspect(root, ".heap", true)) {
    if (!repeat)
      throw new Error("Existing .heap conflicts with private initialization");
    checkTree(root, ".heap");
  }
  const targets = [".heap", ...files];
  const probes = new Set<string>([".heap/", ".heap/.private"]);
  inspect(root, ".gitignore");
  for (const file of files) {
    probes.add(file);
    const parts = file.split("/");
    while (parts.length > 1) {
      parts.pop();
      const parent = parts.join("/");
      if (targets.includes(parent))
        throw new Error(`Conflicting targets: ${parent}, ${file}`);
      probes.add(parent + "/");
      inspect(root, parent + "/.gitignore");
      if (
        fs.lstatSync(path.join(root, parent, ".git"), { throwIfNoEntry: false })
      )
        throw new Error(`Nested repository: ${parent}`);
    }
  }
  const overrides = [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG_COUNT",
    "GIT_CONFIG_PARAMETERS",
    "GIT_LITERAL_PATHSPECS",
    "GIT_GLOB_PATHSPECS",
    "GIT_NOGLOB_PATHSPECS",
    "GIT_ICASE_PATHSPECS",
  ].filter((key) => process.env[key] !== undefined);
  if (overrides.length)
    throw new Error(
      `Unsafe Git environment overrides: ${overrides.join(", ")}. Unset them in a clean process and retry.`,
    );
  const rules = targets.map((name) =>
    name === ".heap" ? "/.heap/" : "/" + name,
  );
  // Never expand the output set from receipt keys. Only compare caller-selected files.
  const hashes = repeat ? loadHashes(root) : {};
  const unverified = existing.filter(
    (file) =>
      !Object.hasOwn(hashes, file) || isTemplateModified(root, file, hashes),
  );
  const guidance = (outputs: string[]): string =>
    [
      "Do not run git add. Review each output below, including all contents of any listed directory.",
      "For confirmed private outputs only, manually add the corresponding lines to .git/info/exclude and verify each with git check-ignore -v before staging.",
      ...outputs,
    ].join("\n");
  const top = git(root, ["rev-parse", "--show-toplevel"]);
  if (top === null) {
    if (unverified.length)
      throw new Error(`Existing user files: ${unverified.join(", ")}`);
    console.warn(
      "No Git repository. Protection is not automatic after git init.\n" +
        guidance(rules),
    );
    return;
  }
  if (
    top.trimEnd() !== root ||
    !fs.lstatSync(path.join(root, ".git")).isDirectory() ||
    git(root, ["rev-parse", "--git-common-dir"]) !== ".git\n" ||
    fs.lstatSync(path.join(root, ".git/worktrees"), { throwIfNoEntry: false })
  ) {
    throw new Error(
      "Private setup requires a standalone Git repository root. Use a separate clone to avoid shared worktree excludes.",
    );
  }
  const relative = ".git/info/exclude";
  const exclude = path.join(root, relative);
  function protectionError(cause: unknown, outputs: string[]): Error {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return new Error(
      `Cannot protect private outputs via ${relative}: ${detail}\n` +
        "Treat the listed paths as unprotected until verified.\n" +
        guidance(outputs),
      { cause },
    );
  }
  let snapshot;
  let original: Buffer;
  try {
    snapshot = inspect(root, relative)
      ? captureFileAccessSnapshot(exclude)
      : undefined;
    original = snapshot ? fs.readFileSync(exclude) : Buffer.alloc(0);
  } catch (cause) {
    throw protectionError(cause, rules);
  }
  const lines = original.toString().split(/\r?\n/);
  const problems: string[] = [];
  const head = git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]);
  const tracked = git(root, [
    "--literal-pathspecs",
    "ls-files",
    "--cached",
    "-z",
    ...(head ? ["--with-tree=HEAD"] : []),
    "--",
    ...targets,
  ]);
  for (const file of tracked?.split("\0") ?? [])
    if (file) problems.push(`Tracked: ${file}`);
  for (const file of unverified) {
    if (!repeat || !lines.includes("/" + file))
      problems.push(`Existing user file: ${file}`);
  }
  const verifiedInstall =
    existing.length > unverified.length ||
    [".heap/workflow.md", ".heap/config.yaml", ".heap/.gitignore"].some(
      (key) =>
        Object.hasOwn(hashes, key) &&
        inspect(root, key) &&
        !isTemplateModified(root, key, hashes),
    );
  if (repeat && !lines.includes("/.heap/") && !verifiedInstall)
    problems.push("Cannot verify existing .heap ownership");
  if (repeat && problems.length && !tracked) problems.push(guidance(rules));
  const matches =
    git(
      root,
      ["check-ignore", "--no-index", "-v", "-z", "--stdin"],
      [...probes].join("\0") + "\0",
    )?.split("\0") ?? [];
  for (let i = 0; i + 3 < matches.length; i += 4) {
    if (matches[i + 2].startsWith("!"))
      problems.push(
        `Negated ignore rule for ${matches[i + 3]} in ${matches[i]}:${matches[i + 1]}`,
      );
  }
  if (problems.length) throw new Error(problems.join("\n"));
  const missing = rules.filter((rule) => !lines.includes(rule));
  if (!missing.length) return;
  const newline = original.length && original.at(-1) !== 10 ? "\n" : "";
  try {
    fs.mkdirSync(path.dirname(exclude), { recursive: true });
    writeFileAtomic(
      exclude,
      Buffer.concat([
        original,
        Buffer.from(newline + missing.join("\n") + "\n"),
      ]),
      snapshot
        ? {
            requireExisting: true,
            expectedIdentity: snapshot.identity,
            expectedAccessFingerprint: snapshot.fingerprint,
          }
        : { requireMissing: true },
    );
  } catch (cause) {
    throw protectionError(cause, missing);
  }
}
