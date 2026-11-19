"""The Python x Pillow matrix, and the Pillow range it supports, from matrix.json (the one place either is written).

    python matrix.py             the GitHub Actions matrix, JSON: {"include": [{"python", "pillow", "why"}, ...]}
    python matrix.py --range     the requirement the matrix supports: Pillow>=<oldest tested>,<<next major after the newest tested>

pyproject.toml's dependency is held to --range by test_matrix.py; a range is claimed only where this matrix has run it.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def entries() -> list[dict]:
    return json.loads((HERE / "matrix.json").read_text())["entries"]


def version(v: str) -> tuple[int, ...]:
    return tuple(int(p) for p in v.split("."))


def requirement() -> str:
    pinned = [version(e["pillow"]) for e in entries() if e["pillow"] != "latest"]
    low, high = min(pinned), max(pinned)
    return f"Pillow>={'.'.join(map(str, low))},<{high[0] + 1}"


def main(argv: list[str]) -> int:
    if argv == ["--range"]:
        print(requirement())
    elif not argv:
        print(json.dumps({"include": entries()}))
    else:
        print(__doc__, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
