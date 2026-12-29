import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const detectExtensionSpecs = vi.hoisted(() => vi.fn());
const prompt = vi.hoisted(() => vi.fn());
vi.mock("../../src/utils/detector-evidence.js", () => ({
  detectExtensionSpecs,
}));
vi.mock("inquirer", () => ({ default: { prompt } }));
vi.mock("figlet", () => ({
  default: { textSync: vi.fn(() => "HEAP") },
}));
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execSync: vi.fn().mockImplementation((cmd: string) => {
    const python = process.platform === "win32" ? "python" : "python3";
    return cmd === `${python} --version` ? "Python 3.11.12" : "";
  }),
}));

import { init } from "../../src/commands/init.js";
import { resolvePrivateAssets } from "../../src/commands/private-assets.js";
import { listExtensionSpecTemplates } from "../../src/commands/init-extension-specs.js";
import { registerExtension } from "../../src/extensions/registry.js";

interface PromptQuestion {
  message?: string;
  name?: string;
  default?: string;
  choices?: { name?: string; value?: string }[];
}

const evidence =
  "ext:heap-flutter/detector → pubspec.yaml (dependencies.flutter.sdk)";

function writeSpecExtension(root: string): string {
  const dir = path.join(root, "heap-flutter-1.0.0");
  fs.mkdirSync(path.join(dir, "specs"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "manifest.yaml"),
    [
      "schema: 1",
      "id: heap-flutter",
      "version: 1.0.0",
      "description: Flutter project guidance",
      "entries:",
      "  - kind: spec",
      "    id: backend",
      "    path: specs/backend.yaml",
      "",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(dir, "specs/backend.yaml"),
    "schema: 1\nfiles: [backend/index.md]\n",
  );
  fs.mkdirSync(path.join(dir, "specs/backend"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "specs/backend/index.md"),
    "# Flutter backend\n",
  );
  return dir;
}

async function withInteractiveTTY<T>(run: () => Promise<T>): Promise<T> {
  const stdin = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  const stdout = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
  Object.defineProperty(process.stdin, "isTTY", {
    configurable: true,
    value: true,
  });
  Object.defineProperty(process.stdout, "isTTY", {
    configurable: true,
    value: true,
  });
  try {
    return await run();
  } finally {
    if (stdin) Object.defineProperty(process.stdin, "isTTY", stdin);
    else Reflect.deleteProperty(process.stdin, "isTTY");
    if (stdout) Object.defineProperty(process.stdout, "isTTY", stdout);
    else Reflect.deleteProperty(process.stdout, "isTTY");
  }
}

function selectSuggestedSpec(): ReturnType<typeof listExtensionSpecTemplates> {
  const listing = listExtensionSpecTemplates();
  const target = listing.templates.find(
    (template) => template.reference === "ext:heap-flutter/backend",
  );
  if (!target) throw new Error("Fixture Spec extension was not listed");
  detectExtensionSpecs.mockReturnValue({
    matches: [
      {
        reference: target.reference,
        fingerprint: target.fingerprint,
        evidence: [evidence],
      },
    ],
    warnings: [],
  });
  return listing;
}

describe("init detector suggestions", () => {
  let root: string;
  let home: string;
  let sources: string;
  let project: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "heap-init-detector-"));
    home = path.join(root, "home");
    sources = path.join(root, "sources");
    project = path.join(root, "project");
    fs.mkdirSync(home);
    fs.mkdirSync(sources);
    fs.mkdirSync(project);
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    vi.stubEnv("GIT_CONFIG_GLOBAL", os.devNull);
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
    vi.stubGlobal("fetch", vi.fn());
    vi.spyOn(process, "cwd").mockReturnValue(project);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    prompt.mockReset();
    detectExtensionSpecs.mockReset().mockReturnValue({
      matches: [],
      warnings: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("shows matching evidence in the first Shared Spec menu and keeps builtin focused", async () => {
    registerExtension(writeSpecExtension(sources), false);
    selectSuggestedSpec();
    let specQuestion: PromptQuestion | undefined;
    prompt.mockImplementation((questions: PromptQuestion[]) => {
      const question = questions[0];
      if (question?.name === "tools") return Promise.resolve({ tools: [] });
      if (question?.message?.includes("Workflow"))
        return Promise.resolve({ choice: "native" });
      if (question?.message?.includes("guidelines (Spec) start")) {
        specQuestion = question;
        return Promise.resolve({ choice: "builtin" });
      }
      if (question?.message?.startsWith("Optional pack"))
        return Promise.resolve({ source: "__skip__" });
      throw new Error(`Unexpected prompt: ${question?.message ?? "unknown"}`);
    });

    await withInteractiveTTY(() => init({ coreOnly: true, user: "alice" }));

    expect(detectExtensionSpecs).toHaveBeenCalledTimes(1);
    expect(detectExtensionSpecs).toHaveBeenCalledWith(project);
    expect(specQuestion?.default).toBe("builtin");
    const suggestedChoice = specQuestion?.choices?.find(
      (choice) => choice.value === "ext:heap-flutter/backend",
    );
    expect(suggestedChoice?.name).toContain(evidence);
  });

  it("shows evidence in the Private total menu but not package menus", async () => {
    registerExtension(writeSpecExtension(sources), false);
    const listing = selectSuggestedSpec();
    for (const [name, directory] of [
      ["api", "packages/api"],
      ["web", "packages/web"],
    ]) {
      const packageRoot = path.join(project, directory);
      fs.mkdirSync(packageRoot, { recursive: true });
      fs.writeFileSync(
        path.join(packageRoot, "package.json"),
        JSON.stringify({ name }),
      );
      fs.writeFileSync(path.join(packageRoot, "pubspec.yaml"), "name: app\n");
    }
    fs.writeFileSync(
      path.join(project, "pnpm-workspace.yaml"),
      "packages:\n  - packages/*\n",
    );
    let totalQuestion: PromptQuestion | undefined;
    const packageQuestions: PromptQuestion[] = [];
    prompt.mockImplementation((questions: PromptQuestion[]) => {
      const question = questions[0];
      if (question?.message?.includes("guidelines (Spec) start")) {
        totalQuestion = question;
        return Promise.resolve({ choice: "packages" });
      }
      if (question?.message?.startsWith("Spec setup for ")) {
        packageQuestions.push(question);
        return Promise.resolve({ choice: "builtin" });
      }
      throw new Error(`Unexpected prompt: ${question?.message ?? "unknown"}`);
    });

    await resolvePrivateAssets({ workflow: "native", monorepo: true }, true, {
      cwd: project,
      first: true,
    });

    expect(detectExtensionSpecs).toHaveBeenCalledTimes(1);
    expect(detectExtensionSpecs).toHaveBeenCalledWith(project);
    expect(
      totalQuestion?.choices?.find(
        (choice) => choice.value === "ext:heap-flutter/backend",
      )?.name,
    ).toContain(evidence);
    expect(listing.templates).toHaveLength(1);
    expect(packageQuestions).toHaveLength(2);
    expect(
      packageQuestions.flatMap((question) => question.choices ?? []).join(" "),
    ).not.toContain(evidence);
  });

  it("does not scan for noninteractive, explicit, or reentry selections", async () => {
    prompt.mockResolvedValue({ choice: "empty" });
    await resolvePrivateAssets({ workflow: "native", emptySpec: true }, false, {
      cwd: project,
      first: true,
    });
    await resolvePrivateAssets({ workflow: "native" }, true, {
      cwd: project,
      first: false,
    });
    expect(detectExtensionSpecs).not.toHaveBeenCalled();

    await withInteractiveTTY(() =>
      init({ yes: true, coreOnly: true, user: "alice" }),
    );
    expect(detectExtensionSpecs).not.toHaveBeenCalled();
  });
});
