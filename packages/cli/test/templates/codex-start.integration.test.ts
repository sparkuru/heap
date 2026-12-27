import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { init } from "../../src/commands/init.js";

it("keeps Codex triage light and preserves custom workflow guidance", async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "heap-start-"));
  const spy = vi.spyOn(process, "cwd").mockReturnValue(cwd);
  try {
    fs.writeFileSync(path.join(cwd, "prd.md"), "Check startup triage offline.");
    await init({ yes: true, codex: true, user: "tester", emptySpec: true });
    const agents = fs.readFileSync(path.join(cwd, "AGENTS.md"), "utf8");
    expect(agents).toContain("Python 3.9+");
    expect(agents).toContain("./.heap/bin/heap context --mode startup");
    expect(agents).toContain("ordinary questions use startup alone");
    expect(agents).toContain(".heap\\bin\\heap.cmd --help");
    expect(agents).toContain("./.heap/bin/heap task current --source");
    expect(agents).toContain("./.heap/bin/heap task list");
    if (process.platform !== "win32") {
      execFileSync("./.heap/bin/heap", ["task", "list"], { cwd });
    }
    const skill = fs.readFileSync(
      path.join(cwd, ".agents/skills/heap-start/SKILL.md"),
      "utf8",
    );
    expect(skill).toContain("./.heap/bin/heap --help");
    expect(skill).toContain(".heap\\bin\\heap.cmd --help");
    expect(skill).toContain("--step <X.Y> --platform codex");
    expect(skill).toContain("./.heap/bin/heap context --mode startup");
    expect(skill).toContain("ordinary questions use startup alone");
    expect(Buffer.byteLength(skill)).toBeLessThan(2500);
    const python = process.platform === "win32" ? "python" : "python3";
    const prompt = (): string =>
      execFileSync(python, [".codex/hooks/inject-workflow-state.py"], {
        cwd,
        input: JSON.stringify({ cwd, prompt: "hello", session_id: "fixture" }),
        encoding: "utf8",
      });
    const first = prompt();
    expect(first).toContain("compaction or task switch run `heap context --mode startup`");
    expect(first).toContain("For Q&A use startup alone");
    expect(first).toContain("task-creation consent");
    expect(first).toContain("heap unattended next");
    expect(first).toContain("<codex-mode>auto:");
    expect(Buffer.byteLength(first)).toBeLessThan(1100);
    fs.writeFileSync(
      path.join(cwd, ".heap/workflow.md"),
      "[workflow-state:no_task]\nCustom triage\n[/workflow-state:no_task]\n",
    );
    expect(prompt()).toContain("Custom triage");
    fs.writeFileSync(
      path.join(cwd, ".heap/config.yaml"),
      "codex:\n  dispatch_mode: inline\n",
    );
    expect(prompt()).toContain("do not dispatch implement/check sub-agents");
  } finally {
    spy.mockRestore();
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});
