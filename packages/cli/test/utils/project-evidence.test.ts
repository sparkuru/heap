import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createProjectEvidenceReader } from "../../src/utils/project-evidence.js";

describe("project evidence reader", () => {
  const originalHome = process.env.HOME;
  let root: string;
  let outside: string | null = null;

  beforeEach(() => {
    root = fs.mkdtempSync(
      path.join(os.tmpdir(), "heap-project-evidence-test-"),
    );
  });

  afterEach(() => {
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    fs.rmSync(root, { recursive: true, force: true });
    if (outside !== null) fs.rmSync(outside, { force: true });
    outside = null;
  });

  it("reads and caches regular project files and safe YAML objects", () => {
    fs.writeFileSync(
      path.join(root, "pubspec.yaml"),
      "dependencies:\n  flutter:\n    sdk: flutter\n",
    );
    const reader = createProjectEvidenceReader(root);
    const first = reader.readText("pubspec.yaml");
    fs.writeFileSync(path.join(root, "pubspec.yaml"), "changed: true\n");

    expect(first).toBe("dependencies:\n  flutter:\n    sdk: flutter\n");
    expect(reader.readObject("pubspec.yaml")).toEqual({
      dependencies: { flutter: { sdk: "flutter" } },
    });
    expect(reader.getWarnings()).toEqual([]);
  });

  it("requires strict JSON and one plain mapping document", () => {
    fs.writeFileSync(path.join(root, "valid.json"), '{"enabled":true}');
    fs.writeFileSync(
      path.join(root, "duplicate.json"),
      '{"value":1,"value":2}',
    );
    fs.writeFileSync(path.join(root, "sequence.yaml"), "- one\n- two\n");
    const reader = createProjectEvidenceReader(root);

    expect(reader.readObject("valid.json")).toEqual({ enabled: true });
    expect(reader.readObject("duplicate.json")).toBeNull();
    expect(reader.readObject("sequence.yaml")).toBeNull();
    expect(reader.getWarnings()).toHaveLength(2);
  });

  it("rejects aliases and documents deeper than the configured bound", () => {
    fs.writeFileSync(
      path.join(root, "alias.yaml"),
      "base: &shared\n  sdk: flutter\ncopy: *shared\n",
    );
    const deepLines = Array.from(
      { length: 40 },
      (_, index) => `${"  ".repeat(index)}level${index}:`,
    );
    deepLines.push(`${"  ".repeat(40)}leaf: true`);
    fs.writeFileSync(path.join(root, "deep.yaml"), deepLines.join("\n"));
    const reader = createProjectEvidenceReader(root);

    expect(reader.readObject("alias.yaml")).toBeNull();
    expect(reader.readObject("deep.yaml")).toBeNull();
    expect(reader.getWarnings()).toEqual([
      "Skipped invalid or over-complex project evidence document 'alias.yaml'.",
      "Skipped invalid or over-complex project evidence document 'deep.yaml'.",
    ]);
  });

  it("rejects links and traversal without exposing file contents", () => {
    outside = path.join(os.tmpdir(), `heap-evidence-outside-${process.pid}`);
    fs.writeFileSync(outside, "PRIVATE_EVIDENCE_VALUE");
    fs.symlinkSync(outside, path.join(root, "linked.txt"));
    const reader = createProjectEvidenceReader(root);

    expect(reader.readText("linked.txt")).toBeNull();
    expect(reader.readText(`../${path.basename(outside)}`)).toBeNull();
    expect(reader.getWarnings().join(" ")).not.toContain(
      "PRIVATE_EVIDENCE_VALUE",
    );
  });

  it("bounds each file and total bytes", () => {
    const large = "x".repeat(256 * 1024 + 1);
    fs.writeFileSync(path.join(root, "large.txt"), large);
    for (let index = 0; index < 5; index += 1) {
      fs.writeFileSync(
        path.join(root, `chunk-${index}.txt`),
        "x".repeat(256 * 1024),
      );
    }
    const reader = createProjectEvidenceReader(root);

    expect(reader.exists("large.txt")).toBe(true);
    expect(reader.readText("large.txt")).toBeNull();
    for (let index = 0; index < 4; index += 1) {
      expect(reader.readText(`chunk-${index}.txt`)).toHaveLength(256 * 1024);
    }
    expect(reader.readText("chunk-4.txt")).toBeNull();
    expect(reader.getWarnings()).toHaveLength(2);
  });

  it("checks file presence without requiring UTF-8 contents", () => {
    fs.writeFileSync(path.join(root, "binary.lock"), Buffer.from([0xff, 0xfe]));
    const reader = createProjectEvidenceReader(root);

    expect(reader.exists("binary.lock")).toBe(true);
    expect(reader.readText("binary.lock")).toBeNull();
    expect(reader.getWarnings()).toEqual([
      "Skipped non-UTF-8 project evidence file 'binary.lock'.",
    ]);
  });
});
