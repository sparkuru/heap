import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerEnvironment } from "../../src/cli/environment.js";

const git = ["/usr/bin/git", "/bin/git"].find((candidate) =>
  fs.existsSync(candidate),
);
const python = [
  "/usr/local/bin/python3",
  "/usr/bin/python3",
  "/bin/python3",
].find((candidate) => fs.existsSync(candidate));
const heapEntry = fileURLToPath(
  new URL("../../src/templates/trellis/scripts/heap.py", import.meta.url),
);
const builtHeap = fileURLToPath(
  new URL("../../../../debug/dist/current/bin/heap", import.meta.url),
);
const version = "0.6.17\n";
interface DoctorFinding {
  rule: string;
  status: string;
  observed: string;
  location: string;
}
interface DoctorBoundary {
  kind: string;
  findings: DoctorFinding[];
}
interface DoctorProject {
  alias: string;
  status: string;
  boundaries: DoctorBoundary[];
}
interface DoctorReport {
  projects: DoctorProject[];
  summary: Record<string, number>;
  coverage_gaps: DoctorFinding[];
}
interface RegistryCopy {
  identity: number[][];
}
interface RegistryJson {
  projects: Record<string, Record<string, RegistryCopy>>;
}
let sandbox: string;
let home: string;
let oldExitCode: number | undefined;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "heap-storage-doctor-"));
  home = path.join(sandbox, "home");
  fs.mkdirSync(home, { mode: 0o700 });
  oldExitCode = process.exitCode;
  vi.stubEnv("HOME", home);
  vi.stubEnv("XDG_CONFIG_HOME", path.join(home, ".config"));
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
  vi.stubEnv("PATH", "/usr/local/bin:/usr/bin:/bin");
});

afterEach(() => {
  process.exitCode = oldExitCode;
  vi.unstubAllEnvs();
  fs.rmSync(sandbox, { recursive: true, force: true });
});

function write(root: string, relative: string, contents: string): string {
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
  return target;
}

function gitRun(root: string, ...args: string[]): string {
  if (!git)
    throw new Error("Git is unavailable for storage-doctor integration tests");
  const result = spawnSync(git, args, {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_TERMINAL_PROMPT: "0",
    },
  });
  if (result.status !== 0)
    throw new Error(`Git fixture setup failed (${args[0]}): ${result.stderr}`);
  return result.stdout;
}

function gitExit(root: string, ...args: string[]): number {
  if (!git)
    throw new Error("Git is unavailable for storage-doctor integration tests");
  const result = spawnSync(git, args, {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_TERMINAL_PROMPT: "0",
    },
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function initGit(root: string): void {
  fs.mkdirSync(root, { recursive: true });
  gitRun(root, "init", "-q");
  gitRun(root, "config", "user.name", "Storage Doctor Fixture");
  gitRun(root, "config", "user.email", "storage-doctor@example.invalid");
}

function makeShared(
  root: string,
  options: { workspaceIgnored?: boolean; commit?: boolean } = {},
) {
  initGit(root);
  write(root, ".heap/.version", version);
  write(root, ".heap/workflow.md", "fixture workflow metadata\n");
  write(
    root,
    ".heap/.gitignore",
    `${options.workspaceIgnored === false ? "" : ".runtime/\n"}.developer\n`,
  );
  write(root, ".heap/.developer", "FICTIONAL_LOCAL_DEVELOPER_SECRET_7c3d\n");
  write(
    root,
    ".heap/.runtime/context/WORKSPACE.md",
    "FICTIONAL_WORKSPACE_SECRET_2a9e\n",
  );
  write(root, ".heap/spec/cli/README.md", "Shared specification fixture\n");
  write(root, "AGENTS.md", "Allowed local project instructions\n");
  if (options.commit) {
    gitRun(
      root,
      "add",
      "--",
      ".heap/.version",
      ".heap/workflow.md",
      ".heap/.gitignore",
      ".heap/spec/cli/README.md",
      "AGENTS.md",
    );
    gitRun(root, "commit", "-qm", "initialize shared fixture");
  }
}

function makeLegacyPrivate(root: string): void {
  initGit(root);
  write(root, ".gitignore", ".heap/\nAGENTS.md\n");
  write(root, ".heap/.version", version);
  write(root, ".heap/workflow.md", "legacy private fixture\n");
  write(root, ".heap/.private", '["AGENTS.md"]\n');
  write(root, "AGENTS.md", "Allowed generated local instructions\n");
}

function outputCapture(): {
  chunks: string[];
  restore: () => void;
} {
  const chunks: string[] = [];
  const original = process.stdout.write;
  process.stdout.write = ((chunk: string | Uint8Array) => {
    chunks.push(
      typeof chunk === "string" ? chunk : Buffer.from(chunk).toString(),
    );
    return true;
  }) as typeof process.stdout.write;
  return { chunks, restore: () => (process.stdout.write = original) };
}

async function inspect(
  root: string,
  options: { recursive?: boolean; json?: boolean } = { json: true },
): Promise<{ code: number; stdout: string; report: DoctorReport }> {
  const capture = outputCapture();
  const previous = process.exitCode;
  try {
    const program = new Command();
    program.enablePositionalOptions();
    registerEnvironment(program);
    const args = ["doctor", "storage", root];
    if (options.recursive) args.push("--recursive");
    if (options.json) args.push("--json");
    await program.parseAsync(args, { from: "user" });
    const stdout = capture.chunks.join("");
    return {
      code: process.exitCode ?? 0,
      stdout,
      report: options.json
        ? (JSON.parse(stdout) as DoctorReport)
        : ({} as DoctorReport),
    };
  } finally {
    process.exitCode = previous;
    capture.restore();
  }
}

function registerExternalPrivate(root: string): Record<string, string> {
  if (!python)
    throw new Error(
      "Python is unavailable for storage-doctor integration tests",
    );
  initGit(root);
  const result = spawnSync(
    python,
    ["-ISB", heapEntry, "--distribution", "project", "register"],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: home,
        PATH: "/usr/local/bin:/usr/bin:/bin",
        PYTHONDONTWRITEBYTECODE: "1",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
      },
    },
  );
  if (result.status !== 0)
    throw new Error(`Private fixture registration failed: ${result.stderr}`);
  return JSON.parse(result.stdout) as Record<string, string>;
}

function probeExternalPrivate(root: string): { status: string } {
  if (!python)
    throw new Error(
      "Python is unavailable for External Private probe fixtures",
    );
  const result = spawnSync(
    python,
    ["-ISB", heapEntry, "--distribution", "probe", "--json"],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: home,
        XDG_CONFIG_HOME: path.join(home, ".config"),
        PATH: "/usr/local/bin:/usr/bin:/bin",
        PYTHONDONTWRITEBYTECODE: "1",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
      },
    },
  );
  if (result.status !== 0)
    throw new Error(
      "Private probe fixture failed (" + String(result.status) + ").",
    );
  return JSON.parse(result.stdout) as { status: string };
}

