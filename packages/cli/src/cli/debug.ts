import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VERSION } from "../constants/version.js";
import { hasPreferenceOption, isRuntimeCommand } from "./runtime.js";
import { isHelpFlag } from "./help.js";

const commands = new Set(
  "init update upgrade uninstall migrate ablate restore mem workflow platforms channel help version".split(
    " ",
  ),
);
const actions = new Map(
  Object.entries({
    task: "mode create add-context validate list-context start testing current finish set-branch set-base-branch set-scope set-meta rename archive list add-subtask remove-subtask list-archive",
    integration: "install update uninstall register doctor hook",
    project: "list attach detach register",
    history: "status log show restore retry",
    mem: "list search context extract projects help",
    channel:
      "create send wait interrupt spawn run rm prune list messages kill post forum thread context title",
    todo: "add list show remove",
  }),
);
const limit = 32;
const filename = /^event-\d{13}-[a-f0-9]{16}\.json$/;

function known(name: string): boolean {
  return commands.has(name) || isRuntimeCommand(name);
}

function allowed(command: string, action: string): boolean {
  return actions.get(command)?.split(" ").includes(action) === true;
}

function directory(create: boolean): string | undefined {
  let dir = os.homedir();
  const uid = process.geteuid?.();
  if (
    uid === undefined ||
    !path.isAbsolute(dir) ||
    fs.realpathSync.native(dir) !== dir
  )
    throw Error();
  for (const part of ["", ".heap", "debug"]) {
    dir = path.join(dir, part);
    if (create && part) {
      try {
        fs.mkdirSync(dir, { mode: 0o700 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    const info = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (!info && !create) return;
    if (
      !info?.isDirectory() ||
      info.uid !== uid ||
      info.mode & (part ? 0o077 : 0o022)
    )
      throw Error();
  }
  return dir;
}

function files(dir: string): string[] {
  return fs
    .readdirSync(dir)
    .filter((name) => filename.test(name))
    .sort()
    .reverse()
    .map((name) => path.join(dir, name));
}

function safe(info: fs.Stats): boolean {
  return (
    info.isFile() &&
    info.nlink === 1 &&
    info.uid === process.geteuid?.() &&
    !(info.mode & 0o077)
  );
}

function remove(file: string): void {
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!info) return;
  if (!safe(info)) throw Error();
  fs.unlinkSync(file);
}

function isPersonalInvocation(args: string[]): boolean {
  if (
    args[0] === "agreement" ||
    (args[0] === "help" && args[1] === "agreement")
  )
    return true;
  if (args[0] === "config") return hasPreferenceOption(args.slice(1));
  if (args[0] === "help" && args[1] === "config") {
    return hasPreferenceOption(args.slice(2));
  }
  return (
    args.length === 2 &&
    args.includes("--user") &&
    args.some((arg) => arg === "help" || isHelpFlag(arg))
  );
}

export function recordOnExit(args: string[]): void {
  const [first, second] = args;
  if (
    process.env.HEAP_DEBUG !== "1" ||
    !first ||
    isPersonalInvocation(args) ||
    ["debug", "status", "doctor", "setup"].includes(first)
  )
    return;
  const name = first === "--version" || first === "-v" ? "version" : first;
  const command = known(name) ? name : "unknown";
  const subcommand = allowed(command, second) ? second : null;
  process.once("exit", (exitCode) => {
    try {
      const dir = directory(true);
      if (!dir) return;
      const time = Date.now();
      const event = {
        time,
        durationMs: Math.round(process.uptime() * 1000),
        exitCode,
        command,
        subcommand,
      };
      // Independent immutable records avoid read/modify/write races between CLI processes.
      const file = path.join(
        dir,
        `event-${time}-${randomBytes(8).toString("hex")}.json`,
      );
      fs.writeFileSync(file, JSON.stringify(event), {
        flag: "wx",
        mode: 0o600,
      });
      for (const old of files(dir).slice(limit)) {
        try {
          remove(old);
        } catch {
          // Skip unsafe entries without blocking later pruning.
        }
      }
    } catch {
      // Diagnostics must never affect the command's exit status or output.
    }
  });
}

function readSmall(file: string, privateFile = false): string {
  const info = fs.lstatSync(file);
  if (
    !info.isFile() ||
    info.nlink !== 1 ||
    info.size > 512 ||
    (privateFile && !safe(info))
  )
    throw Error();
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
  );
  try {
    const opened = fs.fstatSync(fd);
    if (
      opened.ino !== info.ino ||
      opened.dev !== info.dev ||
      opened.nlink !== 1
    )
      throw Error();
    const buffer = Buffer.alloc(513);
    const size = fs.readSync(fd, buffer);
    if (size !== info.size) throw Error();
    return buffer.toString("utf8", 0, size);
  } finally {
    fs.closeSync(fd);
  }
}

function readEvent(file: string): object[] {
  try {
    const { time, durationMs, exitCode, command, subcommand } = JSON.parse(
      readSmall(file, true),
    ) as Record<string, unknown>;
    if (
      typeof time === "number" &&
      Number.isSafeInteger(time) &&
      path.basename(file).startsWith(`event-${time}-`) &&
      typeof durationMs === "number" &&
      Number.isSafeInteger(durationMs) &&
      durationMs >= 0 &&
      typeof exitCode === "number" &&
      Number.isInteger(exitCode) &&
      exitCode >= 0 &&
      exitCode <= 255 &&
      typeof command === "string" &&
      (command === "unknown" || known(command)) &&
      (subcommand === null ||
        (typeof subcommand === "string" && allowed(command, subcommand)))
    ) {
      return [{ time, durationMs, exitCode, command, subcommand }];
    }
  } catch {
    // Ignore incomplete, concurrently pruned or untrusted records.
  }
  return [];
}

const root = fileURLToPath(new URL("../../", import.meta.url));

function buildId(): string | undefined {
  try {
    const value = readSmall(path.join(root, "BUILD_ID")).trim();
    if (/^[a-f0-9]{12,64}$/.test(value)) return value;
  } catch {
    // Optional offline package metadata.
  }
}

// Only import the distribution's read-only probes. Never dispatch a project
// command or search the working tree for interpreters, modules or tickets.
const probe = `
import json, os, sys
from pathlib import Path
if sys.version_info < (3, 9):
    sys.exit(1)
sys.path.insert(0, sys.argv[1])
from common.active_task import resolve_context_key
from common.project_identity import Identity
from common.identity_files import inspect_path, read_small, require
from private_runtime_entry import probe, private, session_phase
from heap_integration import inspect_host

environment = sys.argv[2] == "environment"
p = probe()
result = dict(mode=p.status, python=".".join(map(str,sys.version_info[:3])))
if p.business_root:
    if environment and str(p.business_root).isprintable():
        result["root"] = str(p.business_root)
    result["location"] = "root" if p.business_root == Path.cwd() else "subdirectory"
for host in ("codex", "claude", "opencode"):
    try:
        state = inspect_host(host, "doctor")
        result[host] = "installed" if state["installed"] else "absent"
        result[host+"_status"] = ("absent" if not state["installed"] else
                                  "installed" if state["current"] else "needs_update")
        result[host+"_disabled"] = state["disabled"]
    except Exception:
        result[host+"_status"] = "conflict"

try:
    if p.status == "private":
        private.bind(p)
    elif p.status in ("shared", "legacy-private"):
        base = p.business_root / ".heap"
        p = Identity(p.status, p.business_root, knowledge_root=base, state_root=base / ".runtime")
    if environment and p.knowledge_root:
        try:
            info = inspect_path(p.knowledge_root / "workflow.md", directory=False)
            result["workflow"] = "available" if info and info.st_size else "missing"
        except Exception:
            pass
        try:
            name = os.getenv("HEAP_DEVELOPER", "").strip() or os.getenv("TRELLIS_DEVELOPER", "").strip()
            if not name:
                text = read_small(private.developer_file(p.business_root))
                name = next(line[5:].strip() for line in text.split(chr(10)) if line.startswith("name="))
            if name.isprintable() and len(name) <= 255:
                result["developer"] = private.developer_name(name)
        except Exception:
            pass
    key = None
    if os.getenv("HEAP_CONTEXT_ID", "").strip() or os.getenv("TRELLIS_CONTEXT_ID", "").strip():
        key = resolve_context_key()
    else:
        for host, env in (("dsh","DSH_SESSION_ID"), ("claude","CLAUDE_CODE_SESSION_ID"),
                          ("codex","CODEX_THREAD_ID"), ("copilot","COPILOT_SESSION_ID"),
                          ("copilot","COPILOT_SESSIONID")):
            if os.getenv(env, "").strip():
                result["host"] = host
                key = resolve_context_key({"session_id": os.environ[env]}, host, allow_environment_context=False)
                break
    if environment and p.state_root and not key:
        result["binding"] = "unbound"
    if key and p.state_root:
        inspect_path(p.state_root)
        # Validate the pointer separately before projecting its logical directory.
        # Never resolve an arbitrary task reference or scan other sessions.
        if environment:
            sessions = p.state_root / "sessions"
            pointer = sessions / (key + ".json")
            require(pointer.parent == sessions)
            ref = None
            if inspect_path(sessions) and inspect_path(pointer, directory=False):
                ref = json.loads(read_small(pointer)).get("current_task")
            if ref:
                name = ref.removeprefix(".heap/tasks/")
                require(ref != name and name.isprintable() and Path(name).name == name
                        and name not in (".", "..", "archive") and chr(92) not in name)
        phase = session_phase(p, key)
        if phase is None:
            result["binding"] = "unbound"
        elif phase in ("planning","in_progress","review","completed"):
            if environment:
                require(ref and json.loads(read_small(pointer)).get("current_task") == ref)
                result["task"] = ref
            result["binding"] = "bound"
            result["phase"] = phase
except Exception:
    pass
print(json.dumps(result))
`;

function systemTool(tool: "python3" | "git", args: string[]): string {
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", HOME: os.homedir() };
  for (const key of [
    "HEAP_DEVELOPER",
    "TRELLIS_DEVELOPER",
    "HEAP_INTEGRATION_DISABLE",
    "HEAP_DISABLE_HOOKS",
    "HEAP_HOOKS",
    "TRELLIS_DISABLE_HOOKS",
    "TRELLIS_HOOKS",
    "OPENCODE_NON_INTERACTIVE",
    "CODEX_HOME",
    "CLAUDE_CONFIG_DIR",
    "XDG_CONFIG_HOME",
    "HEAP_CONTEXT_ID",
    "TRELLIS_CONTEXT_ID",
    "DSH_SESSION_ID",
    "CLAUDE_CODE_SESSION_ID",
    "CODEX_THREAD_ID",
    "COPILOT_SESSION_ID",
    "COPILOT_SESSIONID",
  ]) {
    env[key] = process.env[key];
  }
  try {
    const result = spawnSync(`/usr/bin/${tool}`, args, {
      env,
      encoding: "utf8",
      timeout: 2000,
      killSignal: "SIGKILL",
      maxBuffer: 4096,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return result.status === 0 ? result.stdout.trim() : "";
  } catch {
    return "";
  }
}

interface HostStatus {
  integration: string;
  disabled: boolean | null;
}

interface ProbeResult {
  diagnostics: {
    platform: string;
    arch: string;
    node: string;
    python: string | null;
    git: string | null;
    mode: string;
    location: string;
    binding: string;
    host: string;
    integrations: Record<string, string>;
  };
  // These fields include local paths. Never spread them into debug exports.
  details: {
    root: string | null;
    developer: string | null;
    workflow: string;
    task: string | null;
    phase: string;
    hosts: Record<string, HostStatus>;
  };
}

export function readDiagnostics(environment = false): ProbeResult {
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(
      systemTool("python3", [
        "-ISB",
        "-c",
        probe,
        fileURLToPath(
          new URL("../templates/trellis/scripts/", import.meta.url),
        ),
        environment ? "environment" : "debug",
      ]),
    ) as Record<string, unknown>;
  } catch {
    // Keep the rest of the report usable without a system Python.
  }
  const choice = (key: string, ...values: string[]): string =>
    values.find((value) => data?.[key] === value) ?? "unknown";
  const installed = (key: string): string => choice(key, "installed", "absent");
  const status = (key: string): string =>
    choice(key, "installed", "absent", "needs_update", "conflict");
  const integration = (host: string): HostStatus => ({
    integration: status(host + "_status"),
    disabled:
      typeof data?.[host + "_disabled"] === "boolean"
        ? Boolean(data[host + "_disabled"])
        : null,
  });
  const details = {
    root:
      typeof data?.root === "string" && path.isAbsolute(data.root)
        ? data.root
        : null,
    developer: typeof data?.developer === "string" ? data.developer : null,
    task: typeof data?.task === "string" ? data.task : null,
    workflow: choice("workflow", "available", "missing"),
    phase: choice("phase", "planning", "in_progress", "review", "completed"),
    hosts: {
      codex: integration("codex"),
      claude: integration("claude"),
      opencode: integration("opencode"),
    },
  };
  const diagnostics = {
    platform: process.platform,
    arch: process.arch,
    node: process.versions.node,
    python:
      typeof data?.python === "string" &&
      /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(data.python)
        ? data.python
        : null,
    git:
      /^git version (\d+\.\d+\.\d+)/.exec(
        systemTool("git", ["--version"]),
      )?.[1] ?? null,
    mode: choice(
      "mode",
      "private",
      "shared",
      "legacy-private",
      "unmanaged",
      "conflict",
      "unavailable",
    ),
    location: choice("location", "root", "subdirectory"),
    binding: choice("binding", "bound", "unbound"),
    host: choice("host", "codex", "claude", "dsh", "copilot", "opencode"),
    integrations: {
      codex: installed("codex"),
      claude: installed("claude"),
      opencode: installed("opencode"),
    },
  };
  return { diagnostics, details };
}

export function runDebug({ clear }: { clear?: boolean }): void {
  const header = { schema: 1, cliVersion: VERSION, buildId: buildId() };
  let events: object[] = [];
  let storage = "available";
  try {
    const dir = directory(false);
    const names = dir ? files(dir) : [];
    if (clear) names.forEach(remove);
    else events = names.slice(0, limit).flatMap(readEvent);
  } catch {
    storage = "unavailable";
    if (clear) process.exitCode = 1;
  }
  console.log(
    JSON.stringify(
      clear
        ? { schema: 1, cleared: storage === "available" }
        : { ...header, ...readDiagnostics().diagnostics, storage, events },
      null,
      2,
    ),
  );
}
