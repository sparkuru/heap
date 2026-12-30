import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasPreferenceOption,
  queryProjectPreference,
} from "../../src/cli/runtime.js";
import { runUserPreferences } from "../../src/commands/user-preferences.js";
import {
  canPreserveReplacementMetadata,
  canUseTrustedMetadataHelper,
} from "../../src/utils/atomic-write.js";

const canReadStore =
  process.platform !== "win32" && typeof process.geteuid === "function";
const temporaryRoot = fs.realpathSync(os.tmpdir());
const canChangeStore =
  canReadStore &&
  canPreserveReplacementMetadata(temporaryRoot) &&
  canUseTrustedMetadataHelper();

let tmp: string;
let home: string;
let project: string;
let output: string[];
let errors: string[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(temporaryRoot, "heap-preferences-cli-"));
  home = path.join(tmp, "home");
  project = path.join(tmp, "project");
  fs.mkdirSync(home, { mode: 0o700 });
  fs.mkdirSync(path.join(project, ".heap", "tasks", "example"), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(project, ".heap", "config.yaml"),
    "testing_policy: normal\ntask_mode: learning\n",
  );
  fs.writeFileSync(
    path.join(project, ".heap", "tasks", "example", "task.json"),
    JSON.stringify({ id: "example", status: "in_progress" }),
  );
  fs.writeFileSync(
    path.join(project, ".heap", "tasks", "example", "testing.json"),
    JSON.stringify({ override: "focused", history: [] }),
  );
  // These files must never be executed by the installed distribution query.
  fs.mkdirSync(path.join(project, ".heap", "scripts"));
  fs.writeFileSync(
    path.join(project, ".heap", "scripts", "heap.py"),
    'open("project-code-executed", "w").close()',
  );
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.stubEnv("GIT_CONFIG_GLOBAL", os.devNull);
  vi.stubEnv("GIT_CONFIG_SYSTEM", os.devNull);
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
  fs.rmSync(tmp, { recursive: true, force: true });
});

function query(
  key: string,
  task?: string,
): { ok: boolean; payload?: unknown; code?: string } {
  return queryProjectPreference(key, task, project);
}

async function run(
  ...args: string[]
): Promise<{ status: number; data: Record<string, unknown> }> {
  output.length = 0;
  errors.length = 0;
  const status = await runUserPreferences(args, query);
  return {
    status,
    data: JSON.parse(output.join("\n")) as Record<string, unknown>,
  };
}

