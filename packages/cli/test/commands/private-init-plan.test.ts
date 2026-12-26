import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { init } from "../../src/commands/init.js";
import { initializeRuntime } from "../../src/cli/runtime.js";

const { prompt, spawn } = vi.hoisted(() => ({
  prompt: vi.fn(),
  spawn: vi.fn(),
}));
vi.mock("inquirer", () => ({ default: { prompt } }));
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawnSync: spawn,
}));

let home: string, cwd: string;
let status: string;
let knowledge: string;
let failure: string;
const calls: string[][] = [];
let input: string;
function tty(stdin: boolean, stdout: boolean) {
  for (const [stream, value] of [
    [process.stdin, stdin],
    [process.stdout, stdout],
  ] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(stream, "isTTY");
    Object.defineProperty(stream, "isTTY", { configurable: true, value });
    onTestFinished(() => {
      if (descriptor) Object.defineProperty(stream, "isTTY", descriptor);
      else Reflect.deleteProperty(stream, "isTTY");
    });
  }
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-plan-"));
  cwd = path.join(home, "project");
  fs.mkdirSync(cwd);
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.spyOn(process, "cwd").mockReturnValue(cwd);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new Error("Unexpected network access")),
  );
  status = "unmanaged";
  knowledge = path.join(home, "knowledge");
  failure = "";
  input = "";
  calls.length = 0;
  spawn.mockImplementation(
    (_exe: string, args: string[], options: { input?: string }) => {
      const command = args.slice(args.indexOf("--distribution") + 1);
      calls.push(command);
      if (options.input) input = options.input;
      return {
        status: command[0] === failure ? 1 : 0,
        stderr: "runtime failure",
        stdout:
          command[0] === "probe"
            ? JSON.stringify({ status, knowledge_root: knowledge })
            : "ok",
      };
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  prompt.mockReset();
  spawn.mockReset();
  fs.rmSync(home, { recursive: true, force: true });
});

