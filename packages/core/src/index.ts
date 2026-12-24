// Root barrel — re-exports the channel and task public APIs so callers
// can `import { ... } from "@sparkuru/heap-core"`. Sub-path
// imports (`@sparkuru/heap-core/channel`, `/task`) remain the
// recommended form for tree-shake-friendly consumption.

export * from "./channel/index.js";
export * from "./task/index.js";
