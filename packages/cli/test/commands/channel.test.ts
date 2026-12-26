import { spawn as spawnChild } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";

import { Command } from "commander";
import inquirer from "inquirer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createChannel } from "../../src/commands/channel/create.js";
import {
  channelContextAdd,
  channelContextList,
} from "../../src/commands/channel/context.js";
import { registerChannelCommand } from "../../src/commands/channel/index.js";
import { channelList } from "../../src/commands/channel/list.js";
import { channelInterrupt } from "../../src/commands/channel/interrupt.js";
import { channelMessages } from "../../src/commands/channel/messages.js";
import { channelPrune, channelRm } from "../../src/commands/channel/rm.js";
import { channelSend } from "../../src/commands/channel/send.js";
import { finalizeSupervisorExit, workerEnvironment } from "../../src/commands/channel/supervisor.js";
import { runInboxWatcher } from "../../src/commands/channel/supervisor/inbox.js";
import {
  applyParseResult,
  createStdoutDrainControl,
  pumpStdout,
  startStdoutPump,
} from "../../src/commands/channel/supervisor/stdout.js";
import { TurnTracker } from "../../src/commands/channel/supervisor/turns.js";
import {
  channelTitleClear,
  channelTitleSet,
} from "../../src/commands/channel/title.js";
import { channelThreadPost } from "../../src/commands/channel/threads.js";
import {
  appendEvent,
  readChannelEvents,
} from "../../src/commands/channel/store/events.js";
import { matchesEventFilter } from "../../src/commands/channel/store/filter.js";
import {
  channelRoot,
  eventsPath,
  projectKey,
  workerFile,
} from "../../src/commands/channel/store/paths.js";
import { parseCsv } from "../../src/commands/channel/store/schema.js";
import { reduceThreads } from "../../src/commands/channel/store/thread-state.js";

const noop = (): void => undefined;

