import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FILE_NAMES } from "../constants/paths.js";

const entry = fileURLToPath(
  new URL("../templates/trellis/scripts/heap_doctor.py", import.meta.url),
);
const SYSTEM_PATHS = [
  "/usr/local/bin",
  "/usr/bin",
  "/bin",
  "/opt/homebrew/bin",
];

function within(target: string, root: string): boolean {
  const relative = path.relative(root, target);
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  );
}

function trustedPython(): string | undefined {
  if (process.platform !== "linux" && process.platform !== "darwin")
    return undefined;
  for (const directory of SYSTEM_PATHS) {
    const candidate = path.join(directory, "python3");
    try {
      const resolved = fs.realpathSync.native(candidate);
      const file = fs.statSync(resolved);
      if (!file.isFile() || (file.mode & 0o111) === 0) continue;
      if ((file.mode & 0o022) !== 0) continue;
      if (process.getuid?.() === file.uid && (file.mode & 0o200) !== 0)
        continue;
      let trustedParents = true;
      for (
        let parent = path.dirname(resolved);
        ;
        parent = path.dirname(parent)
      ) {
        const info = fs.statSync(parent);
        if ((process.getuid && info.uid !== 0) || (info.mode & 0o022) !== 0) {
          trustedParents = false;
          break;
        }
        if (parent === path.dirname(parent)) break;
      }
      if (trustedParents && within(resolved, directory)) return resolved;
    } catch {
      // Try the next fixed system location; never select Python from target PATH.
    }
  }
  return undefined;
}

function outputUnavailable(json: boolean, recursive: boolean): void {
  const report = {
    schema_version: 1,
    scope: {
      mode: recursive ? "recursive" : "single",
      location: "selected directory",
    },
    summary: {
      discovered: 0,
      checked: 0,
      pass: 0,
      fail: 0,
      warn: 0,
      unknown: 1,
      coverage_gaps: 1,
    },
    projects: [],
    coverage_gaps: [
      {
        status: "UNKNOWN",
        rule: "coverage.runtime",
        location: "<installed runtime>",
        observed: "A trusted system Python runtime is unavailable.",
        expected:
          "The installed CLI runtime is available for read-only inspection.",
        recommendation:
          "Install or select a trusted Heap runtime, then rerun the check.",
      },
    ],
  };
  if (json) process.stdout.write(`${JSON.stringify(report)}\n`);
  else {
    process.stdout.write(
      `Heap storage doctor (${recursive ? "recursive" : "single"})\n` +
        "Projects: 0 discovered, 0 checked; PASS 0, FAIL 0, WARN 0, UNKNOWN 1\n" +
        "UNKNOWN coverage.runtime at <installed runtime>: trusted inspection runtime unavailable.\n",
    );
  }
}

export async function runStorageDoctor(
  directory: string | undefined,
  options: { recursive?: boolean; json?: boolean },
): Promise<number> {
  const python = trustedPython();
  if (!python) {
    outputUnavailable(Boolean(options.json), Boolean(options.recursive));
    return 2;
  }
  const [{ PLATFORM_IDS }, { initPlatformFiles }] = await Promise.all([
    import("../configurators/index.js"),
    import("../configurators/private.js"),
  ]);
  const legacyOutputs = [
    FILE_NAMES.AGENTS,
    ...PLATFORM_IDS.flatMap((id) => initPlatformFiles(id, true)),
  ];
  const args = ["-ISB", entry, directory ?? "."];
  if (options.recursive) args.push("--recursive");
  if (options.json) args.push("--json");
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !key.startsWith("GIT_") && !key.startsWith("PYTHON"),
    ),
  );
  const customGitConfig = [
    process.env.GIT_CONFIG_COUNT !== undefined,
    process.env.GIT_CONFIG_PARAMETERS !== undefined,
    process.env.GIT_CONFIG_GLOBAL !== undefined &&
      process.env.GIT_CONFIG_GLOBAL !== "/dev/null",
    process.env.GIT_CONFIG_SYSTEM !== undefined &&
      process.env.GIT_CONFIG_SYSTEM !== "/dev/null",
  ].some(Boolean);
  if (customGitConfig) environment.HEAP_DOCTOR_GIT_CONFIG_UNVERIFIED = "1";
  environment.PATH = SYSTEM_PATHS.join(path.delimiter);
  const result = spawnSync(python, args, {
    cwd: process.cwd(),
    env: environment,
    encoding: "utf8",
    input: JSON.stringify({ legacy_outputs: legacyOutputs }),
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (
    result.error ||
    result.status === null ||
    result.status === undefined ||
    ![0, 1, 2].includes(result.status) ||
    !result.stdout
  ) {
    outputUnavailable(Boolean(options.json), Boolean(options.recursive));
    return 2;
  }
  process.stdout.write(result.stdout);
  return result.status;
}
