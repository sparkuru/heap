import { describe, expect, it } from "vitest";

import { parseWorkspaceXml } from "../../src/utils/workspace-xml.js";

describe("parseWorkspaceXml", () => {
  it("reads exact-path modules in the root namespace", () => {
    const xml = `<project xmlns="urn:project" xmlns:other="urn:other">
      <modules>
        <module>api</module>
        <other:module>ignored</other:module>
        <module>web</module>
      </modules>
      <other:modules><other:module>ignored</other:module></other:modules>
    </project>`;

    expect(parseWorkspaceXml(xml, ["project", "modules", "module"])).toEqual([
      "api",
      "web",
    ]);
  });

  it("returns an empty list when the exact path is absent", () => {
    const xml =
      "<project><container><modules><module>api</module></modules></container></project>";

    expect(parseWorkspaceXml(xml, ["project", "modules", "module"])).toEqual(
      [],
    );
  });

  it("rejects malformed XML, declarations, entity references, and property expansion", () => {
    const invalid = [
      "<project><modules>",
      '<!DOCTYPE project [<!ENTITY local "api">]><project><modules><module>&local;</module></modules></project>',
      "<project><modules><module>api&amp;web</module></modules></project>",
      "<project><modules><module>${revision}</module></modules></project>",
    ];

    for (const xml of invalid) {
      expect(() =>
        parseWorkspaceXml(xml, ["project", "modules", "module"]),
      ).toThrow();
    }
  });

  it("rejects mixed content, excessive depth, and too many modules", () => {
    const mixed =
      "<project><modules><module>api<name/></module></modules></project>";
    const deep = `${"<n>".repeat(65)}${"</n>".repeat(65)}`;
    const modules = Array.from(
      { length: 257 },
      (_, index) => `<module>p${index}</module>`,
    ).join("");
    const tooMany = `<project><modules>${modules}</modules></project>`;

    expect(() =>
      parseWorkspaceXml(mixed, ["project", "modules", "module"]),
    ).toThrow(/mixed/i);
    expect(() => parseWorkspaceXml(deep, ["n"])).toThrow(/depth/i);
    expect(() =>
      parseWorkspaceXml(tooMany, ["project", "modules", "module"]),
    ).toThrow(/modules/i);
  });
});
