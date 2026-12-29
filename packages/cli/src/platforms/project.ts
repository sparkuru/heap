import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  listExtensionSnapshots,
  readExtensionPlatform,
  validatePlatformDescriptor,
} from "../extensions/registry.js";
import { resolvePackTarget } from "../cli/runtime.js";
import { AI_TOOLS } from "../types/ai-tools.js";
import {
  captureFileAccessSnapshot,
  writeFileAtomic,
  type FileAccessSnapshot,
} from "../utils/atomic-write.js";
import {
  removeFileForRollback,
  restoreRemovedFile,
  closeRemovedFile,
  type RemovedFile,
} from "./removed-file.js";

const RECEIPT = ".heap/project-platforms.json";
const MAX_RECEIPT_BYTES = 1024 * 1024;
const MAX_RECEIPT_ENTRIES = 256;
const RECORD_FIELDS = new Set([
  "id",
  "displayName",
  "configDir",
  "instructions",
  "fingerprint",
  "blockHash",
  "createdDocument",
]);
const REFERENCE =
  /^ext:([A-Za-z0-9][A-Za-z0-9._-]*)\/([A-Za-z0-9][A-Za-z0-9._-]*)$/;
const FINGERPRINT = /^[a-f0-9]{64}$/;
const RESERVED_DIRS = new Set([
  ".git",
  ".heap",
  ".trellis",
  ".agents",
  ".github",
  ".cursor",
  ".windsurf",
  ".gemini",
  ".kiro",
  ".qoder",
  ".codebuddy",
  ".factory",
  ".roo",
  ".trae",
  ".pi",
  ".kimi",
  ...Object.values(AI_TOOLS).map((tool) =>
    tool.configDir.split("/")[0].toLowerCase(),
  ),
]);

interface Descriptor {
  displayName: string;
  configDir: string;
  instructions: string;
}

interface PlatformRecord extends Descriptor {
  id: string;
  fingerprint: string;
  blockHash: string;
  createdDocument?: boolean;
}

interface Receipt {
  schema: 1;
  platforms: PlatformRecord[];
}

interface FileState {
  relative: string;
  bytes: Buffer | null;
  identity?: {
    dev: bigint;
    ino: bigint;
    size: bigint;
    mtimeNs: bigint;
    ctimeNs: bigint;
  };
}

interface Root {
  path: string;
  dev: number;
  ino: number;
}

interface Mutation {
  before: FileState;
  after: FileState;
  previous?: Mutation;
  removed?: RemovedFile;
}

// Track only mutations made by this process. Restoring a later receipt creates
// a new inode; its predecessor may trust that inode only through this chain.
const mutationHeads = new Map<string, WeakRef<Mutation>>();
const mutationCleanup = new FinalizationRegistry<{
  key: string;
  head: WeakRef<Mutation>;
}>(({ key, head }) => {
  if (mutationHeads.get(key) === head) mutationHeads.delete(key);
});

