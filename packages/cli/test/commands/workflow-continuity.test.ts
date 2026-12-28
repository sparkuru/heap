import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { it, expect } from "vitest";

const templates = resolve("src/templates/trellis");

it("guides an offline user from task creation to phase and full spec review", () => {
  const cwd = mkdtempSync(resolve(".workflow-test-"));
  const heap = join(cwd, ".heap");
  function run(...args: string[]) {
    const result = spawnSync(
      "python3",
      ["-IS", join(templates, "scripts/heap.py"), "--distribution", ...args],
      {
        cwd,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          HOME: cwd,
          GIT_CEILING_DIRECTORIES: resolve("."),
          GIT_CONFIG_NOSYSTEM: "1",
        },
      },
    );
    expect(result.status, result.stderr + result.stdout).toBe(0);
    return result;
  }
  try {
    mkdirSync(join(heap, "spec"), { recursive: true });
    copyFileSync(join(templates, "workflow.md"), join(heap, "workflow.md"));
    expect(run("developer", "--help").stdout).toContain(".heap/.developer");
    expect(run("session", "--help").stdout).toContain("heap session --title");
    expect(run("context", "--help").stdout).toContain(
      "heap context --mode phase",
    );
    const created = run(
      "task",
      "create",
      "Review",
      "--description",
      "Review specs",
      "--assignee",
      "tester",
      "--no-start",
    );
    const task = basename(created.stdout.trim());
    expect(created.stderr).not.toContain("/trellis:continue");
    expect(created.stderr).toContain(
      `heap context --mode phase --task ${task}`,
    );
    expect(run("context", "--mode", "phase", "--task", task).stdout).toContain(
      "Phase Index",
    );
    writeFileSync(join(heap, "spec/large.md"), "x".repeat(100000));
    run(
      "task",
      "add-context",
      task,
      "implement",
      ".heap/spec/large.md",
      "review",
    );
    expect(run("task", "validate", task).stdout).toContain(
      "Manually read the full file",
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

it("keeps batch guidance available in independently injected states", () => {
  const workflow = readFileSync(join(templates, "workflow.md"), "utf8");
  expect(workflow).not.toContain("create-pr");
  expect(workflow).toContain("--skip-branch-validation");
  expect(workflow).toContain("--no-commit");
  expect(workflow).not.toContain("--skip-branch-validation --no-commit");
  for (const state of [
    "no_task",
    "planning",
    "planning-inline",
    "in_progress",
    "in_progress-inline",
    "in_progress-mode",
    "completed",
  ]) {
    const body = workflow
      .split(`\n[workflow-state:${state}]\n`)[1]
      ?.split(`[/workflow-state:${state}]`)[0];
    expect(body).toContain("./.heap/bin/heap unattended next");
  }
});
