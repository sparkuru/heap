import { describe, expect, it } from "vitest";
import { collectDshTemplates } from "../../src/configurators/dsh.js";
import { collectCodexTemplates } from "../../src/configurators/codex.js";

describe("dsh collectDshTemplates", () => {
  it("writes entry skills under .dsh/skills/ (dsh-native project root)", () => {
    const files = collectDshTemplates();

    // User-invocable entry points (no slash palette → delivered as skills)
    expect(files.has(".dsh/skills/heap-start/SKILL.md")).toBe(true);
    expect(files.has(".dsh/skills/heap-continue/SKILL.md")).toBe(true);
    expect(files.has(".dsh/skills/heap-finish-work/SKILL.md")).toBe(true);

    // Platform-resolved placeholders: get_context.py calls carry --platform dsh
    const start = files.get(".dsh/skills/heap-start/SKILL.md");
    expect(start).toContain("--platform dsh");
    expect(start).toContain("name: heap-start");
    for (const name of ["start", "continue"]) {
      const skill = files.get(`.dsh/skills/heap-${name}/SKILL.md`);
      expect(skill).toContain("heap context show agents --source");
      expect(skill).toContain("./.heap/bin/heap context --mode startup");
    }
  });

  it("renders CMD_REF as bare heap-<name> skill references in entry skills", () => {
    const files = collectDshTemplates();
    const finish = files.get(".dsh/skills/heap-finish-work/SKILL.md");
    // `{{CMD_REF:finish-work}}` → `` `heap-finish-work` `` (dsh loads
    // skills by name through its skill-loader tool)
    expect(finish).toContain("`heap-finish-work`");
  });

  it("writes workflow + bundled skills to the shared .agents/skills/ root only", () => {
    const files = collectDshTemplates();
    expect(files.has(".agents/skills/heap-check/SKILL.md")).toBe(true);
    expect(files.has(".agents/skills/heap-before-dev/SKILL.md")).toBe(true);
    expect(files.has(".agents/skills/heap-meta/SKILL.md")).toBe(true);
    // Command-as-skill files stay dsh-private (Codex owns the shared
    // heap-start/continue/finish-work fallback copies).
    expect(files.has(".agents/skills/heap-start/SKILL.md")).toBe(false);
    expect(files.has(".agents/skills/heap-finish-work/SKILL.md")).toBe(
      false,
    );
  });

  it("renders .agents/skills/ files byte-identically to Codex shared writes", () => {
    const dshFiles = collectDshTemplates();
    const codexFiles = collectCodexTemplates();
    for (const [key, content] of dshFiles) {
      if (!key.startsWith(".agents/skills/")) continue;
      expect(
        codexFiles.get(key),
        `${key} must be byte-identical to Codex shared-skill write`,
      ).toBe(content);
    }
  });

  it("ships an operator guide and no hooks/settings files", () => {
    const files = collectDshTemplates();
    expect(files.get(".dsh/DSH.md")).toContain("heap init --dsh");
    for (const key of files.keys()) {
      expect(key.startsWith(".dsh/hooks")).toBe(false);
      expect(key).not.toBe(".dsh/settings.json");
      expect(key).not.toBe(".dsh/config.toml");
    }
  });
});
