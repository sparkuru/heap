import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stringify as stringifyYaml } from "yaml";
import {
  assertWorkflowTemplateFresh,
  listExtensionWorkflowTemplates,
  listWorkflowTemplates,
  resolveWorkflowTemplate,
} from "../../src/utils/workflow-resolver.js";
import {
  registerExtension,
  unregisterExtension,
} from "../../src/extensions/store.js";

function writeSource(
  root: string,
  name: string,
  options: {
    id?: string;
    version?: string;
    description?: string;
    content?: string;
    entryId?: string;
  } = {},
): string {
  const id = options.id ?? "heap-rust";
  const entryId = options.entryId ?? "review";
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, "workflows"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "manifest.yaml"),
    stringifyYaml({
      schema: 1,
      id,
      version: options.version ?? "1.0.0",
      description: options.description ?? "Rust project guidance",
      entries: [
        {
          kind: "workflow",
          id: entryId,
          path: `workflows/${entryId}.md`,
        },
      ],
    }),
  );
  fs.writeFileSync(
    path.join(dir, `workflows/${entryId}.md`),
    options.content ?? `# ${id} ${entryId}\n`,
  );
  return dir;
}

describe("workflow resolver personal extensions", () => {
  let root: string;
  let home: string;
  let sources: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-wf-ext-resolver-"));
    home = path.join(root, "home");
    sources = path.join(root, "sources");
    fs.mkdirSync(home);
    fs.mkdirSync(sources);
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("resolves and lists a registered entry offline without changing built-in listing", async () => {
    const source = writeSource(sources, "rust");
    registerExtension(source, false);
    fs.rmSync(source, { recursive: true, force: true });

    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const builtins = await listWorkflowTemplates();
    expect(builtins.templates.map((t) => t.id)).toEqual([
      "native",
      "tdd",
      "channel-driven-subagent-dispatch",
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();

    const listed = listExtensionWorkflowTemplates();
    expect(listed.warnings).toEqual([]);
    expect(listed.templates).toEqual([
      expect.objectContaining({
        id: "ext:heap-rust/review",
        source: "extension",
        path: "workflows/review.md",
        extensionId: "heap-rust",
        extensionVersion: "1.0.0",
        extensionFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    ]);

    const resolved = await resolveWorkflowTemplate("ext:heap-rust/review");
    expect(resolved).toMatchObject({
      id: "ext:heap-rust/review",
      source: "extension",
      path: "workflows/review.md",
      content: "# heap-rust review\n",
    });
    expect(resolved.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("lists metadata without loading bodies so an unselected corrupt extension does not block listing", async () => {
    registerExtension(
      writeSource(sources, "good", {
        id: "heap-good",
        content: "# good workflow\n",
      }),
      false,
    );
    registerExtension(
      writeSource(sources, "bad", {
        id: "heap-bad",
        content: "# bad workflow\n",
      }),
      false,
    );
    const versions = path.join(
      home,
      ".heap/extensions/bundles/heap-bad/versions",
    );
    const walk = (root: string): string[] =>
      fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(root, entry.name);
        return entry.isDirectory() ? walk(full) : [full];
      });
    const badSnapshot = walk(versions).find((file) =>
      file.endsWith("/workflows/review.md"),
    );
    expect(badSnapshot).toBeTruthy();
    fs.writeFileSync(badSnapshot ?? "", Buffer.from([0]));

    const listed = listExtensionWorkflowTemplates();
    expect(listed.warnings).toEqual([]);
    expect(listed.templates.map((template) => template.id)).toEqual([
      "ext:heap-bad/review",
      "ext:heap-good/review",
    ]);
    expect(
      listed.templates.every((template) => template.extensionFingerprint),
    ).toBe(true);
    const good = await resolveWorkflowTemplate("ext:heap-good/review");
    expect(good.content).toBe("# good workflow\n");
    expect(good.fingerprint).toBe(
      listed.templates[1]?.extensionFingerprint,
    );
    await expect(
      resolveWorkflowTemplate("ext:heap-bad/review"),
    ).rejects.toThrow(/workflow extension reference/i);
  });

  it("rejects a qualified extension reference combined with a marketplace source", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await expect(
      resolveWorkflowTemplate("ext:heap-rust/review", {
        source: "gh:org/market",
      }),
    ).rejects.toThrow(/cannot be combined/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses to fall back when the extension entry is missing", async () => {
    await expect(
      resolveWorkflowTemplate("ext:heap-rust/review"),
    ).rejects.toThrow(/workflow extension reference/i);
  });

  it("detects preview drift and removal of the selected entry", async () => {
    const source = writeSource(sources, "v1");
    registerExtension(source, false);
    const resolved = await resolveWorkflowTemplate("ext:heap-rust/review");
    expect(() => assertWorkflowTemplateFresh(resolved)).not.toThrow();

    const v2 = writeSource(sources, "v2", {
      version: "1.0.1",
      content: "# changed\n",
    });
    registerExtension(v2, true);
    expect(() => assertWorkflowTemplateFresh(resolved)).toThrow(
      /changed after preview/i,
    );

    unregisterExtension("heap-rust");
    expect(() => assertWorkflowTemplateFresh(resolved)).toThrow(
      /changed or is no longer available/i,
    );
  });
});
