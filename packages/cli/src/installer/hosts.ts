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

export function run(root: string, args: string[]): string {
  const result = spawnSync(
    process.execPath,
    [path.join(root, "bin/heap"), ...args],
    {
      cwd: root,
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
function fingerprint(home: string, id: string): string | undefined {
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
  const platforms = detect(home);
  const plans = changes.map((id) => {
    const config = platforms.find((p) => p.id === id)?.config;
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
    writable(path.dirname(target));
    if (stat(target))
      fs.accessSync(target, fs.constants.R_OK | fs.constants.W_OK);
    if (config) {
      const receipt = path.join(
        home,
        ".heap/integrations/" + id + ".owner.json",
      );
      writable(path.dirname(receipt));
      const info = stat(receipt);
      if (info && (!info.isFile() || !(info.mode & 0o200)))
        throw new Error("Unsafe or read-only configuration: " + receipt);
    }
    if (fingerprint(home, id) !== managed[id])
      throw new Error("Foreign or edited Heap configuration: " + id);
    return { id, file, target };
  });
  for (const { id, file, target } of plans) {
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
    const original = shell && !keep ? fs.readFileSync(target) : undefined;
    const output = run(root, [group, keep ? "install" : "uninstall", id]);
    // Register recovery before checking the result. If the link moved,
    // report failed recovery and retain the runtime instead of redirecting undo.
    let remaining: { data: Buffer; identity: fs.BigIntStats } | undefined;
    undo.push(() => {
      checkTarget();
      if (original && remaining) {
        // A re-install would append the block after user text and change its
        // origin marker. Restore the exact preimage only if still unchanged.
        if (!fs.readFileSync(target).equals(remaining.data))
          throw new Error("Concurrent configuration edit: " + file);
        writeFileAtomic(target, original, {
          requireExisting: true,
          expectedIdentity: remaining.identity,
        });
      } else if (original && stat(target))
        throw new Error("Concurrent configuration edit: " + file);
      else if (!managed[id]) run(root, [group, "uninstall", id]);
      else if (previous) run(previous, [group, "install", id]);
      else throw new Error("Previous runtime unavailable for " + id);
      if (fingerprint(home, id) !== managed[id])
        throw new Error("Recovery fingerprint mismatch: " + id);
    });
    checkTarget();
    if (original && stat(target))
      remaining = {
        identity: fs.lstatSync(target, { bigint: true }),
        data: fs.readFileSync(target),
      };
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
        { cwd: root, encoding: "utf8", timeout: 10000 },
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
