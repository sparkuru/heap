import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { localTemplates, moved, safeName } from "./migrate-plan.js";

interface Line {
  body: string;
  ending: string;
}
interface Nested {
  path: string;
  content: string;
}

const gitRedirections = [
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
];

function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  let index = 0;
  while (index < text.length) {
    let end = index;
    while (end < text.length && text[end] !== "\n" && text[end] !== "\r") end++;
    let ending = "";
    if (text[end] === "\r") {
      ending = "\r";
      if (text[end + 1] === "\n") {
        ending = "\r\n";
        end += 2;
      } else end += 1;
    } else if (text[end] === "\n") {
      ending = "\n";
      end += 1;
    }
    lines.push({ body: text.slice(index, end - ending.length), ending });
    index = end;
  }
  return lines;
}

function joinLines(lines: Line[]): string {
  return lines.map((line) => line.body + line.ending).join("");
}

function walkFiles(root: string, relative: string): string[] {
  const out: string[] = [];
  const stack: [string, number][] = [[relative, 0]];
  while (stack.length) {
    const item = stack.pop();
    if (!item) break;
    const [current, depth] = item;
    let stat: fs.Stats | undefined;
    try {
      stat = fs.lstatSync(path.join(root, current), { throwIfNoEntry: false });
    } catch {
      continue;
    }
    if (!stat || stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) {
      if (depth >= 32) continue;
      let entries: string[];
      try {
        entries = fs.readdirSync(path.join(root, current)).sort();
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry === ".git") continue;
        stack.push([current + "/" + entry, depth + 1]);
      }
    } else if (stat.isFile() && stat.nlink === 1) out.push(current);
  }
  return out.sort();
}

function requiredRuntime(): Set<string> {
  const out = new Set<string>();
  for (const name of localTemplates().keys()) {
    if (
      /^\.trellis\/(?:scripts\/|bin\/heap(?:\.cmd)?$|\.gitattributes$)/.test(
        name,
      )
    )
      out.add(moved(name));
  }
  return out;
}

function migrateIgnoreRules(text: string): string {
  const lines = splitLines(text).map((line) => {
    if (!line.body || line.body.startsWith("#")) return line;
    const bang = line.body.startsWith("!") ? "!" : "";
    const pattern = line.body.slice(bang.length);
    const match = /^(\/?)(\.trellis)(?=\/|$)/.exec(pattern);
    if (!match) return line;
    const next = bang + match[1] + ".heap" + pattern.slice(match[0].length);
    return { ...line, body: next };
  });
  return joinLines(lines);
}

function explicitHeapRuleLines(text: string): Set<number> {
  const out = new Set<number>();
  for (const [index, line] of splitLines(text).entries()) {
    if (
      !line.body ||
      line.body.startsWith("#") ||
      line.body.startsWith("!") ||
      !/^\/?\.heap(?=\/|$)/.test(line.body)
    )
      continue;
    out.add(index);
  }
  return out;
}

function isSetting(body: string, value: string): boolean {
  return body.trim().split(/\s+/).includes(value);
}

function migrateJournalAttributes(text: string): string {
  const lines = splitLines(text);
  const journalPath =
    /^([ \t]*)(\/?)(\.trellis|\.heap)\/workspace\/\*\/journal-\*\.md([ \t]+.*)$/;
  const signature = (body: string): string | undefined => {
    const match = journalPath.exec(body);
    if (!match || !isSetting(match[4], "merge=union")) return undefined;
    return match[1] + match[2] + match[4].trim().replace(/\s+/g, " ");
  };
  const oldJournals: { index: number; signature: string }[] = [];
  const newSignatures = new Set<string>();
  for (const [index, line] of lines.entries()) {
    const match = journalPath.exec(line.body);
    if (!match || !isSetting(match[4], "merge=union")) continue;
    const sig = signature(line.body);
    if (!sig) continue;
    if (match[3] === ".trellis") oldJournals.push({ index, signature: sig });
    else newSignatures.add(sig);
  }
  if (!oldJournals.length) return text;
  const dropped = new Set<number>();
  for (const old of oldJournals) {
    const line = lines[old.index];
    const match = journalPath.exec(line.body);
    if (!match) continue;
    if (newSignatures.has(old.signature)) {
      dropped.add(old.index);
      continue;
    }
    const next = line.body.replace(match[3], ".heap");
    newSignatures.add(old.signature);
    lines[old.index] = { ...line, body: next };
  }
  if (dropped.size) {
    const kept: Line[] = [];
    for (const [index, line] of lines.entries()) {
      if (dropped.has(index)) continue;
      kept.push(line);
    }
    return joinLines(kept);
  }
  return joinLines(lines);
}

