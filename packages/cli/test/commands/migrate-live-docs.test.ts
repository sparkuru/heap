import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  liveDocument,
  planLiveDocs,
} from "../../src/utils/migrate-live-docs.js";
import { reportLegacyPaths } from "../../src/utils/migrate-guidance.js";
import {
  localTemplates,
  planMigration,
  receipt,
} from "../../src/utils/migrate-plan.js";
import { computeHash } from "../../src/utils/template-hash.js";

describe("live document migration", () => {
  let root: string;
  const file = (name: string): string => path.join(root, name);
  const put = (name: string, text = ""): void => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(file(name), text);
  };
  const read = (name: string): string | undefined => {
    try {
      return fs.readFileSync(file(name), "utf8");
    } catch {
      return undefined;
    }
  };
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-live-docs-"));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("restricts current documents to the live whitelist", () => {
    expect(liveDocument("AGENTS.md")).toBe(true);
    expect(liveDocument("README.md")).toBe(true);
    expect(liveDocument("readme.md")).toBe(true);
    expect(liveDocument(".trellis/spec/backend/index.md")).toBe(true);
    expect(liveDocument(".trellis/spec/guides/current.md")).toBe(true);
    for (const name of [
      ".trellis/tasks/demo/prd.md",
      ".trellis/tasks/archive/2026-12/demo/prd.md",
      ".trellis/workspace/dev/journal-1.md",
      ".trellis/spec/private/index.md",
      ".trellis/spec/research/note.md",
      ".trellis/spec/archive/old.md",
      ".trellis/spec/../secret.md",
      "/AGENTS.md",
      "docs/README.md",
      ".trellis/spec/guide.txt",
    ])
      expect(liveDocument(name)).toBe(false);
  });

  it("updates verified paths and known commands without touching custom prose", () => {
    put(".trellis/workflow.md", "workflow");
    put(".trellis/spec/backend/index.md", "spec");
    put(".trellis/scripts/task.py", "task");
    put(".trellis/tasks/archive/old/prd.md", "archive");
    put(".trellis/tasks/demo/research/note.md", "research");
    put(".trellis/spec/research/note.md", "research");
    put(".trellis/workspace/dev/journal-1.md", "journal");
    const originalAgents = [
      "Custom rules:",
      "Read `.trellis/spec/backend/index.md`; missing `.trellis/spec/missing.md`.",
      "Historical: `.trellis/scripts/task.py` was moved here.",
      "Example: `.trellis/scripts/task.py`",
      "https://example.org/.trellis/scripts/task.py",
      "Keep `/trellis:continue` in custom prose.",
      "<!-- TRELLIS:START -->",
      "Run `/trellis:finish-work`, `trellis update`, and read `.trellis/workflow.md`.",
      "<!-- TRELLIS:END -->",
    ].join("\n");
    put("AGENTS.md", originalAgents);
    const originalReadme = [
      "See [spec](.trellis/spec/backend/index.md#quality).",
      "Run `python3 .trellis/scripts/task.py list`.",
      "Use `trellis update`, `/trellis:continue`, and `$trellis-finish-work`.",
      "Historical notes: .trellis/scripts/task.py",
      "[external](https://example.org/.trellis/scripts/task.py)",
      "Broken: .trellis/missing.md",
      "Archive: .trellis/tasks/archive/old/prd.md",
      "Planned: .trellis/scripts/new.py",
      "Dirs: `.trellis/tasks` and `.trellis/workspace/`; [tasks](.trellis/tasks).",
      "Unsupported CLI: `trellis start` and `trellis finish-work` stay.",
    ].join("\n");
    put("README.md", originalReadme);
    const originalSpec = [
      "Current spec and `.trellis/scripts/task.py`.",
      "See [workflow](../../.trellis/workflow.md#start).",
      "Keep [local](backend/index.md) and [root](../workflow.md).",
      "Historically `.trellis/scripts/task.py` lived here.",
      "Run `trellis task list`.",
    ].join("\n");
    put(".trellis/spec/current.md", originalSpec);
    put(
      ".trellis/tasks/archive/old/prd.md",
      "read .trellis/spec/backend/index.md",
    );
    put(
      ".trellis/tasks/demo/research/note.md",
      "read .trellis/spec/backend/index.md",
    );
    const changes = new Map<string, string>([
      [".trellis/.template-hashes.json", "receipt"],
      [".trellis/scripts/new.py", "created"],
    ]);
    put("README-extra.md", "ignore .trellis/scripts/task.py");

    planLiveDocs(
      root,
      [
        ".trellis/spec/current.md",
        ".trellis/spec/research/note.md",
        ".trellis/tasks/archive/old/prd.md",
        ".trellis/tasks/demo/research/note.md",
      ],
      read,
      changes,
    );

    expect(changes.get("AGENTS.md")).toBe(
      [
        "Custom rules:",
        "Read `.heap/spec/backend/index.md`; missing `.trellis/spec/missing.md`.",
        "Historical: `.trellis/scripts/task.py` was moved here.",
        "Example: `.trellis/scripts/task.py`",
        "https://example.org/.trellis/scripts/task.py",
        "Keep `/trellis:continue` in custom prose.",
        "<!-- TRELLIS:START -->",
        "Run `/heap:finish-work`, `heap update`, and read `.heap/workflow.md`.",
        "<!-- TRELLIS:END -->",
      ].join("\n"),
    );
    expect(changes.get("README.md")).toBe(
      [
        "See [spec](.heap/spec/backend/index.md#quality).",
        "Run `python3 .heap/scripts/task.py list`.",
        "Use `heap update`, `/heap:continue`, and `$heap-finish-work`.",
        "Historical notes: .trellis/scripts/task.py",
        "[external](https://example.org/.trellis/scripts/task.py)",
        "Broken: .trellis/missing.md",
        "Archive: .trellis/tasks/archive/old/prd.md",
        "Planned: .heap/scripts/new.py",
        "Dirs: `.heap/tasks` and `.heap/workspace/`; [tasks](.heap/tasks).",
        "Unsupported CLI: `trellis start` and `trellis finish-work` stay.",
      ].join("\n"),
    );
    expect(changes.get(".trellis/spec/current.md")).toBe(
      [
        "Current spec and `.heap/scripts/task.py`.",
        "See [workflow](../workflow.md#start).",
        "Keep [local](backend/index.md) and [root](../workflow.md).",
        "Historically `.trellis/scripts/task.py` lived here.",
        "Run `heap task list`.",
      ].join("\n"),
    );
    expect(changes.get(".trellis/.template-hashes.json")).toBe("receipt");
    expect(changes.get(".trellis/scripts/new.py")).toBe("created");
    expect(changes.has(".trellis/tasks/archive/old/prd.md")).toBe(false);
    expect(changes.has(".trellis/tasks/demo/research/note.md")).toBe(false);
    expect(changes.has(".trellis/workspace/dev/journal-1.md")).toBe(false);
    expect(changes.has(".trellis/spec/research/note.md")).toBe(false);
    expect(changes.has("README-extra.md")).toBe(false);
  });

  it("preserves earlier changes and resolves links against the moved document", () => {
    put(".trellis/spec/backend/index.md", "spec");
    put(".trellis/workflow.md", "workflow");
    put(
      ".trellis/spec/current.md",
      "See [workflow](../../.trellis/workflow.md#start) and `.trellis/spec/backend/index.md`.",
    );
    put("README.md", "ok");
    put(
      "AGENTS.md",
      "prefix\n<!-- HEAP:START -->\nModified custom block `/trellis:continue`.\n<!-- HEAP:END -->\nsuffix .trellis/spec/backend/index.md",
    );
    const original = fs.readFileSync(file("AGENTS.md"), "utf8");
    const changes = new Map<string, string>([
      [
        "AGENTS.md",
        original.replace(
          "Modified custom block `/trellis:continue`.",
          "Modified custom block `/heap:continue`.",
        ),
      ],
    ]);
    const readNames: string[] = [];
    planLiveDocs(
      root,
      [".trellis/spec/current.md"],
      (name) => {
        readNames.push(name);
        return read(name);
      },
      changes,
    );
    expect(readNames).toContain("AGENTS.md");
    expect(readNames).toContain("README.md");
    expect(readNames).toContain(".trellis/spec/current.md");
    expect(changes.get("AGENTS.md")).toBe(
      original
        .replace(
          "Modified custom block `/trellis:continue`.",
          "Modified custom block `/heap:continue`.",
        )
        .replace(
          "suffix .trellis/spec/backend/index.md",
          "suffix .heap/spec/backend/index.md",
        ),
    );
    expect(changes.get(".trellis/spec/current.md")).toBe(
      "See [workflow](../workflow.md#start) and `.heap/spec/backend/index.md`.",
    );
  });

  it("skips linked, hard-linked and oversized document candidates", () => {
    put(".trellis/workflow.md", "workflow");
    put("outside.md", "read .trellis/workflow.md");
    put(".trellis/spec/current.md", "read .trellis/workflow.md");
    fs.symlinkSync(file("outside.md"), file("README.md"));
    fs.symlinkSync(file("outside.md"), file(".trellis/spec/linked.md"));
    fs.linkSync(file("outside.md"), file(".trellis/spec/hard.md"));
    put(
      ".trellis/spec/big.md",
      "read .trellis/workflow.md" + "x".repeat(1024 * 1024),
    );
    const changes = new Map<string, string>();
    const readNames: string[] = [];
    planLiveDocs(
      root,
      [
        ".trellis/spec/current.md",
        ".trellis/spec/linked.md",
        ".trellis/spec/hard.md",
        ".trellis/spec/big.md",
      ],
      (name) => {
        readNames.push(name);
        return read(name);
      },
      changes,
    );
    expect(readNames).not.toContain("README.md");
    expect(readNames).not.toContain(".trellis/spec/linked.md");
    expect(readNames).not.toContain(".trellis/spec/hard.md");
    expect(readNames).not.toContain(".trellis/spec/big.md");
    expect(changes.get(".trellis/spec/current.md")).toBe(
      "read .heap/workflow.md",
    );
    expect(changes.has("README.md")).toBe(false);
  });
});

