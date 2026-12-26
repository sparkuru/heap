import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { vi } from "vitest";

export interface TmpEnv {
  tmpDir: string;
  projectDir: string;
  cleanup(): void;
}

export function setupChannelTmp(): TmpEnv {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-core-test-"));
  const projectDir = path.join(tmpDir, "project");
  fs.mkdirSync(projectDir);
  vi.stubEnv("HEAP_CHANNEL_ROOT", undefined);
  vi.stubEnv("HEAP_CHANNEL_PROJECT", undefined);
  process.env.TRELLIS_CHANNEL_ROOT = path.join(tmpDir, "channels");
  delete process.env.TRELLIS_CHANNEL_PROJECT;
  return {
    tmpDir,
    projectDir,
    cleanup: () => {
      vi.unstubAllEnvs();
      delete process.env.TRELLIS_CHANNEL_ROOT;
      delete process.env.TRELLIS_CHANNEL_PROJECT;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}