function privateWrongOwnerDoctorCheck(root: string): number | null {
  if (!python) return null;
  const script = [
    "import os",
    "import sys",
    "from pathlib import Path",
    "sys.path.insert(0, sys.argv[1])",
    "from heap_doctor import _private_checks, _read_registry",
    "records, gap = _read_registry(Path(sys.argv[2]), False)",
    "assert gap is None and len(records) == 1",
    "expected_owner = os.geteuid() + 1",
    "os.geteuid = lambda: expected_owner",
    "findings = []",
    "_private_checks(records[0], findings)",
    "assert any(f.rule == 'identity.private' and f.status == 'UNKNOWN' and 'ownership or permissions' in f.observed for f in findings)",
  ].join("\n");
  const result = spawnSync(
    python,
    ["-ISB", "-c", script, path.dirname(heapEntry), root],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: home,
        XDG_CONFIG_HOME: path.join(home, ".config"),
        PATH: "/usr/local/bin:/usr/bin:/bin",
        PYTHONDONTWRITEBYTECODE: "1",
      },
    },
  );
  if (result.error) throw result.error;
  return result.status;
}

function runBuiltHeap(root: string, ...args: string[]) {
  if (!fs.existsSync(builtHeap))
    throw new Error("The packed Heap CLI is unavailable");
  const result = spawnSync(builtHeap, args, {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: path.join(home, ".config"),
      PATH: "/usr/local/bin:/usr/bin:/bin",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_TERMINAL_PROMPT: "0",
    },
  });
  return result;
}

function snapshot(root: string): string[] {
  const result: string[] = [];
  const visit = (directory: string, relative: string) => {
    const entries = fs.readdirSync(directory).sort();
    for (const name of entries) {
      const target = path.join(directory, name);
      const logical = path.posix.join(relative, name);
      const info = fs.lstatSync(target);
      const mode = info.mode & 0o7777;
      if (info.isSymbolicLink()) {
        result.push(`${logical}|link|${mode}|${fs.readlinkSync(target)}`);
      } else if (info.isDirectory()) {
        result.push(`${logical}|dir|${mode}|${info.mtimeMs}`);
        visit(target, logical);
      } else if (info.isFile()) {
        const hash = crypto
          .createHash("sha256")
          .update(fs.readFileSync(target))
          .digest("hex");
        result.push(
          `${logical}|file|${mode}|${info.size}|${info.mtimeMs}|${hash}`,
        );
      } else result.push(`${logical}|special|${mode}`);
    }
  };
  visit(root, "");
  return result;
}

const findingsFor = (report: DoctorReport, rule: string) =>
  report.projects
    .flatMap((project) => project.boundaries)
    .flatMap((boundary) => boundary.findings)
    .filter((item) => item.rule === rule);

const finding = (report: DoctorReport, rule: string) => {
  const findings = findingsFor(report, rule);
  return (
    findings.find((item) => item.status === "FAIL") ??
    findings.find((item) => item.status === "UNKNOWN") ??
    findings[0]
  );
};

it.skipIf(!git || !python || !fs.existsSync(builtHeap))(
  "initializes isolated Shared and External Private projects and verifies the packed CLI without mutations",
  async () => {
    const prd = path.join(sandbox, "prd.md");
    fs.writeFileSync(
      prd,
      "# Storage doctor acceptance fixture\n\nVerify Shared and Private storage with the installed CLI.\n",
    );
    const shared = path.join(sandbox, "workspace", "shared");
    const privateRoot = path.join(sandbox, "workspace", "private");
    initGit(shared);
    initGit(privateRoot);
    const sharedInit = runBuiltHeap(
      shared,
      "init",
      "--core-only",
      "--empty-spec",
      "--no-monorepo",
      "-y",
      "-u",
      "fixture",
    );
    expect(sharedInit.status, sharedInit.stderr).toBe(0);
    const privateInit = runBuiltHeap(
      privateRoot,
      "init",
      "--private",
      "--core-only",
      "--empty-spec",
      "--no-monorepo",
      "-y",
      "-u",
      "fixture",
    );
    expect(privateInit.status, privateInit.stderr).toBe(0);

    const roots = [shared, privateRoot];
    const statusBefore = roots.map((root) =>
      gitRun(root, "status", "--porcelain=v1", "-z"),
    );
    const before = roots.map((root) => snapshot(root));
    const homeBefore = snapshot(home);
    const reports = roots.map((root) =>
      runBuiltHeap(root, "doctor", "storage", root, "--json"),
    );
    const after = roots.map((root) => snapshot(root));
    const statusAfter = roots.map((root) =>
      gitRun(root, "status", "--porcelain=v1", "-z"),
    );
    const homeAfter = snapshot(home);

    for (const result of reports) {
      expect(result.status, `${result.stderr}\n${result.stdout}`).toBe(0);
      const report = JSON.parse(result.stdout) as DoctorReport;
      expect(report.summary).toMatchObject({ fail: 0, warn: 0, unknown: 0 });
    }
    expect(after).toEqual(before);
    expect(statusAfter).toEqual(statusBefore);
    expect(homeAfter).toEqual(homeBefore);
    expect(reports.map((result) => result.stdout).join("\n")).not.toContain(
      shared,
    );
    expect(reports.map((result) => result.stdout).join("\n")).not.toContain(
      privateRoot,
    );
    expect(fs.existsSync(path.join(sandbox, "storage-report.json"))).toBe(
      false,
    );
    expect(fs.readFileSync(prd, "utf8")).toContain(
      "Storage doctor acceptance fixture",
    );

    const missingScope = path.join(sandbox, "packed-missing-scope");
    const missingRoot = path.join(missingScope, "registered-project");
    fs.mkdirSync(missingScope, { recursive: true });
    registerExternalPrivate(missingRoot);
    fs.rmSync(missingRoot, { recursive: true, force: true });
    const missingBefore = [snapshot(missingScope), snapshot(home)];
    const directMissing = runBuiltHeap(
      missingScope,
      "doctor",
      "storage",
      missingRoot,
      "--json",
    );
    const recursiveMissing = runBuiltHeap(
      missingScope,
      "doctor",
      "storage",
      missingScope,
      "--recursive",
      "--json",
    );
    const missingAfter = [snapshot(missingScope), snapshot(home)];
    expect(directMissing.status).toBe(2);
    expect(recursiveMissing.status).toBe(2);
    const directReport = JSON.parse(directMissing.stdout) as DoctorReport;
    const recursiveReport = JSON.parse(recursiveMissing.stdout) as DoctorReport;
    expect(directReport.projects).toEqual(recursiveReport.projects);
    expect(directReport.summary).toMatchObject({
      discovered: 1,
      checked: 1,
      pass: 0,
      fail: 0,
      warn: 1,
      unknown: 0,
    });
    expect(finding(directReport, "identity.private")).toMatchObject({
      status: "WARN",
    });
    expect(missingAfter).toEqual(missingBefore);
  },
);

