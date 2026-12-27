"""Drive the installer through a real terminal, synchronizing on its output."""

import fcntl
import os
import pty
import select
import struct
import subprocess
import sys
import termios

master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, int(sys.argv[1]), 0, 0))
child = subprocess.Popen(sys.argv[2:], stdin=slave, stdout=slave, stderr=slave)
os.close(slave)


def until(marker):
    output = bytearray()
    while marker not in output:
        if not select.select([master], [], [], 5)[0]:
            raise TimeoutError(marker)
        data = os.read(master, 8192)
        if not data:
            raise EOFError(marker)
        sys.stdout.buffer.write(data)
        output.extend(data)


try:
    until(b"Install directory")
    menu = os.environ.get("DIRECTORY_MENU")
    if not menu:
        os.write(master, b"~/badx\x7f")
        until(b"~/bad")
    if menu:
        directory = os.environ["INSTALL_DIR"].encode() + b"\r"
        if menu == "batch":
            os.write(master, directory + b"\x1b[B\r")
        elif menu == "invalid":
            os.write(master, directory + b"x\r")
            until(b"Invalid choice")
        elif menu == "dumb":
            os.write(master, directory)
            until(b"Choice [1/2]")
            os.write(master, b"n\r")
        else:
            os.write(master, directory)
            until(b"No, keep")
            os.write(master, b"\x1b[B")
            until("❯ No, keep".encode())
            os.write(master, b"\x1b[A\r")
        if menu != "invalid":
            if menu == "dumb":
                until(b"Hosts [keep]")
                os.write(master, b"none\r")
            else:
                until(b"[ ] OpenCode")
                os.write(master, b"\r")
            until(b"Confirm changes?")
            os.write(master, b"\r")
            until(b"Cancelled")
    elif os.environ.get("CANCEL"):
        os.write(master, b"\x03")
        until(b"Cancelled")
    else:
        # Insert in the middle, delete the last character, then edit across wraps.
        if os.environ["TERM"] != "dumb":
            os.write(master, b"\x1b[D\x1b[Dc\x1b[C\x1b[3~")
        os.write(master, b"a" * 80 + b"x\x7f\r")
        if os.environ["TERM"] == "dumb":
            until(b"Hosts [keep]")
            os.write(master, b"none\r")
        else:
            until(b"[ ] OpenCode")
            os.write(master, b"\x1b[B \r")
        until(b"Confirm changes?")
        os.write(master, b"\r")
        until(b"Add to PATH:")
    sys.exit(child.wait(timeout=5))
finally:
    if child.poll() is None:
        child.kill()
        child.wait()
    os.close(master)
