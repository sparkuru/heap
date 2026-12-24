import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import type { Entry } from "./fork-store.js";
import fs from "node:fs";

export function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function safeText(value: string): string {
  if (
    !value.trim() ||
    /[\p{Cc}]|:\/\/|[^\s]+@[^\s]+:|(?:token|password|secret|api[_-]?key|authorization)\s*[:=]|bearer\s+|gh[pousr]_|github_pat_|glpat-|sk-[\w-]{16}|BEGIN .*PRIVATE KEY/iu.test(
      value,
    )
  )
    throw new Error("Unsafe text, URL or possible credential");
  return value;
}

export function git(...args: string[]): string {
  const result = spawnSync(
    "git",
    [
      "--no-lazy-fetch",
      "--no-replace-objects",
      "--no-optional-locks",
      "-c",
      "core.fsmonitor=false",
      ...args,
    ],
    {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, GIT_ALLOW_PROTOCOL: "", GIT_TERMINAL_PROMPT: "0" },
    },
  );
  if (
    result.status !== 0 ||
    (args[0] !== "cat-file" && result.stdout.includes("\ufffd"))
  )
    throw new Error(
      "Local Git read failed. Check refs, available objects and Git version.",
    );
  return result.stdout;
}

export function checkRoot(): void {
  if (
    process.env.GIT_COMMON_DIR ||
    process.env.GIT_DIR ||
    process.env.GIT_WORK_TREE ||
    process.env.GIT_INDEX_FILE ||
    fs.realpathSync(git("rev-parse", "--show-toplevel").trimEnd()) !==
      fs.realpathSync(".") ||
    git("rev-parse", "--is-shallow-repository").trim() !== "false"
  )
    throw new Error("Run from a complete local Git worktree root");
}

export function resolveCommit(ref: string): string {
  if (!/^[\w][\w./-]*$/.test(safeText(ref)) || ref.includes(".."))
    throw new Error("Expected a local ref or commit");
  return git(
    "rev-parse",
    "--verify",
    "--end-of-options",
    ref + "^{commit}",
  ).trim();
}

export function ancestor(base: string, tip: string): void {
  if (git("merge-base", base, tip).trim() !== base)
    throw new Error("History diverged from recorded position");
}

export interface Change {
  commit: string;
  status: string;
  path: string;
  from?: string;
}

export function changes(base: string, tip: string): Change[] {
  const rows: Change[] = [];
  const commits = git(
    "rev-list",
    "--reverse",
    "--topo-order",
    "--parents",
    base + ".." + tip,
  ).trim();
  if (!commits) return rows;
  for (const line of commits.split("\n")) {
    const [commit, parent] = line.split(" ");
    const fields = git(
      "diff-tree",
      "--root",
      "--no-commit-id",
      "--no-ext-diff",
      "--no-textconv",
      "-r",
      "-M",
      "--name-status",
      "-z",
      ...(parent ? [parent] : []),
      commit,
      "--",
    ).split("\0");
    for (let i = 0; i < fields.length - 1; ) {
      const status = fields[i++];
      const from = status.startsWith("R") ? safeText(fields[i++]) : undefined;
      const path = safeText(fields[i++]);
      if (!path.startsWith(".heap/fork/"))
        rows.push({ commit, status, path, from });
    }
  }
  return rows;
}

export function dirtyPaths(): string[] {
  // Even status can invoke a configured external clean filter on dirty files.
  const filters = git("config", "--name-only", "--list", "-z")
    .split("\0")
    .filter((key) => /^filter\..+\.(clean|process|required)$/.test(key))
    .flatMap((key) => [
      "-c",
      key + (key.endsWith(".required") ? "=false" : "="),
    ]);
  return git(
    ...filters,
    "status",
    "--porcelain=v1",
    "--no-renames",
    "--ignore-submodules=all",
    "-uall",
    "-z",
    "--",
    ".",
    ":(exclude).heap/fork",
  )
    .split("\0")
    .filter(Boolean)
    .map(safeText);
}