it.skipIf(!git || !python)(
  "discovers nested Shared, Legacy Private, unmarked External Private and separate worktrees",
  async () => {
    const tree = path.join(sandbox, "tree");
    const shared = path.join(tree, "shared");
    makeShared(shared, { commit: true });
    const nested = path.join(shared, "nested");
    makeShared(nested);
    const worktree = path.join(tree, "linked-worktree");
    gitRun(shared, "worktree", "add", "-q", "-b", "doctor-linked", worktree);
    const legacy = path.join(tree, "legacy");
    makeLegacyPrivate(legacy);
    const external = path.join(tree, "external-private");
    registerExternalPrivate(external);
    const unrelatedPrivate = path.join(sandbox, "unrelated-private");
    registerExternalPrivate(unrelatedPrivate);
    fs.rmSync(unrelatedPrivate, { recursive: true, force: true });
    const ordinary = path.join(tree, "ordinary");
    write(
      ordinary,
      ".heap/notes.txt",
      "same-name directory is not identity evidence\n",
    );

    const result = await inspect(tree, { recursive: true, json: true });
    expect(result.code).toBe(0);
    expect(result.report.summary).toMatchObject({
      discovered: 5,
      checked: 5,
      fail: 0,
      warn: 0,
      unknown: 0,
    });
    expect(
      result.report.projects.map((project) =>
        project.boundaries.map((item) => item.kind).sort(),
      ),
    ).toEqual(
      expect.arrayContaining([
        ["shared"],
        ["shared"],
        ["shared"],
        ["legacy-private"],
        ["external-private"],
      ]),
    );
    const externalProject = result.report.projects.find((project) =>
      project.boundaries.some(
        (boundary) => boundary.kind === "external-private",
      ),
    );
    expect(externalProject?.status).toBe("PASS");
    expect(result.stdout).not.toContain(
      "FICTIONAL_LOCAL_DEVELOPER_SECRET_7c3d",
    );
    expect(result.stdout).not.toContain("FICTIONAL_WORKSPACE_SECRET_2a9e");
    expect(result.stdout).not.toContain(tree);
    expect(result.stdout).not.toContain(unrelatedPrivate);
  },
);

it.skipIf(!git || !python)(
  "keeps registered descendants out of a nonrecursive scan",
  async () => {
    const tree = path.join(sandbox, "tree");
    const child = path.join(tree, "external-private");
    fs.mkdirSync(tree);
    registerExternalPrivate(child);

    const single = await inspect(tree, { json: true });
    expect(single.code).toBe(2);
    expect(single.report.summary).toMatchObject({ discovered: 0, checked: 0 });
    expect(finding(single.report, "identity.private")).toBeUndefined();

    const recursive = await inspect(tree, { recursive: true, json: true });
    expect(recursive.code).toBe(0);
    expect(recursive.report.summary).toMatchObject({
      discovered: 1,
      checked: 1,
    });
    expect(finding(recursive.report, "identity.private")).toMatchObject({
      status: "PASS",
    });
  },
);

it.skipIf(!git || !python)(
  "counts a coexisting team and External Private copy once and keeps both boundaries",
  async () => {
    const root = path.join(sandbox, "coexisting");
    registerExternalPrivate(root);
    write(root, ".trellis/config.yaml", "legacy: team\n");
    const result = await inspect(root, { json: true });
    expect(result.code).toBe(2);
    expect(result.report.summary).toMatchObject({
      discovered: 1,
      checked: 1,
      pass: 3,
      unknown: 1,
    });
    expect(result.report.projects).toHaveLength(1);
    expect(
      result.report.projects[0]?.boundaries
        .map((boundary) => boundary.kind)
        .sort(),
    ).toEqual(["external-private", "legacy-team"]);
  },
);

it.skipIf(!git || !python)(
  "keeps healthy findings when links, unreadable directories or a corrupt registry create gaps",
  async () => {
    const tree = path.join(sandbox, "tree");
    const shared = path.join(tree, "shared");
    makeShared(shared);
    const outside = path.join(sandbox, "outside");
    makeShared(outside);
    fs.mkdirSync(tree, { recursive: true });
    fs.symlinkSync(outside, path.join(tree, "linked-outside"), "dir");
    const unreadable = path.join(tree, "unreadable");
    fs.mkdirSync(unreadable, { mode: 0 });
    fs.chmodSync(unreadable, 0);
    const privateRoot = path.join(tree, "registered");
    registerExternalPrivate(privateRoot);
    fs.writeFileSync(
      path.join(home, ".heap", "registry.json"),
      "{ damaged registry\n",
    );

    const result = await inspect(tree, { recursive: true, json: true });
    expect(result.code).toBe(2);
    expect(result.report.summary.discovered).toBe(1);
    expect(result.report.summary.checked).toBe(1);
    expect(result.report.summary.pass).toBe(5);
    expect(result.report.summary.unknown).toBeGreaterThanOrEqual(3);
    expect(result.report.coverage_gaps.length).toBeGreaterThanOrEqual(3);
    expect(result.report.projects[0].status).toBe("PASS");
    expect(result.stdout).not.toContain(outside);
    expect(result.stdout).not.toContain("FICTIONAL_WORKSPACE_SECRET_2a9e");
  },
);

it.skipIf(!git || !python)(
  "checks the whole Legacy Private .heap boundary for ignore and index evidence",
  async () => {
    const healthy = path.join(sandbox, "legacy-healthy");
    makeLegacyPrivate(healthy);
    const healthyResult = await inspect(healthy);
    expect(healthyResult.code).toBe(0);
    expect(finding(healthyResult.report, "legacy.private")).toMatchObject({
      status: "PASS",
    });

    const unignored = path.join(sandbox, "legacy-unignored");
    makeLegacyPrivate(unignored);
    write(unignored, ".gitignore", ".heap/.private\nAGENTS.md\n");
    const unignoredResult = await inspect(unignored);
    expect(unignoredResult.code).toBe(1);
    expect(finding(unignoredResult.report, "legacy.private")).toMatchObject({
      status: "FAIL",
    });

    const indexed = path.join(sandbox, "legacy-indexed");
    makeLegacyPrivate(indexed);
    write(indexed, ".heap/tasks/indexed-fixture.md", "synthetic fixture\n");
    gitRun(indexed, "add", "-f", "--", ".heap/tasks/indexed-fixture.md");
    const indexedResult = await inspect(indexed);
    expect(indexedResult.code).toBe(1);
    expect(finding(indexedResult.report, "legacy.private")).toMatchObject({
      status: "FAIL",
    });
  },
);