describe("historical legacy summary", () => {
  let root: string;
  const file = (name: string): string => path.join(root, name);
  const put = (name: string, text: string): void => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(file(name), text);
  };
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-live-summary-"));
    fs.mkdirSync(file(".heap"));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("separates historical notes from current migration blockers", () => {
    put(
      "README.md",
      [
        "Historically we used .trellis/scripts/task.py.",
        "以前使用 .trellis/spec/old.md。",
        "## History",
        ".trellis/tasks/old was archived.",
      ].join("\n"),
    );
    const warn = vi.fn();
    vi.spyOn(console, "warn").mockImplementation(warn);
    reportLegacyPaths(root);
    expect(warn.mock.calls).toEqual([
      [
        expect.stringMatching(
          /Historical references in current files: 3 line\(s\).*not a migration blocker/,
        ),
      ],
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("old.md");
  });

  it("skips task research notes as non-current entry points", () => {
    put(".heap/tasks/demo/research/note.md", "SECRET .trellis/spec/old.md");
    put(".heap/tasks/demo/prd.md", "current");
    const warn = vi.fn();
    vi.spyOn(console, "warn").mockImplementation(warn);
    reportLegacyPaths(root);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("legacy managed block recognition", () => {
  const legacyAgents = [
    "<!-- TRELLIS:START -->",
    "# Trellis Instructions",
    "",
    "These instructions are for AI assistants working in this project.",
    "",
    "This project is managed by Trellis. The working knowledge you need lives under `.trellis/`:",
    "",
    "- `.trellis/workflow.md` — development phases, when to create tasks, skill routing",
    "- `.trellis/spec/` — package- and layer-scoped coding guidelines (read before writing code in a given layer)",
    "- `.trellis/workspace/` — per-developer journals and session traces",
    "- `.trellis/tasks/` — active and archived tasks (PRDs, research, jsonl context)",
    "",
    "If a Trellis command is available on your platform (e.g. `/trellis:finish-work`, `/trellis:continue`), prefer it over manual steps. Not every platform exposes every command.",
    "",
    "If you're using Codex or another agent-capable tool, additional project-scoped helpers may live in:",
    "- `.agents/skills/` — reusable Trellis skills",
    "- `.codex/agents/` — optional custom subagents",
    "",
    "Managed by Trellis. Edits outside this block are preserved; edits inside may be overwritten by a future `trellis update`.",
    "",
    "<!-- TRELLIS:END -->",
  ].join("\n");

  function planAgents(text: string, receiptHash: string) {
    const files = new Map<string, string>([[".trellis/.version", "0.6.17"]]);
    const hashes: Record<string, string> = {};
    for (const [name, template] of localTemplates()) {
      if (!name.startsWith(".trellis/scripts/")) continue;
      files.set(name, template);
      hashes[name] = computeHash(template);
    }
    hashes["AGENTS.md"] = receiptHash;
    files.set("AGENTS.md", text);
    files.set(receipt, JSON.stringify({ __version: 2, hashes }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const read = (name: string): string | undefined => files.get(name);
    const changes = planMigration("/project", [...files.keys()], read);
    return { changes, warn };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("upgrades an exact legacy block when outside edits make its whole-document receipt stale", () => {
    expect(computeHash(legacyAgents)).toBe(
      "c1f511b1cfc1902f2147da159f09cc51f380b0c9e341cdb3ac5dea5233f3e307",
    );
    expect(computeHash(legacyAgents + "\n")).toBe(
      "6cacfe99748b435d0660c2463c697bc323d53798aecf3492283ca8eac1b29682",
    );
    const text =
      "Prefix rule\n" + legacyAgents + "\n\nSuffix custom instructions";
    const earlier = "Previous prefix\n" + legacyAgents + "\n\nEarlier user instructions";
    const { changes, warn } = planAgents(
      text,
      computeHash(earlier),
    );
    const next = changes.get("AGENTS.md") ?? "";
    expect(next).toMatch(
      /^Prefix rule\n<!-- HEAP:START -->[\s\S]*<!-- HEAP:END -->\n\n\nSuffix custom instructions$/,
    );
    expect(next).toContain(".heap/workspace/");
    expect(next).not.toContain("TRELLIS:START");
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining("Preserved customized block"),
    );
    const hashes = JSON.parse(changes.get(receipt) ?? "{}").hashes;
    const start = next.indexOf("<!-- HEAP:START -->");
    const end = next.indexOf("<!-- HEAP:END -->") + "<!-- HEAP:END -->\n".length;
    expect(hashes["AGENTS.md"]).toBe(computeHash(next.slice(start, end)));
  });

  it("rejects a stale receipt for a nonlegacy managed block", () => {
    const previous = fs.readFileSync(
      path.resolve("test/fixtures/migrate-private/agents-2027-01-02.md"), "utf8",
    );
    expect(() => planAgents(previous + "\nuser suffix", computeHash("unrelated")))
      .toThrow("Unverified template receipt for AGENTS.md");
  });

  it("rejects a modified block even when a forged receipt matches it", () => {
    const modified = legacyAgents.replace(
      "# Trellis Instructions",
      "# Custom Instructions",
    );
    const text = modified + "\nSuffix custom instructions";
    expect(() => planAgents(text, computeHash(text)))
      .toThrow("Modified or unverified managed block in AGENTS.md");
  });

  it("rejects an unknown legacy block even when its receipt matches", () => {
    const text = "<!-- TRELLIS:START -->\nunknown\n<!-- TRELLIS:END -->\nuser suffix";
    expect(() => planAgents(text, computeHash(text)))
      .toThrow("Modified or unverified managed block in AGENTS.md");
  });
});
