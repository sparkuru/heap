import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prompt: vi.fn(),
  discover: vi.fn(),
  exec: vi.fn(),
  spawn: vi.fn(),
}));

vi.mock("inquirer", () => ({ default: { prompt: mocks.prompt } }));
vi.mock("../../src/utils/workspace-discovery.js", () => ({
  discoverExtensionWorkspaces: mocks.discover,
}));
vi.mock("figlet", () => ({ default: { textSync: () => "HEAP" } }));
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execSync: mocks.exec,
  spawnSync: mocks.spawn,
}));

import { init } from "../../src/commands/init.js";
import {
  chooseInitWorkspace,
  selectExplicitWorkspace,
} from "../../src/commands/init-workspace.js";
import type { DetectedPackage } from "../../src/utils/project-detector.js";

let home: string;
let cwd: string;

const builtin: DetectedPackage[] = [
  {
    name: "web",
    path: "apps/web",
    type: "frontend",
    isSubmodule: false,
    isGitRepo: false,
  },
];
const extensionPackages: DetectedPackage[] = [
  {
    name: "api",
    path: "tools/api",
    type: "backend",
    isSubmodule: false,
    isGitRepo: false,
  },
];
const reference = "ext:tools/modules";

function setWorkspaceDiscovery(
  verify: ReturnType<typeof vi.fn> = vi.fn(),
): ReturnType<typeof vi.fn> {
  mocks.discover.mockReturnValue({
    candidates: [{ reference, packages: extensionPackages, verify }],
    warnings: [],
  });
  return verify;
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-init-workspace-home-"));
  cwd = path.join(home, "project");
  fs.mkdirSync(cwd);
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.spyOn(process, "cwd").mockReturnValue(cwd);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  mocks.prompt.mockReset();
  mocks.discover.mockReset();
  mocks.exec.mockReset();
  mocks.spawn.mockReset();
  mocks.discover.mockReturnValue({ candidates: [], warnings: [] });
  mocks.exec.mockImplementation((command: string) =>
    command.endsWith(" --version") ? "Python 3.11.8" : "",
  );
  mocks.spawn.mockImplementation(
    (_command: string, args: string[], options?: { input?: string }) => {
      const distributionIndex = args.indexOf("--distribution");
      const group = args[distributionIndex + 1];
      if (group === "probe") {
        return {
          status: 0,
          stderr: "",
          stdout: JSON.stringify({ status: "unmanaged" }),
        };
      }
      if (group === "init-private") {
        return {
          status: 0,
          stderr: "",
          stdout: `Private knowledge: ${path.join(home, "knowledge")}`,
          input: options?.input,
        };
      }
      return { status: 0, stderr: "", stdout: "" };
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

it("puts built-in detection first and lets the user choose an extension or skip", async () => {
  const verify = setWorkspaceDiscovery();
  mocks.prompt.mockResolvedValueOnce({ choice: "__builtin_workspace__" });

  const selected = await chooseInitWorkspace(cwd, builtin);

  expect(selected?.packages).toEqual(builtin);
  expect(verify).not.toHaveBeenCalled();
  const choices = mocks.prompt.mock.calls[0][0][0].choices as {
    name: string;
    value: string;
  }[];
  expect(choices.map(({ value }) => value)).toEqual([
    "__builtin_workspace__",
    "extension:0",
    "__skip_workspace__",
  ]);
  expect(choices[0].name).toContain("apps/web");
  expect(choices[1].name).toContain(reference);
  expect(choices[1].name).toContain("tools/api");
  expect(mocks.prompt.mock.calls[0][0][0].default).toBe(
    "__builtin_workspace__",
  );
});

it("lets the user switch to a personal workspace or skip it", async () => {
  const verify = setWorkspaceDiscovery();
  mocks.prompt
    .mockResolvedValueOnce({ choice: "extension:0" })
    .mockResolvedValueOnce({ choice: "__skip_workspace__" });

  const selected = await chooseInitWorkspace(cwd, builtin);
  const skipped = await chooseInitWorkspace(cwd, builtin);

  expect(selected?.reference).toBe(reference);
  expect(selected?.packages).toEqual(extensionPackages);
  expect(verify).toHaveBeenCalledOnce();
  expect(skipped).toBeUndefined();
});

it("verifies an explicitly chosen extension workspace and never falls back", () => {
  const verify = setWorkspaceDiscovery();

  const selected = selectExplicitWorkspace(cwd, reference);

  expect(selected.reference).toBe(reference);
  expect(selected.packages).toEqual(extensionPackages);
  expect(verify).toHaveBeenCalledOnce();
  expect(mocks.discover).toHaveBeenCalledWith(cwd, reference);

  mocks.discover.mockReturnValue({ candidates: [], warnings: [] });
  expect(() => selectExplicitWorkspace(cwd, reference)).toThrow(
    `Workspace reference "${reference}" did not resolve to one valid workspace.`,
  );

  mocks.discover.mockImplementation(() => {
    throw new Error("selected workspace changed");
  });
  expect(() => selectExplicitWorkspace(cwd, reference)).toThrow(
    "selected workspace changed",
  );
});

it("keeps the old built-in confirmation when no personal workspace exists", async () => {
  mocks.prompt.mockResolvedValueOnce({ useMonorepo: false });

  await expect(chooseInitWorkspace(cwd, builtin)).resolves.toBeUndefined();

  expect(mocks.prompt).toHaveBeenCalledOnce();
  expect(mocks.prompt.mock.calls[0][0][0].message).toBe(
    "Enable monorepo mode?",
  );
  expect(mocks.discover).toHaveBeenCalledWith(cwd);
});

it("uses the workspace parameter for Shared package config and checks it before publication", async () => {
  const verify = vi.fn(() => {
    expect(fs.existsSync(path.join(cwd, ".heap", "workflow.md"))).toBe(false);
  });
  setWorkspaceDiscovery(verify);

  await init({
    yes: true,
    coreOnly: true,
    emptySpec: true,
    user: "alice",
    workspace: reference,
  });

  expect(verify.mock.calls.length).toBeGreaterThanOrEqual(2);
  expect(
    fs.readFileSync(path.join(cwd, ".heap", "config.yaml"), "utf8"),
  ).toContain("api:");
});

it("keeps the Private plan JSON free of workspace verification callbacks", async () => {
  const verify = setWorkspaceDiscovery();

  await init({
    private: true,
    yes: true,
    emptySpec: true,
    user: "alice",
    workspace: reference,
  });

  const planCall = mocks.spawn.mock.calls.find(([, args]) => {
    const distributionIndex = (args as string[]).indexOf("--distribution");
    return (args as string[])[distributionIndex + 1] === "init-private";
  });
  expect(planCall).toBeDefined();
  const spawnOptions = planCall?.[2] as { input?: string };
  const plan = JSON.parse(spawnOptions.input ?? "{}") as {
    packages?: { name: string; path: string }[];
    defaultPackage?: string;
  };
  expect(plan.packages).toEqual([
    expect.objectContaining({ name: "api", path: "tools/api" }),
  ]);
  expect(plan.defaultPackage).toBe("api");
  expect(spawnOptions.input).not.toContain("verify");
  const planCallIndex = mocks.spawn.mock.calls.findIndex(([, args]) => {
    const distributionIndex = (args as string[]).indexOf("--distribution");
    return (args as string[])[distributionIndex + 1] === "init-private";
  });
  expect(verify.mock.invocationCallOrder.at(-1)).toBeLessThan(
    mocks.spawn.mock.invocationCallOrder[planCallIndex],
  );
});

it("rejects workspace and --no-monorepo before touching the project", async () => {
  setWorkspaceDiscovery();

  await expect(init({ workspace: reference, monorepo: false })).rejects.toThrow(
    "--workspace cannot be combined with --no-monorepo",
  );

  expect(fs.readdirSync(cwd)).toEqual([]);
  expect(mocks.discover).not.toHaveBeenCalled();
  expect(mocks.spawn).not.toHaveBeenCalled();
});

it("preserves an existing Shared workspace configuration", async () => {
  const config = path.join(cwd, ".heap", "config.yaml");
  fs.mkdirSync(path.dirname(config));
  fs.writeFileSync(
    config,
    "packages:\n  existing:\n    path: packages/existing\n",
  );
  fs.writeFileSync(path.join(cwd, ".heap", "workflow.md"), "# Existing\n");
  const before = fs.readFileSync(config, "utf8");

  for (const reentry of [{}, { force: true }, { skipExisting: true }]) {
    await expect(
      init({ yes: true, workspace: reference, ...reentry }),
    ).rejects.toThrow(
      "Existing workspace configuration is preserved. Omit --workspace.",
    );
  }

  expect(fs.readFileSync(config, "utf8")).toBe(before);
  expect(mocks.discover).not.toHaveBeenCalled();
});
