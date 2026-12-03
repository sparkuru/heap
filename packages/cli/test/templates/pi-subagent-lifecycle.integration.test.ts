import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { getExtensionTemplate } from "../../src/templates/pi/index.js";

interface RunState {
  status: string;
  errorMessage?: string;
  finalText: string;
}
interface Runner {
  newRun(id: string, agent: string, prompt: string): RunState;
  runPi(
    root: string,
    prompt: string,
    config: object,
    state: RunState,
    emit: () => void,
    key?: string | null,
    signal?: AbortSignal,
  ): Promise<{ output: string; failed: boolean }>;
  runSubagent(
    root: string,
    input: { agent: string; mode: "chain"; prompts: string[] },
    key: string | null,
  ): Promise<{ output: string; failed: boolean; details: { runs: RunState[] } }>;
  trellisExtension(pi: { on(name: string, handler: (event: unknown) => unknown): void }): void;
}

const childSource = String.raw`
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const mode = process.env.HEAP_PI_FIXTURE_MODE;
const emit = (event) => process.stdout.write(JSON.stringify(event) + "\n");
const answer = (text = "answer") => emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text }] } });
const end = (willRetry = false) => emit({ type: "agent_end", willRetry });
const settled = (aborted = false) => emit({ type: "agent_settled", aborted });
if (process.env.HEAP_PI_PID_FILE) fs.writeFileSync(process.env.HEAP_PI_PID_FILE, String(process.pid));
if (process.env.HEAP_PI_COUNT_FILE) fs.appendFileSync(process.env.HEAP_PI_COUNT_FILE, "spawn\n");
emit({ type: "agent_start" });
if (mode === "success" || mode === "legacy" || mode === "hang" || mode === "held" || mode === "exit-error") {
  if (mode === "hang") { process.on("SIGTERM", () => {}); setInterval(() => {}, 1000); }
  if (mode === "held") {
    const child = spawn(process.execPath, ["-e", "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"], { stdio: "inherit" });
    fs.writeFileSync(process.env.HEAP_PI_DESCENDANT_FILE, String(child.pid));
  }
  answer(); end();
  if (mode !== "legacy" && mode !== "held") settled();
  if (mode === "held" || mode === "exit-error") setTimeout(() => process.exit(mode === "held" ? 0 : 4), 50);
} else if (mode === "incomplete") {
  emit({ type: "message_end", message: { role: "assistant", stopReason: "toolUse", content: [{ type: "text", text: "working on it" }] } });
  emit({ type: "tool_execution_start", toolCallId: "id", toolName: "bash" });
} else if (mode === "retry-unfinished") {
  answer("stale response"); end(true);
} else if (mode === "missing-answer") {
  emit({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [] } });
  end(); settled();
} else if (mode === "error" || mode === "aborted") {
  emit({ type: "message_end", message: { role: "assistant", stopReason: mode, errorMessage: "synthetic " + mode, content: [] } });
  end(); settled(mode === "aborted");
} else if (mode === "settled-abort") {
  answer("partial answer"); end(); settled(true);
} else if (mode === "retry") {
  emit({ type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage: "retryable", content: [] } });
  end(true);
  setTimeout(() => { emit({ type: "agent_start" }); answer("recovered"); end(); settled(); }, 250);
} else if (mode === "large") {
  answer("好".repeat(40000)); end(); settled();
} else if (mode === "large-error") {
  process.stderr.write("诊".repeat(400000));
  process.exitCode = 4;
} else if (mode === "wait") {
  process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);
}
`;

function loadRunner(root: string, mode: string, env: Record<string, string> = {}): Runner {
  const processCopy = Object.create(process) as NodeJS.Process;
  Object.defineProperty(processCopy, "env", {
    value: {
      ...process.env,
      TRELLIS_PI_CLI_JS: join(root, "fake-pi.cjs"),
      HEAP_PI_FIXTURE_MODE: mode,
      HEAP_PI_PID_FILE: join(root, "child.pid"),
      HEAP_PI_DESCENDANT_FILE: join(root, "descendant.pid"),
      HEAP_PI_COUNT_FILE: join(root, "spawn-count"),
      PI_CODING_AGENT_SESSION_DIR: join(root, "sessions"),
      ...env,
    },
  });
  const source = `${getExtensionTemplate()}
export { runPi, newRun, runSubagent, trellisExtension };
`
    .replace("const SETTLED_EXIT_GRACE_MS = 5000;", "const SETTLED_EXIT_GRACE_MS = 200;")
    .replace("const EXIT_PIPE_GRACE_MS = 5000;", "const EXIT_PIPE_GRACE_MS = 200;")
    .replace("const ABORT_KILL_GRACE_MS = 1500;", "const ABORT_KILL_GRACE_MS = 150;")
    .replace("const FORCE_SETTLE_GRACE_MS = 1000;", "const FORCE_SETTLE_GRACE_MS = 150;");
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  } }).outputText;
  const moduleObject = { exports: {} };
  const context = vm.createContext({
    Buffer, console, exports: moduleObject.exports, module: moduleObject,
    process: processCopy, require: createRequire(import.meta.url), setTimeout, clearTimeout,
  });
  vm.runInContext(compiled, context);
  return moduleObject.exports as Runner;
}

