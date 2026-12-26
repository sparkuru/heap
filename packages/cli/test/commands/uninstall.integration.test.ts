import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import inquirer from "inquirer";

vi.mock("figlet", () => ({ default: { textSync: () => "TRELLIS" } }));
vi.mock("inquirer", () => ({ default: { prompt: vi.fn() } }));

import { agentsMdContent } from "../../src/templates/markdown/index.js";
import {
  COPILOT_INSTRUCTIONS_PATH,
  getCopilotInstructions,
} from "../../src/templates/copilot/index.js";
import { init } from "../../src/commands/init.js";
import { uninstall } from "../../src/commands/uninstall.js";
import { DIR_NAMES } from "../../src/constants/paths.js";
import {
  HEAP_BLOCK_END,
  HEAP_BLOCK_START,
  TRELLIS_BLOCK_END,
  TRELLIS_BLOCK_START,
} from "../../src/utils/managed-paths.js";

let project: string;
let previousIsTTY: PropertyDescriptor | undefined;
// eslint-disable-next-line @typescript-eslint/no-empty-function
const noop = (): void => {};

function writeProjectFile(relativePath: string, content: string): void {
  const fullPath = path.join(project, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
}

function snapshotTree(root: string): Record<string, string> {
  const files: Record<string, string> = {};
  if (!fs.existsSync(root)) return files;
  function walk(directory: string): void {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(fullPath);
      else
        files[path.relative(project, fullPath)] = fs
          .readFileSync(fullPath)
          .toString("base64");
    }
  }
  walk(root);
  return files;
}