const probe = ["probe", "--json"];
const plan = ["init-private", "--plan"];
it.each([
  [true, false],
  [false, true],
  [false, false],
])("keeps partial TTY offline (%s, %s)", async (stdin, stdout) => {
  tty(stdin, stdout);
  await init({ private: true, codex: true, user: "开发者" });
  expect(calls).toEqual([probe, plan]);
  expect(JSON.parse(input)).toEqual({ version: 1, user: "开发者" });
  expect(console.log).toHaveBeenCalledWith(
    expect.stringContaining("heap integration install codex"),
  );
  expect(prompt).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("sends only project evidence and the optional review to private storage", async () => {
  tty(true, true);
  fs.mkdirSync(path.join(cwd, ".trellis"));
  fs.writeFileSync(
    path.join(cwd, ".trellis/workflow.md"),
    "private team material",
  );
  fs.writeFileSync(
    path.join(cwd, "package.json"),
    JSON.stringify({
      packageManager: "pnpm@9",
      scripts: { test: "secret script" },
    }),
  );
  fs.writeFileSync(path.join(cwd, "yarn.lock"), "");
  await init({
    private: true,
    yes: true,
    coreOnly: true,
    emptySpec: true,
    user: "alice",
  });
  expect(prompt).not.toHaveBeenCalled();
  expect(JSON.parse(input)).toMatchObject({
    version: 1,
    user: "alice",
    spec: {},
    mainline: expect.stringContaining("runner unresolved"),
    bootstrap: {
      task: {
        id: "00-bootstrap-guidelines",
        creator: "alice",
        status: "planning",
        children: [],
      },
      prd: expect.stringContaining("Package managers"),
    },
  });
  expect(input).not.toMatch(/private team material|secret script/);
  expect(fs.readdirSync(cwd).sort()).toEqual([
    ".trellis",
    "package.json",
    "yarn.lock",
  ]);
});

it("requires a separate interactive opt-in and initializes first", async () => {
  tty(true, true);
  prompt
    .mockResolvedValueOnce({ user: "alice" })
    .mockResolvedValueOnce({ hosts: ["claude"] })
    .mockResolvedValueOnce({ install: true });
  await init({ private: true, emptySpec: true, workflow: "native" });
  expect(calls).toEqual([probe, plan, ["integration", "install", "claude"]]);
  expect(JSON.parse(input)).toEqual({ version: 1, user: "alice", spec: {} });
  expect(console.log).toHaveBeenCalledWith(
    expect.stringContaining("heap integration uninstall claude"),
  );
});

it("leaves registration and hosts untouched on cancellation", async () => {
  tty(true, true);
  prompt
    .mockResolvedValueOnce({ install: true })
    .mockRejectedValueOnce(new Error("cancel"));
  await expect(
    init({ private: true, user: "alice", codex: true }),
  ).rejects.toThrow("cancel");
  expect(calls).toEqual([probe]);
});

it("labels Codex without project writes and offers only later installation after refusal", async () => {
  tty(true, true);
  prompt
    .mockResolvedValueOnce({ hosts: ["codex"] })
    .mockResolvedValueOnce({ install: false });
  await init({
    private: true,
    user: "alice",
    emptySpec: true,
    workflow: "native",
  });
  expect(prompt.mock.calls[0][0][0].choices).toContainEqual({
    name: "Codex",
    value: "codex",
  });
  expect(calls).toEqual([probe, plan]);
  expect(console.log).toHaveBeenCalledWith(
    expect.stringContaining("heap integration install codex"),
  );
  expect(console.log).not.toHaveBeenCalledWith(
    expect.stringContaining("uninstall"),
  );
});

it("treats an empty registered knowledge directory as first use", async () => {
  status = "private";
  fs.mkdirSync(knowledge);
  fs.writeFileSync(path.join(cwd, "prd.md"), "plan");
  await init({ private: true, yes: true, emptySpec: true });
  expect(JSON.parse(input)).toMatchObject({
    spec: {},
    mainline: expect.stringContaining("planning"),
  });
});

it.each([false, true])(
  "rejects links in the knowledge path (ancestor %s)",
  async (ancestor) => {
    status = "private";
    fs.symlinkSync(cwd, knowledge, "dir");
    if (ancestor) knowledge = path.join(knowledge, "missing");
    await expect(init({ private: true, yes: true })).rejects.toThrow(
      "Unsafe private knowledge",
    );
    expect(calls).toEqual([probe]);
  },
);

it("skips prompts and project evidence when attaching to populated knowledge", async () => {
  fs.mkdirSync(knowledge);
  fs.writeFileSync(path.join(knowledge, "workflow.md"), "existing workflow");
  tty(true, true);
  status = "private";
  fs.writeFileSync(path.join(cwd, "prd.md"), "existing");
  await init({ private: true });
  expect(JSON.parse(input)).toEqual({ version: 1 });
  expect(prompt).not.toHaveBeenCalled();
  await expect(init({ private: true, template: "new" })).rejects.toThrow(
    "--append",
  );
  expect(calls).toEqual([probe, plan, probe]);
  expect(fetch).not.toHaveBeenCalled();
});

it("refuses unsupported hosts, unsafe names, and implicit install targets", async () => {
  for (const options of [
    { copilot: true },
    { user: "../bad" },
    { installIntegrations: true },
  ]) {
    await expect(
      init({ private: true, yes: true, ...options }),
    ).rejects.toThrow();
  }
  expect(calls.every(([group]) => group === "probe")).toBe(true);
});

it("keeps installation failures separate from private setup failures", async () => {
  const options = {
    private: true,
    yes: true,
    opencode: true,
    installIntegrations: true,
  };
  failure = "init-private";
  await expect(init(options)).rejects.toThrow("runtime failure");
  expect(calls).toEqual([probe, plan]);
  failure = "integration";
  await expect(init(options)).rejects.toThrow(
    "heap integration doctor opencode",
  );
  expect(calls.at(-1)).toEqual(["integration", "install", "opencode"]);
});

it("bounds UTF-8 bytes before dispatch and keeps the positional fallback", () => {
  expect(() =>
    initializeRuntime(cwd, true, undefined, {
      version: 1,
      workflow: "界".repeat(6 * 1024 * 1024),
    }),
  ).toThrow("16 MiB");
  initializeRuntime(cwd, true, "legacy");
  expect(calls).toEqual([["init-private", "legacy"]]);
});
