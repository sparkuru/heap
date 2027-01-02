import fs from "node:fs";
import path from "node:path";
import { replacePythonCommandLiterals } from "../configurators/shared.js";
import { runtimeTemplates } from "../templates/trellis/index.js";

const guidance = [
  "AGENTS.md",
  "CLAUDE.md",
  "readme.md",
  "README.md",
  "mainline.md",
  ".heap/mainline.md",
  ".trellis-plus/policy.md",
  ".heap/trellis-plus/policy.md",
  ".heap/plus/policy.md",
  ".github/copilot-instructions.md",
  ".heap/workflow.md",
];
const script = /\.(?:py|sh|bash|[cm]?[jt]s|ps1)$/i;
const trees = [
  ["scripts", script],
  [".heap/spec", /\.md$/i],
  [".heap/agents", /\.md$/i],
  [".heap/scripts", script],
  [".heap/tasks", /(?:\.md|\/(?:task\.json|implement\.jsonl|check\.jsonl))$/i],
] as const;
const archive = ".heap/tasks/archive";
const context =
  /^\.heap\/tasks\/archive\/(?:[^/]+\/){1,2}(?:implement|check)\.jsonl$/;

function allowed(part: string): boolean {
  return (
    !part.startsWith(".") &&
    !/[\\:\p{Cc}\p{Cf}]/u.test(part) &&
    !/^(?:private|workspace|blueprints|node_modules|__pycache__)(?:$|[._-])/i.test(
      part,
    )
  );
}

// Never resolve through an intermediate link, even for an existence query.
function inspect(root: string, name: string): fs.Stats | undefined {
  let current = root;
  let stat = fs.lstatSync(root);
  for (const part of name.split("/")) {
    if (!stat.isDirectory()) return undefined;
    current = path.join(current, part);
    stat = fs.lstatSync(current);
  }
  return stat;
}