interface CreatedDirectory {
  path: string;
  dev: number;
  ino: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertReference(reference: string): void {
  const match = REFERENCE.exec(reference);
  if (!match || match[1].includes("..") || match[2].includes("..")) {
    throw new Error(
      "Invalid platform reference: expected ext:<bundle>/<entry>.",
    );
  }
}

function assertDescriptor(value: unknown): Descriptor {
  // Receipts are project data, so validate them independently of registration.
  validatePlatformDescriptor(value);
  if (!isObject(value)) throw new Error("Invalid platform descriptor.");
  const { displayName, configDir, instructions } = value;
  if (
    typeof displayName !== "string" ||
    !displayName.trim() ||
    typeof configDir !== "string" ||
    !/^\.[A-Za-z0-9][A-Za-z0-9._-]*$/.test(configDir) ||
    configDir.includes("..") ||
    configDir.endsWith(".") ||
    RESERVED_DIRS.has(configDir.toLowerCase()) ||
    typeof instructions !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/i.test(instructions) ||
    instructions.includes("..") ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(instructions)
  ) {
    throw new Error("Invalid or reserved project platform destination.");
  }
  return { displayName, configDir, instructions };
}

function block(id: string, createdDocument = false): Buffer {
  return Buffer.from(
    (createdDocument ? "" : "\n\n") +
      `<!-- HEAP:PLATFORM:START ${id} -->\n\n` +
      (createdDocument ? "<!-- HEAP:PROJECT-FILE:CREATED -->\n\n" : "") +
      "# Heap project workflow\n\n" +
      "Review and trust the project tooling, then run `./.heap/bin/heap context --mode startup` from the project root. Follow the returned workflow and rules.\n" +
      `<!-- HEAP:PLATFORM:END ${id} -->\n`,
    "utf8",
  );
}

function hash(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function documentPath(descriptor: Descriptor): string {
  return `${descriptor.configDir}/${descriptor.instructions}`;
}

function rootFor(cwd: string): Root {
  const root = fs.realpathSync(cwd);
  const stat = fs.lstatSync(root);
  if (!stat.isDirectory()) throw new Error("Project root is not a directory.");
  return { path: root, dev: stat.dev, ino: stat.ino };
}

function checkRoot(root: Root): void {
  const stat = fs.lstatSync(root.path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.dev !== root.dev ||
    stat.ino !== root.ino
  ) {
    throw new Error("Project root changed during platform operation.");
  }
}

function checkProjectIdentity(root: Root): void {
  if (lstat(checkedPath(root, ".heap/.private"))) {
    throw new Error(
      "Project platform extensions are unavailable in Private mode because they write project files.",
    );
  }
  const target = resolvePackTarget(root.path);
  if (target.status === "private") {
    throw new Error(
      "Project platform extensions are unavailable in Private mode because they write project files.",
    );
  }
  if (fs.realpathSync(target.businessRoot) !== root.path) {
    throw new Error("Run the project platform operation at the project root.");
  }
}

function lstat(file: string): fs.Stats | undefined {
  return fs.lstatSync(file, { throwIfNoEntry: false });
}

// Check every path component, including case aliases and dangling links.
function checkedPath(root: Root, relative: string): string {
  checkRoot(root);
  const parts = relative.split("/");
  if (
    parts.some(
      (part) => !part || part === "." || part === ".." || part.includes("\\"),
    )
  ) {
    throw new Error("Unsafe project platform path.");
  }
  let parent = root.path;
  for (const [index, part] of parts.entries()) {
    const parentStat = lstat(parent);
    if (!parentStat) return path.join(root.path, ...parts);
    if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) {
      throw new Error(`Unsafe platform directory: ${relative}`);
    }
    const key = part.normalize("NFC").toLowerCase();
    if (
      fs
        .readdirSync(parent)
        .some(
          (name) =>
            name !== part && name.normalize("NFC").toLowerCase() === key,
        )
    ) {
      throw new Error(`Case-colliding platform path: ${relative}`);
    }
    parent = path.join(parent, part);
    const stat = lstat(parent);
    if (stat?.isSymbolicLink())
      throw new Error(`Refusing linked platform path: ${relative}`);
    if (stat && index < parts.length - 1 && !stat.isDirectory()) {
      throw new Error(`Platform parent is not a directory: ${relative}`);
    }
  }
  return parent;
}

function readState(root: Root, relative: string): FileState {
  const file = checkedPath(root, relative);
  const stat = lstat(file);
  if (!stat) return { relative, bytes: null };
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error(
      `Refusing non-regular or hard-linked platform file: ${relative}`,
    );
  }
  if (relative === RECEIPT && stat.size > MAX_RECEIPT_BYTES)
    throw new Error("Platform receipt is too large.");
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY |
      (fs.constants.O_NOFOLLOW ?? 0) |
      (fs.constants.O_NONBLOCK ?? 0),
  );
  try {
    const opened = fs.fstatSync(fd, { bigint: true });
    if (
      !opened.isFile() ||
      opened.nlink !== 1n ||
      opened.dev !== BigInt(stat.dev) ||
      opened.ino !== BigInt(stat.ino)
    ) {
      throw new Error(`Platform file changed while reading: ${relative}`);
    }
    if (relative === RECEIPT && opened.size > BigInt(MAX_RECEIPT_BYTES))
      throw new Error("Platform receipt is too large.");
    let bytes: Buffer;
    if (relative === RECEIPT) {
      const bounded = Buffer.alloc(Number(opened.size) + 1);
      let count = 0;
      while (count < bounded.length) {
        const read = fs.readSync(
          fd,
          bounded,
          count,
          bounded.length - count,
          null,
        );
        if (read === 0) break;
        count += read;
      }
      if (count > MAX_RECEIPT_BYTES)
        throw new Error("Platform receipt is too large.");
      if (count !== Number(opened.size))
        throw new Error(`Platform file changed while reading: ${relative}`);
      bytes = bounded.subarray(0, count);
    } else {
      bytes = fs.readFileSync(fd);
    }
    const after = fs.fstatSync(fd, { bigint: true });
    const current = fs.lstatSync(file, { bigint: true });
    if (
      after.dev !== opened.dev ||
      after.ino !== opened.ino ||
      after.size !== opened.size ||
      after.mtimeNs !== opened.mtimeNs ||
      after.ctimeNs !== opened.ctimeNs ||
      current.dev !== opened.dev ||
      current.ino !== opened.ino
    ) {
      throw new Error(`Platform file changed while reading: ${relative}`);
    }
    return {
      relative,
      bytes,
      identity: {
        dev: opened.dev,
        ino: opened.ino,
        size: opened.size,
        mtimeNs: opened.mtimeNs,
        ctimeNs: opened.ctimeNs,
      },
    };
  } finally {
    fs.closeSync(fd);
  }
}

