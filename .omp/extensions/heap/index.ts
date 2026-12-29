import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { closeSync, existsSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync, statSync, readSync } from "node:fs";
import { join, dirname, basename, isAbsolute, relative, resolve } from "node:path";
import { createHash } from "node:crypto";
import { isUtf8 } from "node:buffer";

// ---------------------------------------------------------------------------
// Project root detection
// ---------------------------------------------------------------------------

function findProjectRoot(startDir: string): string | null {
   let current = startDir;
   while (true) {
      if (existsSync(join(current, ".heap"))) return current;
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
   }
   return null;
}

// ---------------------------------------------------------------------------
// Session identity helpers (mirrors Python _sanitize_key / _hash_value / _context_key)
// ---------------------------------------------------------------------------

function sanitizeKey(raw: string): string {
   const safe = raw.trim().replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+|[._-]+$/g, "");
   return safe ? safe.slice(0, 160) : "";
}

function hashValue(raw: string): string {
   return createHash("sha256").update(raw).digest("hex").slice(0, 24);
}

function buildContextKey(platformName: string, kind: string, value: string): string {
   if (kind === "transcript") {
      return `${platformName}_transcript_${hashValue(value)}`;
   }
   const safeValue = sanitizeKey(value);
   return safeValue ? `${platformName}_${safeValue}` : `${platformName}_${hashValue(value)}`;
}

function deriveContextKey(ctx?: { sessionManager?: { getSessionId?: () => string | undefined; getSessionFile?: () => string | undefined } }): string | null {
   const override = process.env.HEAP_CONTEXT_ID?.trim() || process.env.TRELLIS_CONTEXT_ID?.trim();
   if (override) return sanitizeKey(override) || hashValue(override);
   const sessionId = ctx?.sessionManager?.getSessionId?.();
   if (sessionId) {
      return buildContextKey("omp", "session", sessionId);
   }
   const sessionFile = ctx?.sessionManager?.getSessionFile?.();
   if (sessionFile) {
      return buildContextKey("omp", "transcript", sessionFile);
   }
   return null;
}

function isInsideRoot(root: string, candidate: string): boolean {
   const rel = relative(root, candidate);
   return rel === "" || (rel !== ".." && !rel.startsWith("../") && !rel.startsWith("..\\") && !isAbsolute(rel));
}

// ---------------------------------------------------------------------------
// Trusted context roots (mirrors packages/cli/src/commands/channel/context-trust.ts;
// standalone copy since templates don't import from the CLI package).
// ---------------------------------------------------------------------------

const AUTO_TRUST_ENTRIES = ["tasks", "workspace"];

