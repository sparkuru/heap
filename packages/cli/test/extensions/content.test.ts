import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import { loadAgent } from "../../src/commands/channel/agent-loader.js";
import {
  listExtensions,
  listExtensionSnapshots,
  readExtensionAgent,
  readExtensionEntry,
  readExtensionSpec,
  registerExtension,
  unregisterExtension,
} from "../../src/extensions/registry.js";

interface EntryOption {
  kind: string;
  id: string;
  path: string;
}

interface SourceOptions {
  entries?: EntryOption[];
  files?: Record<string, string>;
  manifestExtra?: Record<string, unknown>;
}

function personalRoot(): string {
  return path.join(os.homedir(), ".heap", "extensions", "bundles");
}

function writeSource(
  name: string,
  options: SourceOptions = {},
): { dir: string; entries: EntryOption[]; files: Record<string, string> } {
  const dir = fs.mkdtempSync(path.join(os.homedir(), "..", `heap-ext-${name}-`));
  const entries = options.entries ?? [];
  const files = options.files ?? {};
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "manifest.yaml"),
    stringifyYaml({
      schema: 1,
      id: name,
      version: "1.0.0",
      description: `Extension ${name}`,
      entries,
      ...options.manifestExtra,
    }),
  );
  for (const [file, content] of Object.entries(files)) {
    const fullPath = path.join(dir, ...file.split("/"));
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content);
  }
  return { dir, entries, files };
}

const SPEC_DESCRIPTOR = [
  "schema: 1",
  "files:",
  "  - backend/index.md",
  "  - backend/api.md",
  "",
].join("\n");

const AGENT_SOURCE = [
  "---",
  "name: reviewer",
  "description: Review changes",
  "provider: claude",
  "model: claude-opus-4-7",
  "labels: [design, review]",
  "---",
  "",
  "You are a careful reviewer.",
  "",
].join("\n");

function fullBundleSource(
  id = "heap-rust",
  overrides: SourceOptions = {},
): { dir: string; entries: EntryOption[]; files: Record<string, string> } {
  const entries = overrides.entries ?? [
    { kind: "spec", id: "rules", path: "specs/spec.yaml" },
    { kind: "agent", id: "reviewer", path: "agents/reviewer.md" },
  ];
  const files = overrides.files ?? {
    "specs/spec.yaml": SPEC_DESCRIPTOR,
    "specs/backend/index.md": "# Backend index\n",
    "specs/backend/api.md": "# API rules\n",
    "agents/reviewer.md": AGENT_SOURCE,
  };
  return writeSource(id, {
    ...overrides,
    entries,
    files,
  });
}