function sameState(left: FileState, right: FileState): boolean {
  if (left.bytes === null || right.bytes === null)
    return left.bytes === right.bytes;
  const a = left.identity;
  const b = right.identity;
  return (
    !!a &&
    !!b &&
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeNs === b.mtimeNs &&
    a.ctimeNs === b.ctimeNs &&
    left.bytes.equals(right.bytes)
  );
}

function verifyState(root: Root, state: FileState): void {
  if (!sameState(state, readState(root, state.relative))) {
    throw new Error(`Platform path changed after preview: ${state.relative}`);
  }
}

function readReceipt(state: FileState): Receipt {
  if (state.bytes === null) return { schema: 1, platforms: [] };
  if (state.bytes.length > MAX_RECEIPT_BYTES)
    throw new Error("Platform receipt is too large.");
  let value: unknown;
  try {
    value = JSON.parse(state.bytes.toString("utf8"));
  } catch {
    throw new Error("Invalid project platform receipt.");
  }
  if (
    !isObject(value) ||
    value.schema !== 1 ||
    !Array.isArray(value.platforms) ||
    value.platforms.length > MAX_RECEIPT_ENTRIES
  ) {
    throw new Error("Invalid project platform receipt.");
  }
  const ids = new Set<string>();
  const destinations = new Set<string>();
  const directories = new Set<string>();
  const platforms = value.platforms.map((item: unknown): PlatformRecord => {
    if (
      !isObject(item) ||
      Object.keys(item).some((key) => !RECORD_FIELDS.has(key)) ||
      typeof item.id !== "string" ||
      typeof item.fingerprint !== "string" ||
      !FINGERPRINT.test(item.fingerprint) ||
      typeof item.blockHash !== "string" ||
      (item.createdDocument !== undefined &&
        typeof item.createdDocument !== "boolean")
    ) {
      throw new Error("Invalid project platform receipt entry.");
    }
    assertReference(item.id);
    const descriptor = assertDescriptor({
      schema: 1,
      displayName: item.displayName,
      configDir: item.configDir,
      instructions: item.instructions,
    });
    if (item.blockHash !== hash(block(item.id, item.createdDocument === true)))
      throw new Error("Invalid project platform block ownership.");
    const destination = documentPath(descriptor).normalize("NFC").toLowerCase();
    const directory = descriptor.configDir.normalize("NFC").toLowerCase();
    const id = item.id.toLowerCase();
    if (
      ids.has(id) ||
      destinations.has(destination) ||
      directories.has(directory)
    )
      throw new Error("Conflicting project platform receipt entries.");
    ids.add(id);
    destinations.add(destination);
    directories.add(directory);
    return {
      id: item.id,
      ...descriptor,
      fingerprint: item.fingerprint,
      blockHash: item.blockHash,
      ...(item.createdDocument === undefined
        ? {}
        : { createdDocument: item.createdDocument }),
    };
  });
  return { schema: 1, platforms };
}

