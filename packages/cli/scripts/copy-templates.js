#!/usr/bin/env node

/**
 * Cross-platform script to copy template files to dist/
 *
 * This script copies src/templates/ to dist/templates/ (excluding .ts files).
 *
 * The templates are GENERIC templates for user projects:
 * - src/templates/trellis/ - Workflow scripts and config
 * - src/templates/claude/ - Claude Code commands, agents, hooks
 * - src/templates/opencode/ - OpenCode commands, agents, hooks
 * - src/templates/codex/ - Codex agents, hooks, config
 * - src/templates/copilot/ - GitHub Copilot prompts, agents, hooks
 * - src/templates/dsh/ - DeepSeek Harness guide
 * - src/templates/omp/ - Oh My Pi agents and extension
 * - src/templates/markdown/ - Markdown templates (spec, guides)
 *
 * Do not copy the project's own generated configuration: it may be customized
 * for this repository.
 */

import { cpSync, readdirSync, lstatSync, mkdirSync } from "node:fs";
import { join, extname } from "node:path";

const EXCLUDED_TEMPLATE_ENTRIES = new Set(["__pycache__", ".DS_Store"]);
const EXCLUDED_TEMPLATE_EXTENSIONS = new Set([".pyc", ".pyo", ".ts"]);

function shouldSkipTemplateEntry(entry) {
  return (
    EXCLUDED_TEMPLATE_ENTRIES.has(entry) ||
    EXCLUDED_TEMPLATE_EXTENSIONS.has(extname(entry))
  );
}

/**
 * Recursively copy directory, excluding source and runtime cache artifacts.
 * Python hooks are executed during local tests, so ignored `__pycache__`
 * directories can exist in src/templates; they must not be copied into the npm
 * tarball.
 *
 * @param {string} src - Source directory
 * @param {string} dest - Destination directory
 */
function copyDir(src, dest) {
  mkdirSync(dest, { recursive: true });

  for (const entry of readdirSync(src)) {
    if (shouldSkipTemplateEntry(entry)) {
      continue;
    }

    const srcPath = join(src, entry);
    const destPath = join(dest, entry);
    const stat = lstatSync(srcPath);

    if (stat.isSymbolicLink()) {
      continue;
    }
    if (stat.isDirectory()) {
      copyDir(srcPath, destPath);
    } else if (stat.isFile()) {
      cpSync(srcPath, destPath);
    }
  }
}

// Copy src/templates to dist/templates
copyDir("src/templates", "dist/templates");
console.log("Copied src/templates/ to dist/templates/");

// Copy src/migrations/manifests to dist/migrations/manifests
copyDir("src/migrations/manifests", "dist/migrations/manifests");
console.log("Copied src/migrations/manifests/ to dist/migrations/manifests/");

// Copy official pack catalog when present (marketplace/packs/<id> -> dist/packs/catalog/<id>).
const packsSource = "../../marketplace/packs";
const packsDest = "dist/packs/catalog";
try {
  const stat = lstatSync(packsSource);
  if (stat.isDirectory() && !stat.isSymbolicLink()) {
    copyDir(packsSource, packsDest);
    console.log("Copied marketplace/packs/ to dist/packs/catalog/");
  }
} catch (error) {
  if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
    // No official catalog content yet.
  } else {
    throw error;
  }
}

console.log("Template copy complete.");
