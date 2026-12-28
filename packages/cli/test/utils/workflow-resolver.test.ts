/**
 * Unit tests for the workflow template resolver.
 *
 * No-source resolution is offline and bundled. Explicit-source resolution
 * fetches from the configured marketplace/registry source.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  NATIVE_WORKFLOW_ID,
  WorkflowResolveError,
  listWorkflowTemplates,
  resolveWorkflowTemplate,
} from "../../src/utils/workflow-resolver.js";
import {
  channelDrivenSubagentDispatchWorkflowTemplate,
  tddWorkflowTemplate,
  workflowMdTemplate,
} from "../../src/templates/trellis/index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("resolveWorkflowTemplate (bundled, no source)", () => {
  it("returns the bundled native workflow content without network access", async () => {
    const resolved = await resolveWorkflowTemplate(NATIVE_WORKFLOW_ID);
    expect(resolved.id).toBe(NATIVE_WORKFLOW_ID);
    expect(resolved.source).toBe("bundled");
    expect(resolved.content).toBe(workflowMdTemplate);
  });

  it("returns bundled tdd and channel-driven-subagent-dispatch without network access", async () => {
    const tdd = await resolveWorkflowTemplate("tdd");
    expect(tdd.source).toBe("bundled");
    expect(tdd.content).toBe(tddWorkflowTemplate);

    const channel = await resolveWorkflowTemplate("channel-driven-subagent-dispatch");
    expect(channel.source).toBe("bundled");
    expect(channel.content).toBe(channelDrivenSubagentDispatchWorkflowTemplate);
  });

  it("throws a workflow-specific error with source guidance for unknown ids", async () => {
    await expect(resolveWorkflowTemplate("does-not-exist")).rejects.toThrow(
      WorkflowResolveError,
    );
    await expect(resolveWorkflowTemplate("does-not-exist")).rejects.toThrow(
      /--workflow-source/,
    );
  });
});

describe("resolveWorkflowTemplate (explicit source)", () => {
  it("fetches index.json, finds the workflow entry, and downloads its content", async () => {
    const index = {
      version: 1,
      templates: [
        {
          id: "custom",
          type: "workflow",
          name: "Custom Workflow",
          description: "custom",
          path: "workflows/custom/workflow.md",
        },
      ],
    };
    const fakeContent = "# Custom\n\n## Phase Index\n";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.endsWith("/index.json")) {
          return new Response(JSON.stringify(index), { status: 200 });
        }
        if (url.endsWith("workflows/custom/workflow.md")) {
          return new Response(fakeContent, { status: 200 });
        }
        return new Response("nope", { status: 404 });
      }),
    );

    const resolved = await resolveWorkflowTemplate("custom", {
      source: "gh:example/workflows",
    });
    expect(resolved.id).toBe("custom");
    expect(resolved.source).toBe("marketplace");
    expect(resolved.content).toBe(fakeContent);
  });

  it("surfaces a workflow-specific error when the source index cannot be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 500 })),
    );

    await expect(
      resolveWorkflowTemplate("custom", { source: "gh:example/workflows" }),
    ).rejects.toThrow(/workflow template index/i);
  });

  it("rejects an entry whose path does not point to a .md file", async () => {
    const index = {
      version: 1,
      templates: [
        {
          id: "broken",
          type: "workflow",
          name: "Broken",
          path: "workflows/broken/",
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(index), { status: 200 })),
    );

    await expect(
      resolveWorkflowTemplate("broken", { source: "gh:example/workflows" }),
    ).rejects.toThrow(/workflow\.md/);
  });

  it("rejects workflow paths that escape the marketplace root", async () => {
    const index = {
      version: 1,
      templates: [
        {
          id: "escape",
          type: "workflow",
          name: "Escape",
          path: "../workflow.md",
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(index), { status: 200 })),
    );

    await expect(
      resolveWorkflowTemplate("escape", { source: "gh:example/workflows" }),
    ).rejects.toThrow(/marketplace root/);
  });
});

describe("listWorkflowTemplates", () => {
  it("returns bundled workflows without network access when no source is provided", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const { templates, errorMessage } = await listWorkflowTemplates();
    expect(errorMessage).toBeUndefined();
    expect(templates.map((t) => t.id)).toEqual([
      NATIVE_WORKFLOW_ID,
      "tdd",
      "channel-driven-subagent-dispatch",
    ]);
    expect(templates.every((t) => t.source === "bundled")).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("includes workflow entries from an explicit source", async () => {
    const index = {
      version: 1,
      templates: [
        {
          id: "custom",
          type: "workflow",
          name: "Custom Workflow",
          path: "workflows/custom/workflow.md",
        },
        {
          id: "electron-fullstack",
          type: "spec",
          name: "Electron",
          path: "specs/electron-fullstack",
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(index), { status: 200 })),
    );

    const { templates } = await listWorkflowTemplates({
      source: "gh:example/workflows",
    });
    const ids = templates.map((t) => t.id);
    expect(ids).toContain(NATIVE_WORKFLOW_ID);
    expect(ids).toContain("custom");
    expect(ids).not.toContain("electron-fullstack");
  });

  it("does not hide a non-native bundled workflow id from an explicit source", async () => {
    const index = {
      version: 1,
      templates: [
        {
          id: "tdd",
          type: "workflow",
          name: "Custom TDD",
          path: "workflows/tdd/workflow.md",
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(index), { status: 200 })),
    );

    const { templates } = await listWorkflowTemplates({
      source: "gh:example/workflows",
    });
    expect(templates.find((t) => t.id === "tdd")?.source).toBe("marketplace");
  });
});