describe("extension spec and agent content", () => {
  const originalHome = process.env.HOME;
  let testRoot: string;

  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "heap-content-test-"));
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

  it("registers and reads spec trees and agents after the source is removed", () => {
    const source = fullBundleSource();
    registerExtension(source.dir, false);
    fs.rmSync(source.dir, { recursive: true, force: true });

    const snapshot = listExtensionSnapshots().extensions[0];
    expect(snapshot.entries).toEqual([
      { kind: "spec", id: "rules", path: "specs/spec.yaml" },
      { kind: "agent", id: "reviewer", path: "agents/reviewer.md" },
    ]);

    const spec = readExtensionSpec("ext:heap-rust/rules");
    expect(spec).toEqual({
      files: {
        "backend/index.md": "# Backend index\n",
        "backend/api.md": "# API rules\n",
      },
      fingerprint: snapshot.fingerprint,
    });

    const agent = readExtensionAgent("ext:heap-rust/reviewer");
    expect(agent).toEqual({
      name: "reviewer",
      content: AGENT_SOURCE,
      provider: "claude",
      fingerprint: snapshot.fingerprint,
    });

    const generic = readExtensionEntry("spec", "ext:heap-rust/rules");
    expect(Object.keys(generic.files).sort()).toEqual([
      "agents/reviewer.md",
      "specs/backend/api.md",
      "specs/backend/index.md",
      "specs/spec.yaml",
    ]);
    expect(
      readExtensionEntry("agent", "ext:heap-rust/reviewer").files[
        "agents/reviewer.md"
      ],
    ).toBe(AGENT_SOURCE);

    unregisterExtension("heap-rust");
    expect(listExtensions().extensions).toEqual([]);
    expect(() => readExtensionSpec("ext:heap-rust/rules")).toThrow(
      /not registered/i,
    );
    expect(() => readExtensionAgent("ext:heap-rust/reviewer")).toThrow(
      /not registered/i,
    );
  });

  it("omits optional provider and allows a provider-less agent", () => {
    const source = writeSource("providerless", {
      entries: [{ kind: "agent", id: "helper", path: "agents/helper.md" }],
      files: {
        "agents/helper.md": [
          "---",
          "name: helper",
          "---",
          "",
          "Help without selecting a provider.",
          "",
        ].join("\n"),
      },
    });
    registerExtension(source.dir, false);
    const agent = readExtensionAgent("ext:providerless/helper");
    expect(agent).toEqual({
      name: "helper",
      content: [
        "---",
        "name: helper",
        "---",
        "",
        "Help without selecting a provider.",
        "",
      ].join("\n"),
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(agent).not.toHaveProperty("provider");
  });

  it("normalizes quoted or commented accepted agent metadata for Channel", () => {
    const sourceText = [
      "---",
      'name: "reviewer" # role name',
      'description: "Review changes" # summary',
      'provider: "codex" # default provider',
      "model: 'gpt-5.2-codex' # selected model",
      'labels: ["design", "review"]',
      "---",
      "",
      "Review the change carefully.",
      "",
    ].join("\n");
    const source = writeSource("normalized-agent", {
      entries: [{ kind: "agent", id: "reviewer", path: "agents/reviewer.md" }],
      files: { "agents/reviewer.md": sourceText },
    });
    registerExtension(source.dir, false);

    const agent = readExtensionAgent("ext:normalized-agent/reviewer");
    expect(agent).toEqual({
      name: "reviewer",
      provider: "codex",
      content: [
        "---",
        "name: reviewer",
        "description: Review changes",
        "provider: codex",
        "model: gpt-5.2-codex",
        "labels: [design, review]",
        "---",
        "",
        "Review the change carefully.",
        "",
      ].join("\n"),
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(agent.content).not.toContain('"');
    expect(agent.content).not.toContain("#");
    expect(agent.content).not.toContain("'");

    const project = path.join(testRoot, "project");
    const agentsDir = path.join(project, ".heap", "agents");
    fs.mkdirSync(agentsDir, { recursive: true });
    fs.writeFileSync(
      path.join(agentsDir, "reviewer.md"),
      agent.content,
      "utf-8",
    );
    const loaded = loadAgent("reviewer", project);
    expect(loaded.name).toBe("reviewer");
    expect(loaded.provider).toBe("codex");
    expect(loaded.model).toBe("gpt-5.2-codex");
    expect(loaded.description).toBe("Review changes");
    expect(loaded.labels).toEqual(["design", "review"]);
    expect(loaded.systemPrompt).toBe("Review the change carefully.");
  });

  it("keeps standard simple agent frontmatter verbatim", () => {
    const source = fullBundleSource("verbatim-agent");
    registerExtension(source.dir, false);
    expect(readExtensionAgent("ext:verbatim-agent/reviewer").content).toBe(
      AGENT_SOURCE,
    );
  });

  it("keeps metadata listing free of spec descriptors, bodies, and agent bodies", () => {
    const source = fullBundleSource("metadata-content");
    registerExtension(source.dir, false);
    const snapshotFingerprint = listExtensionSnapshots().extensions[0]
      .fingerprint;

    const opened: string[] = [];
    const originalOpen = fs.openSync.bind(fs);
    vi.spyOn(fs, "openSync").mockImplementation((...args) => {
      opened.push(String(args[0]));
      return originalOpen(...args);
    });
    const listed = listExtensionSnapshots();
    vi.restoreAllMocks();

    expect(listed.warnings).toEqual([]);
    expect(listed.extensions[0].fingerprint).toBe(snapshotFingerprint);
    expect(opened.some((file) => file.endsWith(path.join("specs", "spec.yaml")))).toBe(false);
    expect(
      opened.some((file) => file.endsWith(path.join("specs", "backend", "index.md"))),
    ).toBe(false);
    expect(
      opened.some((file) => file.endsWith(path.join("agents", "reviewer.md"))),
    ).toBe(false);
    expect(opened.some((file) => file.endsWith("manifest.yaml"))).toBe(true);
    expect(opened.some((file) => file.endsWith("current.json"))).toBe(true);
  });

  it("rejects tampered spec bodies on read and refuses unregister", () => {
    const source = fullBundleSource("tampered-content");
    registerExtension(source.dir, false);
    const versionsRoot = path.join(personalRoot(), "tampered-content", "versions");
    const [version] = fs.readdirSync(versionsRoot);
    const bodyPath = path.join(
      versionsRoot,
      version,
      "specs",
      "backend",
      "index.md",
    );
    fs.writeFileSync(bodyPath, "# Tampered\n");

    expect(() => readExtensionSpec("ext:tampered-content/rules")).toThrow(
      /fingerprint mismatch/i,
    );
    expect(() => unregisterExtension("tampered-content")).toThrow(
      /fingerprint mismatch/i,
    );
    expect(fs.readFileSync(bodyPath, "utf-8")).toBe("# Tampered\n");
  });

  it("rejects unsafe spec descriptors, paths, collisions, and bodies before writing", () => {
    const cases: {
      name: string;
      entries: EntryOption[];
      files: Record<string, string>;
      pattern: RegExp;
    }[] = [
      {
        name: "spec-unknown-field",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nlayer: backend\nfiles: [backend/index.md]\n`,
          "specs/backend/index.md": "# Index\n",
        },
        pattern: /unknown field 'layer'/i,
      },
      {
        name: "spec-bad-schema",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 2\nfiles: [backend/index.md]\n`,
          "specs/backend/index.md": "# Index\n",
        },
        pattern: /schema must be 1/i,
      },
      {
        name: "spec-empty-files",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: { "specs/spec.yaml": `schema: 1\nfiles: []\n` },
        pattern: /non-empty list/i,
      },
      {
        name: "spec-traversal",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nfiles: ["../escape.md"]\n`,
          "escape.md": "# Escape\n",
        },
        pattern: /invalid|traversal|unsafe/i,
      },
      {
        name: "spec-absolute",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nfiles: ["/etc/passwd.md"]\n`,
        },
        pattern: /unsafe path/i,
      },
      {
        name: "spec-not-markdown",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nfiles: [backend/api.txt]\n`,
          "specs/backend/api.txt": "text\n",
        },
        pattern: /markdown/i,
      },
      {
        name: "spec-no-layer",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nfiles: [rules.md]\n`,
          "specs/rules.md": "# Rules\n",
        },
        pattern: /layer/i,
      },
      {
        name: "spec-case-collision",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nfiles: [backend/Index.md, backend/index.md]\n`,
          "specs/backend/Index.md": "# A\n",
          "specs/backend/index.md": "# B\n",
        },
        pattern: /case-colliding/i,
      },
      {
        name: "spec-hidden-segment",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nfiles: [backend/.hidden.md]\n`,
          "specs/backend/.hidden.md": "# Hidden\n",
        },
        pattern: /invalid path segment/i,
      },
      {
        name: "spec-missing-body",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nfiles: [backend/index.md]\n`,
        },
        pattern: /missing/i,
      },
      {
        name: "spec-blank-body",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nfiles: [backend/index.md]\n`,
          "specs/backend/index.md": " \n\t\n",
        },
        pattern: /empty|whitespace/i,
      },
      {
        name: "spec-nul-body",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nfiles: [backend/index.md]\n`,
          "specs/backend/index.md": "# Index\u0000\n",
        },
        pattern: /NUL/i,
      },
      {
        name: "spec-duplicate-key",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nschema: 1\nfiles: [backend/index.md]\n`,
          "specs/backend/index.md": "# Index\n",
        },
        pattern: /Invalid YAML/i,
      },
      {
        name: "spec-anchor",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: 1\nfiles: &files [backend/index.md]\nextra: *files\n`,
          "specs/backend/index.md": "# Index\n",
        },
        pattern: /Invalid YAML|anchor|alias/i,
      },
      {
        name: "spec-tag",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `schema: !!int 1\nfiles: [backend/index.md]\n`,
          "specs/backend/index.md": "# Index\n",
        },
        pattern: /Invalid YAML|tag/i,
      },
      {
        name: "spec-multi-document",
        entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
        files: {
          "specs/spec.yaml": `---\nschema: 1\nfiles: [backend/index.md]\n---\nschema: 1\n`,
          "specs/backend/index.md": "# Index\n",
        },
        pattern: /Invalid YAML/i,
      },
      {
        name: "spec-workflow-collision",
        entries: [
          { kind: "spec", id: "rules", path: "spec.yaml" },
          { kind: "workflow", id: "review", path: "backend/index.md" },
        ],
        files: {
          "spec.yaml": `schema: 1\nfiles: [backend/index.md]\n`,
          "backend/index.md": "# Review\n",
        },
        pattern: /duplicate|case-colliding/i,
      },
      {
        name: "spec-wrong-entry-path",
        entries: [{ kind: "spec", id: "rules", path: "specs/rules.md" }],
        files: { "specs/rules.md": "# Rules\n" },
        pattern: /YAML descriptor/i,
      },
    ];

    for (const testCase of cases) {
      const source = writeSource(testCase.name, {
        entries: testCase.entries,
        files: testCase.files,
      });
      expect(
        () => registerExtension(source.dir, false),
        testCase.name,
      ).toThrow(testCase.pattern);
    }
    expect(fs.existsSync(path.join(os.homedir(), ".heap"))).toBe(false);
    expect(listExtensions()).toEqual({ extensions: [], warnings: [] });
  });

  it("rejects linked or case-colliding spec files and paths", () => {
    const linked = writeSource("spec-linked", {
      entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
      files: {
        "specs/spec.yaml": `schema: 1\nfiles: [backend/index.md]\n`,
      },
    });
    const outside = path.join(testRoot, "outside.md");
    fs.writeFileSync(outside, "# Outside\n");
    fs.mkdirSync(path.join(linked.dir, "specs", "backend"), { recursive: true });
    fs.symlinkSync(
      outside,
      path.join(linked.dir, "specs", "backend", "index.md"),
    );
    expect(() => registerExtension(linked.dir, false)).toThrow(/symlink/i);

    const linkedDescriptor = writeSource("spec-linked-descriptor", {
      entries: [{ kind: "spec", id: "rules", path: "specs/spec.yaml" }],
      files: { "specs/backend/index.md": "# Index\n" },
    });
    fs.mkdirSync(path.join(linkedDescriptor.dir, "specs"), { recursive: true });
    fs.symlinkSync(
      outside,
      path.join(linkedDescriptor.dir, "specs", "spec.yaml"),
    );
    expect(() => registerExtension(linkedDescriptor.dir, false)).toThrow(
      /symlink/i,
    );

    const caseCollision = writeSource("path-case-collision", {
      entries: [
        { kind: "workflow", id: "a", path: "flows/A.md" },
        { kind: "workflow", id: "b", path: "flows/a.md" },
      ],
      files: { "flows/A.md": "# A\n", "flows/a.md": "# B\n" },
    });
    expect(() => registerExtension(caseCollision.dir, false)).toThrow(
      /duplicate entry path/i,
    );

    const idCollision = writeSource("id-case-collision", {
      entries: [
        { kind: "workflow", id: "Review", path: "flows/a.md" },
        { kind: "workflow", id: "review", path: "flows/b.md" },
      ],
      files: { "flows/a.md": "# A\n", "flows/b.md": "# B\n" },
    });
    expect(() => registerExtension(idCollision.dir, false)).toThrow(
      /duplicate entry/i,
    );

    expect(fs.existsSync(path.join(os.homedir(), ".heap"))).toBe(false);
  });

  it("rejects unsafe or ambiguous agent metadata before writing", () => {
    const agentSource = (frontmatter: string, body = "Role body.\n") =>
      `---\n${frontmatter}\n---\n\n${body}`;
    const cases: {
      name: string;
      content: string;
      pattern: RegExp;
      entryPath?: string;
    }[] = [
      {
        name: "agent-name-mismatch",
        content: agentSource("name: other"),
        pattern: /must match entry id/i,
      },
      {
        name: "agent-missing-name",
        content: agentSource("description: Missing name"),
        pattern: /missing required name/i,
      },
      {
        name: "agent-unsupported-provider",
        content: agentSource("name: reviewer\nprovider: openai"),
        pattern: /unsupported agent provider/i,
      },
      {
        name: "agent-provider-case",
        content: agentSource("name: reviewer\nprovider: Claude"),
        pattern: /unsupported agent provider/i,
      },
      {
        name: "agent-model-option",
        content: agentSource("name: reviewer\nmodel: --dangerously-skip-permissions"),
        pattern: /CLI option/i,
      },
      {
        name: "agent-model-space",
        content: agentSource('name: reviewer\nmodel: "foo bar"'),
        pattern: /invalid model/i,
      },
      {
        name: "agent-model-quote",
        content: agentSource('name: reviewer\nmodel: "gpt-5\\"quote"'),
        pattern: /invalid model/i,
      },
      {
        name: "agent-unknown-field",
        content: agentSource("name: reviewer\ncommand: rm -rf /"),
        pattern: /unknown field 'command'/i,
      },
      {
        name: "agent-tools-field",
        content: agentSource("name: reviewer\ntools: [bash]"),
        pattern: /unknown field 'tools'/i,
      },
      {
        name: "agent-duplicate-key",
        content: agentSource("name: reviewer\nname: reviewer"),
        pattern: /Invalid YAML/i,
      },
      {
        name: "agent-anchor",
        content: agentSource("name: &n reviewer\nmodel: *n"),
        pattern: /Invalid YAML|anchor|alias/i,
      },
      {
        name: "agent-tag",
        content: agentSource("name: !!str reviewer"),
        pattern: /Invalid YAML|tag/i,
      },
      {
        name: "agent-missing-frontmatter",
        content: "# No frontmatter\n",
        pattern: /frontmatter/i,
      },
      {
        name: "agent-empty-body",
        content: agentSource("name: reviewer", " \n"),
        pattern: /body/i,
      },
      {
        name: "agent-nul-body",
        content: agentSource("name: reviewer", "Body\u0000tail\n"),
        pattern: /NUL/i,
      },
      {
        name: "agent-bad-labels",
        content: agentSource("name: reviewer\nlabels:\n  nested: true"),
        pattern: /labels/i,
      },
      {
        name: "agent-wrong-entry-path",
        content: agentSource("name: reviewer"),
        entryPath: "agents/reviewer.yaml",
        pattern: /markdown/i,
      },
      {
        name: "agent-ambiguous-flat-metadata",
        content: agentSource('name: reviewer\ndescription: "Review: changes"'),
        pattern: /cannot be represented safely|Invalid YAML/i,
      },
    ];

    for (const testCase of cases) {
      const source = writeSource(testCase.name, {
        entries: [
          {
            kind: "agent",
            id: "reviewer",
            path: testCase.entryPath ?? "agents/reviewer.md",
          },
        ],
        files: {
          [testCase.entryPath ?? "agents/reviewer.md"]: testCase.content,
        },
      });
      expect(() => registerExtension(source.dir, false), testCase.name).toThrow(
        testCase.pattern,
      );
    }
    expect(fs.existsSync(path.join(os.homedir(), ".heap"))).toBe(false);
    expect(listExtensions()).toEqual({ extensions: [], warnings: [] });
  });
});
