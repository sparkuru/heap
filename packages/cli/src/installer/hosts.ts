import { writeFileAtomic } from "../utils/atomic-write.js";
import {
  stat,
  writable,
  integrations,
  shells,
  type Managed,
} from "./storage.js";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

interface Platform {
  id: string;
  executable: string | null;
  config: string;
  configured: boolean;
  supported: boolean;
  integration?: string;
  authorization: string;
  effective: string;
}

export function findExecutable(id: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, id);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Inaccessible entries are not candidates. Never run the host.
    }
  }
  return null;
}

export function detect(home: string): Platform[] {
  const env = process.env;
  const configs: Record<string, string> = {
    codex: env.CODEX_HOME ?? path.join(home, ".codex"),
    claude: env.CLAUDE_CONFIG_DIR ?? path.join(home, ".claude"),
    opencode: path.join(
      env.XDG_CONFIG_HOME ?? path.join(home, ".config"),
      "opencode",
    ),
    copilot: path.join(home, ".copilot"),
    dsh: path.join(home, ".dsh"),
    omp: path.join(home, ".omp"),
  };
  return Object.entries(configs).map(([id, config]) => {
    return {
      id,
      executable: findExecutable(id),
      config,
      configured: path.isAbsolute(config) && fs.existsSync(config),
      supported: integrations.includes(id),
      authorization: "unknown",
      effective: "unknown",
    };
  });
}

