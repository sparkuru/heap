import fs from "node:fs";

// Freeze the last pre-startup template. The namespace change in 519a7491
// touched only these delimiters and command prefixes from 0e89ef4d.
export const previousHeapAgents = fs.readFileSync(
  new URL("./heap-519a7491-agents.md", import.meta.url),
  "utf8",
);
export const legacyHeapAgents = previousHeapAgents
  .replaceAll("HEAP:", "TRELLIS:")
  .replaceAll("/heap:", "/trellis:");
