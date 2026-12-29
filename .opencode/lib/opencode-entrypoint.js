/* global process, console */
/**
 * OpenCode 1.2 invokes the default export as a factory, while OpenCode 2
 * requires an object with `id` and `setup`. Select a shape once per host
 * process without changing project configuration when the host is upgraded.
 */
import { execFileSync } from "node:child_process"
import path from "node:path"

let cachedMajor

function hostMajor() {
  if (cachedMajor !== undefined) return cachedMajor

  const override = process.env.HEAP_OPENCODE_MAJOR?.trim() || process.env.TRELLIS_OPENCODE_MAJOR
  if (override === "1" || override === "2") {
    cachedMajor = Number(override)
    return cachedMajor
  }

  // `node --version` and `bun --version` describe the runtime, not an
  // OpenCode installation. Source-hosted launches can use the override.
  const executable = process.execPath
  const isRuntime = /^(?:node|bun|deno)(?:\.exe)?$/i.test(path.basename(executable))
  if (!isRuntime) {
    try {
      const version = execFileSync(executable, ["--version"], {
        encoding: "utf8",
        timeout: 3000,
        maxBuffer: 4096,
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      }).trim()
      const match = /^(?:opencode\s+)?v?([12])\.\d+\.\d+(?:[-+][\da-z.-]+)?$/i.exec(version)
      if (match) {
        cachedMajor = Number(match[1])
        return cachedMajor
      }
    } catch {
      // Preserve the historical v1 entrypoint if the version cannot be read.
    }
  }

  if (!isRuntime || process.versions?.bun || process.env.OPENCODE || process.env.OPENCODE_PRINT_LOGS) {
    console.warn("heap: unable to identify OpenCode version; set HEAP_OPENCODE_MAJOR=1 or 2 if needed.")
  }
  cachedMajor = 1
  return cachedMajor
}

export function selectOpenCodeEntrypoint(plugin) {
  return hostMajor() === 2 ? plugin : plugin.server
}