export function run(
  root: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
): string {
  const result = spawnSync(
    process.execPath,
    [path.join(root, "bin/heap"), ...args],
    {
      cwd: root,
      env: {
        ...process.env,
        ...env,
        HEAP_MANAGED_PREFIX: path.dirname(path.dirname(root)),
      },
      encoding: "utf8",
      timeout: 30000,
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(
      `heap ${args.join(" ")}: ${result.stderr.trim() || "command failed"}`,
    );
  return result.stdout.trim();
}

// Only user settings may be linked. Resolve existing links strictly so a
// dangling link is never mistaken for a new configuration file.
function configTarget(file: string): string {
  if (!path.isAbsolute(file))
    throw new Error("Invalid configuration path: " + file);
  const entry = stat(file);
  if (!entry) return file;
  const target = entry.isSymbolicLink() ? fs.realpathSync.native(file) : file;
  const info = fs.lstatSync(target);
  if (!info.isFile() || info.nlink !== 1)
    throw new Error("Unsafe configuration: " + file);
  return target;
}

// Track only the runtime's ownership receipt or signed shell block. User
// settings outside that block may legitimately change between installs.
export function fingerprint(home: string, id: string): string | undefined {
  const shell = shells.includes(id);
  const entry = path.join(
    home,
    shell ? "." + id + "rc" : ".heap/integrations/" + id + ".owner.json",
  );
  const file = shell ? configTarget(entry) : entry;
  const info = stat(file);
  if (!info) return;
  if (!info.isFile() || info.nlink !== 1 || fs.realpathSync(file) !== file)
    throw new Error("Unsafe configuration: " + file);
  let data = fs.readFileSync(file);
  if (shell) {
    const start = data.indexOf("# >>> heap shell");
    if (start < 0) return;
    const end = "# <<< heap shell <<<\n";
    const stop = data.indexOf(end, start);
    if (stop < 0) throw new Error("Edited Heap block: " + file);
    data = data.subarray(start, stop + end.length);
  }
  return createHash("sha256").update(data).digest("hex");
}

export function binding(
  home: string,
  id: string,
): {
  file: string;
  target: string;
  receipt?: string;
} {
  const config = detect(home).find((p) => p.id === id)?.config;
  const file = config
    ? path.join(
        config,
        id === "opencode"
          ? "plugins/heap-private.js"
          : id === "claude"
            ? "settings.json"
            : "hooks.json",
      )
    : path.join(home, "." + id + "rc");
  const target = configTarget(file);
  return {
    file,
    target,
    receipt: config
      ? path.join(home, ".heap/integrations/" + id + ".owner.json")
      : undefined,
  };
}

interface Snapshot {
  data: Buffer;
  identity: fs.BigIntStats;
}

function snapshot(file: string): Snapshot | undefined {
  const identity = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!identity) return;
  if (
    !identity.isFile() ||
    identity.nlink !== 1n ||
    identity.size > 4194304n ||
    fs.realpathSync(file) !== file
  )
    throw new Error("Unsafe configuration: " + file);
  return { identity, data: fs.readFileSync(file) };
}

// Suspension affects hints, not ownership. Only the recovery probe ignores
// the disable flag so doctor still rejects absent, stale or edited blocks.
function verifyBinding(root: string, id: string): void {
  if (shells.includes(id)) {
    run(root, ["shell", "doctor", id], { HEAP_SHELL_DISABLE: undefined });
  } else if (!JSON.parse(run(root, ["integration", "doctor", id])).current) {
    throw new Error("Concurrent configuration edit: " + id);
  }
}

// A child may fail after publishing. Its last observed output is not proof
// that an intervening edit belongs to us. Check the generated command with
// the trusted runtime and account for all user bytes before restoring.
function verifyUpdate(
  root: string,
  id: string,
  before: Buffer[],
  after: Buffer[],
): void {
  verifyBinding(root, id);
  const conflict = new Error("Concurrent configuration edit: " + id);
  if (shells.includes(id)) {
    const outside = (data: Buffer): string =>
      data
        .toString()
        .replace(
          /^# >>> heap shell [^\n]*\n[\s\S]*?^# <<< heap shell <<<\n/m,
          "",
        );
    if (outside(before[0]) !== outside(after[0])) throw conflict;
    return;
  }

  const old = JSON.parse(before[1].toString());
  const next = JSON.parse(after[1].toString());
  if (id === "opencode") {
    old.sha256 = next.sha256;
  } else {
    // Match Document's JSONC tokens. Only verified command tokens may
    // change, even if a formatter used different JSON escapes.
    const tokens = /("(?:\\.|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)/g;
    const original = before[0].toString().split(tokens);
    const written = after[0].toString().split(tokens);
    if (original.length !== written.length) throw conflict;
    let changes = 0;
    for (const [i, value] of original.entries()) {
      if (value === written[i]) continue;
      if (
        i % 2 === 0 ||
        !value.startsWith('"') ||
        !written[i].startsWith('"') ||
        JSON.parse(value) !== old.command ||
        JSON.parse(written[i]) !== next.command
      )
        throw conflict;
      changes++;
    }
    if (changes !== (old.command === next.command ? 0 : old.events.length))
      throw conflict;
    old.command = next.command;
  }
  if (JSON.stringify(old) !== JSON.stringify(next)) throw conflict;
}

export function configure(
  home: string,
  root: string,
  previous: string | undefined,
  managed: Managed,
  desired: string[],
  undo: (() => void)[],
  warnings: string[],
): Managed {
  const result: Managed = {};
  const changes = [...new Set([...desired, ...Object.keys(managed)])].filter(
    (id) => {
      // Adding/removing another integration must not rewrite a retained host.
      if (root === previous && managed[id] && desired.includes(id)) {
        result[id] = managed[id];
        return false;
      }
      return true;
    },
  );
  const plans = changes.map((id) => {
    const { file, target, receipt } = binding(home, id);
    writable(path.dirname(target));
    if (stat(target))
      fs.accessSync(target, fs.constants.R_OK | fs.constants.W_OK);
    if (receipt) {
      writable(path.dirname(receipt));
      const info = stat(receipt);
      if (info && (!info.isFile() || !(info.mode & 0o200)))
        throw new Error("Unsafe or read-only configuration: " + receipt);
    }
    if (fingerprint(home, id) !== managed[id])
      throw new Error("Foreign or edited Heap configuration: " + id);
    return { id, file, target, receipt };
  });
  for (const { id, file, target, receipt } of plans) {
    const shell = shells.includes(id);
    const group = shell ? "shell" : "integration";
    const keep = desired.includes(id);
    function checkTarget(): void {
      if (configTarget(file) !== target)
        throw new Error("Concurrent configuration edit: " + file);
    }
    checkTarget();
    if (fingerprint(home, id) !== managed[id])
      throw new Error("Foreign or edited Heap configuration: " + id);
    const files = [target, ...(receipt ? [receipt] : [])];
    const before = files.map(snapshot);
    let written: (Snapshot | undefined)[] | undefined;
    // Register before launching the child. Even a timeout or nonzero exit
    // can follow a successful atomic rename of the settings and receipt.
    undo.push(() => {
      checkTarget();
      const after = written;
      const conflict = new Error("Concurrent configuration edit: " + file);
      if (!after) throw conflict;
      const unchanged = (a?: Snapshot, b?: Snapshot): boolean =>
        a ? !!b && a.data.equals(b.data) : !b;
      if (files.some((name, i) => !unchanged(snapshot(name), after[i])))
        throw conflict;
      if (before.every((item, i) => unchanged(item, after[i]))) return;
      if (keep && managed[id]) {
        const bytes = (item?: Snapshot): Buffer => {
          if (!item) throw conflict;
          return item.data;
        };
        verifyUpdate(root, id, before.map(bytes), after.map(bytes));
        for (const [i, name] of files.entries()) {
          if (!unchanged(before[i], after[i]))
            writeFileAtomic(name, bytes(before[i]), {
              requireExisting: true,
              expectedIdentity: after[i]?.identity,
            });
        }
      } else if (!keep && shell && before[0] && after[0]) {
        const original = before[0].data;
        const remaining = original
          .toString()
          .replace(
            /^# >>> heap shell ([^ ]+) [^\n]*\n[\s\S]*?^# <<< heap shell <<<\n/m,
            "",
          );
        if (
          after[0].data.toString() !== remaining &&
          !(
            original.includes("# >>> heap shell separator ") &&
            remaining === after[0].data.toString() + "\n"
          )
        )
          throw conflict;
        writeFileAtomic(target, original, {
          requireExisting: true,
          expectedIdentity: after[0].identity,
        });
      } else if (!managed[id]) {
        // Remove only a complete binding to this runtime. The runtime
        // checks ownership again and preserves unrelated user settings.
        verifyBinding(root, id);
        run(root, [group, "uninstall", id]);
      } else if (previous && !fingerprint(home, id)) {
        run(previous, [group, "install", id]);
      } else throw conflict;
      if (fingerprint(home, id) !== managed[id])
        throw new Error("Recovery fingerprint mismatch: " + id);
    });
    let output: string;
    try {
      output = run(root, [group, keep ? "install" : "uninstall", id]);
    } finally {
      checkTarget();
      written = files.map(snapshot);
    }
    if (keep) {
      const hash = fingerprint(home, id);
      if (!hash) throw new Error("Missing ownership receipt: " + id);
      result[id] = hash;
      if (
        shell
          ? process.env.HEAP_SHELL_DISABLE === "1"
          : JSON.parse(output).disabled
      )
        warnings.push(id + " is disabled");
    }
  }
  return result;
}

export function pythonVersion(python: string | null): string | null {
  if (!python) return null;
  const check = spawnSync(
    python,
    ["-ISB", "-c", "import sys;print('.'.join(map(str,sys.version_info[:3])))"],
    { encoding: "utf8", timeout: 5000 },
  );
  return check.status === 0 ? check.stdout.trim() : null;
}

// Use the read-only doctor directly, with bytecode and site imports disabled.
// No host executable or project script participates in detection.
export function inspectHosts(
  platforms: Platform[],
  home: string,
  python: string | null,
  root: string,
  managed: Managed,
  installed: boolean,
): void {
  for (const platform of platforms) {
    if (!platform.supported) continue;
    const id = platform.id;
    platform.integration = "unknown";
    if (!python) continue;
    try {
      const check = spawnSync(
        python,
        [
          "-ISB",
          path.join(root, "dist/templates/trellis/scripts/heap.py"),
          "--distribution",
          "integration",
          "doctor",
          id,
        ],
        {
          cwd: root,
          encoding: "utf8",
          timeout: 10000,
          env: {
            ...process.env,
            HEAP_MANAGED_PREFIX: installed
              ? path.dirname(path.dirname(root))
              : undefined,
          },
        },
      );
      if (check.status !== 0) throw new Error("Cannot verify configuration");
      const status = JSON.parse(check.stdout);
      if (managed[id] && fingerprint(home, id) !== managed[id])
        throw new Error("Changed receipt");
      platform.integration = !status.installed
        ? "absent"
        : !managed[id]
          ? "conflict"
          : installed && status.current
            ? "installed"
            : "needs_update";
    } catch {
      platform.integration = "conflict";
    }
  }
}