describe("config preference routing", () => {
  it.each([
    [["--user", "list"], true],
    [["explain", "testing_policy", "--compare-user"], true],
    [["--task", "--user", "explain", "testing_policy"], false],
    [["--task=--user", "list"], false],
    [["set", "session_commit_message", "--", "--user"], false],
    [["--", "--compare-user"], false],
    [["--user-name", "list"], false],
  ])("recognizes option positions in %j", (args, expected) => {
    expect(hasPreferenceOption(args)).toBe(expected);
  });

  it("rejects malformed or mixed scopes before touching the store or project", async () => {
    for (const args of [
      ["--user", "set", "testing_policy", "skip", "--json"],
      ["--user", "set", "task_mode", "secret-value", "--json"],
      ["--user", "get", "unknown-secret", "--json"],
      ["--user", "list", "--task", "example", "--json"],
      ["--user", "explain", "task_mode", "--compare-user", "--json"],
      ["get", "task_mode", "--compare-user", "--json"],
      ["--user", "--user", "--json"],
      ["--user", "get", "--json", "--", "--user"],
    ]) {
      const querySpy = vi.fn(query);
      output.length = 0;
      expect(await runUserPreferences(args, querySpy)).toBe(2);
      const result = JSON.parse(output.join("\n")) as {
        error: { code: string };
      };
      expect(["usage_error", "unknown_key", "invalid_value"]).toContain(
        result.error.code,
      );
      expect(output.join(" ")).not.toContain("secret");
      expect(querySpy).not.toHaveBeenCalled();
      expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
    }
  });

  it("renders installed-only help without loading a preference store", async () => {
    expect(await runUserPreferences(["--user", "--help"], query)).toBe(0);
    expect(output.join("\n")).toContain("project-local launcher");
    expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
  });

  it.skipIf(process.platform === "win32")(
    "runs the installed query without executing Python from the project",
    () => {
      const bin = path.join(project, "bin");
      fs.mkdirSync(bin);
      fs.writeFileSync(
        path.join(bin, "python3"),
        '#!/bin/sh\ntouch "project-python-executed"\nexit 99\n',
        { mode: 0o755 },
      );
      vi.stubEnv("PATH", [bin, process.env.PATH ?? ""].join(path.delimiter));
      const result = query("testing_policy", "example");
      expect(result.ok).toBe(true);
      expect(result.payload).toMatchObject({
        items: [
          { key: "testing_policy", value: "focused", source: "task_override" },
        ],
      });
      expect(fs.existsSync(path.join(project, "project-python-executed"))).toBe(
        false,
      );
      expect(fs.existsSync(path.join(project, "project-code-executed"))).toBe(
        false,
      );
    },
  );

  it.skipIf(process.platform !== "linux" || !fs.existsSync("/usr/bin/python3"))(
    "uses a home pyenv outside a non-Git External Private project, never its Python",
    () => {
      const privateRoot = path.join(home, "workspace", "private-project");
      const nested = path.join(privateRoot, "nested");
      const projectBin = path.join(privateRoot, "bin");
      const pyenv = path.join(home, ".pyenv", "bin");
      for (const dir of [nested, projectBin, pyenv])
        fs.mkdirSync(dir, { recursive: true });
      const entry = path.resolve("src/templates/trellis/scripts/heap.py");
      const registration = spawnSync(
        "/usr/bin/python3",
        ["-IS", entry, "--distribution", "project", "register"],
        {
          cwd: privateRoot,
          env: process.env,
          encoding: "utf8",
        },
      );
      expect(registration.status, registration.stderr).toBe(0);
      const identity = JSON.parse(registration.stdout) as {
        status: string;
        knowledge_root: string;
      };
      expect(identity.status).toBe("private");
      fs.mkdirSync(identity.knowledge_root, { recursive: true, mode: 0o700 });
      fs.writeFileSync(
        path.join(identity.knowledge_root, "config.yaml"),
        "testing_policy: focused\n",
      );

      const malicious =
        '#!/bin/sh\nprintf bad > "$HOME/project-python-executed"\nexit 77\n';
      fs.writeFileSync(path.join(privateRoot, "python3"), malicious, {
        mode: 0o755,
      });
      fs.writeFileSync(path.join(projectBin, "python3"), malicious, {
        mode: 0o755,
      });
      fs.writeFileSync(
        path.join(pyenv, "python3"),
        '#!/bin/sh\nprintf selected >> "$HOME/pyenv-selected"\nexec /usr/bin/python3 "$@"\n',
        { mode: 0o755 },
      );
      const alias = path.join(home, "project-bin-link");
      fs.symlinkSync(projectBin, alias);
      vi.stubEnv(
        "PATH",
        [privateRoot, projectBin, alias, pyenv].join(path.delimiter),
      );
      for (const cwd of [privateRoot, nested]) {
        const result = queryProjectPreference("testing_policy", undefined, cwd);
        expect(result.ok).toBe(true);
        expect(result.payload).toMatchObject({
          projectMode: "external-private",
          items: [
            { key: "testing_policy", value: "focused", source: "project" },
          ],
        });
      }
      expect(fs.readFileSync(path.join(home, "pyenv-selected"), "utf8")).toBe(
        "selectedselected",
      );
      expect(fs.existsSync(path.join(home, "project-python-executed"))).toBe(
        false,
      );
    },
  );
});

