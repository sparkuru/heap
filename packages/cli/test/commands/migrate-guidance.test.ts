import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replacePythonCommandLiterals } from "../../src/configurators/shared.js";
import { VERSION } from "../../src/constants/version.js";
import * as templates from "../../src/templates/trellis/index.js";
import { reportLegacyPaths } from "../../src/utils/migrate-guidance.js";

describe("post-migration guidance", () => {
  let root: string;
  const file = (name: string): string => path.join(root, name);
  const put = (
    name: string,
    text = "SECRET .trellis/scripts/task.py",
  ): void => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(file(name), text);
  };
  const runtimeName = ".heap/scripts/common/conversion_files.py";
  const runtimeScript = (): string => {
    const script = templates
      .runtimeTemplates(replacePythonCommandLiterals)
      .get("scripts/common/conversion_files.py");
    if (script === undefined) throw new Error("Missing packaged runtime script");
    return script;
  };
  const warn = vi.fn();
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "guidance-"));
    fs.mkdirSync(file(".heap"));
    warn.mockClear();
    vi.spyOn(console, "warn").mockImplementation(warn);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("reports current locations and advice without quoting or changing lines", () => {
    const names = [
      "AGENTS.md",
      "readme.md",
      "README.md",
      "mainline.md",
      ".heap/mainline.md",
      "scripts/tools/setup.sh",
      ".trellis-plus/policy.md",
      ".github/copilot-instructions.md",
      ".heap/workflow.md",
      ".heap/spec/backend/index.md",
      ".heap/tasks/demo/prd.md",
      ".heap/scripts/custom.py",
    ];
    const source =
      "x.trellis/foo .heap/spec\r\nSECRET .trellis\\scripts\\task.py";
    for (const name of names) put(name, source);
    reportLegacyPaths(root);
    expect(warn).toHaveBeenCalledTimes(names.length);
    for (const name of names) {
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(name + ":2"));
      expect(fs.readFileSync(file(name), "utf8")).toBe(source);
    }
    for (const [message] of warn.mock.calls) {
      expect(message).toContain(".heap/");
      expect(message).not.toContain("SECRET");
    }
  });

  it("excludes only a byte-identical shipped runtime with legacy references", () => {
    const source = runtimeScript();
    expect(source).toContain(".trellis/");
    put(runtimeName, source);
    reportLegacyPaths(root);
    expect(warn).not.toHaveBeenCalled();
    expect(fs.readFileSync(file(runtimeName), "utf8")).toBe(source);
    fs.appendFileSync(file(runtimeName), "\n");
    reportLegacyPaths(root);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(runtimeName + ":"));
    expect(fs.readFileSync(file(runtimeName), "utf8")).toBe(source + "\n");
  });

  it("reports a changed runtime even when its receipt claims the modified bytes", () => {
    const userLines = Array.from(
      { length: 7 },
      (_, index) =>
        `# SECRET_USER_LINE_${index} run .trellis/scripts/user-${index}.py`,
    );
    const source = userLines.join("\n") + "\n" + runtimeScript();
    put(runtimeName, source);
    put(
      ".heap/scripts/runtime.json",
      JSON.stringify({
        schema: 1,
        version: VERSION,
        files: {
          "common/conversion_files.py": createHash("sha256")
            .update(source)
            .digest("hex"),
        },
      }),
    );
    reportLegacyPaths(root);
    const messages = warn.mock.calls.map(([message]) => String(message));
    const fileMessages = messages.filter((message) =>
      message.startsWith(runtimeName),
    );
    expect(fileMessages).toHaveLength(6);
    expect(messages.slice(0, 5)).toEqual(
      Array.from({ length: 5 }, (_, index) =>
        expect.stringContaining(`${runtimeName}:${index + 1} Needs review:`),
      ),
    );
    const summary =
      /has (\d+) current legacy path lines\. Showing the first 5, omitted (\d+)\./.exec(
        fileMessages[5],
      );
    expect(messages[5]).toBe(fileMessages[5]);
    expect(summary).not.toBeNull();
    expect(Number(summary?.[1])).toBeGreaterThanOrEqual(userLines.length);
    expect(Number(summary?.[2])).toBe(Number(summary?.[1]) - 5);
    expect(messages.join("\n")).not.toContain("SECRET_USER_LINE_");
    expect(messages.join("\n")).not.toContain(".trellis/scripts/user-");
    expect(fs.readFileSync(file(runtimeName), "utf8")).toBe(source);
  });

  it("reports a custom script even if its contents match a packaged script", () => {
    const custom = ".heap/scripts/custom.py";
    put(custom, runtimeScript());
    put("README.md", "SECRET .trellis/spec/custom.md");
    reportLegacyPaths(root);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("README.md:1"));
    const customMessages = warn.mock.calls.filter(([message]) =>
      message.startsWith(custom),
    );
    expect(customMessages.length).toBeGreaterThan(0);
    expect(customMessages[0][0]).toContain(custom + ":");
    expect(customMessages.length).toBeLessThanOrEqual(6);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("SECRET");
  });

  it("scans normally if the packaged runtime cannot be verified", () => {
    put(runtimeName, runtimeScript());
    const catalog = vi
      .spyOn(templates, "runtimeTemplates")
      .mockImplementation(() => {
        throw new Error("SECRET catalog error");
      });
    reportLegacyPaths(root);
    expect(catalog).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(runtimeName + ":"));
    expect(
      warn.mock.calls.filter(([message]) => message.startsWith(runtimeName))
        .length,
    ).toBeLessThanOrEqual(6);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("SECRET");
  });

  it("only counts missing mapped targets in archived context, tolerating damaged rows", () => {
    const name = ".heap/tasks/archive/2026-12/demo/implement.jsonl";
    const source = [
      '{"file":".trellis/spec/SECRET.md"}',
      "broken",
      '{"path":"./.trellis/spec/exists.md","reason":".trellis/other"}',
      '{"file":".trellis/../outside"}',
      '{"path":".trellis/workspace/user"}',
    ].join("\n");
    put(".heap/spec/exists.md", "current");
    put(name, source);
    put(
      ".heap/tasks/archive/demo/check.jsonl",
      '{"path":".trellis/spec/gone"}',
    );
    put(".heap/tasks/archive/demo/prd.md");
    put(".heap/tasks/archive/demo/log.jsonl", source);
    reportLegacyPaths(root);
    expect(warn.mock.calls).toEqual([
      [expect.stringMatching(/missing .*targets: 2\./)],
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/SECRET|demo|gone/);
    expect(fs.readFileSync(file(name), "utf8")).toBe(source);
  });

  it("resolves archived references without an old root", () => {
    put(".heap/spec/existing.md", "current");
    put(
      ".heap/tasks/archive/demo/implement.jsonl",
      '{"file":".trellis/spec/existing.md"}\n'.repeat(1723),
    );
    reportLegacyPaths(root);
    expect(warn).not.toHaveBeenCalled();
  });

  it("ignores examples and external URLs but retains local commands", () => {
    put(
      "README.md",
      [
        "Example: .trellis/scripts/demo.py",
        "示例：.trellis/spec/demo.md",
        "[doc](https://example.org/.trellis/spec/demo.md)",
        "https://host/.trellis/ref run python .trellis/scripts/task.py",
      ].join("\n"),
    );
    reportLegacyPaths(root);
    expect(warn.mock.calls).toEqual([[expect.stringContaining("README.md:4")]]);
  });

  it("limits each file independently and summarizes suppressed lines", () => {
    put("mainline.md", "SECRET .trellis/spec/x\n".repeat(9));
    put(".heap/mainline.md");
    reportLegacyPaths(root);
    expect(warn).toHaveBeenCalledTimes(7);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/^mainline.md .*9 .*omitted 4/),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(".heap/mainline.md:1"),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain("SECRET");
  });

  it("never opens private, linked or unrelated files", () => {
    for (const name of [
      ".heap/workspace/user.md",
      ".heap/.runtime/session.md",
      ".heap/spec/private/data.md",
      ".heap/blueprints/a.md",
      "other.md",
      "scripts/notes.md",
      "scripts/private/tool.sh",
      ".trellis-plus/other.md",
      ".heap/tasks/archive/demo/prd.md",
    ])
      put(name);
    fs.symlinkSync(file("other.md"), file("AGENTS.md"));
    fs.linkSync(file("other.md"), file(".heap/spec/hard.md"));
    fs.mkdirSync(file(".heap/scripts/common"), { recursive: true });
    fs.symlinkSync(file("other.md"), file(runtimeName));
    fs.linkSync(file("other.md"), file(".heap/scripts/hard.py"));
    fs.symlinkSync(file(".heap/workspace"), file(".heap/spec/link"), "dir");
    fs.symlinkSync(file(".heap/workspace"), file(".heap/agents"), "dir");
    const open = vi.spyOn(fs, "openSync");
    reportLegacyPaths(root);
    expect(open).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("skips a private project even with a dangling marker", () => {
    put("AGENTS.md");
    fs.symlinkSync(file("missing"), file(".heap/.private"));
    const open = vi.spyOn(fs, "openSync");
    reportLegacyPaths(root);
    expect(open).not.toHaveBeenCalled();
  });

  it("continues after a read failure without logging its text", () => {
    put("AGENTS.md");
    put(".heap/spec/index.md");
    vi.spyOn(fs, "openSync").mockImplementationOnce(() => {
      throw new Error("SECRET");
    });
    reportLegacyPaths(root);
    expect(warn.mock.calls).toEqual([[expect.stringContaining("index.md:1")]]);
  });
});
