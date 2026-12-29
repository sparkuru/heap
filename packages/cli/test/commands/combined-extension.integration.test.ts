import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("inquirer", () => ({ default: { prompt: vi.fn() } }));
vi.mock("figlet", () => ({
  default: { textSync: vi.fn(() => "HEAP") },
}));
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execSync: vi.fn().mockImplementation((cmd: string) => {
    const py = process.platform === "win32" ? "python" : "python3";
    return cmd === `${py} --version` ? "Python 3.11.12" : "";
  }),
}));

import { init } from "../../src/commands/init.js";
import { registerExtensionCommands } from "../../src/commands/extension.js";
import { registerPackCommands } from "../../src/commands/pack.js";
import { runWorkflowCommand } from "../../src/commands/workflow.js";
import { loadAgent } from "../../src/commands/channel/agent-loader.js";
import {
  listExtensionSnapshots,
  readExtensionAgent,
  readExtensionContext,
  readExtensionPack,
  readExtensionSpec,
} from "../../src/extensions/registry.js";
import { PATHS } from "../../src/constants/paths.js";

const EXAMPLE_DIR = fileURLToPath(
  new URL("../../../../examples/extensions/heap-rust", import.meta.url),
);
const HEAP_PY = fileURLToPath(
  new URL("../../src/templates/trellis/scripts/heap.py", import.meta.url),
);

function readExample(relative: string): string {
  return fs.readFileSync(path.join(EXAMPLE_DIR, ...relative.split("/")), "utf8");
}

function walkFiles(root: string): Map<string, string> {
  const files = new Map<string, string>();
  if (!fs.existsSync(root)) return files;
  const visit = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".git") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) {
        files.set(
          path.relative(root, full).split(path.sep).join("/"),
          fs.readFileSync(full, "utf8"),
        );
      }
    }
  };
  visit(root);
  return files;
}