it.skipIf(!git || !python)(
  "keeps ignore failures visible beside split-index unknowns for Shared, Legacy and developer paths",
  async () => {
    const shared = path.join(sandbox, "split-shared");
    makeShared(shared, { workspaceIgnored: false });
    write(shared, ".heap/.gitignore", "");
    gitRun(shared, "add", "-f", "--", ".heap/.version");
    gitRun(shared, "update-index", "--split-index");
    expect(gitRun(shared, "rev-parse", "--shared-index-path").trim()).not.toBe(
      "",
    );

    const sharedResult = await inspect(shared);
    for (const rule of ["workspace.shared", "developer.shared"]) {
      const findings = sharedResult.report.projects
        .flatMap((project) => project.boundaries)
        .flatMap((boundary) => boundary.findings)
        .filter((item) => item.rule === rule);
      expect(findings.map((item) => item.status)).toEqual(
        expect.arrayContaining(["FAIL", "UNKNOWN"]),
      );
      expect(
        findings.some((item) => item.observed.includes("not ignore")),
      ).toBe(true);
      expect(
        findings.some((item) =>
          item.observed.includes("index evidence is unavailable"),
        ),
      ).toBe(true);
    }

    const legacy = path.join(sandbox, "split-legacy");
    makeLegacyPrivate(legacy);
    write(legacy, ".gitignore", "AGENTS.md\n");
    gitRun(legacy, "add", "-f", "--", ".heap/.private");
    gitRun(legacy, "update-index", "--split-index");
    expect(gitRun(legacy, "rev-parse", "--shared-index-path").trim()).not.toBe(
      "",
    );

    const legacyResult = await inspect(legacy);
    const legacyFindings = legacyResult.report.projects
      .flatMap((project) => project.boundaries)
      .flatMap((boundary) => boundary.findings)
      .filter((item) => item.rule === "legacy.private");
    expect(legacyFindings.map((item) => item.status)).toEqual(
      expect.arrayContaining(["FAIL", "UNKNOWN"]),
    );
    expect(
      legacyFindings.some((item) => item.observed.includes("not ignored")),
    ).toBe(true);
    expect(
      legacyFindings.some((item) =>
        item.observed.includes("index evidence is unavailable"),
      ),
    ).toBe(true);
    expect(sharedResult.code).toBe(1);
    expect(legacyResult.code).toBe(1);
  },
);

it.skipIf(!git || !python)(
  "keeps ignore and index evidence independent across clean, changed, staged and deleted WORKSPACE states",
  async () => {
    const clean = path.join(sandbox, "clean");
    makeShared(clean);
    const cleanResult = await inspect(clean);
    expect(cleanResult.code).toBe(0);
    expect(finding(cleanResult.report, "workspace.shared")).toMatchObject({
      status: "PASS",
    });
    expect(finding(cleanResult.report, "developer.shared")).toMatchObject({
      status: "PASS",
    });

    const unignored = path.join(sandbox, "unignored");
    makeShared(unignored, { workspaceIgnored: false });
    const unignoredResult = await inspect(unignored);
    expect(finding(unignoredResult.report, "workspace.shared")).toMatchObject({
      status: "FAIL",
    });
    expect(
      finding(unignoredResult.report, "workspace.shared").observed,
    ).toContain("does not ignore");

    const forced = path.join(sandbox, "forced");
    makeShared(forced);
    gitRun(forced, "add", "-f", "--", ".heap/.runtime/context/WORKSPACE.md");
    const forcedResult = await inspect(forced);
    expect(finding(forcedResult.report, "workspace.shared")).toMatchObject({
      status: "FAIL",
    });
    expect(finding(forcedResult.report, "workspace.shared").observed).toContain(
      "Git index",
    );

    const committed = path.join(sandbox, "committed");
    makeShared(committed);
    gitRun(committed, "add", "-f", "--", ".heap/.runtime/context/WORKSPACE.md");
    gitRun(committed, "commit", "-qm", "track fixture workspace");
    write(committed, ".heap/.gitignore", ".runtime/\n.developer\n");
    const committedResult = await inspect(committed);
    expect(finding(committedResult.report, "workspace.shared")).toMatchObject({
      status: "FAIL",
    });
    expect(
      finding(committedResult.report, "workspace.shared").observed,
    ).toContain("Git index");

    const deleted = path.join(sandbox, "deleted");
    makeShared(deleted);
    gitRun(deleted, "add", "-f", "--", ".heap/.runtime/context/WORKSPACE.md");
    gitRun(deleted, "commit", "-qm", "track then remove fixture workspace");
    fs.unlinkSync(path.join(deleted, ".heap/.runtime/context/WORKSPACE.md"));
    const deletedResult = await inspect(deleted);
    expect(finding(deletedResult.report, "workspace.shared")).toMatchObject({
      status: "FAIL",
    });
    expect(
      finding(deletedResult.report, "workspace.shared").observed,
    ).toContain("Git index");
  },
);

it.skipIf(!git || !python)(
  "fails when the absent Shared WORKSPACE slot is not ignored",
  async () => {
    const root = path.join(sandbox, "absent-unignored");
    makeShared(root, { workspaceIgnored: false });
    fs.unlinkSync(path.join(root, ".heap/.runtime/context/WORKSPACE.md"));

    const result = await inspect(root);
    const findings = result.report.projects
      .flatMap((project) => project.boundaries)
      .flatMap((boundary) => boundary.findings)
      .filter((item) => item.rule === "workspace.shared");
    expect(result.code).toBe(1);
    expect(findings).toEqual(
      expect.arrayContaining([expect.objectContaining({ status: "FAIL" })]),
    );
    expect(findings.map((item) => item.observed).join(" ")).toContain(
      "slot is absent but Git does not ignore its path",
    );
  },
);

it.skipIf(!git || !python)(
  "uses a validated XDG global ignore file as effective ignore evidence",
  async () => {
    const root = path.join(sandbox, "global-ignore");
    makeShared(root, { workspaceIgnored: false });
    const globalIgnore = path.join(home, ".config/git/ignore");
    write(home, ".config/git/ignore", ".heap/.runtime/context/WORKSPACE.md\n");

    expect(
      gitExit(
        root,
        "check-ignore",
        "--no-index",
        "-q",
        "--",
        ".heap/.runtime/context/WORKSPACE.md",
      ),
    ).toBe(0);
    const result = await inspect(root);
    expect(result.code).toBe(0);
    expect(finding(result.report, "workspace.shared")).toMatchObject({
      status: "PASS",
    });
    expect(fs.existsSync(globalIgnore)).toBe(true);
  },
);

