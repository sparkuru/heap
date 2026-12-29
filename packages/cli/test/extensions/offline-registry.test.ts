import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import {
  listExtensionSnapshots,
  readExtensionRegistry,
  registerExtension,
} from "../../src/extensions/registry.js";

interface EntryOption {
  kind: string;
  id: string;
  path: string;
}

interface RegistryResourceOption {
  kind: string;
  alias: string;
  entry: string;
  name: string;
}

const ENTRIES: EntryOption[] = [
  { kind: "registry", id: "catalog", path: "indexes/catalog.json" },
  { kind: "workflow", id: "review-flow", path: "workflows/review.md" },
  { kind: "spec", id: "server", path: "specs/server.yaml" },
];

function registryText(resources: RegistryResourceOption[]): string {
  return JSON.stringify({ schema: 1, resources });
}

function writeSource(
  id: string,
  descriptor: string,
  version = "1.0.0",
): string {
  const dir = fs.mkdtempSync(
    path.join(os.homedir(), "..", `heap-offline-registry-${id}-`),
  );
  const files: Record<string, string> = {
    "indexes/catalog.json": descriptor,
    "workflows/review.md": "# Review workflow\n",
    "specs/server.yaml": "schema: 1\nfiles:\n  - backend/index.md\n",
    "specs/backend/index.md": "# Backend rules\n",
  };
  fs.writeFileSync(
    path.join(dir, "manifest.yaml"),
    stringifyYaml({
      schema: 1,
      id,
      version,
      description: `Extension ${id}`,
      entries: ENTRIES,
    }),
  );
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(dir, ...relativePath.split("/"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return dir;
}

function validResources(): RegistryResourceOption[] {
  return [
    {
      kind: "workflow",
      alias: "review",
      entry: "review-flow",
      name: "Review",
    },
    {
      kind: "spec",
      alias: "backend",
      entry: "server",
      name: "Backend",
    },
  ];
}

describe("offline extension registry", () => {
  const originalHome = process.env.HOME;
  let testRoot: string;

  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "heap-offline-registry-"));
    const fakeHome = path.join(testRoot, "home");
    fs.mkdirSync(fakeHome);
    process.env.HOME = fakeHome;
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

  it("reads typed targets and their fingerprint after the source is removed", () => {
    const source = writeSource("offline-tools", registryText(validResources()));
    registerExtension(source, false);
    fs.rmSync(source, { recursive: true, force: true });

    const result = readExtensionRegistry("ext:offline-tools/catalog");
    expect(result).toEqual({
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      resources: [
        {
          kind: "workflow",
          alias: "review",
          entry: "review-flow",
          name: "Review",
          reference: "ext:offline-tools/review-flow",
        },
        {
          kind: "spec",
          alias: "backend",
          entry: "server",
          name: "Backend",
          reference: "ext:offline-tools/server",
        },
      ],
    });
    expect(result.fingerprint).toBe(
      listExtensionSnapshots().extensions[0].fingerprint,
    );
    expect(() => readExtensionRegistry("ext:OFFLINE-tools/catalog")).toThrow();
    expect(() => readExtensionRegistry("ext:offline-tools/Catalog")).toThrow();
  });

  it("rejects malformed JSON, duplicate aliases, unknown fields and invalid targets", () => {
    const invalidDescriptors = [
      '{"schema":1,"resources":,}',
      '{"schema":1,"schema":1,"resources":[]}',
      '{"schema":1.0,"resources":[]}',
      JSON.stringify({ schema: 1, resources: [], extra: true }),
      JSON.stringify({ schema: 1, resources: "not-an-array" }),
      JSON.stringify({
        schema: 1,
        resources: [{ ...validResources()[0], extra: true }],
      }),
      registryText([
        {
          kind: "agent",
          alias: "unsupported",
          entry: "review-flow",
          name: "Agent",
        },
      ]),
      JSON.stringify({
        schema: 1,
        resources: [
          {
            kind: "workflow",
            alias: "review",
            entry: "review-flow",
            name: 1,
          },
        ],
      }),
      registryText([
        ...validResources(),
        {
          kind: "spec",
          alias: "REVIEW",
          entry: "server",
          name: "Duplicate alias",
        },
      ]),
      registryText([
        {
          kind: "spec",
          alias: "wrong-type",
          entry: "review-flow",
          name: "Wrong type",
        },
      ]),
      registryText([
        {
          kind: "workflow",
          alias: "missing",
          entry: "unknown-flow",
          name: "Missing",
        },
      ]),
      registryText([
        {
          kind: "workflow",
          alias: "nested",
          entry: "catalog",
          name: "Nested index",
        },
      ]),
    ];

    invalidDescriptors.forEach((descriptor, index) => {
      const source = writeSource(`invalid-${index}`, descriptor);
      expect(() => registerExtension(source, false)).toThrow();
    });
  });

  it("preserves the registered index when a malformed replacement is rejected", () => {
    const original = writeSource(
      "replace-tools",
      registryText(validResources()),
    );
    registerExtension(original, false);
    const originalRead = readExtensionRegistry("ext:replace-tools/catalog");

    const replacement = writeSource(
      "replace-tools",
      registryText([
        ...validResources(),
        {
          kind: "spec",
          alias: "review",
          entry: "server",
          name: "Duplicate alias",
        },
      ]),
      "2.0.0",
    );
    expect(() => registerExtension(replacement, true)).toThrow();
    expect(readExtensionRegistry("ext:replace-tools/catalog")).toEqual(
      originalRead,
    );
  });
});
