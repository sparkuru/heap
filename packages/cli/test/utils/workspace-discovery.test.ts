import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stringify as stringifyYaml } from "yaml";
import { registerExtension } from "../../src/extensions/registry.js";
import { discoverExtensionWorkspaces } from "../../src/utils/workspace-discovery.js";

const WORKSPACE_PATH = ["project", "modules", "module"];

describe("extension workspace discovery", () => {
  let tempRoot: string;
  let home: string;
  let project: string;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), "heap-workspace-discovery-test-"),
    );
    home = path.join(tempRoot, "home");
    project = path.join(tempRoot, "project");
    fs.mkdirSync(home);
    fs.mkdirSync(project);
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  function registerWorkspace(
    id: string,
    file = "pom.xml",
    elementPath = WORKSPACE_PATH,
  ): string {
    const source = path.join(tempRoot, "extension-" + id);
    const descriptorPath = path.join(source, "workspaces", "modules.json");
    fs.mkdirSync(path.dirname(descriptorPath), { recursive: true });
    fs.writeFileSync(
      path.join(source, "manifest.yaml"),
      stringifyYaml({
        schema: 1,
        id,
        version: "1.0.0",
        description: "Workspace test",
        entries: [
          {
            kind: "workspace",
            id: "modules",
            path: "workspaces/modules.json",
          },
        ],
      }),
    );
    fs.writeFileSync(
      descriptorPath,
      JSON.stringify({
        schema: 1,
        file,
        format: "xml",
        path: elementPath,
      }),
    );
    registerExtension(source, false);
    return "ext:" + id + "/modules";
  }

  function writeWorkspace(modules: string[], namespace = ""): void {
    const moduleXml = modules
      .map((module) => "<module>" + module + "</module>")
      .join("");
    fs.writeFileSync(
      path.join(project, "pom.xml"),
      "<project" +
        namespace +
        "><modules>" +
        moduleXml +
        "</modules></project>",
    );
  }

  function makeModules(...names: string[]): void {
    for (const name of names) {
      fs.mkdirSync(path.join(project, name), { recursive: true });
    }
  }

  it("resolves the explicit file relative to its workspace descriptor and matches implicit discovery", () => {
    const reference = registerWorkspace(
      "modules",
      "build/pom.xml",
      WORKSPACE_PATH,
    );
    const workspaceDirectory = path.join(project, "build", "modules");
    fs.mkdirSync(path.join(workspaceDirectory, "api"), { recursive: true });
    fs.mkdirSync(path.join(workspaceDirectory, "web"), { recursive: true });
    fs.writeFileSync(
      path.join(workspaceDirectory, "api", "package.json"),
      JSON.stringify({ name: "@team/api" }),
    );
    fs.writeFileSync(path.join(workspaceDirectory, "pom.xml"), "");

    const xml =
      '<project xmlns="http://maven.apache.org/POM/4.0.0">' +
      "<modules><module>modules/api</module><module>modules/web</module></modules></project>";
    fs.mkdirSync(path.join(project, "build"), { recursive: true });
    fs.writeFileSync(path.join(project, "build", "pom.xml"), xml);

    const explicit = discoverExtensionWorkspaces(project, reference);
    const implicit = discoverExtensionWorkspaces(project);

    expect(explicit.candidates).toHaveLength(1);
    expect(implicit.candidates.map((candidate) => candidate.reference)).toEqual(
      [reference],
    );
    expect(implicit.candidates[0]?.packages).toEqual(
      explicit.candidates[0]?.packages,
    );
    expect(
      explicit.candidates[0]?.packages.map(({ name, path: packagePath }) => [
        name,
        packagePath,
      ]),
    ).toEqual([
      ["@team/api", "build/modules/api"],
      ["web", "build/modules/web"],
    ]);
    expect(explicit.candidates[0]?.verify()).toBeUndefined();
  });

  it("rejects traversal, absolute, dynamic, missing, and duplicate module paths", () => {
    const reference = registerWorkspace("unsafe");
    const invalidLayouts = [
      ["../outside"],
      ["/outside"],
      ["$" + "PROJECT"],
      ["missing"],
      ["api", "api"],
    ];

    for (const modules of invalidLayouts) {
      writeWorkspace(modules);
      if (modules[0] === "missing") makeModules("api");
      else if (modules.every((module) => module === "api")) makeModules("api");
      expect(() => discoverExtensionWorkspaces(project, reference)).toThrow();
    }
  });

  it("isolates an invalid extension and leaves unmatched automatic discovery silent", () => {
    const brokenReference = registerWorkspace("broken", "broken-pom.xml");
    const healthyReference = registerWorkspace("healthy");
    writeWorkspace(["api"]);
    makeModules("api");
    fs.writeFileSync(
      path.join(project, "broken-pom.xml"),
      "<project><modules><module>missing</module></modules></project>",
    );

    const result = discoverExtensionWorkspaces(project);

    expect(result.candidates.map((candidate) => candidate.reference)).toEqual([
      healthyReference,
    ]);
    expect(result.warnings).toContain(
      "Skipped workspace " +
        brokenReference +
        ": Workspace module directory is missing.",
    );

    fs.writeFileSync(path.join(project, "pom.xml"), "<project />");
    fs.writeFileSync(path.join(project, "broken-pom.xml"), "<project />");
    expect(discoverExtensionWorkspaces(project)).toEqual({
      candidates: [],
      warnings: [],
    });
    expect(() =>
      discoverExtensionWorkspaces(project, healthyReference),
    ).toThrow("did not match this project");
  });

  it("rejects linked module directories without reading their targets", () => {
    const reference = registerWorkspace("linked");
    const outside = path.join(tempRoot, "outside");
    fs.mkdirSync(outside);
    fs.writeFileSync(
      path.join(outside, "package.json"),
      JSON.stringify({ name: "outside-secret" }),
    );
    fs.symlinkSync(outside, path.join(project, "api"), "dir");
    writeWorkspace(["api"]);

    const result = discoverExtensionWorkspaces(project);

    expect(result.candidates).toEqual([]);
    expect(result.warnings).toContain(
      "Skipped workspace " +
        reference +
        ": Workspace paths cannot use symbolic links.",
    );
    expect(() => discoverExtensionWorkspaces(project, reference)).toThrow(
      /symbolic links/,
    );
  });

  it("verify detects a replaced module directory and changed workspace file", () => {
    const reference = registerWorkspace("verify");
    writeWorkspace(["api"]);
    makeModules("api");
    const candidate = discoverExtensionWorkspaces(project, reference)
      .candidates[0];
    if (candidate === undefined) {
      throw new Error("Expected a workspace candidate");
    }
    expect(() => candidate.verify()).not.toThrow();

    fs.renameSync(path.join(project, "api"), path.join(project, "api-old"));
    fs.mkdirSync(path.join(project, "api"));
    expect(() => candidate.verify()).toThrow(/changed/);

    fs.writeFileSync(path.join(project, "pom.xml"), "<project />");
    expect(() => candidate.verify()).toThrow(/changed|did not match/);
  });
});
