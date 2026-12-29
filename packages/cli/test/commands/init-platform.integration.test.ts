import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const platformApi = vi.hoisted(() => ({
  listAvailableProjectPlatforms: vi.fn(),
  listConfiguredProjectPlatforms: vi.fn(),
  prepareProjectPlatform: vi.fn(),
}));
const prompt = vi.hoisted(() => vi.fn());

vi.mock("../../src/platforms/project.js", () => platformApi);
vi.mock("inquirer", () => ({ default: { prompt } }));
vi.mock("figlet", () => ({ default: { textSync: () => "HEAP" } }));
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execSync: vi.fn().mockImplementation((cmd: string) => {
    const python = process.platform === "win32" ? "python" : "python3";
    return cmd === `${python} --version` ? "Python 3.11.12" : "";
  }),
}));

import { init } from "../../src/commands/init.js";
import { getInitToolChoices } from "../../src/configurators/index.js";

const reference = "ext:tools/demo";

describe("init project platform selection", () => {
  let root: string;
  let project: string;
  let fingerprint: string;
  let receiptRevision: number;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-init-platform-"));
    const home = path.join(root, "home");
    project = path.join(root, "project");
    fs.mkdirSync(home);
    fs.mkdirSync(project);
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
      "GIT_CONFIG_COUNT",
    ])
      vi.stubEnv(key, undefined);
    vi.spyOn(process, "cwd").mockReturnValue(project);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn());
    prompt.mockReset();
    fingerprint = "version-one";
    receiptRevision = 0;
    platformApi.listAvailableProjectPlatforms
      .mockReset()
      .mockImplementation(() => ({
        platforms: [
          {
            id: reference,
            version: "1.0.0",
            description: "Demo host",
            fingerprint,
          },
        ],
        warnings: [],
      }));
    platformApi.listConfiguredProjectPlatforms.mockReset().mockReturnValue([]);
    platformApi.prepareProjectPlatform
      .mockReset()
      .mockImplementation(
        (cwd: string, selected: string, expected?: string) => {
          if (expected !== undefined && expected !== fingerprint) {
            throw new Error("Project platform changed after listing");
          }
          const locked = fingerprint;
          let receipt = receiptRevision;
          const target =
            selected === reference ? ".demo/RULES.md" : ".other/RULES.md";
          return {
            path: target,
            verify: () => {
              if (locked !== fingerprint)
                throw new Error("Project platform changed after preview");
              if (receipt > receiptRevision)
                throw new Error(
                  "Project platform receipt changed after preview",
                );
              receipt = receiptRevision;
            },
            apply: () => {
              fs.mkdirSync(path.dirname(path.join(cwd, target)), {
                recursive: true,
              });
              fs.writeFileSync(path.join(cwd, target), "# Demo\n");
              receiptRevision += 1;
            },
            rollback: () => {
              fs.unlinkSync(path.join(cwd, target));
              receiptRevision -= 1;
            },
          };
        },
      );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("applies an explicit platform without installing the default built-in", async () => {
    await init({ yes: true, platform: reference, emptySpec: true });

    expect(fs.readFileSync(path.join(project, ".demo/RULES.md"), "utf8")).toBe(
      "# Demo\n",
    );
    expect(fs.existsSync(path.join(project, ".heap/workflow.md"))).toBe(true);
    expect(fs.existsSync(path.join(project, ".claude"))).toBe(false);
    expect(platformApi.listAvailableProjectPlatforms).not.toHaveBeenCalled();
    expect(vi.mocked(console.log)).toHaveBeenCalledWith(
      expect.stringContaining("ext:tools/demo → .demo/RULES.md"),
    );
  });

  it("offers an unchecked extension in the Shared menu and locks the listed snapshot", async () => {
    prompt.mockResolvedValue({ tools: [reference] });
    await init({ user: "alice", emptySpec: true });

    const question = (
      prompt.mock.calls[0]?.[0] as {
        choices: { value: string; checked: boolean }[];
      }[]
    )[0];
    expect(
      question.choices.find((choice) => choice.value === reference)?.checked,
    ).toBe(false);
    expect(
      question.choices.find((choice) => choice.value === "claude")?.checked,
    ).toBe(false);
    expect(platformApi.prepareProjectPlatform).toHaveBeenCalledWith(
      project,
      reference,
      "version-one",
    );
    expect(fs.readFileSync(path.join(project, ".demo/RULES.md"), "utf8")).toBe(
      "# Demo\n",
    );
    expect(fs.existsSync(path.join(project, ".claude"))).toBe(false);
  });

  it("preserves built-in menu order and defaults when no extensions are registered", async () => {
    platformApi.listAvailableProjectPlatforms.mockReturnValue({
      platforms: [],
      warnings: [],
    });
    prompt.mockResolvedValue({ tools: [] });
    await init({ user: "alice", emptySpec: true });

    const question = (
      prompt.mock.calls[0]?.[0] as {
        choices: { value: string; checked: boolean }[];
      }[]
    )[0];
    expect(
      question.choices.map(({ value, checked }) => ({ value, checked })),
    ).toEqual(
      getInitToolChoices().map((tool) => ({
        value: tool.key,
        checked: tool.defaultChecked,
      })),
    );
  });

  it("keeps built-in selection available when the extension catalog is unreadable", async () => {
    platformApi.listAvailableProjectPlatforms.mockImplementation(() => {
      throw new Error("bad\u001b[31mcatalog");
    });
    prompt.mockResolvedValue({ tools: [] });
    await init({ user: "alice", emptySpec: true });

    const question = (
      prompt.mock.calls[0]?.[0] as {
        choices: { value: string; checked: boolean }[];
      }[]
    )[0];
    expect(
      question.choices.find((choice) => choice.value === "claude")?.checked,
    ).toBe(true);
    expect(vi.mocked(console.warn)).toHaveBeenCalledWith(
      expect.stringContaining("bad?[31mcatalog"),
    );
  });

  it("applies multiple selected extensions despite their shared project receipt", async () => {
    const second = "ext:tools/other";
    platformApi.listAvailableProjectPlatforms.mockReturnValue({
      platforms: [
        {
          id: reference,
          version: "1.0.0",
          description: "Demo host",
          fingerprint,
        },
        {
          id: second,
          version: "1.0.0",
          description: "Other host",
          fingerprint,
        },
      ],
      warnings: [],
    });
    prompt.mockResolvedValue({ tools: [reference, second] });
    await init({ user: "alice", emptySpec: true });

    expect(fs.readFileSync(path.join(project, ".demo/RULES.md"), "utf8")).toBe(
      "# Demo\n",
    );
    expect(fs.readFileSync(path.join(project, ".other/RULES.md"), "utf8")).toBe(
      "# Demo\n",
    );
    expect(platformApi.prepareProjectPlatform).toHaveBeenLastCalledWith(
      project,
      second,
      "version-one",
    );
    expect(platformApi.prepareProjectPlatform).toHaveBeenCalledTimes(2);
  });

  it("refuses a selection replaced while the menu is open before writing", async () => {
    prompt.mockImplementation(() => {
      fingerprint = "version-two";
      return Promise.resolve({ tools: [reference] });
    });
    await expect(init({ user: "alice", emptySpec: true })).rejects.toThrow(
      /changed after listing/i,
    );
    expect(fs.readdirSync(project)).toEqual([]);
  });

  it("refuses a change after preview before either selected platform writes", async () => {
    prompt.mockImplementation((questions: { name: string }[]) => {
      if (questions[0]?.name === "tools")
        return Promise.resolve({ tools: ["claude", reference] });
      if (questions[0]?.name === "withStatusline") {
        fingerprint = "version-two";
        return Promise.resolve({ withStatusline: false });
      }
      throw new Error("Unexpected prompt");
    });
    await expect(init({ user: "alice", emptySpec: true })).rejects.toThrow(
      /changed after preview/i,
    );
    expect(fs.readdirSync(project)).toEqual([]);
  });

  it("adds an explicit platform on the existing-project fast path", async () => {
    await init({ yes: true, coreOnly: true, emptySpec: true });
    const agents = fs.readFileSync(path.join(project, "AGENTS.md"));
    await init({ yes: true, platform: reference });

    expect(fs.readFileSync(path.join(project, ".demo/RULES.md"), "utf8")).toBe(
      "# Demo\n",
    );
    expect(fs.readFileSync(path.join(project, "AGENTS.md"))).toEqual(agents);
    expect(fs.existsSync(path.join(project, ".claude"))).toBe(false);
  });

  it.each([
    [{ private: true }, /Private mode/i],
    [{ claude: true }, /built-in platform/i],
    [{ coreOnly: true }, /core-only/i],
    [{ withStatusline: true }, /with-statusline/i],
  ] as const)(
    "rejects incompatible options before project writes: %o",
    async (options, message) => {
      await expect(
        init({ ...options, platform: reference, yes: true }),
      ).rejects.toThrow(message);
      expect(fs.readdirSync(project)).toEqual([]);
      expect(platformApi.prepareProjectPlatform).not.toHaveBeenCalled();
    },
  );
});