it.skipIf(!git || !python)(
  "fails a recognized misplaced Private WORKSPACE while allowing Shared specs and local files",
  async () => {
    const shared = path.join(sandbox, "shared");
    makeShared(shared);
    const sharedResult = await inspect(shared);
    expect(sharedResult.code).toBe(0);
    expect(sharedResult.report.summary.fail).toBe(0);
    expect(finding(sharedResult.report, "developer.shared")).toMatchObject({
      status: "PASS",
    });

    const privateRoot = path.join(sandbox, "private");
    const registered = registerExternalPrivate(privateRoot);
    const knowledge = registered.knowledge_root;
    const state = registered.state_root;
    expect(knowledge).toBeTruthy();
    expect(state).toBeTruthy();
    fs.mkdirSync(knowledge, { recursive: true, mode: 0o700 });
    fs.mkdirSync(state, { recursive: true, mode: 0o700 });
    write(
      knowledge,
      "context/WORKSPACE.md",
      "FICTIONAL_MISPLACED_WORKSPACE_SECRET\n",
    );
    write(knowledge, ".gitignore", "context/WORKSPACE.md\n");
    write(state, "context/WORKSPACE.md", "Allowed copy-local workspace\n");
    const privateResult = await inspect(privateRoot);
    expect(privateResult.code).toBe(1);
    expect(finding(privateResult.report, "workspace.private")).toMatchObject({
      status: "FAIL",
      location: "P001/knowledge/context/WORKSPACE.md",
    });
    expect(privateResult.stdout).not.toContain(
      "FICTIONAL_MISPLACED_WORKSPACE_SECRET",
    );
  },
);

it.skipIf(!git || !python)(
  "checks selected External Private owner and mode roots without scanning siblings",
  async () => {
    const originalHome = home;
    const components = [
      "projects",
      "project",
      "knowledge",
      "state parent",
      "state copy",
    ] as const;

    for (const component of components) {
      const suffix = component.replaceAll(" ", "-");
      home = path.join(sandbox, "home-" + suffix);
      fs.mkdirSync(home, { mode: 0o700 });
      vi.stubEnv("HOME", home);
      vi.stubEnv("XDG_CONFIG_HOME", path.join(home, ".config"));

      const root = path.join(sandbox, "private-" + suffix);
      const registered = registerExternalPrivate(root);
      const knowledge = registered.knowledge_root;
      const state = registered.state_root;
      if (!knowledge || !state)
        throw new Error("Private fixture did not return managed roots");
      fs.mkdirSync(knowledge, { recursive: true, mode: 0o700 });
      fs.mkdirSync(state, { recursive: true, mode: 0o700 });

      if (component === "knowledge")
        expect(privateWrongOwnerDoctorCheck(root)).toBe(0);
      const target = {
        projects: path.dirname(path.dirname(knowledge)),
        project: path.dirname(knowledge),
        knowledge,
        "state parent": path.dirname(state),
        "state copy": state,
      }[component];
      fs.chmodSync(target, 0o777);

      expect(probeExternalPrivate(root).status).toBe("unavailable");
      const result = await inspect(root, { json: true });
      expect(result.code).toBe(2);
      expect(finding(result.report, "identity.private")).toMatchObject({
        status: "UNKNOWN",
      });
    }

    home = path.join(sandbox, "home-with-unselected-private");
    fs.mkdirSync(home, { mode: 0o700 });
    vi.stubEnv("HOME", home);
    vi.stubEnv("XDG_CONFIG_HOME", path.join(home, ".config"));
    const uninitialized = path.join(sandbox, "private-uninitialized");
    registerExternalPrivate(uninitialized);
    const unselected = path.join(sandbox, "private-unselected");
    const other = registerExternalPrivate(unselected);
    if (!other.knowledge_root)
      throw new Error("Unselected Private fixture did not return knowledge");
    fs.mkdirSync(other.knowledge_root, { recursive: true, mode: 0o700 });
    fs.chmodSync(other.knowledge_root, 0o777);

    expect(probeExternalPrivate(uninitialized).status).toBe("private");
    const uninitializedResult = await inspect(uninitialized, { json: true });
    expect(uninitializedResult.code).toBe(0);
    expect(
      finding(uninitializedResult.report, "identity.private"),
    ).toMatchObject({
      status: "PASS",
    });
    expect(uninitializedResult.report.projects).toHaveLength(1);
    home = originalHome;
  },
);

it.skipIf(!git || !python || process.geteuid?.() !== 0)(
  "reports a real wrong-owner External Private root as unverifiable",
  async () => {
    const root = path.join(sandbox, "private-wrong-owner");
    const registered = registerExternalPrivate(root);
    if (!registered.knowledge_root)
      throw new Error("Private fixture did not return a knowledge root");
    fs.mkdirSync(registered.knowledge_root, { recursive: true, mode: 0o700 });
    fs.chmodSync(registered.knowledge_root, 0o700);
    const info = fs.statSync(registered.knowledge_root);
    fs.chownSync(registered.knowledge_root, info.uid + 1, info.gid);

    expect(probeExternalPrivate(root).status).toBe("unavailable");
    const result = await inspect(root, { json: true });
    expect(result.code).toBe(2);
    expect(finding(result.report, "identity.private")).toMatchObject({
      status: "UNKNOWN",
    });
  },
);

it.skipIf(!git || !python)(
  "reports missing, unverifiable and conflicting registrations without warning on zero-copy projects",
  async () => {
    const missingTree = path.join(sandbox, "missing-tree");
    const missing = path.join(missingTree, "missing");
    registerExternalPrivate(missing);
    fs.rmSync(missing, { recursive: true, force: true });
    const missingResult = await inspect(missingTree, {
      recursive: true,
      json: true,
    });
    expect(missingResult.code).toBe(2);
    expect(finding(missingResult.report, "identity.private")).toMatchObject({
      status: "WARN",
    });

    const missingGitTree = path.join(sandbox, "missing-git-tree");
    const missingObjects = path.join(missingGitTree, "missing-objects");
    registerExternalPrivate(missingObjects);
    fs.rmSync(path.join(missingObjects, ".git/objects"), {
      recursive: true,
      force: true,
    });
    const missingObjectsResult = await inspect(missingGitTree, {
      recursive: true,
      json: true,
    });
    expect(missingObjectsResult.code).toBe(2);
    expect(missingObjectsResult.report.summary.warn).toBe(0);
    expect(
      finding(missingObjectsResult.report, "identity.private"),
    ).toMatchObject({
      status: "UNKNOWN",
    });

    const unknownTree = path.join(sandbox, "unknown-tree");
    const unknown = path.join(unknownTree, "unknown");
    registerExternalPrivate(unknown);
    const registryPath = path.join(home, ".heap/registry.json");
    const registry = JSON.parse(
      fs.readFileSync(registryPath, "utf8"),
    ) as RegistryJson;
    const record = Object.values(registry.projects).find(
      (project) => Object.keys(project).length > 0,
    );
    if (!record)
      throw new Error("Private fixture registration did not create a copy");
    const copy = Object.values(record)[0];
    if (!copy)
      throw new Error(
        "Private fixture registration did not create a copy record",
      );
    copy.identity[0][1] += 100;
    fs.writeFileSync(registryPath, JSON.stringify(registry));
    const unknownResult = await inspect(unknownTree, {
      recursive: true,
      json: true,
    });
    expect(unknownResult.code).toBe(2);
    expect(finding(unknownResult.report, "identity.private")).toMatchObject({
      status: "UNKNOWN",
    });

    const conflictTree = path.join(sandbox, "conflict-tree");
    const conflict = path.join(conflictTree, "conflict");
    registerExternalPrivate(conflict);
    write(conflict, ".heap/.version", version);
    write(
      conflict,
      ".heap/workflow.md",
      "local Shared boundary conflicts with registration\n",
    );
    const conflictResult = await inspect(conflictTree, {
      recursive: true,
      json: true,
    });
    expect(conflictResult.code).toBe(1);
    expect(finding(conflictResult.report, "identity.private")).toMatchObject({
      status: "FAIL",
    });

    const empty = path.join(sandbox, "empty-registry");
    fs.mkdirSync(empty);
    const emptyRegistry = path.join(home, ".heap/registry.json");
    fs.mkdirSync(path.dirname(emptyRegistry), { recursive: true, mode: 0o700 });
    const emptyProject = "f9f4f4b4-e5c8-49e9-9d85-06e8e91bdb7d";
    fs.writeFileSync(
      emptyRegistry,
      JSON.stringify({ schema: 1, projects: { [emptyProject]: {} } }),
      { mode: 0o600 },
    );
    const emptyResult = await inspect(empty, { json: true });
    expect(emptyResult.code).toBe(2);
    expect(finding(emptyResult.report, "identity.private")).toBeUndefined();
    expect(emptyResult.report.summary.warn).toBe(0);
  },
);