function escapeSegment(segment: string): string {
  const trailingStart = segment.replace(/ +$/, "").length;
  let out = "";
  for (let index = 0; index < segment.length; index++) {
    const char = segment[index];
    if (index >= trailingStart && char === " ") out += "\\ ";
    else if ("\\*?[]".includes(char)) out += "\\" + char;
    else out += char;
  }
  return out;
}

function anchored(name: string): string {
  return "/" + name.split("/").map(escapeSegment).join("/");
}

function directoryPrefixes(file: string): string[] {
  const parts = file.split("/");
  const out: string[] = [];
  for (let index = 1; index < parts.length; index++)
    out.push(parts.slice(0, index).join("/") + "/");
  return out;
}

interface TreeNode {
  files: Set<string>;
  dirs: Map<string, TreeNode>;
}

function treeNode(): TreeNode {
  return { files: new Set(), dirs: new Map() };
}

function addTreeFile(node: TreeNode, parts: string[]): void {
  let current = node;
  for (const part of parts.slice(0, -1)) {
    let child = current.dirs.get(part);
    if (!child) {
      child = treeNode();
      current.dirs.set(part, child);
    }
    current = child;
  }
  const leaf = parts[parts.length - 1];
  if (leaf) current.files.add(leaf);
}

function emitTree(base: string, node: TreeNode, out: string[]): void {
  out.push("!" + anchored(base) + "/");
  out.push(anchored(base) + "/*");
  for (const file of [...node.files].sort())
    out.push("!" + anchored(base + "/" + file));
  for (const [name, child] of [...node.dirs].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  ))
    emitTree(base + "/" + name, child, out);
}

function appendRules(text: string, rules: string[]): string {
  if (!rules.length) return text;
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const separator =
    !text || text.endsWith("\n") || text.endsWith("\r") ? "" : newline;
  return text + separator + rules.join(newline) + newline;
}

function readSafeText(file: string): string | undefined {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024 * 1024)
      return undefined;
    const bytes = fs.readFileSync(file);
    const text = bytes.toString("utf8");
    return Buffer.from(text).equals(bytes) ? text : undefined;
  } catch {
    return undefined;
  }
}

function externalIgnoreRules(root: string): {
  info?: string;
  global?: string;
} {
  const result: { info?: string; global?: string } = {};
  const pathResult = spawnSync(
    "git",
    ["rev-parse", "--git-path", "info/exclude"],
    { cwd: root, encoding: "utf8" },
  );
  if (!pathResult.error && pathResult.status === 0) {
    const raw = pathResult.stdout.trim();
    if (raw) {
      const target = path.isAbsolute(raw) ? raw : path.resolve(root, raw);
      result.info = readSafeText(target);
    }
  }
  const configResult = spawnSync(
    "git",
    ["config", "--path", "--get", "core.excludesFile"],
    { cwd: root, encoding: "utf8" },
  );
  let configured: string | undefined;
  if (
    !configResult.error &&
    configResult.status === 0 &&
    configResult.stdout.trim()
  ) {
    let raw = configResult.stdout.trim();
    if (raw.startsWith("~/")) {
      raw = path.join(process.env.HOME ?? os.homedir(), raw.slice(2));
    }
    configured = path.isAbsolute(raw) ? raw : path.resolve(root, raw);
  }
  if (configured !== undefined) {
    result.global = readSafeText(configured);
  } else {
    const configHome =
      process.env.XDG_CONFIG_HOME ??
      path.join(process.env.HOME ?? os.homedir(), ".config");
    result.global = readSafeText(path.join(configHome, "git", "ignore"));
  }
  return result;
}

