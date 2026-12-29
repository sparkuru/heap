import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const WORKSPACE_XML_SCRIPT = fileURLToPath(
  new URL("../templates/cli-internal/workspace-xml.py", import.meta.url),
);
const MAX_XML_BYTES = 1024 * 1024;
const MAX_OUTPUT_BYTES = 1024 * 1024;
const TIMEOUT_MS = 5_000;

/** Parse literal module text at an exact path in a bounded XML document. */
export function parseWorkspaceXml(
  text: string,
  elementPath: string[],
): string[] {
  if (Buffer.byteLength(text, "utf-8") > MAX_XML_BYTES) {
    throw new Error("workspace XML exceeds the size limit");
  }
  const input = `${JSON.stringify({ text, elementPath })}\n`;
  let result = spawnSync("python3", ["-I", "-S", WORKSPACE_XML_SCRIPT], {
    encoding: "utf-8",
    input,
    maxBuffer: MAX_OUTPUT_BYTES,
    timeout: TIMEOUT_MS,
  });
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
    result = spawnSync("python", ["-I", "-S", WORKSPACE_XML_SCRIPT], {
      encoding: "utf-8",
      input,
      maxBuffer: MAX_OUTPUT_BYTES,
      timeout: TIMEOUT_MS,
    });
  }
  if (result.error || result.status !== 0) {
    const detail = result.error?.message ?? result.stderr.trim();
    throw new Error(
      `workspace XML parser failed: ${detail || `exit ${result.status}`}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    throw new Error("workspace XML parser returned invalid JSON");
  }
  if (
    !Array.isArray(parsed) ||
    parsed.some((module) => typeof module !== "string")
  ) {
    throw new Error("workspace XML parser returned invalid module data");
  }
  return parsed;
}