it.skipIf(!git || !python)(
  "classifies missing registered roots consistently without trusting unsafe parents",
  async () => {
    const scope = path.join(sandbox, "missing-single-scope");
    const target = path.join(scope, "project");
    fs.mkdirSync(scope, { recursive: true });
    registerExternalPrivate(target);
    fs.rmSync(target, { recursive: true, force: true });

    const direct = await inspect(target, { json: true });
    const recursive = await inspect(scope, { recursive: true, json: true });
    expect(direct.code).toBe(2);
    expect(recursive.code).toBe(2);
    expect(direct.report.projects).toEqual(recursive.report.projects);
    expect(direct.report.summary).toMatchObject({
      discovered: 1,
      checked: 1,
      pass: 0,
      fail: 0,
      warn: 1,
      unknown: 0,
    });
    expect(recursive.report.summary).toMatchObject(direct.report.summary);
    expect(finding(direct.report, "identity.private")).toMatchObject({
      status: "WARN",
      observed: "The registered business directory is missing.",
    });

    const ancestorScope = path.join(sandbox, "missing-ancestor-scope");
    const missingAncestorTarget = path.join(ancestorScope, "parent", "project");
    fs.mkdirSync(ancestorScope, { recursive: true });
    registerExternalPrivate(missingAncestorTarget);
    fs.rmSync(path.join(ancestorScope, "parent"), {
      recursive: true,
      force: true,
    });
    const missingAncestor = await inspect(ancestorScope, {
      recursive: true,
      json: true,
    });
    expect(missingAncestor.code).toBe(2);
    expect(missingAncestor.report.summary).toMatchObject({
      discovered: 1,
      checked: 1,
      warn: 1,
      unknown: 0,
    });
    expect(finding(missingAncestor.report, "identity.private")).toMatchObject({
      status: "WARN",
    });

    const unrelated = path.join(sandbox, "registered-elsewhere");
    registerExternalPrivate(unrelated);
    const unregistered = path.join(sandbox, "unregistered-scope", "missing");
    const unregisteredResult = await inspect(unregistered, { json: true });
    expect(unregisteredResult.code).toBe(2);
    expect(unregisteredResult.report.summary).toMatchObject({
      discovered: 0,
      checked: 0,
      warn: 0,
      unknown: 1,
    });
    expect(
      finding(unregisteredResult.report, "identity.private"),
    ).toBeUndefined();

    const linkedScope = path.join(sandbox, "linked-parent-scope");
    const linkedTarget = path.join(linkedScope, "parent", "project");
    fs.mkdirSync(linkedScope, { recursive: true });
    registerExternalPrivate(linkedTarget);
    fs.rmSync(path.join(linkedScope, "parent"), {
      recursive: true,
      force: true,
    });
    const outside = path.join(sandbox, "linked-parent-outside");
    fs.mkdirSync(outside);
    write(outside, "sentinel.txt", "FICTIONAL_OUTSIDE_SENTINEL\n");
    const outsideBefore = snapshot(outside);
    fs.symlinkSync(outside, path.join(linkedScope, "parent"), "dir");
    const linked = await inspect(linkedTarget, { json: true });
    expect(linked.code).toBe(2);
    expect(linked.report.summary).toMatchObject({ warn: 0, unknown: 1 });
    expect(finding(linked.report, "identity.private")).toBeUndefined();
    expect(snapshot(outside)).toEqual(outsideBefore);

    const unreadableScope = path.join(sandbox, "unreadable-parent-scope");
    const unreadableParent = path.join(unreadableScope, "parent");
    const unreadableTarget = path.join(unreadableParent, "project");
    fs.mkdirSync(unreadableScope, { recursive: true });
    registerExternalPrivate(unreadableTarget);
    fs.rmSync(unreadableTarget, { recursive: true, force: true });
    fs.chmodSync(unreadableParent, 0);
    let unreadable: Awaited<ReturnType<typeof inspect>>;
    try {
      unreadable = await inspect(unreadableTarget, { json: true });
    } finally {
      fs.chmodSync(unreadableParent, 0o700);
    }
    expect(unreadable.code).toBe(2);
    expect(unreadable.report.summary).toMatchObject({ warn: 0, unknown: 1 });
    expect(finding(unreadable.report, "identity.private")).toBeUndefined();

    const damagedScope = path.join(sandbox, "damaged-registry-scope");
    const damagedTarget = path.join(damagedScope, "project");
    fs.mkdirSync(damagedScope, { recursive: true });
    registerExternalPrivate(damagedTarget);
    fs.rmSync(damagedTarget, { recursive: true, force: true });
    fs.writeFileSync(path.join(home, ".heap/registry.json"), "{ damaged\n");
    const damaged = await inspect(damagedTarget, { json: true });
    expect(damaged.code).toBe(2);
    expect(damaged.report.summary).toMatchObject({
      discovered: 0,
      checked: 0,
      warn: 0,
    });
    expect(damaged.report.summary.unknown).toBeGreaterThan(0);
    expect(damaged.report.coverage_gaps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ rule: "coverage.scan", status: "UNKNOWN" }),
      ]),
    );
    expect(finding(damaged.report, "identity.private")).toBeUndefined();
  },
);

