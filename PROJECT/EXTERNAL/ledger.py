"""List outstanding workshop loans from a JSON file."""

import json
import sys
from pathlib import Path


def main():
    path = Path(sys.argv[1])
    loans = json.loads(path.read_text(encoding="utf-8"))
    for tool, borrower in sorted(loans.items()):
        print(tool, borrower, sep="\t")


if __name__ == "__main__":
    main()