describe("channel storage and forum channels", () => {
  let tmpDir: string;
  let projectDir: string;
  let oldRoot: string | undefined;
  let oldProject: string | undefined;
  let originalStdin: typeof process.stdin;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-channel-test-"));
    projectDir = path.join(tmpDir, "project");
    fs.mkdirSync(projectDir);
    oldRoot = process.env.TRELLIS_CHANNEL_ROOT;
    oldProject = process.env.TRELLIS_CHANNEL_PROJECT;
    originalStdin = process.stdin;
    process.env.TRELLIS_CHANNEL_ROOT = path.join(tmpDir, "channels");
    vi.stubEnv("HEAP_CHANNEL_ROOT", undefined);
    vi.stubEnv("HEAP_CHANNEL_PROJECT", undefined);
    delete process.env.TRELLIS_CHANNEL_PROJECT;
    vi.spyOn(process, "cwd").mockReturnValue(projectDir);
    vi.spyOn(console, "log").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    if (oldRoot === undefined) delete process.env.TRELLIS_CHANNEL_ROOT;
    else process.env.TRELLIS_CHANNEL_ROOT = oldRoot;
    if (oldProject === undefined) delete process.env.TRELLIS_CHANNEL_PROJECT;
    else process.env.TRELLIS_CHANNEL_PROJECT = oldProject;
    Object.defineProperty(process, "stdin", {
      value: originalStdin,
      configurable: true,
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("explains storage precedence without creating a channel directory", async () => {
    vi.spyOn(os, "homedir").mockReturnValue(tmpDir);
    delete process.env.TRELLIS_CHANNEL_ROOT;
    const program = new Command();
    let help = "";
    program.configureOutput({ writeOut: (text) => { help += text; } });
    registerChannelCommand(program);
    program.commands[0].outputHelp();
    expect(help).toContain("~/.heap/channels");
    expect(help).toContain("~/.trellis/channels");
    expect(help).toContain("HEAP_CHANNEL_ROOT");
    expect(help).toContain("TRELLIS_CHANNEL_ROOT");
    await channelList({ allProjects: true });
    expect(channelRoot()).toBe(path.join(tmpDir, ".heap", "channels"));
    expect(fs.readdirSync(tmpDir)).toEqual(["project"]);
  });

  it("lists flat legacy history in place and prefers an existing Heap store", async () => {
    vi.spyOn(os, "homedir").mockReturnValue(tmpDir);
    delete process.env.TRELLIS_CHANNEL_ROOT;
    const legacy = path.join(tmpDir, ".trellis", "channels");
    const flat = path.join(legacy, "older");
    const heap = path.join(tmpDir, ".heap");
    fs.mkdirSync(heap, { mode: 0o700 });
    fs.mkdirSync(flat, { recursive: true });
    fs.writeFileSync(path.join(flat, "events.jsonl"), "{}\n");
    await channelList({ allProjects: true, json: true });
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("older"));
    expect(fs.readdirSync(legacy)).toEqual(["older"]);
    expect(fs.readdirSync(heap)).toEqual([]);
    fs.mkdirSync(path.join(heap, "channels"));
    expect(channelRoot()).toBe(path.join(heap, "channels"));
    await createChannel("fresh", { by: "main" });
    expect(fs.readdirSync(legacy)).toEqual(["older"]);
    expect(fs.readFileSync(path.join(flat, "events.jsonl"), "utf8")).toBe("{}\n");
  });

  it("uses existing global channels when invoked from home", async () => {
    vi.spyOn(os, "homedir").mockReturnValue(projectDir);
    const root = path.join(projectDir, ".trellis", "channels");
    fs.mkdirSync(root, { recursive: true });
    delete process.env.TRELLIS_CHANNEL_ROOT;
    expect(channelRoot()).toBe(root);
    await createChannel("home-check", { by: "main", scope: "global" });
    expect(fs.readdirSync(root)).not.toHaveLength(0);
    expect(fs.existsSync(path.join(projectDir, ".heap"))).toBe(false);
  });

  it("honors TRELLIS_CHANNEL_ROOT when writing project channels", async () => {
    await createChannel("root-check", { by: "main" });

    expect(channelRoot()).toBe(path.join(tmpDir, "channels"));
    expect(
      fs.existsSync(eventsPath("root-check", projectKey(projectDir))),
    ).toBe(true);
  });

  it("shares Heap paths and identity with workers of either generation", async () => {
    const root = path.join(tmpDir, "primary");
    vi.stubEnv("HEAP_CHANNEL_ROOT", root);
    vi.stubEnv("HEAP_CHANNEL_PROJECT", "selected");
    process.env.TRELLIS_CHANNEL_PROJECT = "other";
    await createChannel("board", { by: "main" });
    expect(fs.existsSync(path.join(root, "selected", "board", "events.jsonl"))).toBe(true);
    expect(workerEnvironment("board", "alice")).toMatchObject({
      HEAP_CHANNEL_ROOT: root,
      TRELLIS_CHANNEL_ROOT: root,
      HEAP_CHANNEL_PROJECT: "selected",
      TRELLIS_CHANNEL_PROJECT: "selected",
      HEAP_CHANNEL: "board",
      TRELLIS_CHANNEL: "board",
      HEAP_CHANNEL_AS: "alice",
      TRELLIS_CHANNEL_AS: "alice",
      HEAP_HOOKS: "0",
      TRELLIS_HOOKS: "0",
    });
    expect(process.env.TRELLIS_CHANNEL_PROJECT).toBe("other");
  });

  it("reduces structured thread events into board state", async () => {
    const linkedFile = path.join(tmpDir, "context.md");
    fs.writeFileSync(linkedFile, "# Context\n");

    await createChannel("roadmap", {
      by: "main",
      scope: "global",
      type: "forum",
      description: "Local heap feedback board",
      contextFile: [linkedFile],
      contextRaw: ["watch channel UX"],
    });
    await channelThreadPost("roadmap", {
      as: "main",
      scope: "global",
      action: "opened",
      thread: "issue-1",
      title: "Channel thread mode",
      description: "Track thread-channel feedback.",
      labels: "channel,ux",
      assignees: "arch",
    });
    await channelThreadPost("roadmap", {
      as: "arch",
      scope: "global",
      action: "comment",
      thread: "issue-1",
      text: "Reviewed function shape.",
    });
    await channelThreadPost("roadmap", {
      as: "main",
      scope: "global",
      action: "status",
      thread: "issue-1",
      status: "closed",
    });
    await channelThreadPost("roadmap", {
      as: "main",
      scope: "global",
      action: "labels",
      thread: "issue-1",
      labels: "channel,reviewed",
    });
    await channelThreadPost("roadmap", {
      as: "main",
      scope: "global",
      action: "summary",
      thread: "issue-1",
      summary: "Thread channel behavior reviewed.",
    });
    await channelThreadPost("roadmap", {
      as: "main",
      scope: "global",
      action: "processed",
      thread: "issue-1",
    });

    const events = await readChannelEvents("roadmap", "_global");
    const state = reduceThreads(events);

    expect(state).toHaveLength(1);
    expect(state[0]).toMatchObject({
      thread: "issue-1",
      title: "Channel thread mode",
      status: "processed",
      labels: ["channel", "reviewed"],
      assignees: ["arch"],
      summary: "Thread channel behavior reviewed.",
      lastSeq: events.at(-1)?.seq,
      comments: 1,
    });

    vi.mocked(console.log).mockClear();
    await channelMessages("roadmap", { scope: "global" });
    const boardOutput = vi
      .mocked(console.log)
      .mock.calls.map(([line]) => String(line))
      .join("\n");
    expect(boardOutput).toContain("Forum channel: showing threads");
    expect(boardOutput).toContain("issue-1 [processed] Channel thread mode");

    vi.mocked(console.log).mockClear();
    await channelMessages("roadmap", { scope: "global", kind: "create" });
    const createOutput = vi
      .mocked(console.log)
      .mock.calls.map(([line]) => String(line))
      .join("\n");
    expect(createOutput).toContain("description: Local heap feedback board");
    expect(createOutput).toContain(`context:file: ${linkedFile}`);
    expect(createOutput).toContain("context:raw: watch channel UX");

    vi.mocked(console.log).mockClear();
    await channelMessages("roadmap", { scope: "global", thread: "issue-1" });
    const threadOutput = vi
      .mocked(console.log)
      .mock.calls.map(([line]) => String(line))
      .join("\n");
    expect(threadOutput).toContain(
      "description: Track thread-channel feedback.",
    );
  });

  it("defaults to No before stopping workers or removing a channel", async () => {
    await createChannel("review", { by: "main" });
    const prompt = vi.spyOn(inquirer, "prompt").mockResolvedValue({ proceed: false });
    Object.defineProperty(process, "stdin", {
      value: Object.assign(new PassThrough(), { isTTY: true }),
      configurable: true,
    });
    const tty = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
    Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
    try {
      await channelRm("review");
      expect(prompt).toHaveBeenCalledWith([
        expect.objectContaining({ type: "confirm", default: false }),
      ]);
      expect(fs.existsSync(eventsPath("review"))).toBe(true);
      prompt.mockResolvedValueOnce({ proceed: true });
      await channelRm("review");
      expect(fs.existsSync(eventsPath("review"))).toBe(false);
    } finally {
      if (tty) Object.defineProperty(process.stdout, "isTTY", tty);
      else Reflect.deleteProperty(process.stdout, "isTTY");
    }
  });

  it("requires confirmation for channel removal and protects live and kept channels", async () => {
    Object.defineProperty(process, "stdin", {
      value: new PassThrough(),
      configurable: true,
    });
    for (const name of ["live", "keep", "idle"]) {
      await createChannel(name, { by: "main" });
    }
    vi.spyOn(process, "kill").mockReturnValue(true);
    fs.writeFileSync(workerFile("live", "worker", "pid"), "12345");
    await expect(channelRm("idle")).rejects.toThrow("requires --yes");
    await expect(channelPrune({ all: true })).rejects.toThrow("requires --yes");
    expect(fs.existsSync(eventsPath("idle"))).toBe(true);

    const program = new Command();
    registerChannelCommand(program);
    const channel = program.commands[0];
    for (const name of ["rm", "prune"]) {
      const help = channel.commands.find((cmd) => cmd.name() === name)?.helpInformation();
      expect(help).toContain("--yes");
      expect(help).not.toContain("--dry-run");
    }
    await program.parseAsync(["channel", "prune", "--all", "--keep", "keep", "--yes"], { from: "user" });
    expect(fs.existsSync(eventsPath("idle"))).toBe(false);
    expect(fs.existsSync(eventsPath("live"))).toBe(true);
    expect(fs.existsSync(eventsPath("keep"))).toBe(true);
    await program.parseAsync(["channel", "rm", "keep", "-y"], { from: "user" });
    expect(fs.existsSync(eventsPath("keep"))).toBe(false);
  });

  it("requires explicit scope when a channel exists in global and project scopes", async () => {
    await createChannel("dupe", { by: "main" });
    await createChannel("dupe", { by: "main", scope: "global" });

    await expect(
      channelSend("dupe", { as: "main", text: "ambiguous" }),
    ).rejects.toThrow("Use --scope global or --scope project");

    await channelSend("dupe", {
      as: "main",
      text: "global message",
      scope: "global",
    });

    const events = await readChannelEvents("dupe", "_global");
    expect(events.at(-1)).toMatchObject({
      kind: "message",
      text: "global message",
    });
  });

  it("writes undeliverable events for strict CLI delivery mode", async () => {
    await createChannel("strict-send", { by: "main" });

    vi.mocked(console.log).mockClear();
    await channelSend("strict-send", {
      as: "main",
      text: "hello",
      to: "ghost",
      deliveryMode: "requireKnownWorker",
    });

    const events = await readChannelEvents(
      "strict-send",
      projectKey(projectDir),
    );
    expect(vi.mocked(console.log).mock.calls).toEqual([
      [JSON.stringify(events[1])],
    ]);
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ['Message #2 recorded. Undeliverable to "ghost" (worker-unknown).'],
    ]);
    expect(console.error).toHaveBeenCalledBefore(console.log);
    expect(events.at(-1)).toMatchObject({
      kind: "undeliverable",
      targetWorker: "ghost",
      messageSeq: 2,
      reason: "worker-unknown",
      origin: "cli",
    });
  });

  it("reports only failed targets for mixed CLI delivery", async () => {
    await createChannel("mixed", { by: "main" });
    for (const as of ["live", "stopped"]) {
      await appendEvent("mixed", { kind: "spawned", by: "main", as });
    }
    await appendEvent("mixed", {
      kind: "killed",
      by: "main",
      worker: "stopped",
      reason: "explicit-kill",
    });
    await channelSend("mixed", {
      as: "main",
      text: "hello",
      to: "live,stopped,ghost",
      deliveryMode: "requireRunningWorker",
    });
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ['Message #5 recorded. Undeliverable to "stopped" (worker-terminal).'],
      ['Message #5 recorded. Undeliverable to "ghost" (worker-unknown).'],
    ]);
  });

  it.each([
    { mode: "default", options: { to: "ghost" } },
    { mode: "broadcast", options: { deliveryMode: "requireRunningWorker" } },
  ])("keeps $mode CLI delivery silent on stderr", async ({ options }) => {
    await createChannel("silent", { by: "main" });
    await channelSend("silent", { as: "main", text: "hello", ...options });
    expect(console.error).not.toHaveBeenCalled();
    const events = await readChannelEvents("silent", projectKey(projectDir));
    expect(events.map((event) => event.kind)).toEqual(["create", "message"]);
  });

  it("posts thread event text from a file with send-compatible trimming", async () => {
    const bodyFile = path.join(tmpDir, "body.md");
    fs.writeFileSync(bodyFile, "## Review\n\nLooks good.\n\n");
    await createChannel("file-post", {
      by: "main",
      type: "forum",
    });

    await channelThreadPost("file-post", {
      as: "check",
      action: "comment",
      thread: "issue-1",
      textFile: bodyFile,
    });

    const events = await readChannelEvents(
      "file-post",
      projectKey(projectDir),
    );
    expect(events.at(-1)).toMatchObject({
      kind: "thread",
      action: "comment",
      thread: "issue-1",
      text: "## Review\n\nLooks good.",
    });
  });

  it("prefers non-empty inline post text over text-file input", async () => {
    const bodyFile = path.join(tmpDir, "ignored.md");
    fs.writeFileSync(bodyFile, "file body\n");
    await createChannel("precedence-post", {
      by: "main",
      type: "forum",
    });

    await channelThreadPost("precedence-post", {
      as: "check",
      action: "comment",
      thread: "issue-1",
      text: "inline body",
      textFile: bodyFile,
    });

    const events = await readChannelEvents(
      "precedence-post",
      projectKey(projectDir),
    );
    expect(events.at(-1)).toMatchObject({
      kind: "thread",
      action: "comment",
      thread: "issue-1",
      text: "inline body",
    });
  });

  it("posts thread event text from stdin", async () => {
    await createChannel("stdin-post", {
      by: "main",
      type: "forum",
    });
    const stdin = new PassThrough();
    Object.defineProperty(process, "stdin", {
      value: stdin,
      configurable: true,
    });

    const posted = channelThreadPost("stdin-post", {
      as: "check",
      action: "comment",
      thread: "issue-1",
      stdin: true,
    });
    stdin.end("Body from stdin\n");
    await posted;

    const events = await readChannelEvents(
      "stdin-post",
      projectKey(projectDir),
    );
    expect(events.at(-1)).toMatchObject({
      kind: "thread",
      action: "comment",
      thread: "issue-1",
      text: "Body from stdin",
    });
  });

  it("defaults context and title author to main when --as is omitted", async () => {
    await createChannel("defaults", {
      by: "main",
      type: "forum",
    });
    await channelThreadPost("defaults", {
      as: "main",
      action: "opened",
      thread: "issue-1",
    });

    await channelContextAdd("defaults", {
      raw: ["channel note"],
    });
    await channelContextAdd("defaults", {
      thread: "issue-1",
      raw: ["thread note"],
    });
    await channelTitleSet("defaults", {
      title: "Readable",
    });
    await channelTitleClear("defaults", {});

    const events = await readChannelEvents(
      "defaults",
      projectKey(projectDir),
    );
    expect(events.slice(-4).map((event) => event.by)).toEqual([
      "main",
      "main",
      "main",
      "main",
    ]);

    vi.mocked(console.log).mockClear();
    await channelContextList("defaults", {});
    expect(vi.mocked(console.log).mock.calls[0]?.[0]).toBe(
      "raw  channel note",
    );
  });

  it("records turn_finished when a worker emits a terminal event", async () => {
    await createChannel("turns", { by: "main" });
    const tracker = new TurnTracker();
    tracker.begin(2);
    const shutdown = {
      markTerminalEmitted: vi.fn(),
    };
    const child = {
      stdin: { write: vi.fn() },
    };

    await applyParseResult(
      "turns",
      "worker",
      { events: [{ kind: "done", payload: { duration_ms: 10 } }] },
      child as never,
      shutdown as never,
      tracker,
    );

    const events = await readChannelEvents("turns", projectKey(projectDir));
    expect(events.slice(-2)).toMatchObject([
      { kind: "done", by: "worker", duration_ms: 10 },
      {
        kind: "turn_finished",
        by: "worker",
        worker: "worker",
        inputSeq: 2,
        turnId: "msg:2",
        outcome: "done",
      },
    ]);
  });

  it("marks the active turn aborted before an interrupt turn starts", async () => {
    await createChannel("interrupt-turns", { by: "main" });
    await channelSend("interrupt-turns", {
      as: "main",
      text: "slow work",
      to: "worker",
    });
    const tracker = new TurnTracker();
    tracker.begin(2);
    fs.writeFileSync(
      workerFile("interrupt-turns", "worker", "inbox-cursor"),
      "2",
    );
    const abort = new AbortController();
    const stdinWrite = vi.fn();
    const child = {
      stdin: { write: stdinWrite },
    };
    const adapter = {
      provider: "claude",
      buildArgs: vi.fn(),
      createCtx: vi.fn(),
      isReady: vi.fn(() => true),
      parseLine: vi.fn(() => ({ events: [] })),
      encodeUserMessage: vi.fn((text: string) => JSON.stringify({ text })),
      encodeInterruptMessage: vi.fn((text: string) =>
        JSON.stringify({ interrupt: text }),
      ),
    };

    const watcher = runInboxWatcher({
      channelName: "interrupt-turns",
      workerName: "worker",
      adapter: adapter as never,
      ctx: undefined,
      child: child as never,
      signal: abort.signal,
      turnTracker: tracker,
    });

    await channelInterrupt("interrupt-turns", {
      as: "main",
      text: "stop",
      to: "worker",
    });
    await vi.waitUntil(() => stdinWrite.mock.calls.length > 0, {
      timeout: 1000,
    });
    abort.abort();
    await watcher;

    const events = await readChannelEvents(
      "interrupt-turns",
      projectKey(projectDir),
    );
    expect(events.slice(-4)).toMatchObject([
      {
        kind: "interrupt_requested",
        by: "main",
        worker: "worker",
        reason: "user",
      },
      {
        kind: "turn_finished",
        worker: "worker",
        inputSeq: 2,
        turnId: "msg:2",
        outcome: "aborted",
      },
      {
        kind: "interrupted",
        worker: "worker",
        turnId: "msg:2",
        method: "stdin",
        outcome: "interrupted",
      },
      {
        kind: "turn_started",
        worker: "worker",
        inputSeq: 3,
        turnId: "msg:3",
      },
    ]);
    expect(stdinWrite).toHaveBeenCalledWith(
      JSON.stringify({ interrupt: "stop" }),
    );
  });

  it("queues normal messages until the active turn finishes", async () => {
    await createChannel("queued-turns", { by: "main" });
    await channelSend("queued-turns", {
      as: "main",
      text: "first",
      to: "worker",
    });
    const tracker = new TurnTracker();
    tracker.begin(2);
    fs.writeFileSync(workerFile("queued-turns", "worker", "inbox-cursor"), "2");
    const abort = new AbortController();
    const stdinWrite = vi.fn();
    const child = {
      stdin: { write: stdinWrite },
    };
    const adapter = {
      provider: "claude",
      buildArgs: vi.fn(),
      createCtx: vi.fn(),
      isReady: vi.fn(() => true),
      parseLine: vi.fn(() => ({ events: [] })),
      encodeUserMessage: vi.fn((text: string) => JSON.stringify({ text })),
      encodeInterruptMessage: vi.fn((text: string) =>
        JSON.stringify({ interrupt: text }),
      ),
    };
    const shutdown = {
      markTerminalEmitted: vi.fn(),
    };

    const watcher = runInboxWatcher({
      channelName: "queued-turns",
      workerName: "worker",
      adapter: adapter as never,
      ctx: undefined,
      child: child as never,
      signal: abort.signal,
      turnTracker: tracker,
    });

    await channelSend("queued-turns", {
      as: "main",
      text: "second",
      to: "worker",
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(stdinWrite).not.toHaveBeenCalled();

    await applyParseResult(
      "queued-turns",
      "worker",
      { events: [{ kind: "done", payload: {} }] },
      child as never,
      shutdown as never,
      tracker,
    );
    await vi.waitUntil(() => stdinWrite.mock.calls.length > 0, {
      timeout: 1000,
    });
    abort.abort();
    await watcher;

    const events = await readChannelEvents("queued-turns", projectKey(projectDir));
    expect(events.slice(-3)).toMatchObject([
      { kind: "done", by: "worker" },
      { kind: "turn_finished", inputSeq: 2, turnId: "msg:2" },
      { kind: "turn_started", inputSeq: 3, turnId: "msg:3" },
    ]);
    expect(stdinWrite).toHaveBeenCalledWith(JSON.stringify({ text: "second" }));
  });
});

