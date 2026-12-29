import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stringify as stringifyYaml } from "yaml";
import { registerExtension } from "../../src/extensions/registry.js";
import { detectExtensionSpecs } from "../../src/utils/detector-evidence.js";

interface DetectorFixture {
  id: string;
  all: {
    file: string;
    key?: string[];
    equals?: string | number | boolean;
  }[];
}

describe("extension spec detector evidence", () => {
  const originalHome = process.env.HOME;
  let root: string;
  let project: string;

  beforeEach(() => {
    root = fs.mkdtempSync(
      path.join(os.tmpdir(), "heap-detector-evidence-test-"),
    );
    const home = path.join(root, "home");
    fs.mkdirSync(home);
    process.env.HOME = home;
    project = path.join(root, "project");
    fs.mkdirSync(project);
  });

  afterEach(() => {
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    fs.rmSync(root, { recursive: true, force: true });
  });

  function registerDetectors(detectors: DetectorFixture[]): void {
    const source = path.join(root, "source");
    fs.mkdirSync(path.join(source, "specs", "backend"), { recursive: true });
    fs.mkdirSync(path.join(source, "detectors"), { recursive: true });
    const entries = [
      { kind: "spec", id: "backend", path: "specs/backend.yaml" },
      ...detectors.map((detector) => ({
        kind: "detector",
        id: detector.id,
        path: `detectors/${detector.id}.json`,
      })),
    ];
    fs.writeFileSync(
      path.join(source, "manifest.yaml"),
      stringifyYaml({
        schema: 1,
        id: "tools",
        version: "1.0.0",
        description: "Detector fixtures",
        entries,
      }),
    );
    fs.writeFileSync(
      path.join(source, "specs", "backend.yaml"),
      stringifyYaml({ schema: 1, files: ["backend/index.md"] }),
    );
    fs.writeFileSync(
      path.join(source, "specs", "backend", "index.md"),
      "# Backend fixture\n",
    );
    for (const detector of detectors) {
      fs.writeFileSync(
        path.join(source, "detectors", `${detector.id}.json`),
        JSON.stringify({ schema: 1, spec: "backend", all: detector.all }),
      );
    }
    registerExtension(source, false);
  }

  it("matches every condition and merges sorted source evidence without values", () => {
    registerDetectors([
      {
        id: "flutter-web",
        all: [
          {
            file: "pubspec.yaml",
            key: ["dependencies", "flutter", "sdk"],
            equals: "flutter",
          },
          { file: "README.md" },
        ],
      },
      {
        id: "flutter-mobile",
        all: [
          {
            file: "pubspec.yaml",
            key: ["dependencies", "flutter", "sdk"],
            equals: "flutter",
          },
        ],
      },
      { id: "binary", all: [{ file: "binary.lock" }] },
    ]);
    fs.writeFileSync(
      path.join(project, "pubspec.yaml"),
      "dependencies:\n  flutter:\n    sdk: flutter\n",
    );
    fs.writeFileSync(path.join(project, "README.md"), "Private README value");
    fs.writeFileSync(path.join(project, "binary.lock"), Buffer.from([0xff]));

    const result = detectExtensionSpecs(project);

    expect(result.matches).toHaveLength(1);
    expect(result.matches[0]?.reference).toBe("ext:tools/backend");
    expect(result.matches[0]?.fingerprint).toMatch(/^[a-f0-9]{64}$/u);
    expect(result.matches[0]?.evidence).toEqual([
      "ext:tools/binary: binary.lock",
      "ext:tools/flutter-mobile: pubspec.yaml#dependencies.flutter.sdk",
      "ext:tools/flutter-web: README.md",
      "ext:tools/flutter-web: pubspec.yaml#dependencies.flutter.sdk",
    ]);
    expect(result.warnings).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("Private README value");
  });

  it("does not match a filename or comment without the declared object key", () => {
    registerDetectors([
      {
        id: "flutter",
        all: [
          {
            file: "pubspec.yaml",
            key: ["dependencies", "flutter", "sdk"],
            equals: "flutter",
          },
        ],
      },
    ]);
    fs.writeFileSync(
      path.join(project, "pubspec.yaml"),
      "# dependencies:\n#   flutter:\n#     sdk: flutter\n",
    );

    expect(detectExtensionSpecs(project).matches).toEqual([]);
  });

  it("warns on malformed local YAML without returning its contents", () => {
    registerDetectors([
      {
        id: "flutter",
        all: [
          {
            file: "pubspec.yaml",
            key: ["dependencies", "flutter", "sdk"],
            equals: "flutter",
          },
        ],
      },
    ]);
    fs.writeFileSync(
      path.join(project, "pubspec.yaml"),
      "dependencies: [PRIVATE_EVIDENCE_VALUE\n",
    );

    const result = detectExtensionSpecs(project);

    expect(result.matches).toEqual([]);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toContain("PRIVATE_EVIDENCE_VALUE");
  });
});