beforeEach(() => {
  project = fs.mkdtempSync(path.join(os.tmpdir(), "heap-uninstall-"));
  vi.spyOn(process, "cwd").mockReturnValue(project);
  vi.spyOn(console, "log").mockImplementation(noop);
  vi.spyOn(console, "error").mockImplementation(noop);
  vi.spyOn(console, "warn").mockImplementation(noop);
  vi.mocked(inquirer.prompt).mockReset().mockResolvedValue({ proceed: true });
  previousIsTTY = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  Object.defineProperty(process.stdin, "isTTY", {
    configurable: true,
    value: true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  if (previousIsTTY)
    Object.defineProperty(process.stdin, "isTTY", previousIsTTY);
  else Reflect.deleteProperty(process.stdin, "isTTY");
  fs.rmSync(project, { recursive: true, force: true });
});

describe("uninstall", () => {
  it("removes only the framework directory and managed AGENTS.md block", async () => {
    await init({
      yes: true,
      claude: true,
      codex: true,
      emptySpec: true,
      user: "probe",
    });
    writeProjectFile(".kiro/agents/trellis.json", '{"legacy":true}\n');
    writeProjectFile(".custom-agent/config.json", '{"mine":true}\n');
    fs.mkdirSync(path.join(project, ".omp", "empty"), { recursive: true });
    const agentsPath = path.join(project, "AGENTS.md");
    const managed = fs.readFileSync(agentsPath, "utf8");
    const prefix = "My instructions\n\n\n";
    const suffix = "\n\nMore user instructions\n\n";
    fs.writeFileSync(agentsPath, prefix + managed + suffix);
    const roots = [".claude", ".codex", ".agents", ".kiro", ".custom-agent"];
    const before = Object.assign(
      {},
      ...roots.map((root) => snapshotTree(path.join(project, root))),
    );

    await uninstall({ yes: true });

    expect(fs.existsSync(path.join(project, DIR_NAMES.WORKFLOW))).toBe(false);
    expect(
      Object.assign(
        {},
        ...roots.map((root) => snapshotTree(path.join(project, root))),
      ),
    ).toEqual(before);
    expect(fs.existsSync(path.join(project, ".omp", "empty"))).toBe(true);
    const withoutBlock = managed.replace(
      new RegExp(`${HEAP_BLOCK_START}[\\s\\S]*?${HEAP_BLOCK_END}`),
      "",
    );
    expect(fs.readFileSync(agentsPath, "utf8")).toBe(
      prefix + withoutBlock + suffix,
    );
  });

  it("keeps AGENTS.md itself even when its only content was managed", async () => {
    fs.mkdirSync(path.join(project, DIR_NAMES.WORKFLOW));
    writeProjectFile(
      "AGENTS.md",
      `${HEAP_BLOCK_START}\nmanaged\n${HEAP_BLOCK_END}\n`,
    );
    await uninstall({ yes: true });
    expect(fs.readFileSync(path.join(project, "AGENTS.md"), "utf8")).toBe("\n");
  });

  it("keeps unverified Trellis blocks even without a team directory", async () => {
    fs.mkdirSync(path.join(project, DIR_NAMES.WORKFLOW));
    const team = `${TRELLIS_BLOCK_START}\nmanaged\n${TRELLIS_BLOCK_END}\n`;
    writeProjectFile("AGENTS.md", team);
    await uninstall({ yes: true });
    expect(fs.readFileSync(path.join(project, "AGENTS.md"), "utf8")).toBe(team);
  });

  it("removes a pristine legacy Heap block beside team guidance", async () => {
    fs.mkdirSync(path.join(project, DIR_NAMES.WORKFLOW));
    const team = `${TRELLIS_BLOCK_START}\n# Trellis Instructions\n${TRELLIS_BLOCK_END}\r\n`;
    const legacy = agentsMdContent
      .replaceAll("HEAP:", "TRELLIS:")
      .replaceAll("/heap:", "/trellis:");
    writeProjectFile("AGENTS.md", team + legacy + "尾注");
    await uninstall({ yes: true });
    expect(fs.readFileSync(path.join(project, "AGENTS.md"), "utf8")).toBe(
      team + "\n尾注",
    );
  });

  it("removes original Heap Copilot guidance beside an independent team block", async () => {
    fs.mkdirSync(path.join(project, DIR_NAMES.WORKFLOW));
    const team =
      "<!-- TRELLIS:COPILOT-GUIDANCE:START -->team<!-- TRELLIS:COPILOT-GUIDANCE:END -->\r\n";
    const legacy = getCopilotInstructions().replaceAll("HEAP:", "TRELLIS:");
    writeProjectFile(COPILOT_INSTRUCTIONS_PATH, team + legacy + "footer");
    await uninstall({ yes: true });
    expect(
      fs.readFileSync(path.join(project, COPILOT_INSTRUCTIONS_PATH), "utf8"),
    ).toBe(team + "\nfooter");
  });

  it("checks concurrent Copilot edits before changing AGENTS.md", async () => {
    fs.mkdirSync(path.join(project, DIR_NAMES.WORKFLOW));
    writeProjectFile("AGENTS.md", agentsMdContent);
    writeProjectFile(COPILOT_INSTRUCTIONS_PATH, getCopilotInstructions());
    vi.mocked(inquirer.prompt).mockImplementationOnce(async () => {
      writeProjectFile(COPILOT_INSTRUCTIONS_PATH, "new notes");
      return { proceed: true };
    });
    await expect(uninstall({})).rejects.toThrow(/changed while uninstall/);
    expect(fs.readFileSync(path.join(project, "AGENTS.md"), "utf8")).toBe(
      agentsMdContent,
    );
  });

  it("works without a receipt and leaves unmarked AGENTS.md alone", async () => {
    fs.mkdirSync(path.join(project, DIR_NAMES.WORKFLOW));
    writeProjectFile("AGENTS.md", "Only user instructions\n");
    await uninstall({ yes: true });
    expect(fs.existsSync(path.join(project, DIR_NAMES.WORKFLOW))).toBe(false);
    expect(fs.readFileSync(path.join(project, "AGENTS.md"), "utf8")).toBe(
      "Only user instructions\n",
    );
  });

  it("does not change any file in dry-run or when confirmation is declined", async () => {
    await init({ yes: true, codex: true, emptySpec: true, user: "probe" });
    const before = snapshotTree(project);
    await uninstall({ dryRun: true });
    expect(snapshotTree(project)).toEqual(before);
    expect(inquirer.prompt).not.toHaveBeenCalled();
    vi.mocked(inquirer.prompt).mockResolvedValueOnce({ proceed: false });
    await uninstall({});
    expect(snapshotTree(project)).toEqual(before);
  });

  it("does nothing if the framework directory is absent", async () => {
    writeProjectFile("AGENTS.md", "my notes\n");
    await uninstall({ yes: true });
    expect(fs.readFileSync(path.join(project, "AGENTS.md"), "utf8")).toBe(
      "my notes\n",
    );
  });

  it("preserves a user file occupying the framework path", async () => {
    writeProjectFile(DIR_NAMES.WORKFLOW, "user data");
    const before = snapshotTree(project);
    await expect(uninstall({ yes: true })).rejects.toThrow(/not a directory/);
    expect(snapshotTree(project)).toEqual(before);
  });

  it("refuses to delete a different directory after confirmation", async () => {
    const root = path.join(project, DIR_NAMES.WORKFLOW);
    fs.mkdirSync(root);
    vi.mocked(inquirer.prompt).mockImplementationOnce(async () => {
      fs.renameSync(root, path.join(project, "original"));
      writeProjectFile(`${DIR_NAMES.WORKFLOW}/notes`, "keep me");
      return { proceed: true };
    });
    await expect(uninstall({})).rejects.toThrow(/changed while uninstall/);
    expect(fs.readFileSync(path.join(root, "notes"), "utf8")).toBe("keep me");
  });

  it.each([
    TRELLIS_BLOCK_START,
    TRELLIS_BLOCK_END,
    HEAP_BLOCK_START,
    HEAP_BLOCK_END,
    HEAP_BLOCK_START + TRELLIS_BLOCK_END,
    TRELLIS_BLOCK_START + HEAP_BLOCK_START + HEAP_BLOCK_END + TRELLIS_BLOCK_END,
  ])(
    "refuses an unmatched %s before removing the framework",
    async (marker) => {
      fs.mkdirSync(path.join(project, DIR_NAMES.WORKFLOW));
      writeProjectFile("AGENTS.md", `notes\n${marker}\nincomplete\n`);
      await expect(uninstall({ yes: true })).rejects.toThrow(
        /incomplete or nested/,
      );
      expect(fs.existsSync(path.join(project, DIR_NAMES.WORKFLOW))).toBe(true);
    },
  );

  it.skipIf(process.platform === "win32")(
    "does not follow an AGENTS.md symlink",
    async () => {
      fs.mkdirSync(path.join(project, DIR_NAMES.WORKFLOW));
      writeProjectFile(
        "external.md",
        `${TRELLIS_BLOCK_START}\nmanaged\n${TRELLIS_BLOCK_END}\n`,
      );
      fs.symlinkSync(
        path.join(project, "external.md"),
        path.join(project, "AGENTS.md"),
      );
      await expect(uninstall({ yes: true })).rejects.toThrow(
        /not a regular file/,
      );
      expect(
        fs.readFileSync(path.join(project, "external.md"), "utf8"),
      ).toContain(TRELLIS_BLOCK_START);
      expect(fs.existsSync(path.join(project, DIR_NAMES.WORKFLOW))).toBe(true);
    },
  );

  it("does not overwrite AGENTS.md if it changes while awaiting confirmation", async () => {
    fs.mkdirSync(path.join(project, DIR_NAMES.WORKFLOW));
    writeProjectFile(
      "AGENTS.md",
      `${HEAP_BLOCK_START}\nmanaged\n${HEAP_BLOCK_END}\n`,
    );
    vi.mocked(inquirer.prompt).mockImplementationOnce(async () => {
      writeProjectFile("AGENTS.md", "new user instructions\n");
      return { proceed: true };
    });
    await expect(uninstall({})).rejects.toThrow(/changed while uninstall/);
    expect(fs.readFileSync(path.join(project, "AGENTS.md"), "utf8")).toBe(
      "new user instructions\n",
    );
    expect(fs.existsSync(path.join(project, DIR_NAMES.WORKFLOW))).toBe(true);
  });
});

describe("External Private uninstall", () => {
  const entry = fileURLToPath(
    new URL("../../src/templates/trellis/scripts/heap.py", import.meta.url),
  );
  let home: string;

  function runtime(cwd: string, ...args: string[]): Record<string, string> {
    return JSON.parse(
      execFileSync("python3", ["-IS", entry, "--distribution", ...args], {
        cwd,
        encoding: "utf8",
      }),
    ) as Record<string, string>;
  }

  beforeEach(() => {
    home = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "heap-home-")),
    );
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    execFileSync("git", ["init", "-q"], { cwd: project });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it("previews, cancels and detaches only this marked copy while retaining private data", async () => {
    writeProjectFile("prd.md", "# Fixture");
    await init({ yes: true, private: true, emptySpec: true, user: "fixture" });
    const first = runtime(project, "project", "register", "--git-marker");
    const sibling = path.join(home, "sibling");
    execFileSync("git", ["init", "-q", sibling]);
    const other = runtime(
      sibling,
      "project",
      "attach",
      first.project_id,
      "--git-marker",
    );
    expect(other.knowledge_root).toBe(first.knowledge_root);
    writeProjectFile("json.py", "raise SystemExit(99)");
    writeProjectFile("AGENTS.md", "Keep my guidance");
    const marker = path.join(project, ".git/heap/project-id");
    const before = snapshotTree(project);
    const external = snapshotTree(path.join(home, ".heap/projects"));
    expect(Object.keys(external).length).toBeGreaterThan(0);
    const registry = path.join(home, ".heap/registry.json");
    const original = fs.readFileSync(registry);
    vi.clearAllMocks();
    await uninstall({ dryRun: true });
    expect(inquirer.prompt).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining("Detach only this copy"),
    );
    expect(fs.readFileSync(registry)).toEqual(original);
    expect(snapshotTree(project)).toEqual(before);

    vi.mocked(inquirer.prompt).mockResolvedValueOnce({ proceed: false });
    await uninstall();
    expect(inquirer.prompt).toHaveBeenCalledOnce();
    expect(fs.readFileSync(registry)).toEqual(original);
    expect(snapshotTree(project)).toEqual(before);

    await uninstall({ yes: true });
    expect(fs.existsSync(marker)).toBe(false);
    Reflect.deleteProperty(before, path.relative(project, marker));
    expect(snapshotTree(project)).toEqual(before);
    expect(snapshotTree(path.join(home, ".heap/projects"))).toEqual(external);
    expect(runtime(project, "probe").status).toBe("unmanaged");
    expect(runtime(sibling, "probe")).toEqual(other);
    const detached = fs.readFileSync(registry);
    await uninstall();
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining("Nothing to uninstall"),
    );
    expect(inquirer.prompt).toHaveBeenCalledOnce();
    expect(fs.readFileSync(registry)).toEqual(detached);
  });

  it("rejects a replacement copy of the same project during confirmation", async () => {
    const first = runtime(project, "project", "register", "--git-marker");
    vi.mocked(inquirer.prompt).mockImplementationOnce(async () => {
      runtime(project, "project", "detach");
      runtime(project, "project", "attach", first.project_id, "--git-marker");
      return { proceed: true };
    });
    await expect(uninstall()).rejects.toThrow(/binding changed/);
    const replacement = runtime(project, "probe");
    expect(replacement.project_id).toBe(first.project_id);
    expect(replacement.copy_id).not.toBe(first.copy_id);
  });

  it("refuses ancestor detachment and conflicting local files without running checkout scripts", async () => {
    const first = runtime(project, "project", "register");
    writeProjectFile("child/file", "keep");
    vi.mocked(process.cwd).mockReturnValue(path.join(project, "child"));
    await expect(uninstall({ yes: true })).rejects.toThrow(/project root/);
    vi.mocked(process.cwd).mockReturnValue(project);
    writeProjectFile(".heap/scripts/heap.py", "open('executed', 'w').close()");
    const before = snapshotTree(project);
    await expect(uninstall({ yes: true })).rejects.toThrow(/conflict/);
    expect(snapshotTree(project)).toEqual(before);
    fs.renameSync(path.join(project, ".heap"), path.join(project, "saved"));
    expect(runtime(project, "probe")).toEqual(first);
    writeProjectFile(".trellis/team.md", "preserve");
    const team = snapshotTree(project);
    await uninstall();
    expect(snapshotTree(project)).toEqual(team);
    expect(runtime(project, "probe").status).toBe("unmanaged");
  });
});
