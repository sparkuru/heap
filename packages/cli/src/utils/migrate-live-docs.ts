import fs from "node:fs";
import path from "node:path";

const maxDocumentBytes = 1024 * 1024;
const rootDocuments = new Set(["AGENTS.md", "README.md", "readme.md"]);
const forbiddenPart =
  /^(?:private|workspace|blueprints|node_modules|__pycache__|archive|archived|research|history)(?:$|[._-])/i;
const excludedTarget =
  /^\.trellis\/(?:tasks\/archive(?:\/|$)|tasks\/[^/]+\/research(?:\/|$)|spec\/(?:archive|archived|research|history)(?:\/|$))/;

/** Current documents the migration may safely inspect and update. */
export function liveDocument(name: string): boolean {
  if (rootDocuments.has(name)) return true;
  if (!name.startsWith(".trellis/spec/") || !name.endsWith(".md")) return false;
  const parts = name.split("/");
  if (parts.length < 3 || parts[0] !== ".trellis" || parts[1] !== "spec")
    return false;
  return parts
    .slice(2)
    .every(
      (part) =>
        !!part &&
        part !== "." &&
        part !== ".." &&
        !part.startsWith(".") &&
        !/[\\:\p{Cc}\p{Cf}]/u.test(part) &&
        !forbiddenPart.test(part),
    );
}

function safeRelative(name: string): boolean {
  if (!name || name.startsWith("/") || name.includes("\\")) return false;
  return name
    .split("/")
    .every((part) => !!part && part !== "." && part !== "..");
}

