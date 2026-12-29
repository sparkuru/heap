import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  listExtensionDetectors,
  readExtensionEntry,
  readExtensionPlatform,
  readExtensionRegistry,
  readExtensionSpec,
  readExtensionWorkspace,
  registerExtension,
} from "../../src/extensions/registry.js";

const EXAMPLE_ROOT = fileURLToPath(
  new URL("../../../../examples/extensions/heap-tools/", import.meta.url),
);

describe("heap-tools adapter example", () => {
  const originalHome = process.env.HOME;
  let testRoot: string;

  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "heap-adapter-example-"));
    const fakeHome = path.join(testRoot, "home");
    fs.mkdirSync(fakeHome);
    process.env.HOME = fakeHome;
  });

  afterEach(() => {
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    fs.rmSync(testRoot, { recursive: true, force: true });
  });

  it("registers the complete bundle and resolves offline aliases to direct entries", () => {
    registerExtension(EXAMPLE_ROOT, false);

    const registry = readExtensionRegistry("ext:tools/offline");
    expect(registry).toEqual({
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      resources: [
        {
          kind: "workflow",
          alias: "review",
          entry: "review-flow",
          name: "Review",
          reference: "ext:tools/review-flow",
        },
        {
          kind: "spec",
          alias: "backend",
          entry: "server",
          name: "Backend",
          reference: "ext:tools/server",
        },
      ],
    });

    const workflow = readExtensionEntry("workflow", "ext:tools/review-flow");
    expect(workflow.files["workflows/review-flow.md"]).toContain(
      "## Phase Index",
    );
    const spec = readExtensionSpec("ext:tools/server");
    expect(spec.files["server/index.md"]).toContain("# Server Backend Rules");
    expect(spec.fingerprint).toBe(registry.fingerprint);
  });

  it("reads the platform, Flutter detector, and Maven workspace from that snapshot", () => {
    registerExtension(EXAMPLE_ROOT, false);
    const { fingerprint } = readExtensionRegistry("ext:tools/offline");

    expect(readExtensionPlatform("ext:tools/demo")).toEqual({
      displayName: "Demo",
      configDir: ".demo",
      instructions: "RULES.md",
      fingerprint,
    });
    expect(readExtensionWorkspace("ext:tools/modules")).toEqual({
      file: "pom.xml",
      format: "xml",
      path: ["project", "modules", "module"],
      fingerprint,
    });
    expect(listExtensionDetectors()).toEqual({
      detectors: [
        {
          reference: "ext:tools/flutter",
          specReference: "ext:tools/server",
          fingerprint,
          all: [
            {
              file: "pubspec.yaml",
              key: ["dependencies", "flutter", "sdk"],
              equals: "flutter",
            },
          ],
        },
      ],
      warnings: [],
    });
  });

  it("provides a recognizable workflow with loadable phase steps", () => {
    const workflowPath = path.join(EXAMPLE_ROOT, "workflows", "review-flow.md");
    const workflow = fs.readFileSync(workflowPath, "utf8");
    expect(workflow.trim().length).toBeGreaterThan(0);
    for (const heading of [
      "## Phase Index",
      "## Phase 1: Plan",
      "#### 1.1 Confirm the scope",
      "## Phase 2: Execute",
      "#### 2.1 Implement the change",
      "## Phase 3: Verify",
      "#### 3.1 Check the result",
      "## Phase 4: Finish",
      "#### 4.1 Summarize",
    ]) {
      expect(workflow).toContain(heading);
    }
  });
});
