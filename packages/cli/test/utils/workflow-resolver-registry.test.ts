import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listExtensionSnapshots: vi.fn(),
  readExtensionEntry: vi.fn(),
  readExtensionRegistry: vi.fn(),
}));

vi.mock("../../src/extensions/registry.js", () => ({
  listExtensionSnapshots: mocks.listExtensionSnapshots,
  readExtensionEntry: mocks.readExtensionEntry,
  readExtensionRegistry: mocks.readExtensionRegistry,
}));

import {
  assertWorkflowListingMatches,
  assertWorkflowTemplateFresh,
  listWorkflowTemplates,
  resolveWorkflowTemplate,
} from "../../src/utils/workflow-resolver.js";

const registry = {
  fingerprint: "snapshot-1",
  resources: [
    {
      kind: "workflow" as const,
      alias: "review",
      entry: "review-flow",
      name: "Review",
      reference: "ext:tools/review-flow",
    },
    {
      kind: "spec" as const,
      alias: "backend",
      entry: "server",
      name: "Backend",
      reference: "ext:tools/server",
    },
  ],
};

function extensionEntry(fingerprint = "snapshot-1") {
  return {
    manifest: {
      id: "tools",
      version: "1.0.0",
      description: "Tooling bundle",
    },
    entry: {
      kind: "workflow",
      id: "review-flow",
      path: "workflows/review.md",
    },
    files: { "workflows/review.md": "# Review workflow\n" },
    fingerprint,
  };
}

describe("workflow resolver with offline extension registries", () => {
  beforeEach(() => {
    mocks.listExtensionSnapshots.mockReset();
    mocks.readExtensionEntry.mockReset();
    mocks.readExtensionRegistry.mockReset();
    mocks.readExtensionRegistry.mockReturnValue(registry);
    mocks.readExtensionEntry.mockReturnValue(extensionEntry());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists only exact workflow aliases from the selected registry", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    const result = await listWorkflowTemplates({
      source: "ext:tools/offline",
    });

    expect(result.templates).toEqual([
      {
        id: "review",
        type: "workflow",
        name: "Review",
        path: "ext:tools/review-flow",
        source: "extension",
        registryReference: "ext:tools/offline",
        registryFingerprint: "snapshot-1",
        registryAlias: "review",
        extensionReference: "ext:tools/review-flow",
      },
    ]);
    expect(mocks.readExtensionRegistry).toHaveBeenCalledWith(
      "ext:tools/offline",
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.listExtensionSnapshots).not.toHaveBeenCalled();
  });

  it("resolves an alias through its same-bundle target and matches its menu row", async () => {
    const listed = await listWorkflowTemplates({
      source: "ext:tools/offline",
    });
    const template = await resolveWorkflowTemplate("review", {
      source: "ext:tools/offline",
    });

    expect(template).toMatchObject({
      id: "review",
      name: "Review",
      content: "# Review workflow\n",
      source: "extension",
      registryReference: "ext:tools/offline",
      registryAlias: "review",
      extensionReference: "ext:tools/review-flow",
      registryFingerprint: "snapshot-1",
    });
    expect(mocks.readExtensionEntry).toHaveBeenCalledWith(
      "workflow",
      "ext:tools/review-flow",
    );
    expect(() =>
      assertWorkflowListingMatches(listed.templates[0], template),
    ).not.toThrow();
  });

  it("rejects a missing or case-mismatched alias without a fallback", async () => {
    await expect(
      resolveWorkflowTemplate("Review", { source: "ext:tools/offline" }),
    ).rejects.toThrow(/alias "Review" was not found/i);
    expect(mocks.readExtensionEntry).not.toHaveBeenCalled();

    await expect(
      resolveWorkflowTemplate("tdd", { source: "ext:tools/offline" }),
    ).rejects.toThrow(/alias "tdd" was not found/i);
    expect(mocks.readExtensionEntry).not.toHaveBeenCalled();
  });

  it("rejects a registry changed after resolution before writing", async () => {
    const template = await resolveWorkflowTemplate("review", {
      source: "ext:tools/offline",
    });
    mocks.readExtensionRegistry.mockReturnValue({
      ...registry,
      fingerprint: "snapshot-2",
    });
    mocks.readExtensionEntry.mockReturnValue(extensionEntry("snapshot-2"));

    expect(() => assertWorkflowTemplateFresh(template)).toThrow(
      /registry alias.*changed or is no longer available/i,
    );
  });

  it("rejects a target entry changed between registry and content reads", async () => {
    mocks.readExtensionEntry.mockReturnValue(extensionEntry("snapshot-2"));

    await expect(
      resolveWorkflowTemplate("review", { source: "ext:tools/offline" }),
    ).rejects.toThrow(/changed while resolving alias "review"/i);
  });

  it("does not case-fold an ext source into a remote marketplace source", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    await expect(
      listWorkflowTemplates({ source: "EXT:tools/offline" }),
    ).rejects.toThrow(/invalid workflow marketplace source/i);
    expect(mocks.readExtensionRegistry).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
