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
let receipt: string;
let integration: string | undefined;

function transcript(): string {
  return vi.mocked(console.log).mock.calls.flat().join("\n");
}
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
  prompt.mockResolvedValue({ kinds: [], source: "__skip__" });
  status = "unmanaged";
  knowledge = path.join(home, "knowledge");
  failure = "";
  receipt = `Private knowledge: ${knowledge}`;
  integration = undefined;
  input = "";
  calls.length = 0;
  spawn.mockImplementation(
    (_exe: string, args: string[], options: { input?: string }) => {
      const command = args.slice(args.indexOf("--distribution") + 1);
      calls.push(command);
      if (options.input) input = options.input;
      return {
        status: command[0] === failure || command[2] === failure ? 1 : 0,
        stderr: "runtime failure",
        stdout:
          command[0] === "probe"
            ? JSON.stringify({ status, knowledge_root: knowledge })
            : command[0] === "integration"
              ? (integration ??
                JSON.stringify({
                  host: command[2],
                  installed: true,
                  current: true,
                  disabled: false,
                  events: ["secret event"],
                }))
              : receipt,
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
    .mockResolvedValueOnce({ install: true })
    .mockResolvedValueOnce({ kinds: [] })
    .mockResolvedValueOnce({ source: "__skip__" });
  await init({ private: true, emptySpec: true, workflow: "native" });
  expect(calls).toEqual([probe, plan, ["integration", "install", "claude"]]);
  expect(JSON.parse(input)).toEqual({ version: 1, user: "alice", spec: {} });
  const text = transcript();
  expect(text).toContain(knowledge);
  expect(text).toContain("Spec selected: empty folder");
  expect(text).toContain("Workflow selected: default");
  expect(text).toContain("Claude Code: user integration installed");
  expect(text).toContain("heap context");
  expect(text).not.toMatch(/secret event|\{"host"|approval granted/);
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
    .mockResolvedValueOnce({ install: false })
    .mockResolvedValueOnce({ kinds: [] })
    .mockResolvedValueOnce({ source: "__skip__" });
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
  receipt =
    "Private copy belongs to alice. Developer not switched to bob.\n" + receipt;
  await init({ private: true, user: "bob" });
  expect(transcript()).toContain("Developer not switched to bob");
  expect(transcript()).toContain("existing workflow preserved");
  expect(transcript()).not.toMatch(/built-in|default/);
  expect(JSON.parse(input)).toEqual({ version: 1, user: "bob" });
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

it("keeps control characters in private paths out of narrow terminal output", async () => {
  tty(true, true);
  vi.stubEnv("COLUMNS", "40");
  cwd = path.join(home, "demo\x1b[2J\nrepo");
  vi.mocked(process.cwd).mockReturnValue(cwd);
  fs.mkdirSync(cwd);
  receipt = "Private knowledge: /tmp/store\u202eprivate";
  prompt
    .mockResolvedValueOnce({ kinds: [] })
    .mockResolvedValueOnce({ source: "__skip__" });
  await init({
    private: true,
    user: "alice",
    coreOnly: true,
    workflow: "native",
    emptySpec: true,
  });
  const text = transcript();
  expect(text).not.toContain("\x1b");
  expect(text).not.toContain("\u202e");
  expect(text.replace(/\s+/g, "")).toContain("demo?[2J?repo");
  expect(text).toContain("store?private");
  for (const line of text.split("\n"))
    expect(line.length, line).toBeLessThanOrEqual(40);
});

it("explains offline choices and skipping integrations without printing the plan", async () => {
  tty(true, true);
  fs.writeFileSync(path.join(cwd, "prd.md"), "private draft");
  prompt
    .mockResolvedValueOnce({ hosts: [] })
    .mockResolvedValueOnce({ choice: "builtin" })
    .mockResolvedValueOnce({ choice: "native" })
    .mockResolvedValueOnce({ kinds: [] })
    .mockResolvedValueOnce({ source: "__skip__" });
  await init({ private: true, user: "alice" });
  const menus = JSON.stringify(prompt.mock.calls);
  expect(menus).toContain("templates to fill in (offline)");
  expect(menus).toContain("plan, implement, verify and wrap up");
  expect(menus).toContain("registry (online)");
  expect(transcript()).toContain("No integrations selected");
  expect(transcript()).not.toMatch(
    /private draft|mainline|bootstrap|uninstall/,
  );
  expect(calls).toEqual([probe, plan]);
});

it.each([
  "invalid payload",
  '{"host":"claude","installed":true}',
  '{"host":"codex","installed":false}',
])("does not claim success for %s", async (raw) => {
  tty(true, true);
  receipt = '{"private":"secret"}';
  integration = raw;
  await init({
    private: true,
    user: "alice",
    codex: true,
    installIntegrations: true,
    emptySpec: true,
    workflow: "native",
  });
  expect(transcript()).toContain("heap probe");
  expect(transcript()).toContain("heap integration doctor codex");
  expect(transcript()).not.toMatch(
    /secret|Project ready|integration installed|uninstall|invalid payload|\{"host"/,
  );
});

it("reports disabled hooks and preserves the earlier undo command on partial failure", async () => {
  tty(true, true);
  prompt
    .mockResolvedValueOnce({ hosts: ["codex", "claude", "opencode"] })
    .mockResolvedValueOnce({ install: true })
    .mockResolvedValueOnce({ kinds: [] })
    .mockResolvedValueOnce({ source: "__skip__" });
  integration = JSON.stringify({
    host: "codex",
    installed: true,
    current: true,
    disabled: true,
  });
  failure = "claude";
  await expect(
    init({ private: true, user: "alice", emptySpec: true, workflow: "native" }),
  ).rejects.toThrow(
    /runtime failure[\s\S]+heap integration doctor claude[\s\S]+heap integration install claude/,
  );
  expect(transcript()).toContain("hooks disabled");
  expect(transcript()).toContain("heap integration uninstall codex");
  expect(transcript()).toContain("OpenCode: installation not attempted");
  expect(calls.at(-1)).toEqual(["integration", "install", "claude"]);
});

it.each([true, false])(
  "preserves batch runtime output (yes %s)",
  async (yes) => {
    tty(true, yes);
    integration = '{"host":"codex","installed":true}';
    await init({ private: true, yes, codex: true, installIntegrations: true });
    expect(console.log).toHaveBeenCalledWith(receipt);
    expect(console.log).toHaveBeenCalledWith(integration);
    expect(prompt).not.toHaveBeenCalled();
  },
);

const offline = {
  coreOnly: true,
  user: "alice",
  emptySpec: true,
  workflow: "native",
};

it("offers optional notes only on the first Shared init and skips blank text", async () => {
  tty(true, true);
  prompt
    .mockResolvedValueOnce({ source: "__skip__" })
    .mockResolvedValueOnce({ kinds: ["PROJECT", "WORKSPACE", "DESIGN"] })
    .mockResolvedValueOnce({ text: "团队目标" })
    .mockResolvedValueOnce({ text: "  " })
    .mockResolvedValueOnce({ text: "--minimal" });
  await init(offline);
  const menu = prompt.mock.calls[1][0][0];
  expect(menu.default).toEqual([]);
  expect(JSON.stringify(menu.choices)).toMatch(
    /Project purpose.*Workspace purpose/,
  );
  expect(JSON.stringify(menu.choices)).not.toContain("AGENTS");
  expect(calls.filter(([group]) => group === "context")).toEqual([
    ["context", "add", "PROJECT", "--text", "团队目标"],
    ["context", "add", "DESIGN", "--text=--minimal"],
  ]);
  prompt.mockClear();
  await init(offline);
  expect(prompt).not.toHaveBeenCalled();
});

it.each([true, false])(
  "cancels all drafts before init (private %s)",
  async (external) => {
    tty(true, true);
    if (external) {
      // Private: drafts prompt happens inside preparePrivateInit before pack prompt.
      prompt
        .mockResolvedValueOnce({ kinds: ["PROJECT", "WORKSPACE"] })
        .mockResolvedValueOnce({ text: "first draft" })
        .mockRejectedValueOnce(new Error("cancel"));
    } else {
      // Shared: pack prompt comes first, then draft prompts.
      prompt
        .mockResolvedValueOnce({ source: "__skip__" })
        .mockResolvedValueOnce({ kinds: ["PROJECT", "WORKSPACE"] })
        .mockResolvedValueOnce({ text: "first draft" })
        .mockRejectedValueOnce(new Error("cancel"));
    }
    await expect(init({ ...offline, private: external })).rejects.toThrow(
      "cancel",
    );
    const dispatched = spawn.mock.calls
      .map(([, args]) => args as string[])
      .filter((args) => args.includes("--distribution"))
      .map((args) => args.slice(args.indexOf("--distribution") + 1));
    expect(dispatched).toEqual(external ? [probe] : [["init-check"]]);
    expect(fs.readdirSync(cwd)).toEqual([]);
  },
);

it("reports partial Private success and stops at the first refused addition", async () => {
  tty(true, true);
  failure = "WORKSPACE";
  prompt
    .mockResolvedValueOnce({ kinds: ["PROJECT", "WORKSPACE", "TESTING"] })
    .mockResolvedValueOnce({ text: "private goal" })
    .mockResolvedValueOnce({ text: "docs only" })
    .mockResolvedValueOnce({ text: "test command" })
    .mockResolvedValueOnce({ source: "__skip__" });
  await expect(init({ ...offline, private: true })).rejects.toThrow(
    /Private initialization succeeded[\s\S]*runtime failure[\s\S]*Not attempted: TESTING[\s\S]*heap context doctor[\s\S]*heap context add WORKSPACE/,
  );
  expect(calls).toEqual([
    probe,
    plan,
    ["context", "add", "PROJECT", "--text", "private goal"],
    ["context", "add", "WORKSPACE", "--text", "docs only"],
  ]);
  expect(transcript()).toContain("Added PROJECT");
  expect(transcript() + input).not.toContain("private goal");
  expect(fs.readdirSync(cwd)).toEqual([]);
});