describe("channel shared helpers", () => {
  it("parses CSV values in one shared helper", () => {
    expect(parseCsv(" a, b ,, c ")).toEqual(["a", "b", "c"]);
    expect(parseCsv(undefined)).toBeUndefined();
    expect(parseCsv(" , ")).toBeUndefined();
  });

  it("uses one event filter for routing, progress, and thread predicates", () => {
    expect(
      matchesEventFilter(
        {
          seq: 1,
          ts: "2026-05-13T00:00:00.000Z",
          kind: "thread",
          by: "arch",
          action: "comment",
          thread: "topic-1",
        },
        {
          kind: "thread",
          from: ["arch"],
          action: "comment",
          thread: "topic-1",
        },
      ),
    ).toBe(true);

    expect(
      matchesEventFilter(
        {
          seq: 2,
          ts: "2026-05-13T00:00:00.000Z",
          kind: "progress",
          by: "arch",
        },
        {},
      ),
    ).toBe(false);

    expect(
      matchesEventFilter(
        {
          seq: 3,
          ts: "2026-05-13T00:00:00.000Z",
          kind: "message",
          by: "main",
          to: ["check"],
        },
        { to: "arch" },
      ),
    ).toBe(false);
  });
});

describe("channel stdout pump", () => {
  it("waits for the event-processing gate when stdout is empty", async () => {
    const stdout = new PassThrough();
    let releaseLines!: (processLines: boolean) => void;
    const processLines = new Promise<boolean>((resolve) => {
      releaseLines = resolve;
    });
    const drained = startStdoutPump({
      channelName: "silent-worker",
      workerName: "worker",
      child: { stdout } as never,
      adapter: { parseLine: vi.fn() } as never,
      adapterCtx: undefined,
      log: { write: noop },
      shutdown: { markTerminalEmitted: noop } as never,
      processLines,
    });
    let settled = false;
    void drained.then(() => {
      settled = true;
    });

    stdout.end();
    await Promise.resolve();
    expect(settled).toBe(false);

    releaseLines(false);
    await drained;
    expect(settled).toBe(true);
  });

  it("bounds an inherited stdout handle without bypassing the processing gate", async () => {
    const control = createStdoutDrainControl();
    const stdout = new PassThrough();
    const order: string[] = [];
    const adapter = {
      parseLine: vi.fn(() => ({ events: [] })),
    };
    const stdoutDrained = startStdoutPump({
      channelName: "inherited-output",
      workerName: "worker",
      child: { stdout } as never,
      adapter: adapter as never,
      adapterCtx: undefined,
      log: { write: (data) => order.push(`line:${data.trimEnd()}`) },
      shutdown: { markTerminalEmitted: noop } as never,
      processLines: control.processLines,
      signal: control.signal,
    });
    stdout.write("captured-line\ncaptured-tail");

    let timeoutReached!: () => void;
    const timedOut = new Promise<void>((resolve) => {
      timeoutReached = resolve;
    });

    const finalized = finalizeSupervisorExit({
      stdoutDrained,
      drainTimeoutMs: 10,
      abortStdoutDrain: control.abortReading,
      onDrainTimeout: () => {
        order.push("timeout");
        timeoutReached();
      },
      finalizeOnExit: async () => {
        order.push("finalize");
      },
      cleanup: async () => {
        order.push("cleanup");
      },
      exit: () => {
        order.push("exit");
      },
    });

    await timedOut;
    expect(order).toEqual(["timeout"]);

    // The timeout stops waiting for inherited pipe owners, but line handling
    // must still wait until the durable `spawned` event releases the gate.
    control.allowProcessing();
    await finalized;
    stdout.destroy();

    expect(order).toEqual([
      "timeout",
      "line:captured-line",
      "line:captured-tail",
      "finalize",
      "cleanup",
      "exit",
    ]);
    expect(adapter.parseLine.mock.calls.map(([line]) => line)).toEqual([
      "captured-line",
      "captured-tail",
    ]);
  });

  it("discards captured stdout when startup never becomes durable", async () => {
    const control = createStdoutDrainControl();
    const stdout = new PassThrough();
    const logged: string[] = [];
    const adapter = {
      parseLine: vi.fn(() => ({ events: [] })),
    };
    const drained = startStdoutPump({
      channelName: "failed-startup",
      workerName: "worker",
      child: { stdout } as never,
      adapter: adapter as never,
      adapterCtx: undefined,
      log: { write: (data) => logged.push(data) },
      shutdown: { markTerminalEmitted: noop } as never,
      processLines: control.processLines,
      signal: control.signal,
    });
    stdout.write("captured-line\ncaptured-tail");

    control.discard();
    await drained;
    stdout.destroy();

    expect(logged).toEqual([]);
    expect(adapter.parseLine).not.toHaveBeenCalled();
  });

  it("retains a fast child's output while event processing is gated", async () => {
    const controller = new AbortController();
    const child = spawnChild(
      process.execPath,
      ["-e", 'process.stdout.write("first\\nfinal-without-newline")'],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let releaseLines!: (processLines: boolean) => void;
    const processLines = new Promise<boolean>((resolve) => {
      releaseLines = resolve;
    });
    const logged: string[] = [];
    const adapter = {
      parseLine: vi.fn(() => ({ events: [] })),
    };

    const drained = startStdoutPump({
      channelName: "fast-output",
      workerName: "worker",
      child,
      adapter: adapter as never,
      adapterCtx: undefined,
      log: { write: (data) => logged.push(data) },
      shutdown: { markTerminalEmitted: noop } as never,
      processLines,
      signal: controller.signal,
    });
    await once(child, "exit");

    expect(logged).toEqual([]);
    expect(adapter.parseLine).not.toHaveBeenCalled();
    const teardown: string[] = [];
    const finalized = finalizeSupervisorExit({
      stdoutDrained: drained,
      drainTimeoutMs: 1_000,
      abortStdoutDrain: () => controller.abort(),
      finalizeOnExit: async () => {
        teardown.push("finalize");
      },
      cleanup: async () => {
        teardown.push("cleanup");
      },
      exit: () => {
        teardown.push("exit");
      },
    });
    await Promise.resolve();
    expect(teardown).toEqual([]);

    releaseLines(true);
    await finalized;

    expect(logged).toEqual(["first\n", "final-without-newline\n"]);
    expect(adapter.parseLine.mock.calls.map(([line]) => line)).toEqual([
      "first",
      "final-without-newline",
    ]);
    expect(teardown).toEqual(["finalize", "cleanup", "exit"]);
  });

  it("serializes high-frequency line handling in input order", async () => {
    const stream = new PassThrough();
    const lines = Array.from({ length: 800 }, (_, i) => `line-${i}`);
    const started: string[] = [];
    const finished: string[] = [];
    const errors: string[] = [];
    let activeHandlers = 0;
    let maxActiveHandlers = 0;

    pumpStdout(
      stream,
      async (line) => {
        activeHandlers += 1;
        maxActiveHandlers = Math.max(maxActiveHandlers, activeHandlers);
        started.push(line);
        await Promise.resolve();
        finished.push(line);
        activeHandlers -= 1;
      },
      (err) => {
        errors.push(err.message);
      },
    );

    stream.write(lines.map((line) => `${line}\n`).join(""));

    await vi.waitUntil(() => finished.length === lines.length, {
      timeout: 5_000,
    });

    expect(started).toEqual(lines);
    expect(finished).toEqual(lines);
    expect(maxActiveHandlers).toBe(1);
    expect(errors).toEqual([]);
  });

  it("pauses stdout reads while queued line handling drains", async () => {
    const stream = new PassThrough();
    const pause = vi.spyOn(stream, "pause");
    const resume = vi.spyOn(stream, "resume");
    const handled: string[] = [];
    let releaseFirst!: () => void;
    const firstDone = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    pumpStdout(stream, async (line) => {
      handled.push(`start:${line}`);
      if (line === "first") {
        await firstDone;
      }
      handled.push(`finish:${line}`);
    });

    stream.write("first\n");

    await vi.waitUntil(() => handled.includes("start:first"), {
      timeout: 1_000,
    });
    expect(pause).toHaveBeenCalled();

    stream.write("second\n");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handled).toEqual(["start:first"]);

    releaseFirst();
    await vi.waitUntil(() => handled.includes("finish:second"), {
      timeout: 1_000,
    });

    expect(resume).toHaveBeenCalled();
    expect(handled).toEqual([
      "start:first",
      "finish:first",
      "start:second",
      "finish:second",
    ]);
  });

  it("awaits stdout handler errors before continuing to later lines", async () => {
    const stream = new PassThrough();
    const handled: string[] = [];

    pumpStdout(
      stream,
      async (line) => {
        handled.push(`line:${line}`);
        if (line === "bad") {
          throw new Error("bad line");
        }
      },
      async (err) => {
        handled.push(`error:${err.message}`);
        await new Promise<void>((resolve) => setTimeout(resolve, 20));
        handled.push("error:done");
        throw new Error("error handler failed");
      },
    );

    stream.write("bad\nafter\n");

    await vi.waitUntil(() => handled.includes("line:after"), {
      timeout: 1_000,
    });

    expect(handled).toEqual([
      "line:bad",
      "error:bad line",
      "error:done",
      "line:after",
    ]);
  });
});
