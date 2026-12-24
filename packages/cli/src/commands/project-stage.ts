import fs from "node:fs";
import path from "node:path";

const managerSignals = new Map([
  ["package-lock.json", "npm"],
  ["npm-shrinkwrap.json", "npm"],
  ["pnpm-lock.yaml", "pnpm"],
  ["pnpm-workspace.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
]);

function readManifest(cwd: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(
      fs.readFileSync(path.join(cwd, "package.json"), "utf8"),
    );
    if (value && typeof value === "object" && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {
    // Optional discovery must not make an unreadable manifest fatal.
  }
  return {};
}

/** Snapshot root evidence before installation. Never include script bodies or PRD contents. */
export function inspectProject(cwd: string): {
  stage: "new" | "planning" | "in-progress";
  mainline: string | undefined;
  issues: string[];
  relatedFiles: string[];
} {
  const entries = fs.readdirSync(cwd, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
  const requirements = files.filter((name) => /^prd\.md$/i.test(name));
  const code = files.filter((name) =>
    /^[\p{L}\p{N}_. -]+$/u.test(name) &&
    /^(package\.json|pyproject\.toml|Cargo\.toml|go\.mod|Makefile)$|\.(?:[cm]?[jt]sx?|py|go|rs|java|cpp|c|rb|php)$/u.test(
      name,
    ),
  );
  const sources = entries
    .filter(
      (entry) =>
        entry.isDirectory() &&
        ["src", "lib", "packages", "app"].includes(entry.name),
    )
    .map((entry) => entry.name + "/")
    .sort();
  const signals = new Map(
    [...managerSignals].filter(([file]) => files.includes(file)),
  );
  const manifest = files.includes("package.json") ? readManifest(cwd) : {};
  if (typeof manifest.packageManager === "string") {
    const manager = /^(npm|pnpm|yarn|bun)(?:@|$)/.exec(
      manifest.packageManager,
    )?.[1];
    if (manager) signals.set("package.json#packageManager", manager);
  }
  const managers = new Set(signals.values());
  const issues: string[] = [];
  if (requirements.length > 1)
    issues.push(
      `Requirements: ${requirements.join(", ")}. Confirm the authoritative PRD with the owner.`,
    );
  if (managers.size > 1)
    issues.push(
      `Package managers: ${[...signals].map(([file, manager]) => `${file} (${manager})`).join(", ")}. Confirm the intended runner before using scripts.`,
    );

  const evidence = [...requirements, ...code, ...sources, ...signals.keys()];
  const stage =
    code.length || sources.length || signals.size
      ? "in-progress"
      : requirements.length
        ? "planning"
        : "new";
  const lines = [
    "# Project mainline",
    "",
    `Stage: ${stage}`,
    "",
    "## Sources",
    ...evidence.map((file) => `- \`${file}\``),
  ];
  const scripts = manifest.scripts;
  if (scripts && typeof scripts === "object") {
    const runner = [...managers][0] ?? "npm";
    const checks = Object.entries(scripts).filter(
      ([key, value]) =>
        /^(?:test|lint|check|typecheck|type-check|build|validate|verify)(?::[a-zA-Z0-9_-]+)*$/.test(
          key,
        ) &&
        typeof value === "string" &&
        value.trim() &&
        !value.includes("Error: no test specified"),
    );
    if (checks.length) {
      lines.push("", "## Validation (discovered only, not run)");
      for (const [key] of checks) {
        const command =
          managers.size > 1 ? "runner unresolved" : `\`${runner} run ${key}\``;
        lines.push(`- ${command} from \`package.json#scripts.${key}\``);
      }
    }
  }
  return {
    stage,
    mainline: evidence.length ? lines.join("\n") + "\n" : undefined,
    issues,
    relatedFiles: [...requirements, ...signals.keys()].map(
      (file) => file.split("#")[0],
    ),
  };
}
