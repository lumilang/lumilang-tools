#!/usr/bin/env python3
"""ci_hosted: every workflow job runs on a self-hosted pool (display-fleet CI-28).

    python3 ci_hosted.py check [ROOT]   exit 1, naming each `runs-on:` with no self-hosted label
    python3 ci_hosted.py selftest       a hosted label fires; a pool, an exception comment and a fromJSON pool do not

`# hosted-ok: <reason>` on the `runs-on:` line or the line above excepts one job.
"""

from pathlib import Path
import re
import sys


def offences(text: str) -> list[int]:
    lines = text.splitlines()
    bad = []
    for i, line in enumerate(lines):
        if not re.match(r"\s*runs-on:", line):
            continue
        value = line
        for nxt in lines[i + 1 :]:
            if not re.match(r"\s+- ", nxt):
                break
            value += nxt
        excused = "# hosted-ok:" in line or (i > 0 and "# hosted-ok:" in lines[i - 1])
        if "self-hosted" not in value and not excused:
            bad.append(i + 1)
    return bad


def check(root: Path) -> int:
    files = sorted((root / ".github/workflows").glob("*.y*ml"))
    if not files:
        print("ci_hosted: no workflows found", file=sys.stderr)
        return 1
    found = [f"{f}:{n}: runs-on has no self-hosted label (CI-28)" for f in files for n in offences(f.read_text())]
    print("\n".join(found))
    return 1 if found else 0


def selftest() -> int:
    jobs = "jobs:\n  a:\n    {}\n    steps: []\n"
    cases = [
        ("runs-on: ubuntu-latest", 1),
        ("runs-on: [ubuntu-24.04]", 1),
        ("runs-on: ${{ matrix.os }}", 1),
        ("runs-on:\n      - ubuntu-latest", 1),
        ("runs-on: [self-hosted, ha]", 0),
        ("runs-on:\n      - self-hosted\n      - ha", 0),
        ("runs-on: ${{ x && fromJSON('[\"self-hosted\"]') }}", 0),
        ("# hosted-ok: needs a Mac\n    runs-on: macos-latest", 0),
        ("runs-on: ubuntu-latest  # hosted-ok: none", 0),
    ]
    bad = [c for c, want in cases if len(offences(jobs.format(c))) != want]
    print("\n".join(f"ci_hosted selftest: wrong on {c!r}" for c in bad) or "ci_hosted selftest: ok")
    return 1 if bad else 0


def main(argv: list[str]) -> int:
    if argv[1:2] == ["selftest"]:
        return selftest()
    if argv[1:2] == ["check"]:
        return check(Path(argv[2]) if len(argv) > 2 else Path())
    print(__doc__)
    return 0 if argv[1:2] in (["--help"], ["-h"]) else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