function missing(root: string, value: unknown): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.replaceAll("\\", "/");
  const prefix = root.replaceAll("\\", "/") + "/";
  const name = (
    normalized.startsWith(prefix) ? normalized.slice(prefix.length) : normalized
  )
    .replace(/^\.\//, "")
    .replace(/\/$/, "");
  if (
    !name.startsWith(".trellis/") ||
    !name
      .split("/")
      .slice(1)
      .every((p) => p && allowed(p))
  )
    return false;
  try {
    inspect(root, ".heap/" + name.slice(".trellis/".length));
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}

function countMissing(root: string, line: string): number {
  try {
    const entry: unknown = JSON.parse(line);
    if (!entry || typeof entry !== "object") return 0;
    return (
      Number("file" in entry && missing(root, entry.file)) +
      Number("path" in entry && missing(root, entry.path))
    );
  } catch {
    return 0;
  }
}

const perFileLimit = 5;

function stripUrls(line: string): string {
  // Remove individual URLs so a separate local command on the line survives.
  return line.replace(/(?:[a-z][\w+.-]{0,31}:)?\/\/[^\s<>"'`)]*/gi, "");
}

function hasLegacyReference(line: string): boolean {
  return /(?:^|[^\w.-])\.trellis[\\/](?!\.\.\.|<|\{)/.test(stripUrls(line));
}

function exampleLine(line: string): boolean {
  return /^\s*(?:[#>*-]+\s*)?(?:examples?\b|for example\b|for instance\b|e\.g\.|示例|例如|举例|比如)/i.test(
    line,
  );
}

function currentReference(line: string): boolean {
  const local = stripUrls(line);
  if (exampleLine(local)) return false;
  return /(?:^|[^\w.-])\.trellis[\\/](?!\.\.\.|<|\{)/.test(local);
}

function historicalReference(line: string): boolean {
  if (!hasLegacyReference(line)) return false;
  const local = stripUrls(line);
  if (exampleLine(local)) return false;
  if (
    /\b(?:previously|formerly|historically|used to|before (?:the )?migration|migrated from|old (?:layout|paths?|locations?)|previous (?:layout|paths?|locations?)|was renamed|were moved)\b|历史|以前|曾经|旧路径|旧版|迁移前/i.test(
      local,
    )
  )
    return true;
  return false;
}

const exampleHeading = /^(?:\d+(?:\.\d+)*\.?\s*)?(?:examples?|示例|举例)/i;
const historicalHeading =
  /^(?:\d+(?:\.\d+)*\.?\s*)?(?:histor(?:y|ical|ically)|archive[ds]?|research|历史|归档|研究)/i;

/** Best-effort diagnostics after publication. Never include source text or errors. */
export function reportLegacyPaths(root: string): void {
  let historical = 0;
  let historicalNotes = 0;
  let runtime: Map<string, string> | null | undefined;
  function visit(name: string, pattern?: RegExp, depth = 0): void {
    try {
      const stat = inspect(root, name);
      if (!stat) return;
      const archived = name === archive || name.startsWith(archive + "/");
      if (stat.isDirectory() && pattern && depth < (archived ? 4 : 12)) {
        for (const child of fs.readdirSync(path.join(root, name))) {
          const childName = name + "/" + child;
          if (
            !allowed(child) ||
            /^\.heap\/tasks\/[^/]+\/research$/.test(childName)
          )
            continue;
          visit(childName, pattern, depth + 1);
        }
        return;
      }
      if (
        !stat.isFile() ||
        stat.nlink !== 1 ||
        stat.size > 1024 * 1024 ||
        (archived ? !context.test(name) : pattern && !pattern.test(name))
      )
        return;
      const fd = fs.openSync(
        path.join(root, name),
        fs.constants.O_RDONLY |
          fs.constants.O_NOFOLLOW |
          fs.constants.O_NONBLOCK,
      );
      try {
        const opened = fs.fstatSync(fd);
        if (
          !opened.isFile() ||
          opened.nlink !== 1 ||
          opened.dev !== stat.dev ||
          opened.ino !== stat.ino
        )
          return;
        const bytes = fs.readFileSync(fd);
        if (name.startsWith(".heap/scripts/")) {
          if (runtime === undefined) {
            try {
              runtime = runtimeTemplates(replacePythonCommandLiterals);
            } catch {
              // Without the packaged catalog, scan the file as user content.
              runtime = null;
            }
          }
          const template = runtime?.get(name.slice(".heap/".length));
          if (template !== undefined && bytes.equals(Buffer.from(template)))
            return;
        }
        const text = bytes.toString("utf8");
        if (text.includes("\0")) return;
        let matches = 0;
        let exampleLevel = 0;
        let historyLevel = 0;
        for (const [index, line] of text.split(/\r?\n/).entries()) {
          if (archived) {
            historical += countMissing(root, line);
            continue;
          }
          const heading = /^ {0,3}(#{1,6})[ \t]+(.*?)\s*$/.exec(line);
          let inExample = false;
          let inHistory = false;
          if (heading) {
            const level = heading[1].length;
            if (exampleLevel && level <= exampleLevel) exampleLevel = 0;
            if (historyLevel && level <= historyLevel) historyLevel = 0;
            if (exampleHeading.test(heading[2])) {
              exampleLevel = level;
              inExample = true;
            } else if (historicalHeading.test(heading[2])) {
              historyLevel = level;
              inHistory = true;
            }
          }
          const example =
            inExample || exampleLevel > 0 || exampleLine(stripUrls(line));
          if (example) continue;
          if (inHistory || historyLevel > 0 || historicalReference(line)) {
            if (hasLegacyReference(line)) historicalNotes++;
            continue;
          }
          if (currentReference(line)) {
            if (++matches > perFileLimit) continue;
            console.warn(
              name +
                ":" +
                (index + 1) +
                (matches === 1
                  ? " Needs review: Review legacy path. Use .heap/ for current commands; keep historical wording unchanged."
                  : " Needs review: legacy path."),
            );
          }
        }
        if (matches > perFileLimit)
          console.warn(
            `${name} has ${matches} current legacy path lines. Showing the first ${perFileLimit}, omitted ${matches - perFileLimit}.`,
          );
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      // Missing or inaccessible entries must not affect the migration.
    }
  }

  try {
    if (
      !inspect(root, ".heap")?.isDirectory() ||
      fs.lstatSync(path.join(root, ".heap/.private"), { throwIfNoEntry: false })
    )
      return;
    for (const name of guidance) visit(name);
    for (const [name, pattern] of trees) visit(name, pattern);
    if (historical)
      console.warn(
        "Historical archived context: missing mapped .heap/ targets: " +
          historical +
          ". History left unchanged; this does not block migration.",
      );
    if (historicalNotes)
      console.warn(
        "Historical references in current files: " +
          historicalNotes +
          " line(s) mention legacy paths. Left unchanged; not a migration blocker.",
      );
  } catch {
    // Skip diagnostics if project privacy cannot be established.
  }
}