function receiptBytes(receipt: Receipt): Buffer {
  if (receipt.platforms.length > MAX_RECEIPT_ENTRIES)
    throw new Error("Platform receipt exceeds the 256 entry limit.");
  const bytes = Buffer.from(`${JSON.stringify(receipt, null, 2)}\n`, "utf8");
  if (bytes.length > MAX_RECEIPT_BYTES)
    throw new Error("Platform receipt is too large.");
  return bytes;
}

function ownedSpan(
  bytes: Buffer,
  record: PlatformRecord,
): { start: number; end: number } | undefined {
  const expected = block(record.id, record.createdDocument === true);
  const start = bytes.indexOf(expected);
  if (start < 0 || bytes.indexOf(expected, start + 1) !== -1) return undefined;
  const marker = Buffer.from("<!-- HEAP:PLATFORM:");
  const firstMarker = bytes.indexOf(marker);
  const lastMarker = bytes.lastIndexOf(marker);
  if (
    firstMarker !== start + expected.indexOf(marker) ||
    lastMarker !== start + expected.lastIndexOf(marker)
  )
    return undefined;
  return { start, end: start + expected.length };
}

function ensureParents(
  root: Root,
  relative: string,
  created: CreatedDirectory[],
): void {
  const parts = relative.split("/").slice(0, -1);
  for (let index = 0; index < parts.length; index += 1) {
    const partial = parts.slice(0, index + 1).join("/");
    const directory = checkedPath(root, partial);
    if (!lstat(directory)) {
      fs.mkdirSync(directory);
      const stat = fs.lstatSync(directory);
      created.push({ path: directory, dev: stat.dev, ino: stat.ino });
    }
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error(`Unsafe platform directory: ${partial}`);
  }
}

function removeCreatedDirectories(created: CreatedDirectory[]): void {
  for (const directory of [...created].reverse()) {
    try {
      const stat = lstat(directory.path);
      if (
        stat?.isDirectory() &&
        stat.dev === directory.dev &&
        stat.ino === directory.ino &&
        fs.readdirSync(directory.path).length === 0
      ) {
        fs.rmdirSync(directory.path);
      }
    } catch {
      // Preserve anything that cannot be safely identified as ours.
    }
  }
}

function accessFor(
  root: Root,
  state: FileState,
): FileAccessSnapshot | undefined {
  verifyState(root, state);
  if (state.bytes === null) return undefined;
  return captureFileAccessSnapshot(checkedPath(root, state.relative));
}

function mutationKey(root: Root, relative: string): string {
  return `${root.path}\0${root.dev}:${root.ino}\0${relative}`;
}

function setMutationHead(key: string, mutation: Mutation): void {
  const head = new WeakRef(mutation);
  mutationHeads.set(key, head);
  mutationCleanup.register(mutation, { key, head }, mutation);
}

function rememberMutation(root: Root, mutation: Mutation): void {
  const key = mutationKey(root, mutation.before.relative);
  const previous = mutationHeads.get(key)?.deref();
  if (previous && sameState(previous.after, mutation.before))
    mutation.previous = previous;
  setMutationHead(key, mutation);
}

function restoreMutationHead(
  root: Root,
  mutation: Mutation,
  restored: FileState,
): void {
  const key = mutationKey(root, mutation.before.relative);
  if (mutationHeads.get(key)?.deref() !== mutation) return;
  mutationCleanup.unregister(mutation);
  const previous = mutation.previous;
  if (previous && sameState(previous.after, mutation.before)) {
    previous.after = restored;
    setMutationHead(key, previous);
  } else {
    mutationHeads.delete(key);
  }
}