// Walk before reading. Never follow a leaf link or an intermediate link.
function lstatSafe(root: string, name: string): fs.Stats | undefined {
  if (name && !safeRelative(name)) return undefined;
  let current = root;
  let stat: fs.Stats | undefined;
  try {
    stat = fs.lstatSync(root, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
  if (!stat?.isDirectory() || stat.isSymbolicLink()) return undefined;
  for (const part of name ? name.split("/") : []) {
    if (!stat?.isDirectory()) return undefined;
    current = path.join(current, part);
    try {
      stat = fs.lstatSync(current, { throwIfNoEntry: false });
    } catch {
      return undefined;
    }
    if (!stat || stat.isSymbolicLink()) return undefined;
  }
  return stat;
}

function safeDocument(root: string, name: string): boolean {
  if (!liveDocument(name)) return false;
  const stat = lstatSafe(root, name);
  return (
    !!stat && stat.isFile() && stat.nlink === 1 && stat.size <= maxDocumentBytes
  );
}

function safeTarget(oldName: string): boolean {
  if (oldName === ".trellis/") return true;
  if (!oldName.startsWith(".trellis/") || excludedTarget.test(oldName))
    return false;
  const parts = oldName.slice(".trellis/".length).replace(/\/$/, "").split("/");
  return parts.every(
    (part) =>
      !!part &&
      part !== "." &&
      part !== ".." &&
      !/[\\:\0<>|?*\p{Cc}\p{Cf}]/u.test(part),
  );
}

function existsTarget(
  root: string,
  oldName: string,
  changes: Map<string, string>,
): boolean {
  const directory = oldName.endsWith("/");
  const name = directory ? oldName.slice(0, -1) : oldName;
  if (changes.has(name)) return !directory;
  if (directory) {
    for (const key of changes.keys()) {
      if (key.startsWith(name + "/")) return true;
    }
  }
  const stat = lstatSafe(root, name);
  if (!stat) return false;
  if (stat.isDirectory()) return true;
  return !directory && stat.isFile() && stat.nlink === 1;
}

function movedName(name: string): string {
  return name.replace(/^\.trellis(?=\/|$)/, ".heap");
}

const skipHeading =
  /^(?:\d+(?:\.\d+)*\.?\s*)?(?:histor(?:y|ical|ically)|legacy (?:paths?|layout|notes?)|archive[ds]?|research|examples?|old (?:paths?|layout)|before migration|历史|归档|研究|示例|举例|迁移前|旧版|旧路径)/i;
const skipLine =
  /^\s*(?:(?:#{1,6}|[>*+-]|\d+\.)\s*)*(?:examples?\b|for example\b|for instance\b|e\.g\.\b|示例|例如|举例|比如|histor(?:y|ical|ically)\b|previously\b|formerly\b|before (?:the )?migration\b|migrated from\b|old (?:layout|paths?|locations?)\b|历史|以前|过去|曾经|原来|原先|旧版|旧路径|旧布局|旧位置|旧地址|迁移前|归档|研究|research\b)/i;
const historyCue =
  /\b(?:previously|formerly|historically|used to|before (?:the )?migration|migrated from|old (?:layout|paths?|locations?)|previous (?:layout|paths?|locations?)|was renamed|were moved)\b|历史|以前|曾经|旧路径|旧版|迁移前/i;

function transformMarkdownDestination(
  raw: string,
  docName: string,
  root: string,
  changes: Map<string, string>,
): string {
  let wrapped = false;
  let value = raw;
  if (value.startsWith("<") && value.endsWith(">")) {
    wrapped = true;
    value = value.slice(1, -1);
  }
  if (
    !value ||
    value.startsWith("#") ||
    value.startsWith("/") ||
    /^[a-z][a-z0-9+.-]*:/i.test(value)
  )
    return raw;
  const anchor = value.search(/[?#]/);
  const pathPart = anchor >= 0 ? value.slice(0, anchor) : value;
  const suffix = anchor >= 0 ? value.slice(anchor) : "";
  if (!/\.trellis(?:[\\/]|$)/.test(pathPart)) return raw;
  const normalized = pathPart.replaceAll("\\", "/");
  if (!normalized || normalized.startsWith("/")) return raw;
  const directory = /[\\/]$/.test(pathPart);
  const oldDir = path.posix.dirname(docName);
  const resolved = path.posix.normalize(path.posix.join(oldDir, normalized));
  const oldTarget =
    resolved + (directory && !resolved.endsWith("/") ? "/" : "");
  if (!safeTarget(oldTarget) || !existsTarget(root, oldTarget, changes))
    return raw;
  const newDoc = movedName(docName);
  const newTarget = movedName(oldTarget);
  let relative = path.posix.relative(path.posix.dirname(newDoc), newTarget);
  if (directory && !relative.endsWith("/")) relative += "/";
  if (
    normalized.startsWith("./") &&
    !relative.startsWith("./") &&
    !relative.startsWith("../")
  )
    relative = "./" + relative;
  const next = relative + suffix;
  return wrapped ? `<${next}>` : next;
}

const cliCommands =
  "init|update|upgrade|uninstall|migrate|ablate|restore|mem|workflow|platforms|debug|probe|project|history|convert|private-convert|integration|context|developer|session|journal|task|todo|handoff|continue|fork|unattended|blueprint|channel|setup|status";

function rewriteCommands(value: string): string {
  let result = value.replace(
    new RegExp(
      `(?<![\\w./@-])trellis(?=\\s+(?:${cliCommands})\\b|\\s+--(?:help|version)\\b)`,
      "g",
    ),
    () => "heap",
  );
  result = result.replace(
    /(^|[^\w/])\/trellis:(start|continue|finish-work)\b/g,
    (_match, prefix: string, command: string) => prefix + "/heap:" + command,
  );
  result = result.replace(
    /\$trellis-(start|continue|finish-work)\b/g,
    (_match, command: string) => "$heap-" + command,
  );
  return result;
}

function replacePathToken(
  token: string,
  root: string,
  changes: Map<string, string>,
): string {
  let end = token.length;
  while (end > 0) {
    const last = token[end - 1];
    if (last === ".") {
      const previous = token[end - 2];
      if (previous === "." || previous === "/" || previous === "\\") break;
      end--;
      continue;
    }
    if (/[;:!?]/.test(last)) {
      end--;
      continue;
    }
    break;
  }
  const core = token.slice(0, end);
  const trailing = token.slice(end);
  const normalized = core.replaceAll("\\", "/");
  const match = /^(?:\.\/)?(\.trellis\/.*)$/.exec(normalized);
  if (!match) return token;
  const oldName = match[1];
  if (!safeTarget(oldName) || !existsTarget(root, oldName, changes))
    return token;
  const index = core.indexOf(".trellis");
  if (index < 0) return token;
  return (
    core.slice(0, index) +
    ".heap" +
    core.slice(index + ".trellis".length) +
    trailing
  );
}

function rewriteInlinePaths(
  value: string,
  root: string,
  changes: Map<string, string>,
): string {
  return value.replace(
    /(?<![\w./@-])(?:\.\/)?\.trellis(?=[\\/])[\\/][A-Za-z0-9._@+-]*(?:[\\/][A-Za-z0-9._@+-]*)*/g,
    (token: string, offset: number, whole: string) => {
      const after = whole[offset + token.length] ?? "";
      if (after === "<" || after === "{" || after === "$") return token;
      return replacePathToken(token, root, changes);
    },
  );
}

function transformSegment(
  segment: string,
  docName: string,
  root: string,
  changes: Map<string, string>,
  allowCommands: boolean,
): string {
  const protectedValues: string[] = [];
  const protect = (value: string): string => {
    const token = `\uE000${protectedValues.length}\uE001`;
    protectedValues.push(value);
    return token;
  };
  let result = segment.replace(/\]\(([^)\r\n]*)\)/g, (whole, inner: string) => {
    const parts = /^(\s*)(<[^>\r\n]+>|\S+)([\s\S]*)$/.exec(inner);
    if (!parts) return whole;
    const destination = transformMarkdownDestination(
      parts[2],
      docName,
      root,
      changes,
    );
    const nextInner = parts[1] + destination + parts[3];
    if (nextInner === inner && !inner.includes(".trellis")) return whole;
    return "](" + protect(nextInner) + ")";
  });
  if (/^[ \t]*\[[^\]\r\n]+\]:[ \t]*\S+/.test(result)) {
    result = result.replace(
      /^([ \t]*\[[^\]\r\n]+\]:[ \t]*)(<[^>\r\n]+>|\S+)([\s\S]*)$/,
      (whole, prefix: string, destination: string, tail: string) => {
        const next = transformMarkdownDestination(
          destination,
          docName,
          root,
          changes,
        );
        if (next === destination && !destination.includes(".trellis"))
          return whole;
        return prefix + protect(next + tail);
      },
    );
  }
  result = result.replace(
    /(?:[a-z][\w+.-]{0,31}:)?\/\/[^\s<>"'`)]*/gi,
    (url: string) => protect(url),
  );
  if (allowCommands) result = rewriteCommands(result);
  result = rewriteInlinePaths(result, root, changes);
  if (protectedValues.length) {
    result = result.replace(
      /\uE000(\d+)\uE001/g,
      (_match, index: string) => protectedValues[Number(index)] ?? "",
    );
  }
  return result;
}

function managedBlocks(text: string): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  const marker = /<!-- (HEAP|TRELLIS):(START|END) -->/g;
  let open: { kind: string; start: number } | undefined;
  for (const match of text.matchAll(marker)) {
    const at = match.index ?? 0;
    if (match[2] === "START") {
      open ??= { kind: match[1], start: at };
    } else if (open?.kind === match[1]) {
      ranges.push({ start: open.start, end: at + match[0].length });
      open = undefined;
    }
  }
  return ranges;
}

function transformDocument(
  name: string,
  text: string,
  root: string,
  changes: Map<string, string>,
): string {
  const agents = name === "AGENTS.md";
  const ranges = agents ? managedBlocks(text) : [];
  let sectionLevel = 0;
  let output = "";
  let offset = 0;
  while (offset < text.length) {
    let end = offset;
    while (end < text.length && text[end] !== "\r" && text[end] !== "\n") end++;
    let next = end;
    if (text[next] === "\r" && text[next + 1] === "\n") next += 2;
    else if (text[next] === "\r" || text[next] === "\n") next += 1;
    const line = text.slice(offset, end);
    const ending = text.slice(end, next);
    let nextLine = line;
    const heading = /^ {0,3}(#{1,6})[ \t]+(.*?)\s*$/.exec(line);
    let skip = false;
    if (heading) {
      const level = heading[1].length;
      if (sectionLevel && level <= sectionLevel) sectionLevel = 0;
      if (skipHeading.test(heading[2])) {
        sectionLevel = level;
        skip = true;
      }
    }
    if (!skip && (sectionLevel || skipLine.test(line) || historyCue.test(line)))
      skip = true;
    if (!skip) {
      if (!agents || !ranges.length) {
        nextLine = transformSegment(line, name, root, changes, !agents);
      } else {
        const lineEnd = offset + line.length;
        const pieces: string[] = [];
        let cursor = 0;
        for (const range of ranges) {
          if (range.end <= offset) continue;
          if (range.start >= lineEnd) break;
          const start = Math.max(range.start, offset) - offset;
          const finish = Math.min(range.end, lineEnd) - offset;
          const innerStart = Math.max(start, cursor);
          if (innerStart > cursor)
            pieces.push(
              transformSegment(
                line.slice(cursor, innerStart),
                name,
                root,
                changes,
                false,
              ),
            );
          if (finish > innerStart)
            pieces.push(
              transformSegment(
                line.slice(innerStart, finish),
                name,
                root,
                changes,
                true,
              ),
            );
          cursor = Math.max(cursor, finish);
        }
        if (cursor < line.length)
          pieces.push(
            transformSegment(line.slice(cursor), name, root, changes, false),
          );
        nextLine = pieces.join("");
      }
    }
    output += nextLine + ending;
    offset = next;
  }
  return output;
}

/**
 * Plan corrections for current project documents before migration writes.
 * All file content comes from the snapshot reader; nothing is written here.
 */
export function planLiveDocs(
  root: string,
  names: string[],
  read: (name: string) => string | undefined,
  changes: Map<string, string>,
): void {
  const candidates = new Set<string>();
  const add = (name: string): void => {
    if (safeDocument(root, name)) candidates.add(name);
  };
  for (const name of names) add(name);
  for (const name of rootDocuments) add(name);

  for (const name of [...candidates].sort()) {
    if (!safeDocument(root, name)) continue;
    let original: string | undefined;
    try {
      original = read(name);
    } catch {
      continue;
    }
    if (original === undefined) continue;
    const base = changes.get(name) ?? original;
    let next: string;
    try {
      next = transformDocument(name, base, root, changes);
    } catch {
      continue;
    }
    if (next !== base) changes.set(name, next);
  }
}
