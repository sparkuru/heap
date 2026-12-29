import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import {
  listExtensionSnapshots,
  listExtensionWorkspaces,
  readExtensionWorkspace,
  registerExtension,
} from "../../src/extensions/registry.js";

interface WorkspaceSource {
  id: string;
  descriptor: string;
}

const FINGERPRINT = /^[a-f0-9]{64}$/;

function descriptor(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schema: 1,
    file: "pom.xml",
    format: "xml",
    path: ["project", "modules", "module"],
    ...overrides,
  });
}

function writeWorkspaceExtension(
  baseDir: string,
  id: string,
  workspaces: WorkspaceSource[],
): string {
  const dir = fs.mkdtempSync(path.join(baseDir, `source-${id}-`));
  const entries = workspaces.map((workspace) => ({
    kind: "workspace",
    id: workspace.id,
    path: `workspaces/${workspace.id}.json`,
  }));
  fs.writeFileSync(
    path.join(dir, "manifest.yaml"),
    stringifyYaml({
      schema: 1,
      id,
      version: "1.0.0",
      description: `Workspace extension ${id}`,
      entries,
    }),
  );
  for (const workspace of workspaces) {
    const filePath = path.join(dir, "workspaces", `${workspace.id}.json`);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, workspace.descriptor);
  }
  return dir;
}

function personalExtensionDir(id: string): string {
  return path.join(os.homedir(), ".heap", "extensions", "bundles", id);
}

describe("extension workspaces", () => {
  const originalHome = process.env.HOME;
  let testRoot: string;

  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "heap-workspace-test-"));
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

  it("#1 reads and lists workspace descriptors from one registered snapshot", () => {
    const workspaces = [
      { id: "modules", descriptor: descriptor() },
      {
        id: "nested",
        descriptor: descriptor({
          file: "tools/pom.xml",
          path: ["project", "profiles", "profile"],
        }),
      },
    ];
    const source = writeWorkspaceExtension(testRoot, "adapter", workspaces);
    registerExtension(source, false);
    fs.rmSync(source, { recursive: true, force: true });

    const single = readExtensionWorkspace("ext:adapter/modules");
    expect(single).toEqual({
      file: "pom.xml",
      format: "xml",
      path: ["project", "modules", "module"],
      fingerprint: expect.stringMatching(FINGERPRINT),
    });
    const opened: string[] = [];
    const originalOpen = fs.openSync.bind(fs);
    vi.spyOn(fs, "openSync").mockImplementation((...args) => {
      opened.push(String(args[0]));
      return originalOpen(...args);
    });
    const listed = listExtensionWorkspaces();
    vi.restoreAllMocks();
    expect(listed).toEqual({
      workspaces: [
        {
          reference: "ext:adapter/modules",
          file: "pom.xml",
          format: "xml",
          path: ["project", "modules", "module"],
          fingerprint: single.fingerprint,
        },
        {
          reference: "ext:adapter/nested",
          file: "tools/pom.xml",
          format: "xml",
          path: ["project", "profiles", "profile"],
          fingerprint: single.fingerprint,
        },
      ],
      warnings: [],
    });
    expect(
      workspaces.map(
        (workspace) =>
          opened.filter((file) =>
            file.endsWith(path.join("workspaces", `${workspace.id}.json`)),
          ).length,
      ),
    ).toEqual([1, 1]);
  });

  it("#2 rejects malformed, unbounded, or unsafe workspace descriptors", () => {
    const invalid: WorkspaceSource[] = [
      { id: "duplicate", descriptor: '{"schema":1,"schema":1}' },
      { id: "extra", descriptor: descriptor({ command: "run" }) },
      { id: "schema", descriptor: descriptor({ schema: 2 }) },
      { id: "format", descriptor: descriptor({ format: "yaml" }) },
      { id: "traversal", descriptor: descriptor({ file: "../pom.xml" }) },
      { id: "absolute", descriptor: descriptor({ file: "/tmp/pom.xml" }) },
      { id: "windows", descriptor: descriptor({ file: "C:/pom.xml" }) },
      { id: "hidden", descriptor: descriptor({ file: ".git/config" }) },
      {
        id: "file-depth",
        descriptor: descriptor({
          file:
            Array.from({ length: 17 }, (_, index) => `d${index}`).join("/") +
            "/pom.xml",
        }),
      },
      { id: "empty-path", descriptor: descriptor({ path: [] }) },
      {
        id: "path-depth",
        descriptor: descriptor({
          path: Array.from({ length: 17 }, () => "module"),
        }),
      },
      {
        id: "selector",
        descriptor: descriptor({ path: ["project", "modules", "module/*"] }),
      },
      {
        id: "not-json",
        descriptor: '{"schema":1,"file":"pom.xml","format":"xml","path":[],}',
      },
      {
        id: "oversized",
        descriptor: `${descriptor()}${" ".repeat(16 * 1024)}`,
      },
    ];

    for (const workspace of invalid) {
      const source = writeWorkspaceExtension(testRoot, workspace.id, [
        workspace,
      ]);
      expect(
        () => registerExtension(source, false),
        `descriptor ${workspace.id}`,
      ).toThrow();
      expect(listExtensionWorkspaces().workspaces).toEqual([]);
    }
  });

  it("#3 caps workspace entries at 32 per extension bundle", () => {
    const allowed = Array.from({ length: 32 }, (_, index) => ({
      id: `workspace-${index}`,
      descriptor: descriptor(),
    }));
    registerExtension(
      writeWorkspaceExtension(testRoot, "allowed", allowed),
      false,
    );
    expect(listExtensionWorkspaces().workspaces).toHaveLength(32);

    const overLimit = Array.from({ length: 33 }, (_, index) => ({
      id: `workspace-${index}`,
      descriptor: descriptor(),
    }));
    const source = writeWorkspaceExtension(testRoot, "over-limit", overLimit);
    expect(() => registerExtension(source, false)).toThrow(
      /32-workspace limit/i,
    );
    expect(
      listExtensionWorkspaces().workspaces.map(
        (workspace) => workspace.reference,
      ),
    ).toHaveLength(32);
  });

  it("#4 isolates a corrupted bundle while preserving healthy workspace entries", () => {
    registerExtension(
      writeWorkspaceExtension(testRoot, "broken", [
        { id: "modules", descriptor: descriptor() },
      ]),
      false,
    );
    registerExtension(
      writeWorkspaceExtension(testRoot, "healthy", [
        { id: "modules", descriptor: descriptor() },
      ]),
      false,
    );
    const broken = listExtensionSnapshots().extensions.find(
      (extension) => extension.id === "broken",
    );
    if (broken === undefined) {
      throw new Error("The registered workspace snapshot is missing");
    }
    fs.writeFileSync(
      path.join(
        personalExtensionDir("broken"),
        "versions",
        broken.fingerprint,
        "workspaces",
        "modules.json",
      ),
      descriptor({ file: "changed.xml" }),
    );

    const listed = listExtensionWorkspaces();
    expect(listed.workspaces.map((workspace) => workspace.reference)).toEqual([
      "ext:healthy/modules",
    ]);
    expect(listed.warnings).toContain(
      "Skipped invalid workspace extension 'broken'.",
    );
    expect(() => readExtensionWorkspace("ext:broken/modules")).toThrow(
      /fingerprint mismatch/i,
    );
    expect(() => readExtensionWorkspace("ext:missing/modules")).toThrow();
  });
});
