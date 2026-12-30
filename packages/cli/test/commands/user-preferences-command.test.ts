import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runUserPreferences } from "../../src/commands/user-preferences.js";
import { registerRuntimeCommands } from "../../src/cli/runtime.js";
import { handleRootHelp } from "../../src/cli/help.js";

// Exercise the CLI contract independently of the separately owned store.
const store = vi.hoisted(() => ({
  readPreferences: vi.fn(),
  updatePreference: vi.fn(),
}));
vi.mock("../../src/commands/user-preferences-store.js", () => store);

let home: string;
let output: string[];
let errors: string[];

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-preference-command-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  store.readPreferences.mockReset().mockReturnValue({});
  store.updatePreference.mockReset();
  output = [];
  errors = [];
  vi.spyOn(console, "log").mockImplementation((message: unknown) =>
    output.push(String(message)),
  );
  vi.spyOn(console, "error").mockImplementation((message: unknown) =>
    errors.push(String(message)),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

function payload(task?: string): object {
  return {
    schemaVersion: 1,
    projectMode: "shared",
    ...(task === undefined ? {} : { task }),
    items: [
      {
        key: "testing_policy",
        default: "normal",
        projectValue: "normal",
        projectSource: "project",
        value: task === undefined ? "normal" : "focused",
        source: task === undefined ? "project" : "task_override",
        explanation: {
          effectiveTime: "On resolution",
          scope: "Task",
          adjustment: "Use task testing",
        },
      },
    ],
  };
}

it("returns explicit personal state and forwards only validated writes", async () => {
  const query = vi.fn();
  store.readPreferences.mockReturnValue({ testing_policy: "normal" });
  expect(
    await runUserPreferences(
      ["--user", "--json", "--", "get", "testing_policy"],
      query,
    ),
  ).toBe(0);
  expect(JSON.parse(output.join("\n"))).toMatchObject({
    scope: "user",
    items: [{ key: "testing_policy", set: true, value: "normal" }],
  });
  store.updatePreference.mockReturnValue({
    before: "normal",
    after: "focused",
    changed: true,
  });
  output.length = 0;
  expect(
    await runUserPreferences(
      ["--user", "set", "testing_policy", "focused", "--json"],
      query,
    ),
  ).toBe(0);
  expect(store.updatePreference).toHaveBeenCalledWith(
    "testing_policy",
    "focused",
  );
  expect(JSON.parse(output.join("\n"))).toMatchObject({
    before: "normal",
    after: "focused",
    changed: true,
  });
  store.updatePreference.mockReturnValue({
    before: "focused",
    after: null,
    changed: true,
  });
  output.length = 0;
  expect(
    await runUserPreferences(
      ["--user", "reset", "testing_policy", "--json"],
      query,
    ),
  ).toBe(0);
  expect(store.updatePreference).toHaveBeenLastCalledWith(
    "testing_policy",
    null,
  );
  expect(query).not.toHaveBeenCalled();
});

it.each([
  [undefined, undefined, "unset"],
  ["focused", undefined, "different"],
  ["focused", "example", "same"],
] as const)(
  "compares only the selected candidate and retains project sources",
  async (value, task, relation) => {
    store.readPreferences.mockReturnValue({
      testing_policy: value,
      task_mode: "creative",
    });
    const query = vi.fn(() => ({ ok: true, payload: payload(task) }));
    const args = ["explain", "testing_policy", "--compare-user", "--json"];
    if (task !== undefined) args.push("--task", task);
    expect(await runUserPreferences(args, query)).toBe(0);
    const result = JSON.parse(output.join("\n")) as {
      items: Record<string, unknown>[];
    };
    expect(query).toHaveBeenCalledWith("testing_policy", task);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      projectValue: "normal",
      source: task === undefined ? "project" : "task_override",
      userPreference: { set: value !== undefined, value: value ?? null },
      comparison: {
        relation,
        reason: expect.stringContaining("not applied automatically"),
      },
    });
    expect(JSON.stringify(result)).not.toContain("creative");
  },
);

it("converts store failures to a stable error without their raw contents", async () => {
  store.readPreferences.mockImplementation(() => {
    throw new Error("private path and secret");
  });
  expect(
    await runUserPreferences(["--user", "get", "task_mode", "--json"], vi.fn()),
  ).toBe(1);
  expect(JSON.parse(output.join("\n"))).toMatchObject({
    error: { code: "preference_store_error" },
  });
  expect(output.join("\n")).not.toContain("secret");
});

it("rejects inconsistent project payloads before reading the store", async () => {
  const result = payload() as { items: { source: string }[] };
  result.items[0].source = "task_override";
  expect(
    await runUserPreferences(
      ["explain", "testing_policy", "--compare-user", "--json"],
      () => ({ ok: true, payload: result }),
    ),
  ).toBe(1);
  expect(JSON.parse(output.join("\n"))).toMatchObject({
    error: { code: "inspection_failed" },
  });
  expect(store.readPreferences).not.toHaveBeenCalled();
});

it("routes Commander arguments to preferences and preserves literal delimiters", async () => {
  const args = ["config", "--user", "get", "task_mode", "--json"];
  const program = new Command().enablePositionalOptions();
  registerRuntimeCommands(program, args);
  expect(await program.parseAsync(args, { from: "user" })).toBe(program);
  expect(JSON.parse(output.join("\n"))).toMatchObject({
    items: [{ key: "task_mode", set: false, value: null }],
  });
  expect(process.exitCode).toBe(0);

  store.readPreferences.mockClear();
  vi.stubEnv("PATH", "");
  const literal = ["config", "--", "--user"];
  const other = new Command().enablePositionalOptions();
  registerRuntimeCommands(other, literal);
  await other.parseAsync(literal, { from: "user" });
  expect(store.readPreferences).not.toHaveBeenCalled();
  expect(errors.join(" ")).toContain("Python 3.9+");
  process.exitCode = 0;
});

it("keeps root help filtering separate from init's user argument", () => {
  const program = new Command();
  expect(handleRootHelp(program, ["init", "--user", "alice"])).toBe(false);
  expect(handleRootHelp(program, ["--help", "--user"])).toBe(true);
  expect(output.join("\n")).toContain("config --user");
  expect(store.readPreferences).not.toHaveBeenCalled();
});