// Only emit identifiers, never raw patches or commit messages.
function identifiers(change: Change): Set<string> {
  if (
    change.status === "D" ||
    change.status === "T" ||
    git("ls-tree", change.commit, "--", ":(literal)" + change.path).startsWith(
      "160000",
    )
  )
    return new Set();
  const object = change.commit + ":" + change.path;
  if (
    Number(git("cat-file", "-s", object)) > 512000 ||
    git("cat-file", "-t", object).trim() !== "blob"
  )
    return new Set();
  const content = git("cat-file", "blob", object);
  if (content.includes("\0") || content.includes("\ufffd")) return new Set();
  const words = new Set<string>();
  for (const match of content.matchAll(
    /(?:\b(?:function|class|interface|def|type|func|export const)\s+|\b(?=[a-zA-Z_]\w*\s*\())([A-Za-z_]\w{3,47})\b/g,
  )) {
    const word = match[1];
    if (
      !/token|secret|password|key|gh[pousr]_|github_pat_|^(?:function|return|while|catch|switch|require|import|describe|expect|test)$/i.test(
        word,
      )
    )
      words.add(word);
  }
  return words;
}

// Rebuild links from existing reports so older ledgers need no migration.
export function reviewContext(
  history: Entry[],
  upstream: Change[],
  base: string,
): { missing: Set<string>; byPath: Map<string, Set<string>> } {
  const missing = new Set(
    git("ls-tree", "-r", "--name-only", "-z", base).split("\0"),
  );
  const byPath = new Map<string, Set<string>>();
  const seen = new Set<string>();
  function remember(c: Change): void {
    if (c.status === "D") missing.add(c.path);
    if (c.from) missing.add(c.from);
  }
  function link(c: Change, id: string): void {
    if (seen.has(id)) return;
    seen.add(id);
    const ids = byPath.get(c.path) ?? new Set<string>();
    if (c.from) {
      for (const old of byPath.get(c.from) ?? []) ids.add(old);
      if (missing.has(c.from)) missing.add(c.path);
    }
    ids.add(id);
    byPath.set(c.path, ids);
  }
  for (const e of history) {
    if (e.type !== "review") continue;
    e.localOnly.forEach(remember);
    for (const item of e.items) {
      item.shared.forEach(remember);
      if (item.kind === "local-deletion") missing.add(item.change.path);
      link(item.change, item.id);
    }
  }
  for (const c of upstream) link(c, digest([c.commit, c.path]));
  return { missing, byPath };
}

export function compare(
  local: Change[],
  upstream: Change[],
  head: string,
  historical: Set<string>,
): Pick<Extract<Entry, { type: "review" }>, "items" | "localOnly"> {
  const paths = (c: Change): string[] => (c.from ? [c.path, c.from] : [c.path]);
  const touched = new Set(upstream.flatMap(paths));
  const live = new Set(
    git("ls-tree", "-r", "--name-only", "-z", head).split("\0"),
  );
  // Keep per-commit upstream IDs, but compare only the latest local evidence per path.
  const latest = new Map<string, Change>();
  for (const c of local) for (const p of paths(c)) latest.set(p, c);
  const lastUpstream = new Map(upstream.map((c) => [c.path, c]));
  const index = new Map<string, Change[]>();
  for (const [p, c] of latest) {
    if (
      !upstream.length ||
      p !== c.path ||
      !live.has(p) ||
      (lastUpstream.size === 1 && lastUpstream.has(p))
    )
      continue;
    for (const word of identifiers(c)) {
      const matches = index.get(word) ?? [];
      matches.push(c);
      index.set(word, matches);
    }
  }
  const items = upstream.map((change) => {
    const shared = [
      ...new Set(paths(change).flatMap((p) => latest.get(p) ?? [])),
    ];
    const deleted =
      !live.has(change.path) &&
      paths(change).some(
        (p) =>
          !live.has(p) &&
          (historical.has(p) ||
            shared.some(
              (c) => c.from === p || (c.path === p && c.status === "D"),
            )),
      );
    const hits = new Map<Change, string[]>();
    if (index.size && lastUpstream.get(change.path) === change) {
      for (const word of identifiers(change)) {
        for (const c of index.get(word) ?? []) {
          if (shared.includes(c)) continue;
          const words = hits.get(c) ?? [];
          if (words.length < 6) words.push(word);
          hits.set(c, words);
          if (hits.size >= 12) break;
        }
        if (hits.size >= 12) break;
      }
    }
    const candidates = [...hits].map(([c, common]) => ({
      local: c,
      common,
      assessment:
        "Possible prior implementation or interface conflict; verify behavior, callers and tests",
    }));
    return {
      id: digest([change.commit, change.path]),
      change,
      kind: deleted
        ? "local-deletion"
        : shared.length
          ? "shared"
          : "upstream-only",
      shared,
      candidates,
    };
  });
  return {
    items,
    localOnly: local.filter((c) => !paths(c).some((p) => touched.has(p))),
  };
}