function writeState(
  root: Root,
  before: FileState,
  bytes: Buffer | null,
  access: FileAccessSnapshot | undefined,
  created: CreatedDirectory[],
): Mutation {
  verifyState(root, before);
  ensureParents(root, before.relative, created);
  const file = checkedPath(root, before.relative);
  let removed: RemovedFile | undefined;
  if (bytes === null) {
    if (!access || before.bytes === null)
      throw new Error(
        `Cannot remove missing platform file: ${before.relative}`,
      );
    removed = removeFileForRollback(file, access);
  } else {
    writeFileAtomic(
      file,
      bytes,
      access
        ? {
            requireExisting: true,
            expectedIdentity: access.identity,
            expectedAccessFingerprint: access.fingerprint,
          }
        : { requireMissing: true },
    );
  }
  try {
    const mutation = {
      before,
      after: readState(root, before.relative),
      removed,
    };
    rememberMutation(root, mutation);
    return mutation;
  } catch (error) {
    if (removed) closeRemovedFile(removed);
    throw new Error(
      `Platform file was published but could not be verified; inspect ${before.relative}.`,
      { cause: error },
    );
  }
}

function undo(root: Root, mutations: Mutation[]): void {
  const accesses = new Map<Mutation, FileAccessSnapshot | undefined>();
  for (const mutation of mutations)
    accesses.set(mutation, accessFor(root, mutation.after));
  for (const mutation of [...mutations].reverse()) {
    verifyState(root, mutation.after);
    const file = checkedPath(root, mutation.after.relative);
    if (mutation.before.bytes === null) {
      fs.unlinkSync(file);
    } else if (mutation.after.bytes === null) {
      if (!mutation.removed)
        throw new Error(
          `Cannot restore removed platform file: ${mutation.before.relative}`,
        );
      restoreRemovedFile(file, mutation.before.bytes, mutation.removed, () =>
        verifyState(root, mutation.after),
      );
    } else {
      const access = accesses.get(mutation);
      if (!access)
        throw new Error(
          `Cannot restore missing platform file: ${mutation.before.relative}`,
        );
      writeFileAtomic(file, mutation.before.bytes, {
        requireExisting: true,
        expectedIdentity: access.identity,
        expectedAccessFingerprint: access.fingerprint,
      });
    }
    const restored = readState(root, mutation.before.relative);
    if (
      mutation.before.bytes === null
        ? restored.bytes !== null
        : !restored.bytes?.equals(mutation.before.bytes)
    ) {
      throw new Error(
        `Cannot verify restored platform file: ${mutation.before.relative}`,
      );
    }
    if (mutation.removed) closeRemovedFile(mutation.removed);
    restoreMutationHead(root, mutation, restored);
  }
}

function transact(
  root: Root,
  writes: { before: FileState; bytes: Buffer | null }[],
): { mutations: Mutation[]; created: CreatedDirectory[] } {
  const accesses = writes.map((write) => accessFor(root, write.before));
  const mutations: Mutation[] = [];
  const created: CreatedDirectory[] = [];
  try {
    writes.forEach((write, index) =>
      mutations.push(
        writeState(root, write.before, write.bytes, accesses[index], created),
      ),
    );
    return { mutations, created };
  } catch (error) {
    try {
      undo(root, mutations);
      removeCreatedDirectories(created);
    } catch (rollbackError) {
      throw new Error(
        `Platform operation failed and rollback was incomplete: ${String(rollbackError)}`,
        { cause: error },
      );
    }
    throw error;
  }
}

function selected(reference: string): Descriptor & { fingerprint: string } {
  assertReference(reference);
  const snapshot = readExtensionPlatform(reference);
  if (
    !snapshot ||
    typeof snapshot.fingerprint !== "string" ||
    !FINGERPRINT.test(snapshot.fingerprint)
  ) {
    throw new Error("Invalid platform snapshot fingerprint.");
  }
  const descriptor = assertDescriptor({
    schema: 1,
    displayName: snapshot.displayName,
    configDir: snapshot.configDir,
    instructions: snapshot.instructions,
  });
  return { ...descriptor, fingerprint: snapshot.fingerprint };
}