describe.skipIf(!canReadStore)("personal preference commands", () => {
  it.skipIf(!canChangeStore)(
    "distinguishes unset and explicit defaults and keeps repeated operations unchanged",
    async () => {
      const initial = await run("--user", "get", "testing_policy", "--json");
      expect(initial.status).toBe(0);
      expect(initial.data.items).toEqual([
        { key: "testing_policy", set: false, value: null },
      ]);
      expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
      const set = await run(
        "--user",
        "set",
        "testing_policy",
        "normal",
        "--json",
      );
      expect(set.data).toMatchObject({
        before: null,
        after: "normal",
        changed: true,
      });
      const file = path.join(home, ".heap", "preferences.json");
      const original = fs.readFileSync(file);
      expect(
        (await run("--user", "set", "testing_policy", "normal", "--json")).data
          .changed,
      ).toBe(false);
      expect(fs.readFileSync(file)).toEqual(original);
      expect(
        (await run("--user", "get", "testing_policy", "--json")).data.items,
      ).toEqual([{ key: "testing_policy", set: true, value: "normal" }]);
      expect(
        (await run("--user", "reset", "testing_policy", "--json")).data,
      ).toMatchObject({ before: "normal", after: null, changed: true });
      expect(
        (await run("--user", "reset", "testing_policy", "--json")).data.changed,
      ).toBe(false);
    },
  );

  it.skipIf(!canChangeStore)(
    "compares one selected key with actual project and task sources without applying it",
    async () => {
      await run("--user", "set", "testing_policy", "focused", "--json");
      await run("--user", "set", "task_mode", "creative", "--json");
      const config = fs.readFileSync(
        path.join(project, ".heap", "config.yaml"),
      );
      const withoutTask = await run(
        "explain",
        "testing_policy",
        "--compare-user",
        "--json",
      );
      expect(withoutTask.status).toBe(0);
      expect(withoutTask.data).toMatchObject({
        projectMode: "shared",
        items: [
          {
            key: "testing_policy",
            projectValue: "normal",
            projectSource: "project",
            value: "normal",
            source: "project",
            userPreference: { set: true, value: "focused" },
            comparison: { relation: "different" },
          },
        ],
      });
      expect(JSON.stringify(withoutTask.data)).not.toContain("creative");
      const withTask = await run(
        "--task",
        "example",
        "explain",
        "testing_policy",
        "--compare-user",
        "--json",
      );
      expect(withTask.status).toBe(0);
      expect(withTask.data).toMatchObject({
        task: "example",
        items: [
          {
            projectValue: "normal",
            value: "focused",
            source: "task_override",
            comparison: { relation: "same" },
          },
        ],
      });
      const mode = await run(
        "explain",
        "task_mode",
        "--task",
        "example",
        "--compare-user",
        "--json",
      );
      expect(mode.data).toMatchObject({
        items: [
          {
            projectValue: "learning",
            value: "development",
            source: "task_snapshot",
            comparison: { relation: "different" },
          },
        ],
      });
      expect(
        fs.readFileSync(path.join(project, ".heap", "config.yaml")),
      ).toEqual(config);
      expect(fs.existsSync(path.join(project, "project-code-executed"))).toBe(
        false,
      );
    },
  );

  it("reports unset comparisons and rejects invalid project results before reading preferences", async () => {
    const result = await run(
      "explain",
      "testing_policy",
      "--compare-user",
      "--json",
    );
    expect(result.data).toMatchObject({
      items: [
        {
          userPreference: { set: false, value: null },
          comparison: { relation: "unset" },
        },
      ],
    });
    const bad = vi.fn(() => ({
      ok: true,
      payload: { schemaVersion: 1, items: [{ key: "unexpected" }] },
    }));
    output.length = 0;
    expect(
      await runUserPreferences(
        ["explain", "task_mode", "--compare-user", "--json"],
        bad,
      ),
    ).toBe(1);
    expect(JSON.parse(output.join("\n"))).toMatchObject({
      error: { code: "inspection_failed" },
    });
    expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
  });

  it("reports an existing project skip and supports legacy Private comparisons", async () => {
    fs.writeFileSync(
      path.join(project, ".heap", "config.yaml"),
      "testing_policy: skip\n",
    );
    fs.writeFileSync(path.join(project, ".heap", ".private"), "");
    const result = await run(
      "explain",
      "testing_policy",
      "--compare-user",
      "--json",
    );
    expect(result.status).toBe(0);
    expect(result.data).toMatchObject({
      projectMode: "legacy-private",
      items: [
        {
          projectValue: "skip",
          value: "skip",
          source: "project",
          userPreference: { set: false, value: null },
          comparison: { relation: "unset" },
        },
      ],
    });
  });

  it("never exposes a damaged store or raw project errors", async () => {
    const file = path.join(home, ".heap", "preferences.json");
    const damaged = '{"schemaVersion":99,"secret":"do-not-print"}';
    fs.mkdirSync(path.dirname(file), { mode: 0o700 });
    fs.writeFileSync(file, damaged, { mode: 0o600 });
    const result = await run("--user", "get", "task_mode", "--json");
    expect(result.status).toBe(1);
    expect(result.data).toMatchObject({
      error: { code: "preference_store_error" },
    });
    expect(JSON.stringify(result.data)).not.toContain("do-not-print");
    expect(fs.readFileSync(file, "utf8")).toBe(damaged);
    const invalidTask = await run(
      "explain",
      "task_mode",
      "--task",
      "../private-secret",
      "--compare-user",
      "--json",
    );
    expect(invalidTask.data).toMatchObject({ error: { code: "invalid_task" } });
    expect(JSON.stringify(invalidTask.data)).not.toContain("private-secret");
  });

  it.skipIf(process.platform !== "linux")(
    "reports a safe CLI error when the store filesystem is unsupported",
    async () => {
      vi.spyOn(fs, "statfsSync").mockImplementation(() => {
        throw new Error("private filesystem details");
      });
      const result = await run(
        "--user",
        "set",
        "task_mode",
        "creative",
        "--json",
      );
      expect(result.status).toBe(1);
      expect(result.data).toMatchObject({
        error: { code: "preference_store_error" },
      });
      expect(JSON.stringify(result.data)).not.toContain(
        "private filesystem details",
      );
      expect(fs.existsSync(path.join(home, ".heap"))).toBe(false);
    },
  );
});