it.skipIf(!git || !python)(
  "keeps a registration path race UNKNOWN instead of reporting WARN",
  () => {
    if (!python) throw new Error("Python is unavailable for the race fixture");
    const root = path.join(sandbox, "race-parent", "project");
    registerExternalPrivate(root);
    fs.rmSync(root, { recursive: true, force: true });
    const script = [
      "import os",
      "import sys",
      "from pathlib import Path",
      "sys.path.insert(0, sys.argv[1])",
      "import heap_doctor",
      "root = Path(sys.argv[2])",
      "real_stat = os.stat",
      "state = {'raced': False}",
      "def raced_stat(path, *args, **kwargs):",
      "    if path == root.name and kwargs.get('dir_fd') is not None and not state['raced']:",
      "        try:",
      "            return real_stat(path, *args, **kwargs)",
      "        except FileNotFoundError:",
      "            os.mkdir('race-marker', dir_fd=kwargs['dir_fd'])",
      "            state['raced'] = True",
      "            raise",
      "    return real_stat(path, *args, **kwargs)",
      "os.supports_dir_fd.add(raced_stat)",
      "os.stat = raced_stat",
      "report, code = heap_doctor._report(root, False, set())",
      "assert state['raced']",
      "assert code == 2",
      "assert report['summary']['warn'] == 0",
      "assert report['summary']['unknown'] > 0",
      "assert report['summary']['discovered'] == 0",
      "assert (root.parent / 'race-marker').is_dir()",
    ].join("\n");
    const result = spawnSync(
      python,
      ["-ISB", "-c", script, path.dirname(heapEntry), root],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          HOME: home,
          XDG_CONFIG_HOME: path.join(home, ".config"),
          PATH: "/usr/local/bin:/usr/bin:/bin",
          PYTHONDONTWRITEBYTECODE: "1",
        },
      },
    );
    expect(result.status, result.error?.message ?? result.stderr).toBe(0);
  },
);

it.skipIf(!git || !python)(
  "does not probe a runtime receipt through linked .heap/scripts parents",
  async () => {
    const root = path.join(sandbox, "linked-runtime-parent");
    makeShared(root);
    const outside = path.join(sandbox, "outside-runtime");
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(root, ".heap/scripts"), "dir");

    const absentBefore = snapshot(outside);
    const absent = await inspect(root);
    expect(absent.code).toBe(2);
    expect(findingsFor(absent.report, "identity.runtime")).toEqual(
      expect.arrayContaining([expect.objectContaining({ status: "UNKNOWN" })]),
    );
    expect(snapshot(outside)).toEqual(absentBefore);

    write(
      outside,
      "runtime.json",
      JSON.stringify({
        schema: 1,
        version: "0.6.17",
        files: { "heap.py": "FICTIONAL_EXTERNAL_RECEIPT_VALUE" },
      }),
    );
    const presentBefore = snapshot(outside);
    const present = await inspect(root);
    expect(present.code).toBe(2);
    expect(present.report.projects).toEqual(absent.report.projects);
    expect(present.report.summary).toEqual(absent.report.summary);
    expect(snapshot(outside)).toEqual(presentBefore);
    expect(present.stdout).not.toContain(outside);
    expect(present.stdout).not.toContain("FICTIONAL_EXTERNAL_RECEIPT_VALUE");
  },
);

it.skipIf(!git || !python)(
  "does not apply current storage rules to unsupported older Heap versions",
  async () => {
    const root = path.join(sandbox, "older-version");
    makeShared(root, { workspaceIgnored: false });
    write(root, ".heap/.version", "0.0.1\n");

    const result = await inspect(root);
    expect(result.code).toBe(2);
    expect(result.report.summary.fail).toBe(0);
    expect(result.report.projects).toHaveLength(1);
    expect(result.report.projects[0]?.boundaries).toEqual([
      expect.objectContaining({ kind: "suspected" }),
    ]);
    expect(result.report.summary.unknown).toBeGreaterThan(0);
  },
);

it.skipIf(!git || !python)(
  "returns UNKNOWN before trusting commented includes, includeIf and continued Git config",
  async () => {
    const included = path.join(sandbox, "include-config");
    const includedIgnore = path.join(sandbox, "include-ignore");
    fs.writeFileSync(includedIgnore, ".heap/.runtime/context/WORKSPACE.md\n");
    fs.writeFileSync(included, `[core]\n\texcludesFile = ${includedIgnore}\n`);

    const root = path.join(sandbox, "commented-include");
    makeShared(root, { workspaceIgnored: false });
    fs.appendFileSync(
      path.join(root, ".git/config"),
      `\n[include] # external configuration\n\tpath = ${included}\n`,
    );
    expect(
      gitExit(
        root,
        "check-ignore",
        "--no-index",
        "-q",
        "--",
        ".heap/.runtime/context/WORKSPACE.md",
      ),
    ).toBe(0);
    fs.writeFileSync(included, `[core]\n\texcludesFile = /dev/null\n`);
    expect(
      gitExit(
        root,
        "check-ignore",
        "--no-index",
        "-q",
        "--",
        ".heap/.runtime/context/WORKSPACE.md",
      ),
    ).toBe(1);
    const afterIncludeChange = await inspect(root);
    expect(
      finding(afterIncludeChange.report, "workspace.shared"),
    ).toMatchObject({
      status: "UNKNOWN",
    });
    expect(afterIncludeChange.report.summary.fail).toBe(0);
    fs.writeFileSync(included, `[core]\n\texcludesFile = ${includedIgnore}\n`);
    const commentedResult = await inspect(root);
    expect(finding(commentedResult.report, "workspace.shared")).toMatchObject({
      status: "UNKNOWN",
    });
    expect(commentedResult.report.summary.fail).toBe(0);

    const conditional = path.join(sandbox, "conditional-include");
    makeShared(conditional, { workspaceIgnored: false });
    fs.appendFileSync(
      path.join(conditional, ".git/config"),
      `\n[InClUdEiF "gitdir:**"] ; conditional external config\n\tpath = ${included}\n`,
    );
    const conditionalResult = await inspect(conditional);
    expect(finding(conditionalResult.report, "workspace.shared")).toMatchObject(
      {
        status: "UNKNOWN",
      },
    );

    const continued = path.join(sandbox, "continued-config");
    makeShared(continued, { workspaceIgnored: false });
    fs.appendFileSync(
      path.join(continued, ".git/config"),
      "\n[core]\n\tfsmonitor = \\\n\t!touch should-not-run\n",
    );
    const continuedResult = await inspect(continued);
    expect(finding(continuedResult.report, "workspace.shared")).toMatchObject({
      status: "UNKNOWN",
    });
    expect(fs.existsSync(path.join(sandbox, "should-not-run"))).toBe(false);
  },
);

