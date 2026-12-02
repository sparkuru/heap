"""Copy and verify Linux extended attributes on inherited file descriptors."""

from __future__ import annotations

import hashlib
import os
import sys

if sys.version_info < (3, 9):
    sys.stderr.write("Python 3.9 or newer is required for metadata preservation\n")
    sys.exit(1)


def read_attributes(fd: int) -> dict[str, bytes]:
    """Read all attributes that the calling process is allowed to enumerate."""
    return {name: os.getxattr(fd, name) for name in os.listxattr(fd)}


def stat_token(stat: os.stat_result) -> tuple[int, ...]:
    """Include inode and change times so reverted concurrent changes fail."""
    return (
        stat.st_dev, stat.st_ino, stat.st_mode, stat.st_uid, stat.st_gid,
        stat.st_nlink, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns,
    )


def sample_attributes(fd: int) -> tuple[os.stat_result, dict[str, bytes]]:
    """Read an attribute set only if the inode stayed stable during sampling."""
    before = os.fstat(fd)
    attributes = read_attributes(fd)
    after = os.fstat(fd)
    if stat_token(before) != stat_token(after):
        raise OSError("file changed while sampling access metadata")
    return after, attributes


def access_fingerprint(stat: os.stat_result, attributes: dict[str, bytes]) -> str:
    """Hash access metadata using sorted, length-delimited names and values."""
    digest = hashlib.sha256()
    for number in (stat.st_uid, stat.st_gid, stat.st_mode & 0o7777, len(attributes)):
        digest.update(number.to_bytes(8, "big"))
    for name in sorted(attributes, key=os.fsencode):
        encoded = os.fsencode(name)
        value = attributes[name]
        digest.update(len(encoded).to_bytes(8, "big"))
        digest.update(encoded)
        digest.update(len(value).to_bytes(8, "big"))
        digest.update(value)
    return digest.hexdigest()


def main() -> int:
    """Fingerprint descriptor 3, or copy its attributes to descriptor 4."""
    try:
        stat, original = sample_attributes(3)
        digest = access_fingerprint(stat, original)
        args = sys.argv[1:]
        if args == ["--fingerprint"]:
            print(digest)
            return 0
        if args and (len(args) != 2 or args[0] != "--expect"):
            raise ValueError("invalid metadata helper arguments")
        if args and args[1] != digest:
            raise OSError("file access metadata changed since it was captured")
        current = read_attributes(4)
        for name in current.keys() - original.keys():
            os.removexattr(4, name)
        for name, value in original.items():
            if current.get(name) != value:
                os.setxattr(4, name, value)
        after_stat, after = sample_attributes(3)
        target_stat, target = sample_attributes(4)
        if (
            after != original
            or stat_token(after_stat) != stat_token(stat)
            or access_fingerprint(after_stat, after) != digest
            or access_fingerprint(target_stat, target) != digest
        ):
            raise OSError("extended attributes changed or could not be preserved")
    except (AttributeError, OSError, ValueError) as error:
        print(f"Cannot copy or verify extended attributes: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