describe("combined heap-rust extension example", () => {
  let root: string;
  let home: string;
  let sources: string;
  let currentProject: string;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-combined-ext-"));
    home = path.join(root, "home");
    sources = path.join(root, "sources");
    currentProject = root;
    fs.mkdirSync(home);
    fs.mkdirSync(sources);
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.stubEnv("GIT_CONFIG_GLOBAL", os.devNull);
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
    for (const key of [
      "GIT_DIR",
      "GIT_WORK_TREE",
      "GIT_INDEX_FILE",
      "GIT_COMMON_DIR",
      "GIT_OBJECT_DIRECTORY",
    ]) {
      vi.stubEnv(key, undefined);
    }
    vi.spyOn(process, "cwd").mockImplementation(() => currentProject);
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.exitCode = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    process.exitCode = undefined;
    fs.rmSync(root, { recursive: true, force: true });
  });

  function copyExample(name: string): string {
    const dest = path.join(sources, name);
    fs.cpSync(EXAMPLE_DIR, dest, { recursive: true });
    return dest;
  }

  function setBundleVersion(dir: string, version: string): void {
    const manifestPath = path.join(dir, "manifest.yaml");
    const manifest = parseYaml(fs.readFileSync(manifestPath, "utf8")) as Record<
      string,
      unknown
    >;
    manifest["version"] = version;
    fs.writeFileSync(manifestPath, stringifyYaml(manifest));
  }

  function transcript(): string {
    return [...logSpy.mock.calls, ...errorSpy.mock.calls]
      .map((call) => call.map(String).join(" "))
      .join("\n");
  }

  async function runExtensionCli(
    args: string[],
  ): Promise<{ output: string; exitCode: number | undefined }> {
    logSpy.mockClear();
    errorSpy.mockClear();
    process.exitCode = undefined;
    const program = new Command();
    program.exitOverride();
    registerExtensionCommands(program);
    await program.parseAsync(["node", "heap", ...args]);
    const exitCode = process.exitCode;
    process.exitCode = undefined;
    return { output: transcript(), exitCode };
  }

  async function runPackCli(
    args: string[],
  ): Promise<{ output: string; exitCode: number | undefined }> {
    logSpy.mockClear();
    errorSpy.mockClear();
    process.exitCode = undefined;
    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["node", "heap", ...args]);
    const exitCode = process.exitCode;
    process.exitCode = undefined;
    return { output: transcript(), exitCode };
  }

  function createProject(name: string): string {
    const project = path.join(root, name);
    fs.mkdirSync(project, { recursive: true });
    return project;
  }

  function gitSnapshot(project: string): {
    index: Buffer;
    status: string;
    files: Map<string, string>;
  } {
    return {
      index: fs.readFileSync(path.join(project, ".git", "index")),
      status: execFileSync("git", ["status", "--porcelain", "-uall"], {
        cwd: project,
        encoding: "utf8",
      }),
      files: walkFiles(project),
    };
  }

  it("#1 registers the real example outside a project, lists all five kinds offline, and keeps the old snapshot on partial failure", async () => {
    const source = copyExample("heap-rust");
    currentProject = root;

    const registered = await runExtensionCli([
      "extension",
      "register",
      "./sources/heap-rust",
    ]);
    expect(registered.exitCode).toBeUndefined();
    expect(registered.output).toContain(
      "Registered personal extension heap-rust@1.0.0.",
    );
    expect(registered.output).toContain(
      "heap workflow --template ext:heap-rust/review",
    );
    expect(registered.output).toContain(
      "heap extension apply spec ext:heap-rust/backend",
    );
    expect(registered.output).toContain(
      "heap extension apply agent ext:heap-rust/reviewer",
    );
    expect(registered.output).toContain(
      "heap extension apply context ext:heap-rust/adr",
    );
    expect(registered.output).toContain(
      "heap pack add ext:heap-rust/rust-guide",
    );
    expect(fs.existsSync(path.join(home, ".heap", "extensions", "packs"))).toBe(
      false,
    );

    fs.rmSync(source, { recursive: true, force: true });

    const listed = await runExtensionCli(["extension", "list"]);
    expect(listed.exitCode).toBeUndefined();
    for (const entry of [
      "ext:heap-rust/review [workflow]",
      "ext:heap-rust/backend [spec]",
      "ext:heap-rust/reviewer [agent]",
      "ext:heap-rust/adr [context]",
      "ext:heap-rust/rust-guide [pack]",
    ]) {
      expect(listed.output).toContain(entry);
    }

    const snapshots = listExtensionSnapshots();
    expect(snapshots.warnings).toEqual([]);
    expect(snapshots.extensions).toHaveLength(1);
    const snapshot = snapshots.extensions[0];
    expect(snapshot?.id).toBe("heap-rust");
    expect(snapshot?.version).toBe("1.0.0");
    expect(snapshot?.entries).toEqual([
      { kind: "workflow", id: "review", path: "workflows/review.md" },
      { kind: "spec", id: "backend", path: "specs/spec.yaml" },
      { kind: "agent", id: "reviewer", path: "agents/reviewer.md" },
      { kind: "context", id: "adr", path: "contexts/adr.json" },
      {
        kind: "pack",
        id: "rust-guide",
        path: "packs/rust-guide/pack.yaml",
      },
    ]);
    expect(snapshot?.fingerprint).toMatch(/^[a-f0-9]{64}$/);

    expect(readExtensionSpec("ext:heap-rust/backend")).toEqual({
      files: {
        "backend/index.md": readExample("specs/backend/index.md"),
        "backend/api.md": readExample("specs/backend/api.md"),
      },
      fingerprint: snapshot?.fingerprint,
    });
    const agent = readExtensionAgent("ext:heap-rust/reviewer");
    expect(agent).toEqual({
      name: "reviewer",
      content: readExample("agents/reviewer.md"),
      provider: "codex",
      fingerprint: snapshot?.fingerprint,
    });
    expect(agent.content).not.toMatch(/^model:/m);
    expect(readExtensionContext("ext:heap-rust/adr")).toEqual({
      name: "adr",
      content: readExample("contexts/adr.json"),
      fingerprint: snapshot?.fingerprint,
    });
    const pack = readExtensionPack("ext:heap-rust/rust-guide");
    expect(pack.manifest).toEqual({
      schema: 1,
      id: "rust-guide",
      version: "1.0.0",
      description:
        "Docs-only Rust project guidance with a short workflow and source notes.",
      workflow: "workflow.md",
      capabilities: [],
      files: ["docs/sources.md"],
    });
    expect(pack.documents).toEqual({
      "workflow.md": readExample("packs/rust-guide/workflow.md"),
      "docs/sources.md": readExample("packs/rust-guide/docs/sources.md"),
    });
    expect(pack.fingerprint).toBe(snapshot?.fingerprint);

    const broken = copyExample("broken");
    setBundleVersion(broken, "2.0.0");
    fs.rmSync(
      path.join(broken, "packs", "rust-guide", "docs", "sources.md"),
      { force: true },
    );
    const failed = await runExtensionCli([
      "extension",
      "register",
      "./sources/broken",
      "--replace",
    ]);
    expect(failed.exitCode).toBe(1);
    expect(failed.output).toMatch(/missing/i);
    expect(listExtensionSnapshots().extensions[0]?.version).toBe("1.0.0");
    expect(readExtensionPack("ext:heap-rust/rust-guide").fingerprint).toBe(
      snapshot?.fingerprint,
    );
  });

  it("#2 applies entries independently in Shared projects and keeps existing pack commands working", async () => {
    copyExample("heap-rust");
    currentProject = root;
    const registered = await runExtensionCli([
      "extension",
      "register",
      "./sources/heap-rust",
    ]);
    expect(registered.exitCode).toBeUndefined();
    fs.rmSync(path.join(sources, "heap-rust"), {
      recursive: true,
      force: true,
    });

    const runtimeEnv = {
      HOME: home,
      USERPROFILE: home,
      PATH: process.env.PATH,
      GIT_CONFIG_NOSYSTEM: "1",
      PYTHONDONTWRITEBYTECODE: "1",
      NO_COLOR: "1",
    };
    const workflowProject = createProject("workflow-only");
    currentProject = workflowProject;
    await init({
      yes: true,
      coreOnly: true,
      emptySpec: true,
      workflow: "ext:heap-rust/review",
    });
    expect(
      fs.readFileSync(path.join(workflowProject, PATHS.WORKFLOW_GUIDE_FILE), "utf8"),
    ).toContain("# Rust Review Workflow");
    const phaseIndex = spawnSync(
      "python3",
      ["-ISB", HEAP_PY, "--distribution", "context", "--mode", "phase"],
      { cwd: workflowProject, env: runtimeEnv, encoding: "utf8" },
    );
    expect(phaseIndex.status, phaseIndex.stderr).toBe(0);
    expect(phaseIndex.stdout).toContain("1.1");
    expect(phaseIndex.stdout).toContain("2.1");
    expect(phaseIndex.stdout).toContain("3.1");
    expect(phaseIndex.stdout).toContain("4.1");
    const phaseStep = spawnSync(
      "python3",
      [
        "-ISB",
        HEAP_PY,
        "--distribution",
        "context",
        "--mode",
        "phase",
        "--step",
        "2.1",
      ],
      { cwd: workflowProject, env: runtimeEnv, encoding: "utf8" },
    );
    expect(phaseStep.status, phaseStep.stderr).toBe(0);
    expect(phaseStep.stdout).toContain("#### 2.1");
    expect(fs.existsSync(path.join(workflowProject, ".heap/spec/backend"))).toBe(
      false,
    );
    expect(
      fs.existsSync(path.join(workflowProject, ".heap/agents/reviewer.md")),
    ).toBe(false);
    expect(
      fs.existsSync(path.join(workflowProject, ".heap/context-types")),
    ).toBe(false);
    expect(fs.existsSync(path.join(workflowProject, ".heap/packs"))).toBe(false);

    const specProject = createProject("spec-agent-context");
    currentProject = specProject;
    await init({
      yes: true,
      coreOnly: true,
      template: "ext:heap-rust/backend",
    });
    expect(
      fs.readFileSync(
        path.join(specProject, ".heap/spec/backend/index.md"),
        "utf8",
      ),
    ).toBe(readExample("specs/backend/index.md"));
    expect(
      fs.readFileSync(path.join(specProject, ".heap/spec/backend/api.md"), "utf8"),
    ).toBe(readExample("specs/backend/api.md"));
    expect(
      fs.readFileSync(path.join(specProject, PATHS.WORKFLOW_GUIDE_FILE), "utf8"),
    ).not.toContain("# Rust Review Workflow");
    expect(
      fs.existsSync(path.join(specProject, ".heap/agents/reviewer.md")),
    ).toBe(false);
    expect(fs.existsSync(path.join(specProject, ".heap/packs"))).toBe(false);

    fs.mkdirSync(path.join(specProject, "docs", "adr"), { recursive: true });
    fs.writeFileSync(
      path.join(specProject, "docs", "adr", "0001-typed-errors.md"),
      "# 0001 Use typed errors\n",
    );
    const beforeAgentContext = walkFiles(specProject);

    const agentApplied = await runExtensionCli([
      "extension",
      "apply",
      "agent",
      "ext:heap-rust/reviewer",
    ]);
    expect(agentApplied.exitCode).toBeUndefined();
    expect(agentApplied.output).toContain("Provider: codex");
    expect(agentApplied.output).toContain("No agent was started");
    expect(
      fs.readFileSync(
        path.join(specProject, ".heap/agents/reviewer.md"),
        "utf8",
      ),
    ).toBe(readExample("agents/reviewer.md"));
    const loadedAgent = loadAgent("reviewer", specProject);
    expect(loadedAgent.provider).toBe("codex");
    expect(loadedAgent.model).toBeUndefined();
    expect(loadedAgent.systemPrompt).toContain("Review the requested diff");

    const contextApplied = await runExtensionCli([
      "extension",
      "apply",
      "context",
      "ext:heap-rust/adr",
    ]);
    expect(contextApplied.exitCode).toBeUndefined();
    expect(contextApplied.output).toContain("heap context show adr --source");
    expect(
      fs.readFileSync(
        path.join(specProject, ".heap/context-types/adr.json"),
        "utf8",
      ),
    ).toBe(readExample("contexts/adr.json"));
    expect(
      fs.readFileSync(
        path.join(specProject, "docs", "adr", "0001-typed-errors.md"),
        "utf8",
      ),
    ).toBe("# 0001 Use typed errors\n");
    expect(
      fs.existsSync(path.join(specProject, ".heap/context/adr.md")),
    ).toBe(false);

    const contextList = spawnSync(
      "python3",
      ["-ISB", HEAP_PY, "--distribution", "context", "list", "adr"],
      { cwd: specProject, env: runtimeEnv, encoding: "utf8" },
    );
    expect(contextList.status, contextList.stderr).toBe(0);
    expect(contextList.stdout).toContain("docs/adr/0001-typed-errors.md");
    const contextShow = spawnSync(
      "python3",
      [
        "-ISB",
        HEAP_PY,
        "--distribution",
        "context",
        "show",
        "adr",
        "--source",
        "docs/adr/0001-typed-errors.md",
      ],
      { cwd: specProject, env: runtimeEnv, encoding: "utf8" },
    );
    expect(contextShow.status, contextShow.stderr).toBe(0);
    expect(contextShow.stdout).toContain("# 0001 Use typed errors");
    const beforePackFiles = walkFiles(specProject);
    expect(beforePackFiles.has(".heap/packs/rust-guide/pack.yaml")).toBe(false);
    const specProjectWorkflow = fs.readFileSync(
      path.join(specProject, PATHS.WORKFLOW_GUIDE_FILE),
      "utf8",
    );
    expect(specProjectWorkflow).not.toContain("# Rust Review Workflow");
    expect(beforeAgentContext.has(".heap/agents/reviewer.md")).toBe(false);

    const packProject = createProject("pack-only");
    currentProject = packProject;
    await init({ yes: true, coreOnly: true, emptySpec: true });
    const workflowBeforePack = fs.readFileSync(
      path.join(packProject, PATHS.WORKFLOW_GUIDE_FILE),
      "utf8",
    );
    const beforePack = walkFiles(packProject);
    expect(beforePack.has(".heap/packs/rust-guide/pack.yaml")).toBe(false);
    expect(beforePack.has(".heap/agents/reviewer.md")).toBe(false);

    const packAdded = await runPackCli([
      "pack",
      "add",
      "ext:heap-rust/rust-guide",
      "-y",
    ]);
    expect(packAdded.exitCode, packAdded.output).toBeUndefined();
    expect(packAdded.output).toContain("Saved pack rust-guide@1.0.0");
    expect(
      fs.readFileSync(path.join(packProject, ".heap/packs/rust-guide/pack.yaml"), "utf8"),
    ).toContain("id: rust-guide");
    expect(
      fs.readFileSync(
        path.join(packProject, ".heap/packs/rust-guide/workflow.md"),
        "utf8",
      ),
    ).toBe(readExample("packs/rust-guide/workflow.md"));
    expect(
      fs.readFileSync(
        path.join(packProject, ".heap/packs/rust-guide/docs/sources.md"),
        "utf8",
      ),
    ).toBe(readExample("packs/rust-guide/docs/sources.md"));
    expect(
      fs.readFileSync(path.join(packProject, PATHS.WORKFLOW_GUIDE_FILE), "utf8"),
    ).toBe(workflowBeforePack);
    expect(
      fs.existsSync(path.join(packProject, ".heap/agents/reviewer.md")),
    ).toBe(false);
    expect(fs.existsSync(path.join(packProject, ".heap/spec/backend"))).toBe(
      false,
    );
    expect(fs.existsSync(path.join(home, ".heap", "extensions", "packs"))).toBe(
      false,
    );

    const packStatus = await runPackCli(["pack", "status"]);
    expect(packStatus.exitCode).toBeUndefined();
    expect(packStatus.output).toContain("rust-guide@1.0.0");
    expect(packStatus.output).toContain("Capabilities: none");
    const packList = await runPackCli(["pack", "list"]);
    expect(packList.exitCode).toBeUndefined();
    expect(packList.output).toContain("Official:");
    expect(packList.output).toContain("frontend-design");
    expect(packList.output).toContain("Extensions:");
    expect(packList.output).toContain("ext:heap-rust/rust-guide@1.0.0");
  });

  it("#3 refuses same-version content changes and conflicts, updates only on explicit reapply, and keeps copies after unregister", async () => {
    const first = copyExample("heap-rust");
    currentProject = root;
    const registered = await runExtensionCli([
      "extension",
      "register",
      "./sources/heap-rust",
    ]);
    expect(registered.exitCode).toBeUndefined();
    const originalFingerprint =
      listExtensionSnapshots().extensions[0]?.fingerprint;
    fs.rmSync(first, { recursive: true, force: true });

    const changedSameVersion = copyExample("changed-same-version");
    fs.appendFileSync(
      path.join(changedSameVersion, "workflows", "review.md"),
      "\nChanged without a version bump.\n",
    );
    const refused = await runExtensionCli([
      "extension",
      "register",
      "./sources/changed-same-version",
      "--replace",
    ]);
    expect(refused.exitCode).toBe(1);
    expect(refused.output).toMatch(/same version|already has version/i);
    expect(listExtensionSnapshots().extensions[0]?.fingerprint).toBe(
      originalFingerprint,
    );

    const project = createProject("shared-update");
    currentProject = project;
    await init({
      yes: true,
      coreOnly: true,
      workflow: "ext:heap-rust/review",
      template: "ext:heap-rust/backend",
    });
    const projectWorkflow = path.join(project, PATHS.WORKFLOW_GUIDE_FILE);
    const indexFile = path.join(project, ".heap/spec/backend/index.md");
    const apiFile = path.join(project, ".heap/spec/backend/api.md");
    await runWorkflowCommand({
      template: "ext:heap-rust/review",
      saveAs: "saved-rust-review",
    });
    const savedWorkflow = path.join(
      project,
      ".heap/workflows/saved-rust-review.md",
    );
    expect(fs.readFileSync(savedWorkflow, "utf8")).toBe(
      fs.readFileSync(projectWorkflow, "utf8"),
    );
    const v1Workflow = fs.readFileSync(projectWorkflow, "utf8");
    const v1Index = fs.readFileSync(indexFile, "utf8");
    const v1Api = fs.readFileSync(apiFile, "utf8");

    const v2 = copyExample("heap-rust-v2");
    setBundleVersion(v2, "2.0.0");
    fs.writeFileSync(
      path.join(v2, "workflows", "review.md"),
      "# Rust Review Workflow V2\n\n## Phase 1: Plan\n\nAsk for approval before editing.\n",
    );
    fs.writeFileSync(
      path.join(v2, "specs", "backend", "api.md"),
      "# Rust API Guidelines V2\n\n- Validate boundaries explicitly.\n",
    );
    currentProject = root;
    const upgraded = await runExtensionCli([
      "extension",
      "register",
      "./sources/heap-rust-v2",
      "--replace",
    ]);
    expect(upgraded.exitCode, upgraded.output).toBeUndefined();
    expect(listExtensionSnapshots().extensions[0]?.version).toBe("2.0.0");
    expect(fs.readFileSync(projectWorkflow, "utf8")).toBe(v1Workflow);
    expect(fs.readFileSync(apiFile, "utf8")).toBe(v1Api);

    currentProject = project;
    const conflict = await runExtensionCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);
    expect(conflict.exitCode).toBe(1);
    expect(conflict.output).toMatch(/conflict/i);
    expect(fs.readFileSync(indexFile, "utf8")).toBe(v1Index);
    expect(fs.readFileSync(apiFile, "utf8")).toBe(v1Api);

    fs.rmSync(apiFile);
    const reapplied = await runExtensionCli([
      "extension",
      "apply",
      "spec",
      "ext:heap-rust/backend",
    ]);
    expect(reapplied.exitCode).toBeUndefined();
    expect(fs.readFileSync(indexFile, "utf8")).toBe(v1Index);
    expect(fs.readFileSync(apiFile, "utf8")).toContain(
      "# Rust API Guidelines V2",
    );

    currentProject = project;
    await runWorkflowCommand({
      template: "ext:heap-rust/review",
      force: true,
    });
    expect(fs.readFileSync(projectWorkflow, "utf8")).toContain(
      "# Rust Review Workflow V2",
    );
    expect(fs.readFileSync(savedWorkflow, "utf8")).toBe(v1Workflow);

    const unregistered = await runExtensionCli([
      "extension",
      "unregister",
      "heap-rust",
    ]);
    expect(unregistered.exitCode).toBeUndefined();
    expect(listExtensionSnapshots().extensions).toEqual([]);
    expect(() => readExtensionSpec("ext:heap-rust/backend")).toThrow(
      /not registered/i,
    );
    expect(fs.readFileSync(projectWorkflow, "utf8")).toContain(
      "# Rust Review Workflow V2",
    );
    expect(fs.readFileSync(indexFile, "utf8")).toBe(v1Index);
    expect(fs.readFileSync(apiFile, "utf8")).toContain(
      "# Rust API Guidelines V2",
    );
    expect(fs.readFileSync(savedWorkflow, "utf8")).toBe(v1Workflow);
  });

  it("#4 applies and keeps Shared-like copies in a Private project without touching the business checkout", async () => {
    copyExample("heap-rust");
    currentProject = root;
    const registered = await runExtensionCli([
      "extension",
      "register",
      "./sources/heap-rust",
    ]);
    expect(registered.exitCode).toBeUndefined();

    const project = createProject("private-project");
    fs.writeFileSync(path.join(project, "source.txt"), "base\n");
    fs.mkdirSync(path.join(project, "docs", "adr"), { recursive: true });
    fs.writeFileSync(
      path.join(project, "docs", "adr", "0001-typed-errors.md"),
      "# 0001 Use typed errors\n",
    );
    execFileSync("git", ["init", "-q"], { cwd: project });
    execFileSync("git", ["add", "source.txt", "docs/adr/0001-typed-errors.md"], {
      cwd: project,
    });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-qm",
        "base",
      ],
      { cwd: project },
    );
    const beforeInit = gitSnapshot(project);

    currentProject = project;
    await init({
      yes: true,
      private: true,
      user: "reviewer",
      workflow: "ext:heap-rust/review",
      template: "ext:heap-rust/backend",
    });

    expect(fs.existsSync(path.join(project, ".heap"))).toBe(false);
    const projectIds = fs.readdirSync(path.join(home, ".heap", "projects"));
    expect(projectIds).toHaveLength(1);
    const targetId = projectIds[0] ?? "";
    expect(targetId).not.toBe("");
    const knowledge = path.join(
      home,
      ".heap",
      "projects",
      targetId,
      "knowledge",
    );
    expect(
      fs.readFileSync(path.join(knowledge, "workflow.md"), "utf8"),
    ).toContain("# Rust Review Workflow");
    expect(
      fs.readFileSync(
        path.join(knowledge, "spec", "backend", "index.md"),
        "utf8",
      ),
    ).toBe(readExample("specs/backend/index.md"));
    expect(
      fs.readFileSync(path.join(knowledge, "spec", "backend", "api.md"), "utf8"),
    ).toBe(readExample("specs/backend/api.md"));

    const agentApplied = await runExtensionCli([
      "extension",
      "apply",
      "agent",
      "ext:heap-rust/reviewer",
    ]);
    expect(agentApplied.exitCode).toBeUndefined();
    expect(agentApplied.output).toContain("external knowledge root");
    expect(
      fs.readFileSync(path.join(knowledge, "agents", "reviewer.md"), "utf8"),
    ).toBe(readExample("agents/reviewer.md"));

    const contextApplied = await runExtensionCli([
      "extension",
      "apply",
      "context",
      "ext:heap-rust/adr",
    ]);
    expect(contextApplied.exitCode).toBeUndefined();
    expect(
      fs.readFileSync(
        path.join(knowledge, "context-types", "adr.json"),
        "utf8",
      ),
    ).toBe(readExample("contexts/adr.json"));

    const packAdded = await runPackCli([
      "pack",
      "add",
      "ext:heap-rust/rust-guide",
      "-y",
    ]);
    expect(packAdded.exitCode).toBeUndefined();
    expect(
      fs.readFileSync(
        path.join(knowledge, "packs", "rust-guide", "pack.yaml"),
        "utf8",
      ),
    ).toContain("id: rust-guide");
    expect(
      fs.readFileSync(
        path.join(knowledge, "packs", "rust-guide", "docs", "sources.md"),
        "utf8",
      ),
    ).toBe(readExample("packs/rust-guide/docs/sources.md"));
    expect(fs.existsSync(path.join(home, ".heap", "extensions", "packs"))).toBe(
      false,
    );
    expect(fs.existsSync(path.join(project, ".heap"))).toBe(false);
    expect(gitSnapshot(project)).toEqual(beforeInit);

    const loadedAgent = loadAgent("reviewer", project);
    expect(loadedAgent.provider).toBe("codex");
    expect(loadedAgent.model).toBeUndefined();

    const unregistered = await runExtensionCli([
      "extension",
      "unregister",
      "heap-rust",
    ]);
    expect(unregistered.exitCode).toBeUndefined();
    expect(listExtensionSnapshots().extensions).toEqual([]);
    expect(
      fs.readFileSync(path.join(knowledge, "workflow.md"), "utf8"),
    ).toContain("# Rust Review Workflow");
    expect(
      fs.readFileSync(
        path.join(knowledge, "packs", "rust-guide", "docs", "sources.md"),
        "utf8",
      ),
    ).toBe(readExample("packs/rust-guide/docs/sources.md"));
    expect(loadAgent("reviewer", project).name).toBe("reviewer");
    const status = await runPackCli(["pack", "status"]);
    expect(status.exitCode).toBeUndefined();
    expect(status.output).toContain("rust-guide@1.0.0");
    expect(status.output).toContain("Capabilities: none");
    expect(gitSnapshot(project)).toEqual(beforeInit);
  });
});
