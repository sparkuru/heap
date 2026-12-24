import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { Command } from "commander";
import { registerUnattended } from "../fixtures/p8/commands/unattended.js";
import { unattended, type Options } from "../fixtures/p8/utils/unattended.js";
import { store } from "../fixtures/p8/utils/unattended-store.js";

let root: string;
const file = (...parts: string[]) =>
  path.join(root, ".heap", "tasks", ...parts);
const run = (op: string, dir?: string, a?: string, o: Options = {}) =>
  unattended(root, op, o, dir, a);
const options = {
  task: ["a", "b", "c"],
  source: "approval #2",
  scope: "cli",
  allow: "plan",
  depends: ["b:a"],
};
const init = (o: Options = {}) =>
  run("init", undefined, undefined, { ...options, ...o });
const proof = { evidence: "inspected files", reason: "waiting for decision" };
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-unattended-"));
  for (const id of options.task) {
    fs.mkdirSync(file(id), { recursive: true });
    fs.writeFileSync(file(id, "task.json"), JSON.stringify({ id }));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});
it.each(["before", "after"])(
  "accepts --brief %s init and next with positional root options",
  (position) => {
    vi.spyOn(process, "cwd").mockReturnValue(root);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    function brief(...args: string[]) {
      const program = new Command().enablePositionalOptions().exitOverride();
      registerUnattended(program);
      if (position === "before") args.unshift("--brief");
      else args.push("--brief");
      program.parse(["unattended", ...args], { from: "user" });
      return JSON.parse(String(log.mock.calls.at(-1)?.[0]));
    }
    const started = brief(
      "init",
      "--task",
      "a",
      "--source",
      "chat 3",
      "--scope",
      "docs",
      "--allow",
      "plan",
    );
    expect(started.next).toEqual({ dir: "a", action: "plan" });
    expect(started.state).not.toHaveProperty("tasks");
    expect(brief("next")).toEqual(started);
  },
);
it("parses repeated tasks and keeps next read-only across command instances", () => {
  vi.spyOn(process, "cwd").mockReturnValue(root);
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  function cli(...args: string[]) {
    const program = new Command().enablePositionalOptions().exitOverride();
    registerUnattended(program);
    program.parse(["unattended", ...args], { from: "user" });
  }
  cli(
    "init",
    "--task",
    "b",
    "--task",
    "a",
    "--source",
    "chat 3",
    "--scope",
    "docs",
    "--allow",
    "plan",
  );
  cli("next");
  expect(JSON.parse(String(log.mock.calls[1][0]))).toEqual(
    JSON.parse(String(log.mock.calls[0][0])),
  );
  expect(log.mock.calls[1][0]).toContain('"dir": "b"');
  expect(
    fs.readdirSync(path.join(root, ".heap/.runtime/unattended")),
  ).toHaveLength(1);
  cli("begin", "b", "plan", "--brief");
  const summary = JSON.parse(String(log.mock.calls[2][0]));
  expect(summary).toMatchObject({
    stop: "Reconcile active claim",
    next: null,
    blocked: [{ dir: "b", reason: expect.stringContaining("Reconcile") }],
    instructions: expect.stringContaining("host permission"),
    state: {
      source: "chat 3",
      scope: "docs",
      allow: ["plan"],
      claims: [{ dir: "b" }],
    },
  });
  expect(summary.state).not.toHaveProperty("tasks");
});
it("isolates missing tasks and dependencies, retains claims across restart", () => {
  init();
  run("begin", "a", "plan");
  expect(run("next").next).toBeNull();
  expect(() => run("begin", "a", "plan")).toThrow();
  fs.renameSync(file("a"), file("gone"));
  expect(run("next").next?.dir).toBe("c");
  expect(run("block", "a", undefined, proof).next?.dir).toBe("c");
  run("begin", "c", "plan");
  expect(run("finish", "c", "plan", proof).next).toBeNull();
  fs.renameSync(file("gone"), file("a"));
  expect(run("resume", "a", undefined, proof).next).toBeNull();
  expect(run("finish", "a", "plan", proof).next?.dir).toBe("b");
});
it("charges failures only, limits retries and preserves history", () => {
  init();
  run("block", "a", undefined, proof);
  run("resume", "a", undefined, proof);
  for (let i = 0; i < 2; i++) {
    run("begin", "a", "plan");
    run("fail", "a", "plan", proof);
    if (i === 0) run("resume", "a", undefined, proof);
  }
  expect(() => run("resume", "a", undefined, proof)).toThrow(/exhausted/);
  expect(() => init()).toThrow();
  const old = run("revoke", undefined, undefined, proof).state.batch;
  expect(init().state.batch).not.toBe(old);
});
it("requires fresh testing and checks the actual archived identity without a commit", () => {
  init({ allow: "archive,verify" });
  expect(() => run("begin", "a", "commit")).toThrow();
  run("begin", "a", "verify");
  expect(() => run("finish", "a", "verify", proof)).toThrow();
  const record = (result: string) =>
    fs.writeFileSync(
      file("a", "testing.json"),
      JSON.stringify({
        history: [
          {
            result,
            source: "default",
            policy: "normal",
            time: new Date().toISOString(),
            revision: "abc",
            reason: "focused tests",
            task: "a",
          },
        ],
      }),
    );
  record("skipped");
  expect(() => run("finish", "a", "verify", proof)).toThrow();
  record("passed");
  expect(run("finish", "a", "verify", proof).next?.action).toBe("archive");
  run("begin", "a", "archive");
  expect(() => run("finish", "a", "archive", proof)).toThrow();
  fs.mkdirSync(file("archive", "2026-12"), { recursive: true });
  fs.renameSync(file("a"), file("archive", "2026-12", "a"));
  expect(run("finish", "a", "archive", proof).next?.dir).toBe("b");
});
it("rejects bad sources, cycles, unsafe paths, dual projects and secret-like input", () => {
  for (const bad of [
    { source: " " },
    { environment: "token=example" },
    { depends: ["a:b", "b:a"] },
    { depends: ["a:d"] },
    { task: ["../a"] },
    { task: ["a", "a"] },
    { expires: "2020-01-01T00:00:00Z" },
  ])
    expect(() => init(bad)).toThrow();
  fs.symlinkSync(file("a"), file("x"));
  expect(() => init({ task: ["x"], depends: [] })).toThrow();
  fs.mkdirSync(path.join(root, ".trellis"));
  expect(() => init()).toThrow();
});
it("prevents a stale publication after another writer claimed the step", () => {
  init();
  const stale = store(root, false);
  run("begin", "a", "plan");
  const prior = stale.current;
  if (!prior) throw new Error("missing batch");
  expect(() => stale.save(prior)).toThrow();
  expect(run("next").state.tasks[0].claim?.action).toBe("plan");
});
it("stops on expiry or changed private mode and requires reconciliation after revocation", () => {
  const now = Date.now();
  init({
    expires: new Date(now + 60000).toISOString(),
    environment: "local only",
  });
  run("begin", "a", "plan");
  fs.writeFileSync(path.join(root, ".heap/.private"), "");
  expect(run("next").stop).toMatch(/Private/);
  fs.unlinkSync(path.join(root, ".heap/.private"));
  vi.spyOn(Date, "now").mockReturnValue(now + 61000);
  expect(() => run("finish", "a", "plan", proof)).toThrow(/expired/);
  run("revoke", undefined, undefined, proof);
  expect(() => init()).toThrow(/Reconcile/);
  expect(init(proof).next?.dir).toBe("a");
});
it("reports an explicit skip separately from a test pass", () => {
  fs.writeFileSync(
    path.join(root, ".heap/config.yaml"),
    "testing_policy: skip\n",
  );
  init({ allow: "verify" });
  run("begin", "a", "verify");
  fs.writeFileSync(
    file("a", "testing.json"),
    JSON.stringify({
      history: [
        {
          result: "skipped",
          source: "project",
          policy: "skip",
          time: new Date().toISOString(),
          revision: "abc",
          reason: "explicit project instruction",
          task: "a",
        },
      ],
    }),
  );
  expect(
    run("finish", "a", "verify", proof).state.tasks[0].done[0].testing,
  ).toMatch(/^skip:skipped:/);
});