function processStopped(pid: number): boolean {
  if (process.platform === "linux" && existsSync(`/proc/${pid}/stat`)) {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf-8");
    if (/^\d+ \(.*\) Z /.test(stat)) return true;
  }
  try { process.kill(pid, 0); return false; } catch { return true; }
}

describe("Pi subagent lifecycle", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "trellis-pi-lifecycle-"));
    writeFileSync(join(root, "fake-pi.cjs"), childSource);
  });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  async function run(mode: string, env: Record<string, string> = {}, signal?: AbortSignal) {
    const runner = loadRunner(root, mode, env);
    const state = runner.newRun("test", "trellis-check", "test prompt");
    const result = await runner.runPi(root, "test prompt", {}, state, () => undefined, null, signal);
    return { result, state };
  }

  for (const mode of ["success", "legacy"]) {
    it(`accepts a final assistant response on ${mode} completion`, async () => {
      const { result, state } = await run(mode);
      expect(result).toEqual({ output: "answer", failed: false });
      expect(state.status).toBe("succeeded");
    });
  }

  it("waits through an agent_end retry and accepts the recovered answer", async () => {
    const { result, state } = await run("retry");
    expect(result).toEqual({ output: "recovered", failed: false });
    expect(state.status).toBe("succeeded");
    expect(state.errorMessage).toBeUndefined();
  });

  for (const mode of ["incomplete", "retry-unfinished", "missing-answer", "error", "aborted", "settled-abort", "exit-error"]) {
    it(`reports ${mode} as failure without raw events or stale answer`, async () => {
      const { result, state } = await run(mode);
      expect(result.failed).toBe(true);
      expect(["failed", "cancelled"]).toContain(state.status);
      expect(result.output).not.toContain('"type":');
      expect(result.output).not.toBe("working on it");
      expect(result.output).not.toBe("stale response");
      if (mode === "error") expect(result.output).toContain("synthetic error");
      if (mode === "settled-abort") expect(result.output).toMatch(/abort|cancel/i);
    });
  }

  it("caps a large Unicode final result without invalid UTF-8", async () => {
    const { result } = await run("large");
    expect(result.failed).toBe(false);
    expect(Buffer.byteLength(result.output)).toBeLessThanOrEqual(65536);
    expect(result.output).toMatch(/truncat/i);
    expect(result.output).not.toContain("�");
  });

  it("caps large stderr diagnostics without invalid UTF-8", async () => {
    const { result } = await run("large-error");
    expect(result.failed).toBe(true);
    expect(Buffer.byteLength(result.output)).toBeLessThanOrEqual(65536);
    expect(result.output.includes("�")).toBe(false);
    expect(result.output).toMatch(/truncat/i);
  });

  it("stops a chain after an assistant error even when the child exits zero", async () => {
    const runner = loadRunner(root, "error");
    const result = await runner.runSubagent(root, {
      agent: "trellis-check", mode: "chain", prompts: ["first", "second"],
    }, null);
    expect(result.failed).toBe(true);
    expect(result.details.runs).toHaveLength(1);
    expect(result.details.runs[0].status).toBe("failed");
    expect(readFileSync(join(root, "spawn-count"), "utf-8").trim().split("\n")).toHaveLength(1);
    let toolResultHandler: ((event: unknown) => unknown) | undefined;
    runner.trellisExtension({
      on(name, handler) { if (name === "tool_result") toolResultHandler = handler; },
    });
    expect(toolResultHandler?.({ toolName: "trellis_subagent", details: result.details })).toEqual({ isError: true });
  });

  it("terminates a settled child that refuses to exit", async () => {
    const { result, state } = await run("hang");
    expect(result).toEqual({ output: "answer", failed: false });
    expect(state.status).toBe("succeeded");
    expect(processStopped(Number(readFileSync(join(root, "child.pid"), "utf-8")))).toBe(true);
  }, 10000);

  it.skipIf(process.platform === "win32")("cleans up a descendant holding inherited pipes after the leader exits", async () => {
    const { result } = await run("held");
    expect(result).toEqual({ output: "answer", failed: false });
    const pid = Number(readFileSync(join(root, "descendant.pid"), "utf-8"));
    expect(processStopped(pid)).toBe(true);
  }, 10000);

  it("times out an unresponsive child and reports failure", async () => {
    const { result, state } = await run("wait", { TRELLIS_PI_SUBAGENT_TIMEOUT_MS: "300" });
    expect(result.failed).toBe(true);
    expect(state.status).toBe("failed");
    expect(result.output).toMatch(/timed? out|timeout/i);
  }, 10000);

  it("bounds cancellation even when the child ignores SIGTERM", async () => {
    const controller = new AbortController();
    const pending = run("wait", {}, controller.signal);
    await new Promise((resolve) => setTimeout(resolve, 250));
    controller.abort();
    const { result, state } = await pending;
    expect(result.failed).toBe(true);
    expect(state.status).toBe("cancelled");
    expect(result.output).toMatch(/cancel/i);
  }, 10000);

  it("does not spawn for an already cancelled request", async () => {
    const controller = new AbortController();
    controller.abort();
    const { result, state } = await run("wait", {}, controller.signal);
    expect(result.failed).toBe(true);
    expect(state.status).toBe("cancelled");
    expect(existsSync(join(root, "child.pid"))).toBe(false);
  });
});
