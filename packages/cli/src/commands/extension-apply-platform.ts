import { prepareProjectPlatform } from "../platforms/project.js";
import { checkPlatformSparsePaths } from "./init-platforms.js";
import {
  assertExtensionProjectTargetCurrent,
  sanitizeExtensionText,
  type ExtensionProjectTarget,
} from "./extension-apply-common.js";

export function applyExtensionPlatform(
  target: ExtensionProjectTarget,
  reference: string,
): void {
  if (target.status !== "shared") {
    throw new Error(
      "Project-instructions platforms require a Shared Heap project; they are unavailable in Private projects because they write to the business checkout.",
    );
  }

  const prepared = prepareProjectPlatform(target.businessRoot, reference);
  console.log(
    `  Project platform ${sanitizeExtensionText(reference)}: ${sanitizeExtensionText(prepared.path)}`,
  );
  assertExtensionProjectTargetCurrent(target);
  checkPlatformSparsePaths(target.businessRoot, [prepared]);
  prepared.verify();
  assertExtensionProjectTargetCurrent(target);
  checkPlatformSparsePaths(target.businessRoot, [prepared]);
  prepared.apply();
  console.log(
    `  Applied project platform ${sanitizeExtensionText(reference)}.`,
  );
}
