# Caller inventory and before-fix evidence

Verified 2026-12-02 on Linux, Node 20.19.2, tmpfs `/tmp`. After a temporary-runtime reset removed the first scratch projects, the pre-change helper was regenerated directly from `git show HEAD:packages/cli/src/utils/atomic-write.ts` and re-exercised; the current log is `/tmp/heap-p1-baseline-dWv8L8/results.log`.

| Caller | Target and consequence |
| --- | --- |
| `utils/file-writer.ts` | New, force-overwritten, and appended managed templates, including mixed/user files such as `AGENTS.md`; executable callers also run `chmod 0755` afterwards. |
| `utils/registry-config.ts` | Existing user-editable `.trellis/config.yaml` when persisting a registry source. |
| `utils/template-hash.ts` | Existing `.trellis/.template-hashes.json` ownership baseline. |
| `utils/ablation-store.ts` | Ablation transaction state outside the project. |
| `commands/ablate.ts` | Mixed managed/user configuration scrubbed as part of a recoverable transaction; a later chmod restores only mode bits, not ACLs. |
| `commands/init.ts` | `writeMonorepoConfig` currently uses an in-place write rather than the helper; it follows symlinks and hard links and can truncate on interruption. |

The separate Python `common.io.write_text_atomic` and its dogfood/template twin are used by task JSON, active session pointers, journals and indexes. Their `mkstemp` replacement can also change mode and file identity; this task's TypeScript helper fix must not be described as fixing those call sites. Other `renameSync` operations in ablation, update and channel implement separate moves or transaction flows, not this helper.

The Python helper was independently exercised before the temporary-runtime reset: replacing a `0640` journal with two hard links produced a `0600` file with one link while the other name retained the old bytes. This confirms the separate limitation; it is not merely inferred from the implementation. The first scratch directory was removed by that reset.

The old helper changed a regular file from `0600` to `0664`; replaced a symlink with a regular file while leaving its referent unchanged; split a two-name hard link, leaving one name with stale bytes; and overwrote a `0444` file. Owner/group could not be varied: `/proc/self/{uid,gid}_map` maps only uid/gid 1000 and `chown` to the supplementary group failed with `EINVAL`.

The baseline log demonstrates a parent default ACL causing a named ACL entry on the replacement even though the original had none and both show mode `0640`. In the first probe `fs.copyFileSync` also dropped an existing named ACL. The mapped uid prevents proving access by a distinct real user; the ACL mutation itself was read with `getfacl`.

The baseline log demonstrates that a pre-existing predictable `.<name>.<pid>.tmp` symlink makes the old helper overwrite the symlink's separate target and then install the symlink as the destination. All files in this reproduction were disposable.

The initial private-directory probe confirmed on this tmpfs that `mkdtemp` yields mode `0700` and masks inherited named ACL entries on the temporary directory; a child still inherits the parent's default ACL. Passing open descriptors to Python 3 and using standard-library `os.listxattr`, `os.getxattr`, and `os.setxattr` worked without running ACL utilities in the application. The sandbox's subprocesses should use ignored stdin: Node's default piped stdin produced an `EPERM` error despite a successful child exit in one probe. The original scratch directory was removed by the runtime reset; final tests exercise these cases again.

On this system `/usr/include/linux/magic.h` assigns the same `0xef53` statfs magic to ext2, ext3, and ext4, so a magic-number gate cannot distinguish those three filesystems. The local `xattr(7)` manual also states that `trusted.*` attributes are visible only with `CAP_SYS_ADMIN`; equality of enumerable attributes therefore does not prove preservation of hidden attributes. Neither ext2/ext3 nor privileged hidden xattrs have been verified here.

## Private-directory replacement follow-up

The earlier private-directory probe did not cover replacing the directory pathname after `mkdtemp`. A same-process simulation renamed the private directory and replaced its path with a symlink to an attacker-controlled directory. The implementation at that time created and wrote the staged file through the replaced pathname, so the simulated attacker directory could read the content and the published mode differed from direct creation. This was a simulation, not proof of cross-user exploitation.

The current implementation opens the private directory, binds staging to that descriptor through `/proc/self/fd` on Linux, and re-verifies directory/file identity before writing. The same simulation now fails closed before content is written, or keeps the write bound to the original directory when replacement happens after verification. Regression tests cover both timings. If `/proc/self/fd` is unavailable, the pathname fallback retains the identity checks but leaves a narrow pathname race; this is documented rather than claimed solved.

## New-file compatibility boundary

New-file creation has no prior access metadata to preserve, so it does not use the replacement allowlist or the Python helper. This keeps fresh initialization working on unverified platforms and filesystems. Existing-file replacement remains restricted to the exercised Linux ext/tmpfs path. A Docker overlay2 probe on `node:20-bookworm-slim` confirmed that fresh init succeeds, update fails closed before changes, and the full replacement path can preserve mode, uid/gid, a named ACL and a user xattr when the allowlist is bypassed; overlay replacement remains disabled pending committed cross-configuration tests. macOS and Windows fresh initialization were not exercised.