it.skipIf(!git || !python)(
  "uses the same evaluator for single and recursive scans and keeps mixed and empty scopes incomplete",
  async () => {
    const tree = path.join(sandbox, "tree");
    const shared = path.join(tree, "shared");
    makeShared(shared);
    const mismatch = path.join(tree, "mismatch");
    makeShared(mismatch, { workspaceIgnored: false });
    const single = await inspect(shared);
    const recursive = await inspect(tree, { recursive: true, json: true });
    const singleRules = single.report.projects[0].boundaries[0].findings.map(
      (item) => [item.rule, item.status, item.observed],
    );
    const sharedCopies = recursive.report.projects.filter((project) =>
      project.boundaries.some((boundary) => boundary.kind === "shared"),
    );
    expect(sharedCopies).toHaveLength(2);
    const sameCopy = sharedCopies.find((project) => {
      const projectRules = project.boundaries
        .flatMap((boundary) => boundary.findings)
        .map((item) => [item.rule, item.status, item.observed]);
      return singleRules.every((singleRule) =>
        projectRules.some(
          (projectRule) =>
            JSON.stringify(projectRule) === JSON.stringify(singleRule),
        ),
      );
    });
    expect(sameCopy).toBeDefined();
    expect(
      sameCopy?.boundaries[0].findings.map((item) => [
        item.rule,
        item.status,
        item.observed,
      ]),
    ).toEqual(expect.arrayContaining(singleRules));
    const failingCopy = sharedCopies.find((project) => project !== sameCopy);
    expect(
      failingCopy?.boundaries
        .flatMap((boundary) => boundary.findings)
        .find((item) => item.rule === "workspace.shared")?.status,
    ).toBe("FAIL");
    expect(recursive.code).toBe(1);
    expect(recursive.report.summary.fail).toBeGreaterThan(0);

    const empty = path.join(sandbox, "empty");
    fs.mkdirSync(empty);
    const emptyResult = await inspect(empty, { recursive: true, json: true });
    expect(emptyResult.code).toBe(2);
    expect(emptyResult.report.summary).toMatchObject({
      discovered: 0,
      checked: 0,
      pass: 0,
      fail: 0,
      unknown: 1,
    });
  },
);

it.skipIf(!git || !python)(
  "does not expose contents, execute target code or hooks, persist output or contact a configured remote",
  async () => {
    const root = path.join(sandbox, "hostile");
    makeShared(root);
    const effect = path.join(sandbox, "executed");
    const script = `#!/bin/sh\ntouch '${effect}'\n`;
    write(
      root,
      ".heap/scripts/doctor-evil.py",
      `open(${JSON.stringify(effect)}, "w").write("ran")\n`,
    );
    write(root, ".git/hooks/pre-commit", script);
    fs.chmodSync(path.join(root, ".git/hooks/pre-commit"), 0o700);
    write(root, ".git/hooks/fsmonitor-watchman", script);
    fs.chmodSync(path.join(root, ".git/hooks/fsmonitor-watchman"), 0o700);
    const externalConfig = path.join(sandbox, "external.gitconfig");
    fs.writeFileSync(
      externalConfig,
      `\n[core]\n\tfsmonitor = !touch '${effect}'\n`,
    );
    write(
      root,
      ".git/config",
      `[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n\tlogallrefupdates = true\n\texcludesFile = ${externalConfig}\n\tfsmonitor = !touch '${effect}'\n[remote "origin"]\n\turl = http://127.0.0.1:9/no-network.git\n[include]\n\tpath = ${externalConfig}\n`,
    );
    const outside = path.join(sandbox, "outside");
    fs.mkdirSync(outside);
    fs.writeFileSync(
      path.join(outside, "private.txt"),
      "FICTIONAL_OUTSIDE_SECRET_51f0\n",
    );
    fs.symlinkSync(outside, path.join(root, "linked-outside"), "dir");
    const maliciousBin = path.join(root, "malicious-bin");
    fs.mkdirSync(maliciousBin);
    for (const command of ["python3", "git"])
      write(maliciousBin, command, `#!/bin/sh\ntouch '${effect}'\n`);
    fs.chmodSync(path.join(maliciousBin, "python3"), 0o700);
    fs.chmodSync(path.join(maliciousBin, "git"), 0o700);

    let connections = 0;
    const server = net.createServer((socket) => {
      connections += 1;
      socket.destroy();
    });
    const loopback = await new Promise<
      { available: true; port: number } | { available: false; reason: string }
    >((resolve) => {
      const onError = (error: NodeJS.ErrnoException) => {
        resolve({
          available: false,
          reason: error.code ?? error.name,
        });
      };
      server.once("error", onError);
      try {
        server.listen(0, "127.0.0.1", () => {
          server.off("error", onError);
          const address = server.address();
          if (!address || typeof address === "string") {
            resolve({
              available: false,
              reason: "listener-address-unavailable",
            });
          } else resolve({ available: true, port: address.port });
        });
      } catch (error) {
        server.off("error", onError);
        resolve({
          available: false,
          reason: error instanceof Error ? error.name : "listener-error",
        });
      }
    });
    if (!loopback.available) {
      console.warn(
        `Loopback listener unavailable (${loopback.reason}); outbound observation is skipped.`,
      );
    }
    const remotePort = loopback.available ? loopback.port : 9;
    const configPath = path.join(root, ".git/config");
    fs.appendFileSync(
      configPath,
      `\n[remote "network-check"]\n\turl = http://127.0.0.1:${remotePort}/must-not-connect\n`,
    );
    const before = [...snapshot(root), ...snapshot(home)];
    vi.stubEnv("PATH", `${maliciousBin}:/usr/local/bin:/usr/bin:/bin`);
    vi.stubEnv("GIT_CONFIG_COUNT", "1");
    vi.stubEnv("GIT_CONFIG_KEY_0", "include.path");
    vi.stubEnv("GIT_CONFIG_VALUE_0", externalConfig);
    const result = await inspect(root, { json: true });
    if (server.listening) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    const after = [...snapshot(root), ...snapshot(home)];

    expect(result.code).toBe(2);
    expect(result.report.projects).toHaveLength(1);
    expect(result.report.projects[0]?.boundaries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "shared",
          findings: expect.arrayContaining([
            expect.objectContaining({
              rule: "workspace.shared",
              status: "UNKNOWN",
            }),
          ]),
        }),
      ]),
    );
    expect(result.report.summary.unknown).toBeGreaterThan(0);
    expect(
      result.report.coverage_gaps.some(
        (finding) => finding.rule === "coverage.runtime",
      ),
    ).toBe(false);
    expect(result.stdout).not.toContain(
      "FICTIONAL_LOCAL_DEVELOPER_SECRET_7c3d",
    );
    expect(result.stdout).not.toContain("FICTIONAL_WORKSPACE_SECRET_2a9e");
    expect(result.stdout).not.toContain("FICTIONAL_OUTSIDE_SECRET_51f0");
    expect(result.stdout).not.toContain(externalConfig);
    expect(result.stdout).not.toContain(root);
    expect(after).toEqual(before);
    expect(fs.existsSync(effect)).toBe(false);
    if (!loopback.available) {
      throw new Error(
        `Network observation unavailable (${loopback.reason}); zero-connection coverage was not executed and this run is not a passing network proof.`,
      );
    }
    expect(connections).toBe(0);
    expect(server.listening).toBe(false);
    expect(fs.existsSync(path.join(root, "storage-report.json"))).toBe(false);
  },
);
