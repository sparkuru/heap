import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import {
  listExtensionDetectors,
  registerExtension,
} from "../../src/extensions/registry.js";
import { detectExtensionSpecs } from "../../src/utils/detector-evidence.js";

interface DetectorSource {
  id: string;
  descriptor: string;
}

const FINGERPRINT = /^[a-f0-9]{64}$/;

function descriptor(all: unknown[], spec = "backend"): string {
  return JSON.stringify({ schema: 1, spec, all });
}

function writeSource(
  baseDir: string,
  id: string,
  detectors: DetectorSource[],
  includeSpec = true,
): string {
  const dir = fs.mkdtempSync(path.join(baseDir, `source-${id}-`));
  const entries: { kind: string; id: string; path: string }[] = [];
  if (includeSpec) {
    entries.push({ kind: "spec", id: "backend", path: "specs/backend.yaml" });
  }
  for (const detector of detectors) {
    entries.push({
      kind: "detector",
      id: detector.id,
      path: `detectors/${detector.id}.json`,
    });
  }
  const manifest = {
    schema: 1,
    id,
    version: "1.0.0",
    description: `Detector extension ${id}`,
    entries,
  };
  fs.writeFileSync(path.join(dir, "manifest.yaml"), stringifyYaml(manifest));
  if (includeSpec) {
    fs.mkdirSync(path.join(dir, "specs"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "specs", "backend.yaml"),
      JSON.stringify({ schema: 1, files: ["backend/index.md"] }),
    );
    fs.mkdirSync(path.join(dir, "specs", "backend"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "specs", "backend", "index.md"),
      "# Backend\n",
    );
  }
  for (const detector of detectors) {
    const file = path.join(dir, "detectors", `${detector.id}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, detector.descriptor);
  }
  return dir;
}

function personalExtensionDir(id: string): string {
  return path.join(os.homedir(), ".heap", "extensions", "bundles", id);
}

describe("extension detectors", () => {
  const originalHome = process.env.HOME;
  let testRoot: string;
  let projectDir: string;

  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "heap-detectors-test-"));
    const fakeHome = path.join(testRoot, "home");
    fs.mkdirSync(fakeHome);
    process.env.HOME = fakeHome;
    projectDir = path.join(testRoot, "project");
    fs.mkdirSync(projectDir);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = originalHome;
    }
    fs.rmSync(testRoot, { recursive: true, force: true });
  });

  it("lists only valid detector entries with same-extension spec references", () => {
    const all = [
      {
        file: "pubspec.yaml",
        key: ["dependencies", "flutter", "sdk"],
        equals: "flutter",
      },
      { file: "README.md" },
    ];
    registerExtension(
      writeSource(testRoot, "adapter", [
        { id: "flutter", descriptor: descriptor(all) },
      ]),
      false,
    );

    const listed = listExtensionDetectors();
    expect(listed.warnings).toEqual([]);
    expect(listed.detectors).toEqual([
      {
        reference: "ext:adapter/flutter",
        specReference: "ext:adapter/backend",
        fingerprint: expect.stringMatching(FINGERPRINT),
        all,
      },
    ]);
  });

  it("rejects non-strict descriptors, unsafe paths, unsupported keyed files, and missing same-bundle specs", () => {
    const cases = [
      {
        id: "duplicate",
        raw: '{"schema":1,"schema":1,"spec":"backend","all":[{"file":"README.md"}]}',
      },
      {
        id: "unknown-field",
        raw: JSON.stringify({
          schema: 1,
          spec: "backend",
          all: [{ file: "README.md" }],
          extra: true,
        }),
      },
      {
        id: "traversal",
        raw: descriptor([{ file: "../pubspec.yaml" }]),
      },
      {
        id: "key-depth",
        raw: descriptor([
          {
            file: "config.yaml",
            key: Array.from({ length: 9 }, (_, index) => `k${index}`),
          },
        ]),
      },
      {
        id: "equals-null",
        raw: descriptor([{ file: "config.json", key: ["name"], equals: null }]),
      },
      {
        id: "keyed-markdown",
        raw: descriptor([{ file: "README.md", key: ["name"] }]),
      },
      {
        id: "missing-spec",
        raw: descriptor([{ file: "README.md" }], "other"),
      },
      {
        id: "too-many-conditions",
        raw: descriptor(
          Array.from({ length: 9 }, () => ({ file: "README.md" })),
        ),
      },
    ];

    for (const testCase of cases) {
      const source = writeSource(testRoot, testCase.id, [
        { id: "rule", descriptor: testCase.raw },
      ]);
      expect(() => registerExtension(source, false)).toThrow();
    }

    const oversized = writeSource(testRoot, "oversized", [
      {
        id: "rule",
        descriptor: `${descriptor([{ file: "README.md" }])}${" ".repeat(16 * 1024)}`,
      },
    ]);
    expect(() => registerExtension(oversized, false)).toThrow(
      /16384-byte limit/i,
    );
  });

  it("caps detector entries per extension before publishing a snapshot", () => {
    const source = writeSource(
      testRoot,
      "too-many",
      Array.from({ length: 33 }, (_, index) => ({
        id: `detector-${index}`,
        descriptor: descriptor([{ file: "README.md" }]),
      })),
    );
    expect(() => registerExtension(source, false)).toThrow(
      /32-detector limit/i,
    );
    expect(listExtensionDetectors()).toEqual({ detectors: [], warnings: [] });
  });

  it("matches JSON and YAML keys plus file existence without returning evidence values", () => {
    const secretValue = "private-version-tag";
    const flutterAll = [
      {
        file: "pubspec.yaml",
        key: ["dependencies", "flutter", "sdk"],
        equals: "flutter",
      },
      { file: "README.md" },
    ];
    registerExtension(
      writeSource(testRoot, "adapter", [
        { id: "flutter", descriptor: descriptor(flutterAll) },
        {
          id: "package",
          descriptor: descriptor([
            {
              file: "package.json",
              key: ["dependencies", "flutter"],
              equals: secretValue,
            },
          ]),
        },
      ]),
      false,
    );
    fs.writeFileSync(
      path.join(projectDir, "pubspec.yaml"),
      "dependencies:\n  flutter:\n    sdk: flutter\n",
    );
    fs.writeFileSync(
      path.join(projectDir, "package.json"),
      JSON.stringify({ dependencies: { flutter: secretValue } }),
    );
    fs.writeFileSync(path.join(projectDir, "README.md"), "Flutter\n");

    const result = detectExtensionSpecs(projectDir);
    expect(result.warnings).toEqual([]);
    expect(result.matches).toEqual([
      {
        reference: "ext:adapter/backend",
        fingerprint: expect.stringMatching(FINGERPRINT),
        evidence: [
          "ext:adapter/flutter: README.md",
          "ext:adapter/flutter: pubspec.yaml#dependencies.flutter.sdk",
          "ext:adapter/package: package.json#dependencies.flutter",
        ],
      },
    ]);
    expect(JSON.stringify(result)).not.toContain(secretValue);
  });

  it("does not match a same-named file whose YAML only contains comments", () => {
    registerExtension(
      writeSource(testRoot, "adapter", [
        {
          id: "flutter",
          descriptor: descriptor([
            {
              file: "pubspec.yaml",
              key: ["dependencies", "flutter", "sdk"],
              equals: "flutter",
            },
          ]),
        },
      ]),
      false,
    );
    fs.writeFileSync(
      path.join(projectDir, "pubspec.yaml"),
      "# dependencies:\n#   flutter:\n#     sdk: flutter\n",
    );
    fs.writeFileSync(path.join(projectDir, "README.md"), "Flutter\n");

    const result = detectExtensionSpecs(projectDir);
    expect(result.matches).toEqual([]);
    expect(result.warnings).toContain(
      "Skipped invalid or over-complex project evidence document 'pubspec.yaml'.",
    );
  });

  it("isolates a tampered detector snapshot and refuses linked project evidence", () => {
    const badSource = writeSource(testRoot, "broken", [
      {
        id: "flutter",
        descriptor: descriptor([{ file: "pubspec.yaml" }]),
      },
    ]);
    const goodSource = writeSource(testRoot, "healthy", [
      {
        id: "flutter",
        descriptor: descriptor([{ file: "pubspec.yaml" }]),
      },
    ]);
    registerExtension(badSource, false);
    registerExtension(goodSource, false);
    fs.writeFileSync(path.join(projectDir, "outside.yaml"), "sdk: flutter\n");
    fs.symlinkSync(
      path.join(projectDir, "outside.yaml"),
      path.join(projectDir, "pubspec.yaml"),
    );

    const [brokenFingerprint] = fs.readdirSync(
      path.join(personalExtensionDir("broken"), "versions"),
    );
    if (brokenFingerprint === undefined) {
      throw new Error("The registered broken snapshot is missing");
    }
    const brokenSnapshot = path.join(
      personalExtensionDir("broken"),
      "versions",
      brokenFingerprint,
      "detectors",
      "flutter.json",
    );
    fs.writeFileSync(brokenSnapshot, "{}\n");

    const listed = listExtensionDetectors();
    expect(listed.detectors.map((item) => item.reference)).toEqual([
      "ext:healthy/flutter",
    ]);
    expect(listed.warnings).toContain(
      "Skipped invalid detector extension 'broken'.",
    );

    const result = detectExtensionSpecs(projectDir);
    expect(result.matches).toEqual([]);
    expect(result.warnings).toContain(
      "Skipped linked project evidence path 'pubspec.yaml'.",
    );
  });
});
