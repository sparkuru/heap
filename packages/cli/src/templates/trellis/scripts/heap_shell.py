"""Optional user shell integration, dispatched by the installed runtime."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys

from heap_runtime import binding
from common import project_identity
from common.shell_integration import configure


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="heap shell", allow_abbrev=False,
                                     description="Manage a user RC without requiring project registration. "
                                     "Set HEAP_SHELL_DISABLE=1 to suspend hints.")
    parser.add_argument("action", choices=("install", "update", "doctor", "uninstall", "hint"))
    parser.add_argument("target", nargs="?", choices=("bash", "zsh"))
    parser.add_argument("--shell", choices=("bash", "zsh"))
    args = parser.parse_args(argv)
    if not (sys.flags.isolated and sys.flags.no_site and os.getenv("HEAP_DISTRIBUTION") == "1"):
        raise ValueError("Use the installed Heap distribution")
    if args.action == "hint":
        if os.getenv("HEAP_SHELL_DISABLE") == "1":
            return 0
        try:
            binding("hint")
        except project_identity.ERRORS:
            return 0
        if project_identity.probe(host="shell").status == "private":
            print("[heap private]")
        return 0
    if args.target and args.shell:
        parser.error("Specify the shell only once")
    shell = args.shell or args.target or Path(os.getenv("SHELL", "")).name
    if shell not in ("bash", "zsh"):
        parser.error("Select --shell bash or --shell zsh")
    try:
        result = configure(shell, args.action)
    except project_identity.ERRORS as exc:
        print(f"heap shell: {exc}", file=sys.stderr)
        return 1
    print(f"{shell}: {result}")
    return int(args.action == "doctor" and result != "installed")
