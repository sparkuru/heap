import { createArchiveCapability } from "./capability-archive.js";
import { createGstackCapability } from "./capability-gstack.js";
import type { CapabilityAdapter, ProbeResult } from "./capability-common.js";

export type { ProbeResult } from "./capability-common.js";

const AWESOME_DESIGN_MD_COMMIT = "990a5dcc995de6690a4af28ad65c2cad0b2eb475";
const IMPECCABLE_COMMIT = "4216d6b1d942f86182a098b63badabaff4019138";
const UI_UX_PRO_MAX_COMMIT = "336a501bafa5d34c3d91f39b45d35636d410252b";

import { capabilityDir } from "./capability-common.js";

const adapters: readonly CapabilityAdapter[] = [
  createArchiveCapability({
    id: "awesome-design-md",
    version: AWESOME_DESIGN_MD_COMMIT,
    source: "https://github.com/VoltAgent/awesome-design-md",
    archiveUrl: `https://codeload.github.com/VoltAgent/awesome-design-md/tar.gz/${AWESOME_DESIGN_MD_COMMIT}`,
    archiveSha256:
      "94646e0f330f67cc4d02c16cbcc3b4ae27eb88f152a6719f2bd3e1ae238a2a5a",
    requiredPaths: ["design-md"],
    target: () =>
      `${capabilityDir("awesome-design-md", AWESOME_DESIGN_MD_COMMIT)} (design-md/ references; read selected DESIGN.md on demand)`,
    detail: (root) =>
      `awesome-design-md ready. Source: https://github.com/VoltAgent/awesome-design-md@${AWESOME_DESIGN_MD_COMMIT}. ` +
      `Design references: ${root}/design-md (pick one design-md/<site>/DESIGN.md as needed; keep LICENSE).`,
  }),
  createArchiveCapability({
    id: "ui-ux-pro-max",
    version: UI_UX_PRO_MAX_COMMIT,
    source: "https://github.com/nextlevelbuilder/ui-ux-pro-max-skill",
    archiveUrl: `https://codeload.github.com/nextlevelbuilder/ui-ux-pro-max-skill/tar.gz/${UI_UX_PRO_MAX_COMMIT}`,
    archiveSha256:
      "584ffa2f57106cabd1446591efe4961daf6c9f8f977ad7c52148e9dd306d5fb4",
    requiredPaths: ["src/ui-ux-pro-max/scripts/search.py"],
    target: () =>
      `${capabilityDir("ui-ux-pro-max", UI_UX_PRO_MAX_COMMIT)} (src/ui-ux-pro-max/scripts/search.py; non-persistent design-system query)`,
    detail: (root) => {
      const script = `${root}/src/ui-ux-pro-max/scripts/search.py`;
      return (
        `ui-ux-pro-max ready. Source: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill@${UI_UX_PRO_MAX_COMMIT}. ` +
        `Search script: ${script}. ` +
        `Example (non-persistent): python3 ${script} "<query>" --design-system -p "<Project>" (avoid --persist to prevent duplicate design-system files).`
      );
    },
  }),
  createArchiveCapability({
    id: "impeccable",
    version: IMPECCABLE_COMMIT,
    source: "https://github.com/pbakaus/impeccable",
    archiveUrl: `https://codeload.github.com/pbakaus/impeccable/tar.gz/${IMPECCABLE_COMMIT}`,
    archiveSha256:
      "d0244b6d58d38f0e0a12f6cc129d6d879946c78084bea8ccc268a1b60f670349",
    requiredPaths: [
      ".agents/skills/impeccable/SKILL.md",
      ".agents/skills/impeccable/reference",
    ],
    target: () =>
      `${capabilityDir("impeccable", IMPECCABLE_COMMIT)} (.agents/skills/impeccable; read SKILL.md/reference on demand)`,
    detail: (root) =>
      `impeccable ready. Source: https://github.com/pbakaus/impeccable@${IMPECCABLE_COMMIT}. ` +
      `Skill: ${root}/.agents/skills/impeccable/SKILL.md (references: ${root}/.agents/skills/impeccable/reference).`,
  }),
  createGstackCapability(),
];

const adaptersById = new Map<string, CapabilityAdapter>(
  adapters.map((adapter) => [adapter.id, adapter]),
);

export const capabilityIds: readonly string[] = Object.freeze(
  adapters.map((adapter) => adapter.id),
);

function getAdapter(id: string): CapabilityAdapter {
  const adapter = adaptersById.get(id);
  if (!adapter) {
    const known = capabilityIds.join(", ");
    throw new Error(`Unknown capability id: ${id}. Known ids: ${known}`);
  }
  return adapter;
}

export function describeCapability(id: string): {
  version: string;
  source: string;
  target: string;
} {
  const adapter = getAdapter(id);
  return {
    version: adapter.version,
    source: adapter.source,
    target: adapter.target,
  };
}

export async function probeCapability(id: string): Promise<ProbeResult> {
  const adapter = getAdapter(id);
  return await adapter.probe();
}

export async function installCapability(id: string): Promise<void> {
  const adapter = getAdapter(id);
  await adapter.install();
}
