import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  const warn = vi.fn();
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(process.cwd(), "guidance-"));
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