export function listAvailableProjectPlatforms(): {
  platforms: {
    id: string;
    version: string;
    description: string;
    fingerprint: string;
  }[];
  warnings: string[];
} {
  const listed = listExtensionSnapshots();
  return {
    platforms: listed.extensions.flatMap((extension) =>
      extension.entries
        .filter((entry) => entry.kind === "platform")
        .map((entry) => ({
          id: `ext:${extension.id}/${entry.id}`,
          version: extension.version,
          description: extension.description,
          fingerprint: extension.fingerprint,
        })),
    ),
    warnings: listed.warnings,
  };
}

export function prepareProjectPlatform(
  cwd: string,
  reference: string,
  expectedFingerprint?: string,
): {
  path: string;
  verify(): void;
  apply(): void;
  rollback(): void;
} {
  const root = rootFor(cwd);
  checkProjectIdentity(root);
  const snapshot = selected(reference);
  if (
    expectedFingerprint !== undefined &&
    snapshot.fingerprint !== expectedFingerprint
  ) {
    throw new Error(
      "Platform snapshot changed after selection; preview it again.",
    );
  }
  let receiptState = readState(root, RECEIPT);
  let receipt = readReceipt(receiptState);
  const target = documentPath(snapshot);
  const existing = receipt.platforms.find(
    (record) => record.id.toLowerCase() === reference.toLowerCase(),
  );
  if (
    receipt.platforms.some(
      (record) =>
        record.id.toLowerCase() !== reference.toLowerCase() &&
        (documentPath(record).normalize("NFC").toLowerCase() ===
          target.normalize("NFC").toLowerCase() ||
          record.configDir.normalize("NFC").toLowerCase() ===
            snapshot.configDir.normalize("NFC").toLowerCase()),
    )
  ) {
    throw new Error(
      `Platform destination is owned by another entry: ${target}`,
    );
  }
  if (
    existing &&
    (existing.id !== reference ||
      existing.fingerprint !== snapshot.fingerprint ||
      existing.displayName !== snapshot.displayName ||
      existing.configDir !== snapshot.configDir ||
      existing.instructions !== snapshot.instructions)
  ) {
    throw new Error(
      "Configured platform or its registered version changed; preserve the existing project files.",
    );
  }
  const docState = readState(root, target);
  const original = docState.bytes ?? Buffer.alloc(0);
  if (existing && !ownedSpan(original, existing))
    throw new Error(`Managed platform guidance was modified: ${target}`);
  if (!existing && original.includes(Buffer.from("<!-- HEAP:PLATFORM:"))) {
    throw new Error(
      `Unowned or ambiguous platform guidance already exists: ${target}`,
    );
  }
  const record: PlatformRecord = existing ?? {
    id: reference,
    ...snapshot,
    blockHash: hash(block(reference, docState.bytes === null)),
    createdDocument: docState.bytes === null,
  };
  if (!existing)
    receiptBytes({ schema: 1, platforms: [...receipt.platforms, record] });
  let applied:
    | { mutations: Mutation[]; created: CreatedDirectory[] }
    | undefined;
  const verify = (): void => {
    checkRoot(root);
    checkProjectIdentity(root);
    const current = selected(reference);
    if (
      current.fingerprint !== snapshot.fingerprint ||
      current.displayName !== snapshot.displayName ||
      current.configDir !== snapshot.configDir ||
      current.instructions !== snapshot.instructions
    ) {
      throw new Error("Platform snapshot changed after preview.");
    }
    const currentState = readState(root, RECEIPT);
    if (!sameState(receiptState, currentState)) {
      const currentReceipt = readReceipt(currentState);
      // Several independently previewed init selections may be applied in
      // sequence. Accept only verified additions; never rebase edits, removals
      // or a new owner of this plan's dedicated host directory.
      if (
        currentReceipt.platforms.length <= receipt.platforms.length ||
        receipt.platforms.some(
          (item, index) =>
            JSON.stringify(item) !==
            JSON.stringify(currentReceipt.platforms[index]),
        )
      ) {
        throw new Error(`Platform path changed after preview: ${RECEIPT}`);
      }
      for (const added of currentReceipt.platforms.slice(
        receipt.platforms.length,
      )) {
        const state = readState(root, documentPath(added));
        if (
          added.id.toLowerCase() === reference.toLowerCase() ||
          added.configDir.normalize("NFC").toLowerCase() ===
            snapshot.configDir.normalize("NFC").toLowerCase() ||
          state.bytes === null ||
          !ownedSpan(state.bytes, added)
        ) {
          throw new Error(
            "Conflicting or unverified project platform was added after preview.",
          );
        }
      }
      receiptState = currentState;
      receipt = currentReceipt;
    }
    verifyState(root, docState);
    if (!existing)
      receiptBytes({ schema: 1, platforms: [...receipt.platforms, record] });
  };
  return {
    path: target,
    verify,
    apply(): void {
      if (applied) throw new Error("Project platform was already applied.");
      verify();
      if (existing) {
        applied = { mutations: [], created: [] };
        return;
      }
      applied = transact(root, [
        {
          before: docState,
          bytes: Buffer.concat([
            original,
            block(reference, record.createdDocument === true),
          ]),
        },
        {
          before: receiptState,
          bytes: receiptBytes({
            schema: 1,
            platforms: [...receipt.platforms, record],
          }),
        },
      ]);
    },
    rollback(): void {
      if (!applied) return;
      checkProjectIdentity(root);
      undo(root, applied.mutations);
      removeCreatedDirectories(applied.created);
      applied = undefined;
    },
  };
}

