/**
 * Integration check for ext: Pack sources using the real personal extension
 * store in an isolated HOME. The source is removed after registration so the
 * Pack must resolve entirely from the registered snapshot.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import { registerExtension } from "../../src/extensions/registry.js";
import {
  registerPackCommands,
  resolvePackSource,
} from "../../src/commands/pack.js";

function writeExtensionSource(root: string): string {
  const dir = path.join(root, "heap-rust-source");
  const packDir = path.join(dir, "packs", "rust-guide");
  fs.mkdirSync(packDir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "manifest.yaml"),
    stringifyYaml({
      schema: 1,
      id: "heap-rust",
      version: "1.0.0",
      description: "Rust project guidance",
      entries: [
        { kind: "pack", id: "rust-guide", path: "packs/rust-guide/pack.yaml" },
      ],
    }),
  );
  fs.writeFileSync(
    path.join(packDir, "pack.yaml"),
    stringifyYaml({
      schema: 1,
      id: "rust-guide",
      version: "1.0.0",
      description: "Rust guidance pack",
      workflow: "workflow.md",
      capabilities: [],
      files: ["notes.md"],
    }),
  );
  fs.writeFileSync(path.join(packDir, "workflow.md"), "# Rust workflow\n");
  fs.writeFileSync(path.join(packDir, "notes.md"), "# Rust notes\n");
  return dir;
}

describe("extension Pack source integration", () => {
  const originalHome = process.env.HOME;
  let root: string;
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-pack-ext-int-"));
    const home = path.join(root, "home");
    fs.mkdirSync(home);
    process.env.HOME = home;
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.exitCode = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("resolves and lists a registered Pack offline after removing its source", async () => {
    const source = writeExtensionSource(root);
    registerExtension(source, false);
    fs.rmSync(source, { recursive: true, force: true });

    const resolved = resolvePackSource(
      "ext:heap-rust/rust-guide",
      path.join(root, "project"),
    );
    expect(resolved.origin).toBe("extension");
    expect(resolved.displaySource).toBe("ext:heap-rust/rust-guide");
    expect(resolved.extensionFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(resolved.pack).toEqual({
      manifest: {
        schema: 1,
        id: "rust-guide",
        version: "1.0.0",
        description: "Rust guidance pack",
        workflow: "workflow.md",
        capabilities: [],
        files: ["notes.md"],
      },
      documents: {
        "workflow.md": "# Rust workflow\n",
        "notes.md": "# Rust notes\n",
      },
    });
    expect(
      fs.existsSync(path.join(os.homedir(), ".heap", "extensions", "packs")),
    ).toBe(false);

    const program = new Command();
    program.exitOverride();
    registerPackCommands(program);
    await program.parseAsync(["pack", "list"], { from: "user" });
    const output = logSpy.mock.calls
      .map((call) => call.map(String).join(" "))
      .join("\n");
    expect(output).toContain("Extensions:");
    expect(output).toContain(
      "ext:heap-rust/rust-guide@1.0.0 — Rust project guidance",
    );
    expect(process.exitCode).toBeUndefined();
  });
});