function cleanGitEnv(
  temp: string,
  globalExcludes: string | undefined,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env))
    if (!key.startsWith("GIT_") || key === "GIT_EXEC_PATH") env[key] = value;
  env.HOME = temp;
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = os.devNull;
  env.GIT_CEILING_DIRECTORIES = temp;
  if (globalExcludes !== undefined) {
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = "core.excludesFile";
    env.GIT_CONFIG_VALUE_0 = globalExcludes;
  }
  return env;
}

function lowerBound(sorted: string[], value: string): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((sorted[mid] ?? "") < value) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function planGitRules(
  root: string,
  baseline: unknown,
  read: (name: string) => string | undefined,
  changes: Map<string, string>,
): void {
  if (baseline === "private") return;
  // Always snapshot both external files before planning any change.
  const originalIgnore = read(".gitignore");
  const originalAttributes = read(".gitattributes");

  if (originalAttributes !== undefined) {
    const migrated = migrateJournalAttributes(originalAttributes);
    if (migrated !== originalAttributes) {
      changes.set(".gitattributes", migrated);
    }
  }

  if (originalIgnore === undefined) return;

  const baselineOld = new Set<string>();
  const baselineKnown = Array.isArray(baseline);
  if (Array.isArray(baseline)) {
    for (const name of baseline) {
      if (
        typeof name === "string" &&
        name.startsWith(".trellis/") &&
        safeName(name)
      )
        baselineOld.add(name);
    }
  }
  const redirected = gitRedirections.filter(
    (key) => process.env[key] !== undefined,
  );
  const canGenerate = baselineKnown && !redirected.length;
  const required = requiredRuntime();
  const oldFiles = walkFiles(root, ".trellis");
  const nestedOld: Nested[] = [];
  for (const name of oldFiles) {
    if (name.split("/").pop() !== ".gitignore") continue;
    let content: string | undefined;
    try {
      content = read(name);
    } catch {
      content = undefined;
    }
    if (content !== undefined)
      nestedOld.push({ path: name, content: changes.get(name) ?? content });
  }
  const nestedPost = nestedOld.map((entry) => ({
    path: moved(entry.path),
    content: entry.content,
  }));

  const originalLines = splitLines(originalIgnore);
  const explicitLines = explicitHeapRuleLines(originalIgnore);
  const explicitText = [...explicitLines]
    .sort((a, b) => a - b)
    .map((index) => originalLines[index]?.body ?? "")
    .filter(Boolean)
    .join("\n");
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "heap-git-rules-"));
  try {
    const external = externalIgnoreRules(root);
    const template = path.join(temp, ".empty-template");
    fs.mkdirSync(template);
    const init = spawnSync("git", ["init", "-q", "--template=" + template], {
      cwd: temp,
      env: cleanGitEnv(temp, undefined),
      encoding: "utf8",
    });
    if (init.error || init.status !== 0) {
      console.warn(
        "Git rules planner could not inspect ignore rules locally; root .gitignore preserved.",
      );
      return;
    }
    const externalFile = path.join(temp, ".git", "external-exclude");
    if (external.global !== undefined)
      fs.writeFileSync(externalFile, external.global);

    const runGit = (
      rootContent: string | undefined,
      nested: Nested[],
      paths: string[],
      useExternal: boolean,
    ): string | undefined => {
      for (const entry of fs.readdirSync(temp)) {
        if (entry === ".git") continue;
        fs.rmSync(path.join(temp, entry), { recursive: true, force: true });
      }
      if (rootContent !== undefined)
        fs.writeFileSync(path.join(temp, ".gitignore"), rootContent);
      for (const item of nested) {
        if (
          !item.path ||
          item.path.startsWith("/") ||
          item.path.split("/").some((part) => !part || part === "..")
        )
          continue;
        const target = path.join(temp, item.path);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, item.content);
      }
      const infoDir = path.join(temp, ".git", "info");
      fs.mkdirSync(infoDir, { recursive: true });
      fs.writeFileSync(
        path.join(infoDir, "exclude"),
        useExternal ? (external.info ?? "") : "",
      );
      const env = cleanGitEnv(
        temp,
        useExternal && external.global !== undefined ? externalFile : undefined,
      );
      const args = [
        "--no-optional-locks",
        "-c",
        "core.fsmonitor=false",
        "check-ignore",
        "--no-index",
        "-z",
        "--stdin",
      ];
      const result = spawnSync("git", args, {
        cwd: temp,
        env,
        input: paths.join("\0") + "\0",
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
      });
      if (
        result.error ||
        result.stderr ||
        (result.status !== 0 && result.status !== 1) ||
        result.stdout.includes("\uFFFD") ||
        (result.stdout && !result.stdout.endsWith("\0"))
      )
        return undefined;
      return result.stdout;
    };

    const ignoredSet = (
      rootContent: string | undefined,
      nested: Nested[],
      paths: string[],
      useExternal: boolean,
    ): Set<string> | undefined => {
      if (!paths.length) return new Set();
      const output = runGit(rootContent, nested, paths, useExternal);
      if (output === undefined) return undefined;
      return new Set(output.split("\0").filter(Boolean));
    };

    const sortedOld = [...oldFiles].sort();
    const preProject = ignoredSet(originalIgnore, nestedOld, sortedOld, false);
    const preFull = ignoredSet(originalIgnore, nestedOld, sortedOld, true);
    if (!preProject || !preFull) {
      console.warn(
        "Git rules planner could not evaluate ignore rules; root .gitignore preserved.",
      );
      return;
    }
    const preExternal = ignoredSet("", [], sortedOld, true);
    if (!preExternal) {
      console.warn(
        "Git rules planner could not verify external Git excludes; root .gitignore preserved.",
      );
      return;
    }

    const desired = new Set<string>();
    const hidden = new Map<string, string>();
    const preservedVisible = new Set<string>();
    const externallyHiddenOld = new Set<string>();
    for (const oldName of oldFiles) {
      const next = moved(oldName);
      const tracked = baselineOld.has(oldName);
      const needed = required.has(next);
      const fullHidden = preFull.has(oldName);
      if (fullHidden && preExternal.has(oldName)) {
        hidden.set(next, oldName);
        externallyHiddenOld.add(oldName);
      } else if (tracked || needed) desired.add(next);
      else if (fullHidden) hidden.set(next, oldName);
      else if (!tracked && !needed) preservedVisible.add(next);
    }
    for (const oldName of baselineOld) {
      const next = moved(oldName);
      if (!hidden.has(next) && !externallyHiddenOld.has(oldName))
        desired.add(next);
    }
    for (const name of required) if (!hidden.has(name)) desired.add(name);

    const allNew = new Set<string>();
    for (const oldName of oldFiles) allNew.add(moved(oldName));
    for (const oldName of baselineOld) allNew.add(moved(oldName));
    for (const name of required) allNew.add(name);
    const sortedAll = [...allNew].sort();
    const sortedDesired = [...desired].sort();

    const candidate1 = migrateIgnoreRules(originalIgnore);
    const post1 = ignoredSet(candidate1, nestedPost, sortedAll, true);
    const rootCheckPaths = [
      ...new Set([
        ...sortedDesired,
        ".heap/",
        ...sortedDesired.flatMap(directoryPrefixes),
      ]),
    ].sort();
    const rootIgnored1 = ignoredSet(candidate1, [], rootCheckPaths, false);
    if (!post1 || !rootIgnored1) {
      console.warn(
        "Git rules planner could not verify candidate ignore rules; root .gitignore preserved.",
      );
      return;
    }

    let chosen = candidate1;
    let chosenPost = post1;
    let explicitBlocked = 0;
    let externalBlocked = 0;
    let explicitIgnored: Set<string> | undefined;
    let externalNew: Set<string> | undefined;
    if (canGenerate) {
      explicitIgnored = explicitText
        ? ignoredSet(explicitText, [], sortedDesired, false)
        : new Set();
      externalNew = ignoredSet("", [], sortedDesired, true);
      if (!explicitIgnored || !externalNew) {
        console.warn(
          "Git rules planner could not verify new exceptions; root .gitignore preserved.",
        );
        return;
      }
    }
    const broadProject = rootIgnored1.has(".heap/");
    if (broadProject) {
      console.warn(
        "Preserved broad root .gitignore rule hiding .heap; narrow it manually for intended files.",
      );
    } else if (canGenerate) {
      const dirKeys = new Set<string>();
      const exactKeys = new Set<string>();
      const skip = new Set<string>();
      for (const name of sortedDesired) {
        if (!post1.has(name) || !rootIgnored1.has(name)) continue;
        if (externalNew?.has(name)) {
          externalBlocked++;
          skip.add(name);
          continue;
        }
        if (explicitIgnored?.has(name)) {
          explicitBlocked++;
          skip.add(name);
          continue;
        }
        const prefixes = directoryPrefixes(name);
        const topDir = prefixes.find((prefix) => rootIgnored1.has(prefix));
        if (topDir) dirKeys.add(topDir);
        else if (!/[\r\n\0]/.test(name)) exactKeys.add(name);
      }
      const rules: string[] = [];
      for (const name of exactKeys) rules.push("!" + anchored(name));
      for (const topDir of [...dirKeys].sort()) {
        const base = topDir.slice(0, -1);
        const node = treeNode();
        let count = 0;
        for (
          let index = lowerBound(sortedDesired, topDir);
          index < sortedDesired.length;
          index++
        ) {
          const file = sortedDesired[index];
          if (!file?.startsWith(topDir)) break;
          if (skip.has(file) || /[\r\n\0]/.test(file)) continue;
          if (!file.startsWith(base + "/")) continue;
          addTreeFile(node, file.slice(base.length + 1).split("/"));
          count++;
        }
        if (count && (node.files.size || node.dirs.size))
          emitTree(base, node, rules);
      }
      if (rules.length) {
        const candidate2 = appendRules(candidate1, rules);
        const post2 = ignoredSet(candidate2, nestedPost, sortedAll, true);
        if (post2) {
          const exposed = [...hidden.keys()].filter((name) => !post2.has(name));
          const hiddenUntracked = [...preservedVisible].filter((name) =>
            post2.has(name),
          );
          const newlyHidden = sortedDesired.filter(
            (name) => post2.has(name) && !post1.has(name),
          );
          if (exposed.length || hiddenUntracked.length || newlyHidden.length) {
            console.warn(
              "Preserved root .gitignore visibility exceptions; manual review required for hidden or newly ignored files.",
            );
          } else {
            chosen = candidate2;
            chosenPost = post2;
          }
        }
      }
    }
    if (!canGenerate)
      console.warn(
        "Skipped new root .gitignore exceptions because the Git index baseline is unknown or Git environment overrides are set; review ignored paths.",
      );
    if (externalBlocked || externallyHiddenOld.size)
      console.warn(
        `Preserved ${externalBlocked + externallyHiddenOld.size} path(s) hidden by external or local Git excludes.`,
      );
    if (explicitLines.size)
      console.warn(
        `Preserved ${explicitLines.size} explicit .heap exclusion rule(s) in root .gitignore${
          explicitBlocked
            ? `; ${explicitBlocked} tracked or runtime path(s) remain ignored for review`
            : ""
        }.`,
      );

    const exposedChosen = [...hidden.keys()].filter(
      (name) => !chosenPost.has(name),
    );
    const hiddenChosenVisible = [...preservedVisible].filter((name) =>
      chosenPost.has(name),
    );
    if (exposedChosen.length || hiddenChosenVisible.length) {
      console.warn(
        "Could not safely update root .gitignore without changing hidden or visible files; rules preserved.",
      );
      return;
    }
    if (chosen !== originalIgnore) changes.set(".gitignore", chosen);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
