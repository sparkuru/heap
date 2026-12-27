import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup } from "../../src/cli/environment-setup.js";

const cwd = process.cwd();
const exitCode = process.exitCode;
let home: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "heap-setup-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("TERM", "xterm");
  vi.stubEnv("NO_COLOR", "1");
  for (const key of ["CODEX_HOME", "CLAUDE_CONFIG_DIR", "XDG_CONFIG_HOME"])
    vi.stubEnv(key, undefined);
  process.chdir(home);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  process.chdir(cwd);
  process.exitCode = exitCode;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

async function interact(
  steps: [string, string, (() => void)?][],
  terminal = true,
): Promise<string> {
  const input = Object.assign(new PassThrough(), { isTTY: terminal });
  const output = Object.assign(new PassThrough(), {
    isTTY: terminal,
    columns: 40,
  });
  // Like process.stdout, stay writable after Inquirer closes its stream.
  vi.spyOn(output, "end").mockReturnValue(output);
  vi.spyOn(process, "stdin", "get").mockReturnValue(
    input as unknown as typeof process.stdin,
  );
  vi.spyOn(process, "stdout", "get").mockReturnValue(
    output as unknown as typeof process.stdout,
  );
  let transcript = "";
  output.on("data", (data: Buffer) => {
    transcript += data.toString();
    const step = steps[0];
    if (step && data.toString().includes(step[0])) {
      steps.shift();
      step[2]?.();
      setImmediate(() => input.write(step[1]));
    }
  });
  await setup({});
  expect(steps).toEqual([]);
  return transcript;
}

describe.skipIf(!fs.existsSync("/usr/bin/python3"))("setup selections", () => {
  beforeEach(async () => {
    await setup({ yes: true, integrations: "codex" });
    expect(fs.existsSync(".codex/hooks.json")).toBe(true);
    vi.mocked(console.log).mockClear();
  });

  it("keeps the selected host on Enter without rewriting it", async () => {
    const before = fs.statSync(".codex/hooks.json").ino;
    const text = await interact([["OpenCode", "\r"]]);
    expect(text).not.toContain("Confirm changes?");
    expect(fs.statSync(".codex/hooks.json").ino).toBe(before);
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each(["", "yes"])(
    "reviews explicit removal with confirmation %j",
    async (answer) => {
      await interact([
        ["OpenCode", " \r"],
        ["Confirm changes?", answer + "\r"],
      ]);
      const log = vi.mocked(console.log).mock.calls.flat().join(" ");
      expect(log).toContain("remove codex");
      expect(fs.existsSync(".codex/hooks.json")).toBe(!answer);
      expect(process.exitCode).toBe(answer ? exitCode : 1);
    },
  );

  it("rechecks ownership before removing any reviewed bindings", async () => {
    await interact([
      ["OpenCode", " \r"],
      [
        "Confirm changes?",
        "y\r",
        () => fs.writeFileSync(".codex/hooks.json", "edited"),
      ],
    ]);
    expect(process.exitCode).toBe(1);
    expect(fs.readFileSync(".codex/hooks.json", "utf8")).toBe("edited");
  });

  it.each(["keep", "none"])("accepts piped %s", async (answer) => {
    await interact([["Hosts (", answer + "\ny\n"]], false);
    expect(fs.existsSync(".codex/hooks.json")).toBe(answer === "keep");
  });
});