export function listConfiguredProjectPlatforms(cwd: string): {
  id: string;
  displayName: string;
  configDir: string;
  instructions: string;
}[] {
  const root = rootFor(cwd);
  checkProjectIdentity(root);
  const receipt = readReceipt(readState(root, RECEIPT));
  return receipt.platforms.flatMap((record) => {
    const state = readState(root, documentPath(record));
    if (state.bytes === null || !ownedSpan(state.bytes, record)) return [];
    return [
      {
        id: record.id,
        displayName: record.displayName,
        configDir: record.configDir,
        instructions: record.instructions,
      },
    ];
  });
}

export function prepareProjectPlatformRemoval(cwd: string): {
  paths: string[];
  readonly changes: readonly {
    path: string;
    original: Uint8Array;
    content: Uint8Array | null;
  }[];
  apply(): void;
  rollback(): void;
} {
  const root = rootFor(cwd);
  checkProjectIdentity(root);
  const receiptState = readState(root, RECEIPT);
  const receipt = readReceipt(receiptState);
  const writes: { before: FileState; bytes: Buffer | null }[] = [];
  const retained: PlatformRecord[] = [];
  for (const record of receipt.platforms) {
    const state = readState(root, documentPath(record));
    const span =
      state.bytes === null ? undefined : ownedSpan(state.bytes, record);
    if (!span || state.bytes === null) {
      retained.push(record);
      continue;
    }
    const remaining = Buffer.concat([
      state.bytes.subarray(0, span.start),
      state.bytes.subarray(span.end),
    ]);
    writes.push({
      before: state,
      bytes:
        record.createdDocument === true && remaining.length === 0
          ? null
          : remaining,
    });
  }
  if (writes.length > 0)
    writes.push({
      before: receiptState,
      bytes: receiptBytes({ schema: 1, platforms: retained }),
    });
  let applied:
    | { mutations: Mutation[]; created: CreatedDirectory[] }
    | undefined;
  return {
    paths: writes.map((write) => write.before.relative),
    get changes() {
      return writes.map((write) => {
        if (write.before.bytes === null)
          throw new Error(
            `Missing platform preview source: ${write.before.relative}`,
          );
        return {
          path: write.before.relative,
          original: Uint8Array.from(write.before.bytes),
          content: write.bytes === null ? null : Uint8Array.from(write.bytes),
        };
      });
    },
    apply(): void {
      if (applied) throw new Error("Platform removal was already applied.");
      checkProjectIdentity(root);
      verifyState(root, receiptState);
      applied = transact(root, writes);
    },
    rollback(): void {
      if (!applied) return;
      checkProjectIdentity(root);
      undo(root, applied.mutations);
      removeCreatedDirectories(applied.created);
      applied = undefined;
    },
  };
}