function stripTrustValue(s: string): string {
   return s.trim().replace(/\s*#.*$/, "").trim().replace(/^['"]|['"]$/g, "");
}

function parseChannelTrustSection(content: string): { trustedDirs: string[]; autoTrustSymlinks?: boolean } {
   const lines = content.split("\n");
   const trustedDirs: string[] = [];
   let autoTrustSymlinks: boolean | undefined;
   let legacyAutoTrust: boolean | undefined;
   let inChannel = false;
   let inList = false;

   for (const raw of lines) {
      const line = raw.replace(/\r$/, "");
      const trimmed = line.trimEnd();
      if (trimmed.trim().startsWith("#")) continue;

      if (/^channel:\s*$/.test(trimmed)) {
         inChannel = true;
         inList = false;
         continue;
      }
      if (!inChannel) continue;

      if (trimmed.trim() !== "" && /^\S/.test(line)) {
         inChannel = false;
         inList = false;
         continue;
      }
      if (trimmed.trim() === "") continue;

      if (inList) {
         const item = trimmed.match(/^ {4}-\s*(.+)$/);
         if (item) {
            const val = stripTrustValue(item[1]!);
            if (val) trustedDirs.push(val);
            continue;
         }
         inList = false;
      }

      if (/^ {2}trusted_context_dirs:\s*$/.test(trimmed)) {
         inList = true;
         continue;
      }

      const boolMatch = trimmed.match(/^ {2}(auto_trust_(?:heap|trellis)_symlinks):\s*(.+)$/);
      if (boolMatch) {
         const key = boolMatch[1];
         const val = stripTrustValue(boolMatch[2]!).toLowerCase();
         if (val === "false" || val === "true") {
            if (key === "auto_trust_heap_symlinks") autoTrustSymlinks = val === "true";
            else legacyAutoTrust = val === "true";
         } else {
            process.stderr.write(`[channel] channel.${key}: invalid value '${val}', ignoring\n`);
         }
         continue;
      }
   }

   return { trustedDirs, autoTrustSymlinks: autoTrustSymlinks ?? legacyAutoTrust };
}

function resolveTrustedRoots(projectRoot: string): string[] {
   const configPath = join(projectRoot, ".heap", "config.yaml");
   let config: { trustedDirs: string[]; autoTrustSymlinks?: boolean } = { trustedDirs: [] };
   if (existsSync(configPath)) {
      try {
         config = parseChannelTrustSection(readFileSync(configPath, "utf-8"));
      } catch {
         // ignore
      }
   }

   const roots: string[] = [];
   for (const entry of config.trustedDirs) {
      try {
         roots.push(realpathSync(resolve(projectRoot, entry)));
      } catch {
         // entry not found or invalid — skip
      }
   }

   if (config.autoTrustSymlinks !== false) {
      for (const entryName of AUTO_TRUST_ENTRIES) {
         const entryPath = join(projectRoot, ".heap", entryName);
         try {
            if (lstatSync(entryPath).isSymbolicLink()) {
               roots.push(realpathSync(entryPath));
            }
         } catch {
            // missing / broken symlink — nothing to trust
         }
      }
   }

   return [...new Set(roots)];
}

function resolveProjectFile(
   projectRoot: string,
   file: string,
   trustedRoots: string[],
): string | null {
   try {
      const rootReal = realpathSync(projectRoot);
      const targetReal = realpathSync(resolve(projectRoot, file));
      if (isInsideRoot(rootReal, targetReal)) return targetReal;
      if (trustedRoots.some((root) => isInsideRoot(root, targetReal))) return targetReal;
      return null;
   } catch {
      return null;
   }
}

function displayProjectPath(projectRoot: string, filePath: string, taskDir?: string): string {
   const direct = relative(projectRoot, filePath).split("\\").join("/");
   if (direct && !direct.startsWith("../") && !isAbsolute(direct)) return direct;
   if (taskDir) {
      const taskRelative = relative(projectRoot, taskDir).split("\\").join("/");
      const taskLabel = taskRelative && !taskRelative.startsWith("../") && !isAbsolute(taskRelative)
         ? taskRelative
         : `.heap/tasks/${basename(taskDir)}`;
      const withinTask = relative(taskDir, filePath).split("\\").join("/");
      if (withinTask && !withinTask.startsWith("../") && !isAbsolute(withinTask)) {
         return `${taskLabel}/${withinTask}`;
      }
   }
   try {
      return relative(realpathSync(projectRoot), realpathSync(filePath)).split("\\").join("/");
   } catch {
      return relative(projectRoot, filePath).split("\\").join("/");
   }
}

// ---------------------------------------------------------------------------
// Active task resolution
// ---------------------------------------------------------------------------

function resolveActiveTaskStatus(
   projectRoot: string,
   contextKey: string | null,
): { status: string; taskDir: string | null; taskTitle: string | null } {
   if (!contextKey) return { status: "no_task", taskDir: null, taskTitle: null };
   const sessionFilePath = join(projectRoot, ".heap", ".runtime", "sessions", `${contextKey}.json`);

   const invalid = { status: "task_error", taskDir: null, taskTitle: null };
   let sessionData: Record<string, unknown>;
   try {
      const entry = lstatSync(sessionFilePath, { throwIfNoEntry: false });
      if (!entry) return { status: "no_task", taskDir: null, taskTitle: null };
      if (!entry.isFile()) return invalid;
      sessionData = JSON.parse(readFileSync(sessionFilePath, "utf-8"));
   } catch {
      return invalid;
   }

   const currentTask = sessionData?.current_task;
   if (typeof currentTask !== "string" || !currentTask.trim()) return invalid;

   // Same jail the jsonl-referenced files already go through below. `task.py`
   // now refuses to store a ref that leaves the project, but a session file
   // written before that fix can still hold one, and `heap update` does not
   // rewrite session files — so a poisoned pointer outlives the upgrade that
   // closed the writer.
   const taskRoots = resolveTrustedRoots(projectRoot);
   try { taskRoots.push(realpathSync(join(projectRoot, ".heap"))); }
   catch { /* missing heap root */ }
   const taskDir = resolveProjectFile(projectRoot, currentTask, taskRoots);
   if (!taskDir) return invalid;
   let taskData: Record<string, unknown>;
   try {
      taskData = JSON.parse(readFileSync(join(taskDir, "task.json"), "utf-8"));
   } catch {
      return invalid;
   }
   const status = taskData?.status;
   if (typeof status !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(status) ||
       ["no_task", "unknown", "unavailable", "task_error", "stale"].includes(status) ||
       status.startsWith("stale_")) return invalid;

   return {
      status,
      taskDir,
      taskTitle: typeof taskData.title === "string" ? taskData.title : null,
   };
}

// ---------------------------------------------------------------------------
// The human context report may contain project text. Keep it out of persisted messages.
const DELEGATED_CONTEXT_HINT =
   "Before work, run `heap context --mode startup` once and read applicable trusted instructions for the delegated scope only. Refresh after compaction or task changes. On older versions use `heap context`. Respect native precedence. Report gaps or conflicts. Never claim or infer a task from the list.";
const PROJECT_CONTEXT_HINT =
   "Phase hints never replace startup. Before answering run `./.heap/bin/heap context --mode startup` from a reviewed, trusted root unless complete valid startup is available for this same session and checkout. Refresh after compaction, task, phase or checkout changes, or invalidation. Answer read-only questions without asking to create tasks or advancing work. Before planning, resume or writes recheck rules, binding, phase and authority. Report gaps and pause affected work. Follow trusted rules in native order. Read missing or truncated rules via listed commands. Never infer a task or permission. Next steps apply only to authorized work.";

// ---------------------------------------------------------------------------
// Task context — prd.md, info.md, and jsonl-referenced spec/research files
// ---------------------------------------------------------------------------

type AgentType = "heap-implement" | "heap-check" | "heap-research" | null;

function taskContextJsonlNames(agentType?: AgentType): string[] {
   if (agentType === "heap-implement") return ["implement.jsonl"];
   if (agentType === "heap-check") return ["check.jsonl"];
   if (agentType === "heap-research") return [];
   return ["implement.jsonl", "check.jsonl"];
}

function taskContextInputPaths(projectRoot: string, taskDir: string, agentType?: AgentType): string[] {
   const trustedRoots = resolveTrustedRoots(projectRoot);
   const paths = new Set<string>([
      join(projectRoot, ".heap", "config.yaml"),
      join(taskDir, "prd.md"),
      join(taskDir, "info.md"),
   ]);
   for (const jsonlName of taskContextJsonlNames(agentType)) {
      const jsonlPath = join(taskDir, jsonlName);
      paths.add(jsonlPath);
      if (!existsSync(jsonlPath)) continue;
      const displayPath = displayProjectPath(projectRoot, jsonlPath, taskDir);
      const { lines } = readJsonlLines(jsonlPath, displayPath);
      for (const line of lines) {
         try {
            const row = JSON.parse(line.trim()) as Record<string, unknown>;
            const file = typeof row.file === "string" ? row.file.trim() : "";
            const candidatePath = file ? resolve(projectRoot, file) : "";
            if (candidatePath && isInsideRoot(resolve(projectRoot), candidatePath)) paths.add(candidatePath);
            const targetPath = file ? resolveProjectFile(projectRoot, file, trustedRoots) : null;
            if (targetPath) paths.add(targetPath);
         } catch {
            // Seed rows and malformed lines do not contribute referenced files.
         }
      }
   }
   return [...paths];
}

function taskContextSignature(projectRoot: string, taskDir: string, agentType?: AgentType): string {
   return taskContextInputPaths(projectRoot, taskDir, agentType).map((filePath) => {
      try {
         const stat = statSync(filePath);
         return `${filePath}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
      } catch {
         return `${filePath}:missing`;
      }
   }).join("\n");
}

interface ContextInjectionLimits {
   max_file_bytes: number;
   max_artifact_bytes: number;
   max_total_bytes: number;
}

const DEFAULT_CONTEXT_INJECTION_LIMITS: ContextInjectionLimits = {
   max_file_bytes: 32768,
   max_artifact_bytes: 65536,
   max_total_bytes: 131072,
};
const MAX_JSONL_BYTES = 1024 * 1024;

function stripInlineComment(value: string): string {
   let quote: string | null = null;
   for (let i = 0; i < value.length; i++) {
      const char = value[i];
      if (quote) {
         if (char === quote) quote = null;
         continue;
      }
      if (char === "'" || char === '"') {
         quote = char;
         continue;
      }
      if (char === "#" && (i === 0 || /\s/.test(value[i - 1]!))) {
         return value.slice(0, i);
      }
   }
   return value;
}

function unquoteYaml(value: string): string {
   return value.length >= 2 && value[0] === value[value.length - 1] &&
      (value[0] === "'" || value[0] === '"')
      ? value.slice(1, -1)
      : value;
}

function readContextInjectionLimits(projectRoot: string): ContextInjectionLimits {
   const limits = { ...DEFAULT_CONTEXT_INJECTION_LIMITS };
   let config = "";
   try { config = readFileSync(join(projectRoot, ".heap", "config.yaml"), "utf-8"); } catch { return limits; }

   let inSection = false;
   let sectionIndent = -1;
   for (const rawLine of config.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!inSection) {
         if (/^context_injection\s*:\s*(#.*)?$/.test(trimmed)) {
            inSection = true;
            sectionIndent = rawLine.length - rawLine.trimStart().length;
         }
         continue;
      }
      if (!trimmed || trimmed.startsWith("#")) continue;
      const indent = rawLine.length - rawLine.trimStart().length;
      if (indent <= sectionIndent) break;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/);
      if (!match || !(match[1] in limits)) continue;
      const rawValue = unquoteYaml(stripInlineComment(match[2]!).trim()).trim();
      if (!/^\d+$/.test(rawValue)) continue;
      (limits as unknown as Record<string, number>)[match[1]!] = Number.parseInt(rawValue, 10);
   }
   return limits;
}

class ContextBudget {
   private totalBytesUsed: number;
   private terminalSummaryEmitted = false;
   private stopped = false;
   constructor(private readonly maxTotalBytes: number, initialUsed = 0) {
      this.totalBytesUsed = initialUsed;
   }

   get used(): number {
      return this.totalBytesUsed;
   }

   hasRoom(bytes: number): boolean {
      return !this.stopped && (this.maxTotalBytes <= 0 || this.totalBytesUsed + bytes <= this.maxTotalBytes);
   }

   emit(text: string): string | null {
      const bytes = Buffer.byteLength(text, "utf-8");
      if (!this.hasRoom(bytes)) return null;
      this.totalBytesUsed += bytes;
      return text;
   }

   emitCandidate(primary: string | null, fallback: string | null): string | null {
      if (primary !== null) {
         const direct = this.emit(primary);
         if (direct !== null) return direct;
      }
      if (fallback !== null) {
         const notice = this.emit(fallback);
         if (notice !== null) return notice;
      }
      return this.emitTerminalSummary();
   }

   private emitTerminalSummary(): string | null {
      if (this.terminalSummaryEmitted) return null;
      this.terminalSummaryEmitted = true;
      this.stopped = true;
      const summary = "[heap: context limit reached; omitted entries remain authoritative on disk and require_read paths above.]";
      if (this.maxTotalBytes <= 0) {
         this.totalBytesUsed += Buffer.byteLength(summary, "utf-8");
         return summary;
      }
      const remaining = this.maxTotalBytes - this.totalBytesUsed;
      if (remaining <= 0) return null;
      const bounded = truncateUtf8(Buffer.from(summary, "utf-8"), remaining).toString("utf-8");
      this.totalBytesUsed += Buffer.byteLength(bounded, "utf-8");
      return bounded;
   }
}

type Utf8Status = "valid" | "incomplete" | "invalid";

function utf8Status(data: Buffer): Utf8Status {
   for (let index = 0; index < data.length; index++) {
      const lead = data[index]!;
      if (lead <= 0x7f) continue;

      let length: number;
      let secondMin = 0x80;
      let secondMax = 0xbf;
      if (lead >= 0xc2 && lead <= 0xdf) length = 2;
      else if (lead >= 0xe0 && lead <= 0xef) {
         length = 3;
         if (lead === 0xe0) secondMin = 0xa0;
         if (lead === 0xed) secondMax = 0x9f;
      } else if (lead >= 0xf0 && lead <= 0xf4) {
         length = 4;
         if (lead === 0xf0) secondMin = 0x90;
         if (lead === 0xf4) secondMax = 0x8f;
      } else return "invalid";

      if (index + length > data.length) {
         for (let tail = index + 1; tail < data.length; tail++) {
            const min = tail === index + 1 ? secondMin : 0x80;
            const max = tail === index + 1 ? secondMax : 0xbf;
            if (data[tail]! < min || data[tail]! > max) return "invalid";
         }
         return "incomplete";
      }
      const second = data[index + 1]!;
      if (second < secondMin || second > secondMax) return "invalid";
      for (let continuation = index + 2; continuation < index + length; continuation++) {
         const byte = data[continuation]!;
         if (byte < 0x80 || byte > 0xbf) return "invalid";
      }
      index += length - 1;
   }
   return "valid";
}

function truncateUtf8(data: Buffer, cap: number): Buffer {
   if (cap <= 0 || data.length <= cap) return data;
   if (utf8Status(data.subarray(0, cap)) === "valid") return data.subarray(0, cap);
   // A bounded read has already been validated as a complete UTF-8 stream.
   // Only its final, incomplete code point may make the cap prefix invalid.
   for (let end = cap - 1; end >= Math.max(0, cap - 4); end--) {
      const candidate = data.subarray(0, end);
      if (utf8Status(candidate) === "valid") return candidate;
   }
   return Buffer.alloc(0);
}

function isUtf8(data: Buffer): boolean {
   return utf8Status(data) === "valid";
}

function readFilePrefix(filePath: string, maxBytes: number): { data: Buffer; size: number } | null {
   let fd: number | null = null;
   try {
      fd = openSync(filePath, "r");
      if (maxBytes <= 0) {
         const data = readFileSync(fd);
         return { data, size: fstatSync(fd).size };
      }
      // Read a few extra bytes so a UTF-8 sequence crossing the cap can be
      // validated before truncateUtf8 removes its incomplete suffix. The
      // descriptor keeps the read bounded if the path is replaced or grows.
      const data = Buffer.allocUnsafe(maxBytes + 4);
      const bytesRead = readFully(fd, data);
      return { data: data.subarray(0, bytesRead), size: fstatSync(fd).size };
   } catch {
      return null;
   } finally {
      if (fd !== null) closeSync(fd);
   }
}

function readFully(fd: number, buffer: Buffer): number {
   let total = 0;
   while (total < buffer.length) {
      const bytesRead = readSync(fd, buffer, total, buffer.length - total, total);
      if (bytesRead === 0) break;
      total += bytesRead;
   }
   return total;
}

function omittedNotice(file: string, size: number | null, reason: string): string {
   const sizeText = size === null ? "unknown bytes" : `${size} bytes`;
   return `### ${file} [omitted]\n\n[heap: omitted (${reason}) — ${file} (${sizeText}); required_read: ${file}]`;
}

interface MaterializedFile {
   block: string | null;
   notice: string;
}

function materialize(
   targetPath: string,
   displayPath: string,
   reason: string,
   maxBytes: number,
   kind: "file" | "artifact",
): MaterializedFile {
   const file = readFilePrefix(targetPath, maxBytes);
   if (!file) {
      return { block: null, notice: omittedNotice(displayPath, null, `${kind} is missing or unreadable`) };
   }
   const { data, size } = file;
   const encodingStatus = utf8Status(data);
   if (data.includes(0) || encodingStatus === "invalid" || (encodingStatus === "incomplete" && size <= data.length)) {
      return { block: null, notice: omittedNotice(displayPath, size, `binary or non-UTF-8 ${kind}: ${reason}`) };
   }
   const truncated = truncateUtf8(data, maxBytes);
   let content = truncated.toString("utf-8");
   let status: "inline" | "truncated" = "inline";
   if (truncated.length < size) {
      status = "truncated";
      content += `\n[heap: truncated at ${maxBytes} bytes — read ${displayPath} for the full content]`;
   }
   return {
      block: `### ${displayPath} [${status}]\n\n${content}`,
      notice: omittedNotice(displayPath, size, `total context limit reached: ${reason}`),
   };
}

function readJsonlLines(jsonlPath: string, displayPath: string): { lines: string[]; omitted: string | null } {
   let fd: number | null = null;
   try {
      fd = openSync(jsonlPath, "r");
      const data = Buffer.allocUnsafe(MAX_JSONL_BYTES + 1);
      const bytesRead = readFully(fd, data);
      const size = fstatSync(fd).size;
      if (bytesRead > MAX_JSONL_BYTES || size > MAX_JSONL_BYTES) {
         return {
            lines: [],
            omitted: omittedNotice(displayPath, size, `manifest exceeds ${MAX_JSONL_BYTES} byte parse limit`),
         };
      }
      const content = data.subarray(0, bytesRead);
      if (!isUtf8(content)) {
         return { lines: [], omitted: omittedNotice(displayPath, size, "manifest is not valid UTF-8") };
      }
      return { lines: content.toString("utf-8").split(/\r?\n/), omitted: null };
   } catch {
      return { lines: [], omitted: omittedNotice(displayPath, null, "manifest is missing or unreadable") };
   } finally {
      if (fd !== null) closeSync(fd);
   }
}

function buildTaskContext(projectRoot: string, taskDir: string, agentType?: AgentType): string {
   const parts: string[] = [];
   // Resolved once per call (not per referenced file) — avoids re-parsing
   // config.yaml for every jsonl row.
   const trustedRoots = resolveTrustedRoots(projectRoot);
   const limits = readContextInjectionLimits(projectRoot);
   const prefix = "<task-context>\nContext is bounded by .heap/config.yaml. Files marked [truncated] or [omitted] remain authoritative on disk; use their required_read path before relying on missing detail.\n\n";
   const suffix = "\n</task-context>";
   const wrapperBytes = Buffer.byteLength(prefix + suffix, "utf-8");
   if (limits.max_total_bytes > 0 && limits.max_total_bytes < wrapperBytes) return "";
   const budget = new ContextBudget(limits.max_total_bytes, wrapperBytes);

   const appendCandidate = (primary: string | null, fallback: string | null = null): void => {
      const separator = parts.length > 0 ? "\n\n" : "";
      const output = budget.emitCandidate(
         primary === null ? null : separator + primary,
         fallback === null ? null : separator + fallback,
      );
      if (output !== null) parts.push(output);
   };

   // prd.md and info.md — always included
   const prdPath = join(taskDir, "prd.md");
   const relativePrdPath = displayProjectPath(projectRoot, prdPath, taskDir);
   if (existsSync(prdPath)) {
      const artifact = materialize(prdPath, relativePrdPath, "Requirements document", limits.max_artifact_bytes, "artifact");
      appendCandidate(artifact.block, artifact.notice);
   }
   const infoPath = join(taskDir, "info.md");
   const relativeInfoPath = displayProjectPath(projectRoot, infoPath, taskDir);
   if (existsSync(infoPath)) {
      const artifact = materialize(infoPath, relativeInfoPath, "Task information", limits.max_artifact_bytes, "artifact");
      appendCandidate(artifact.block, artifact.notice);
   }

   // Determine which jsonl files to read based on agent type
   const jsonlNames = taskContextJsonlNames(agentType);

   // A file may be referenced by both manifests. Use the resolved real path so
   // relative aliases and symlinked paths cannot consume the context budget twice.
   const includedPaths = new Set<string>();

   for (const jsonlName of jsonlNames) {
      const jsonlPath = join(taskDir, jsonlName);
      if (!existsSync(jsonlPath)) continue;

      const relativeJsonlPath = displayProjectPath(projectRoot, jsonlPath, taskDir);
      const manifest = readJsonlLines(jsonlPath, relativeJsonlPath);
      if (manifest.omitted) {
         appendCandidate(`## ${jsonlName}\n\n${manifest.omitted}`);
         continue;
      }

      const fileChunks: string[] = [];
      let sectionHeaderEmitted = false;
      for (const line of manifest.lines) {
         const trimmed = line.trim();
         if (!trimmed) continue;
         try {
            const row = JSON.parse(trimmed) as Record<string, unknown>;
            const file = typeof row.file === "string" ? row.file.trim() : "";
            if (!file) continue;
            const targetPath = resolveProjectFile(projectRoot, file, trustedRoots);
            if (!targetPath) continue;
            if (includedPaths.has(targetPath)) continue;
            includedPaths.add(targetPath);
            const materialized = materialize(targetPath, file, typeof row.reason === "string" ? row.reason : "-", limits.max_file_bytes, "file");
            const sectionPrefix = sectionHeaderEmitted
               ? "\n\n---\n\n"
               : `${parts.length > 0 ? "\n\n" : ""}## ${jsonlName}\n\n`;
            const output = budget.emitCandidate(
               materialized.block === null ? null : `${sectionPrefix}${materialized.block}`,
               `${sectionPrefix}${materialized.notice}`,
            );
            if (output !== null) {
               fileChunks.push(output);
               sectionHeaderEmitted = true;
            }
         } catch {
            // seed rows and malformed lines are non-fatal
         }
      }

      if (fileChunks.length > 0) parts.push(fileChunks.join(""));
   }

   if (parts.length === 0) return "";
   const context = `${prefix}${parts.join("")}${suffix}`;
   if (limits.max_total_bytes <= 0 || Buffer.byteLength(context, "utf-8") <= limits.max_total_bytes) return context;
   const suffixBytes = Buffer.byteLength(suffix, "utf-8");
   const bodyLimit = Math.max(0, limits.max_total_bytes - suffixBytes);
   const body = truncateUtf8(Buffer.from(`${prefix}${parts.join("")}`, "utf-8"), bodyLimit).toString("utf-8");
   return `${body}${suffix}`;
}

// ---------------------------------------------------------------------------
// Prompt injection config (escape hatch)
// ---------------------------------------------------------------------------

// Mirrors DEFAULT_PROMPT_INJECTION_SKIP_KEYWORD in inject-workflow-state.py:
// the skip keyword defaults to "no-heap"; an explicit "" disables the
// escape hatch entirely.
const DEFAULT_PROMPT_INJECTION_SKIP_KEYWORD = "no-heap";

// PyYAML-compatible resolution of scalars that parse as non-strings: null
// (empty, ~, null variants), bool (YAML 1.1 set), and numbers. Quoted scalars
// never reach this check and stay strings.
function isYamlNonStringScalar(raw: string): boolean {
   if (raw === "" || raw === "~" || /^(?:null|Null|NULL)$/.test(raw)) return true;
   if (/^(?:true|True|TRUE|false|False|FALSE|yes|Yes|YES|no|No|NO|on|On|ON|off|Off|OFF)$/.test(raw)) return true;
   // PyYAML int resolver: binary/octal/decimal/hex; leading-zero decimals are not ints.
   if (/^[-+]?(?:0[bB][01_]+|0[0-7_]+|0[xX][0-9a-fA-F_]+|[1-9][\d_]*|0)$/.test(raw)) return true;
   // PyYAML float resolver: requires a dot and a signed exponent ("1.5e+3",
   // not "1.5e3" — the latter stays a string in PyYAML).
   return /^[-+]?(?:\d[\d_]*\.[\d_]*|\.[\d_]+)(?:[eE][-+]\d+)?$/.test(raw) ||
      /^[-+]?\.(?:inf|Inf|INF)$/.test(raw) ||
      /^\.(?:nan|NaN|NAN)$/.test(raw);
}

function readPromptInjectionSkipKeyword(projectRoot: string): string {
   let config = "";
   try { config = readFileSync(join(projectRoot, ".heap", "config.yaml"), "utf-8"); } catch { return DEFAULT_PROMPT_INJECTION_SKIP_KEYWORD; }

   let inSection = false;
   let sectionIndent = -1;
   for (const rawLine of config.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!inSection) {
         if (/^prompt_injection\s*:\s*(#.*)?$/.test(trimmed)) {
            inSection = true;
            sectionIndent = rawLine.length - rawLine.trimStart().length;
         }
         continue;
      }
      if (!trimmed || trimmed.startsWith("#")) continue;
      const indent = rawLine.length - rawLine.trimStart().length;
      if (indent <= sectionIndent) break;
      const match = trimmed.match(/^skip_keyword\s*:\s*(.*)$/);
      if (!match) continue;
      const rawValue = stripInlineComment(match[1]!).trim();
      const unquoted = unquoteYaml(rawValue);
      // Preserve YAML scalar typing, mirroring _resolve_skip_keyword's
      // isinstance(raw, str) check: a bare non-string scalar (bool/null/
      // number, including an empty value) falls back to the default, while
      // quoted scalars — including an explicit "" — stay strings.
      if (unquoted === rawValue && isYamlNonStringScalar(rawValue)) {
         return DEFAULT_PROMPT_INJECTION_SKIP_KEYWORD;
      }
      return unquoted.trim();
   }
   return DEFAULT_PROMPT_INJECTION_SKIP_KEYWORD;
}

// Mirrors prompt_has_skip_keyword() in inject-workflow-state.py: hyphen counts
// as a word char so "no-heapx" / "xno-heap" / "foo-no-heap" don't
// match, but punctuation/whitespace boundaries do. Empty keyword never matches.
function shouldSkipWorkflowState(
   userInput: string,
   skipKeyword: string,
): boolean {
   if (!skipKeyword) return false;
   if (skipKeyword === DEFAULT_PROMPT_INJECTION_SKIP_KEYWORD && shouldSkipWorkflowState(userInput, "no-trellis")) return true;
   const escapedKeyword = skipKeyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
   const pattern = new RegExp(`(?<![\\w-])${escapedKeyword}(?![\\w-])`, "i");
   return pattern.test(userInput);
}

// ---------------------------------------------------------------------------
// Per-turn cache — prevents redundant workflow-state resolution within a
// single event cascade (input, before_agent_start, and context fire closely)
// ---------------------------------------------------------------------------

const SESSION_OVERVIEW_TEXT =
   "heap workflow system active. Use skills and agents as directed by the workflow state. " + PROJECT_CONTEXT_HINT;

function readTaskWorkflow(projectRoot: string, taskDir: string | null): string {
   let file = join(projectRoot, ".heap", "workflow.md");
   let bound = false;
   if (taskDir) {
      let task: unknown;
      try { task = JSON.parse(readFileSync(join(taskDir, "task.json"), "utf-8")); }
      catch { throw new Error(`Cannot read task record in ${taskDir}`); }
      if (!task || typeof task !== "object" || Array.isArray(task)) throw new Error(`Invalid task record in ${taskDir}`);
      const meta = (task as Record<string, unknown>).meta;
      if (meta && typeof meta === "object" && !Array.isArray(meta) && Object.hasOwn(meta, "trellis_workflow")) {
         const binding = (meta as Record<string, unknown>).trellis_workflow;
         if (!binding || typeof binding !== "object" || Array.isArray(binding)) throw new Error(`Invalid task workflow binding in ${taskDir}`);
         const data = binding as Record<string, unknown>;
         if (data.version !== 1 || typeof data.name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(data.name) ||
             typeof data.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(data.sha256)) {
            throw new Error(`Invalid task workflow binding in ${taskDir}`);
         }
         file = join(taskDir, "workflow.md");
         bound = true;
      }
   }
   try {
      if (bound && !lstatSync(file).isFile()) throw new Error("not a regular file");
      const bytes = readFileSync(file);
      if (!isUtf8(bytes)) throw new Error("not valid UTF-8");
      const content = bytes.toString("utf-8");
      if (bound && !content.trim()) throw new Error("empty workflow");
      return content;
   } catch (error) {
      if (bound) throw new Error(`Cannot read bound task workflow ${file}: ${error instanceof Error ? error.message : String(error)}`);
      return "";
   }
}

class TurnContextCache {
   constructor(private readonly overview: string) {}

   private key: string | null = null;
   private timestamp = 0;
   private workflowMsg = "";
   private skipThisTurn = false;
   private static readonly TTL_MS = 1500;

   // Called once per user turn (input event) with the skip decision for that
   // turn; invalidates the cache so every reader in the cascade
   // (before_agent_start, context) resolves the same turn state.
   beginTurn(skipThisTurn: boolean): void {
      this.skipThisTurn = skipThisTurn;
      this.key = null;
   }

   get(projectRoot: string, contextKey: string | null): { workflowMsg: string } {
      const now = Date.now();
      const { status, taskDir } = contextKey
         ? resolveActiveTaskStatus(projectRoot, contextKey)
         : { status: "no_task", taskDir: null };
      const unresolvedTask = status === "task_error" && !taskDir;
      const watched = [join(projectRoot, ".heap", "workflow.md")];
      if (taskDir) watched.push(join(taskDir, "task.json"), join(taskDir, "workflow.md"));
      const signature = watched.map((file) => {
         try {
            const s = lstatSync(file);
            return `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`;
         } catch { return "missing"; }
      }).join(":");
      const cacheKey = `${projectRoot}:${contextKey ?? ""}:${taskDir ?? ""}:${status}:${unresolvedTask}:${signature}`;
      if (
         this.key === cacheKey &&
         now - this.timestamp < TurnContextCache.TTL_MS
      ) {
         return { workflowMsg: this.workflowMsg };
      }

      let workflowMd = "";
      let workflowError = "";
      try {
         if (unresolvedTask) throw new Error("session binding or active task is invalid or inaccessible");
         workflowMd = readTaskWorkflow(projectRoot, taskDir);
      }
      catch (error) { workflowError = `Cannot load task workflow: ${error instanceof Error ? error.message : String(error)}`; }

      let workflowBody = workflowError;
      if (workflowMd) {
         const blocks = parseWorkflowStateBlocks(workflowMd);
         const activeBlock = blocks.find((b) => b.status === status);
         if (activeBlock) {
            workflowBody = `[workflow-state:${activeBlock.status}]\n${activeBlock.content}\n[/workflow-state:${activeBlock.status}]`;
         }
      }
      if (!workflowBody) {
         workflowBody = "Refer to workflow.md for current step.";
      }

      // When skip keyword is present, skip workflow state injection this turn
      this.workflowMsg = this.skipThisTurn
         ? ""
         : `<workflow-state>\n${workflowBody}\n</workflow-state>\n\n<session-overview>\n${this.overview}\n</session-overview>`;

      this.key = cacheKey;
      this.timestamp = now;
      return { workflowMsg: this.workflowMsg };
   }
}

// ---------------------------------------------------------------------------
// Workflow-state tag parsing
// ---------------------------------------------------------------------------

const WORKFLOW_STATE_RE =
   /\[workflow-state:([A-Za-z0-9_-]+)\]\s*\n([\s\S]*?)\n\s*\[\/workflow-state:\1\]/g;

interface WorkflowStateBlock {
   status: string;
   content: string;
}

function parseWorkflowStateBlocks(markdown: string): WorkflowStateBlock[] {
   const blocks: WorkflowStateBlock[] = [];
   for (const match of markdown.matchAll(WORKFLOW_STATE_RE)) {
      blocks.push({
         status: match[1],
         content: match[2].trim(),
      });
   }
   return blocks;
}

// ---------------------------------------------------------------------------
// Sub-agent detection
// ---------------------------------------------------------------------------

function isTaskContext(type?: string): boolean {
   return type === "heap-task-context" || type === "trellis-task-context";
}

function isWorkflowState(type?: string): boolean {
   return type === "heap-workflow-state" || type === "trellis-workflow-state";
}

const HEAP_AGENTS = new Set(["heap-implement", "heap-check", "heap-research"]);

function detectAgentType(): AgentType {
   const blocked = process.env.PI_BLOCKED_AGENT?.replace(/^trellis-/, "heap-");
   if (blocked && HEAP_AGENTS.has(blocked)) {
      return blocked as AgentType;
   }
   return null;
}

interface TaskContextCache {
   projectRoot: string;
   taskDir: string;
   agentType: AgentType;
   signature: string;
   content: string;
}

// ---------------------------------------------------------------------------
// Extension entry point
// ---------------------------------------------------------------------------

export default function(pi: ExtensionAPI): void {
   let projectRoot: string | null = null;
   const agentType = detectAgentType();
   const isSubAgent = agentType !== null;
   const turnCache = new TurnContextCache(isSubAgent ? DELEGATED_CONTEXT_HINT : SESSION_OVERVIEW_TEXT);
   let taskContextCache: TaskContextCache | null = null;

   // Tracks compaction boundaries — context handler skips scanning when no
   // compaction has occurred since last injection.
   let lastCompactionTs = 0;
   let lastInjectionTs = 0;

   const rememberContextKey = (ctx?: { sessionManager?: { getSessionId?: () => string | undefined; getSessionFile?: () => string | undefined } }): string | null => {
      const key = deriveContextKey(ctx);
      if (!key) return null;
      return key;
   };

   const getTaskContext = (taskDir: string, root: string): string => {
      const signature = taskContextSignature(root, taskDir, agentType);
      if (taskContextCache?.projectRoot === root && taskContextCache.taskDir === taskDir && taskContextCache.agentType === agentType && taskContextCache.signature === signature) {
         return taskContextCache.content;
      }
      const content = buildTaskContext(root, taskDir, agentType);
      taskContextCache = { projectRoot: root, taskDir, agentType, signature, content };
      return content;
   };

   pi.on("session_start", async (_event, ctx) => {
      projectRoot = findProjectRoot(ctx.cwd);
      const contextKey = rememberContextKey(ctx);

      if (!projectRoot) return;

      await pi.sendMessage({
         customType: "heap-session-context",
         content: isSubAgent
            ? DELEGATED_CONTEXT_HINT
            : `<session-context>\n${PROJECT_CONTEXT_HINT}\n</session-context>`,
         display: false,
      });

      const { taskDir } = contextKey || isSubAgent
         ? resolveActiveTaskStatus(projectRoot, contextKey)
         : { taskDir: null };
      if (taskDir) {
         const taskContext = getTaskContext(taskDir, projectRoot);
         if (taskContext) {
            await pi.sendMessage({
               customType: "heap-task-context",
               content: taskContext,
               display: false,
            });
         }
      }

      if (!isSubAgent) ctx.ui.notify("heap workflow system available", "info");
   });

   pi.on("session_before_compact", async () => {
      lastCompactionTs = Date.now();
   });

   pi.on("before_agent_start", async (_event, ctx) => {
      if (!projectRoot) {
         projectRoot = findProjectRoot(ctx.cwd);
      }
      if (!projectRoot) return;
      const contextKey = rememberContextKey(ctx);

      // Persistent injection: workflow state for this turn
      const cached = turnCache.get(projectRoot, contextKey);
      lastInjectionTs = Date.now();

      // Skip turn: inject nothing (escape hatch)
      if (!cached.workflowMsg) return;

      return {
         message: {
            customType: "heap-workflow-state",
            content: cached.workflowMsg,
            display: false,
         },
      };
   });

   // context fires before EVERY LLM API call (including tool-use continuations
   // and post-compaction agent.continue() paths). Acts as a safety net when
   // before_agent_start's persisted message was removed by compaction.
   pi.on("context", async (event, ctx) => {
      if (!projectRoot) return;
      const contextKey = rememberContextKey(ctx);

      const messages = event.messages as { role?: string; customType?: string; content?: string }[];
      const { taskDir } = contextKey || isSubAgent
         ? resolveActiveTaskStatus(projectRoot, contextKey)
         : { taskDir: null };
      const currentTaskContext = taskDir ? getTaskContext(taskDir, projectRoot) : "";
      const taskContextIndexes = messages
         .map((message, index) => isTaskContext(message.customType) ? index : -1)
         .filter((index) => index >= 0);
      const existingTaskContext = taskContextIndexes.length > 0
         ? messages[taskContextIndexes[0]]?.content ?? ""
         : "";
      const taskContextChanged = existingTaskContext !== currentTaskContext || taskContextIndexes.length > 1;
      let projectedMessages = messages;
      if (taskContextChanged) {
         const replacement = currentTaskContext
            ? { role: "custom" as const, customType: "heap-task-context", content: currentTaskContext, display: false, timestamp: Date.now() }
            : null;
         let replaced = false;
         projectedMessages = messages.flatMap((message) => {
            if (!isTaskContext(message.customType)) return [message];
            if (replaced || !replacement) return [];
            replaced = true;
            return [replacement];
         });
         if (replacement && !replaced) projectedMessages.push(replacement);
      }

      // Resolve the turn state before the fast path: a skip turn must still
      // run breadcrumb cleanup even when nothing else changed.
      const cached = turnCache.get(projectRoot, contextKey);
      const skipping = !cached.workflowMsg;

      // Fast path: no task change, no compaction, not skipping — all persisted context is current.
      if (!taskContextChanged && !skipping && lastInjectionTs > lastCompactionTs) return;

      if (skipping) {
         // Skip turn (escape hatch): drop any persisted breadcrumb from an
         // earlier turn so the skip actually takes effect.
         const withoutBreadcrumb = projectedMessages.filter(
            (message) => !(message.role === "custom" && isWorkflowState(message.customType)),
         );
         if (withoutBreadcrumb.length === projectedMessages.length && !taskContextChanged) return;
         lastInjectionTs = Date.now();
         return { messages: withoutBreadcrumb };
      }

      // Post-compaction: reverse-scan to confirm absence before injecting
      for (let i = projectedMessages.length - 1; i >= 0; i--) {
         if (projectedMessages[i].role === "custom" && isWorkflowState(projectedMessages[i].customType)) {
            lastInjectionTs = Date.now();
            return taskContextChanged ? { messages: projectedMessages } : undefined;
         }
      }

      lastInjectionTs = Date.now();
      return {
         messages: [
            ...projectedMessages,
            {
               role: "custom" as const,
               customType: "heap-workflow-state",
               content: cached.workflowMsg,
               display: false,
               timestamp: Date.now(),
            },
         ],
      };
   });

   // OMP passes Bash event.input through to the tool execution parameters, so
   // inject the session key through the shell-agnostic env field. An explicit
   // per-call value wins over the derived key.
   pi.on("tool_call", (event, ctx) => {
      if (event.toolName !== "bash") return;
      const contextKey = rememberContextKey(ctx);
      if (!contextKey) return;
      const input = event.input as { env?: Record<string, string> };
      if (input.env?.HEAP_CONTEXT_ID?.trim() || input.env?.TRELLIS_CONTEXT_ID?.trim()) return;
      input.env = { ...input.env, HEAP_CONTEXT_ID: contextKey };
   });

   pi.on("input", async (event, ctx) => {
      if (!projectRoot) {
         projectRoot = findProjectRoot(ctx.cwd);
      }
      // Resolve projectRoot on first input if session_start missed it
      if (!projectRoot) return;
      const contextKey = rememberContextKey(ctx);

      // Check if this turn should skip workflow state injection
      const skipKeyword = readPromptInjectionSkipKeyword(projectRoot);
      const skipThisTurn = shouldSkipWorkflowState(event.text ?? "", skipKeyword);

      // Record the turn's skip decision and pre-warm the cache so
      // before_agent_start and context can use it
      turnCache.beginTurn(skipThisTurn);
      turnCache.get(projectRoot, contextKey);
   });
}
