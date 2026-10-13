"""Write corpus.json: the probe's candidate pin maps, board files and touch-bus references, read from display-fleet's
generated probe/main/board_profiles.h, so the fleet API ranks against exactly what the probe ranked against.

    python3 python/build_corpus.py --profiles <display-fleet>/probe/main/board_profiles.h [--source <commit>]
    python3 python/build_corpus.py --check     exit 1 unless corpus.json is probe-corpus v1 as this writes it
"""

import argparse
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "corpus.json")
BUSES = {"BUS_UNKNOWN": "unknown", "BUS_SPI": "spi", "BUS_I80": "i80", "BUS_RGB": "rgb", "BUS_DSI": "dsi"}
STR = r'"((?:[^"\\]|\\.)*)"'


def unescape(s):
    return s.replace('\\"', '"').replace("\\\\", "\\")


def ints(s):
    return [int(x) for x in s.split(",") if x.strip()]


def block(text, name):
    m = re.search(r"static const \w+ " + name + r"\[\] = \{\n(.*?)\n\};", text, re.S)
    if not m:
        sys.exit(f"build_corpus: {name} not found")
    return m.group(1)


def boards(text):
    out = []
    for body in re.findall(r"^    \{\n(.*?)\n    \},?$", block(text, "PROBE_BOARDS"), re.S | re.M):
        f = dict(re.findall(r'\.(\w+) = ("(?:[^"\\]|\\.)*"|\{[^}]*\}|[^,\n]+)', body))
        g = lambda k: f[k].strip()  # noqa: E731
        s = lambda k: unescape(g(k)[1:-1])  # noqa: E731
        lst = lambda k: ints(g(k)[1:-1])  # noqa: E731
        out.append({"id": s("id"), "bus": BUSES[g("bus")], "controller": s("controller"), "w": int(g("width")),
                    "h": int(g("height")), "sig": lst("sig"), "data": lst("data"), "data_width": int(g("data_width")),
                    "touch": lst("touch")})
    return out


def candidates(text):
    row = re.compile(r"^    \{" + STR + ", " + STR + ", " + STR + r", (BUS_\w+), (-?\d+), (-?\d+), \{([^}]*)\}, \{([^}]*)\}, "
                     r"(\d+), \{([^}]*)\}, (true|false), (true|false), (true|false)\},?$")
    out = []
    for line in block(text, "PROBE_CANDIDATES").splitlines():
        m = row.match(line)
        if not m:
            sys.exit(f"build_corpus: unreadable candidate row: {line[:80]}")
        out.append({"id": unescape(m[1]), "aliases": unescape(m[2]), "controller": unescape(m[3]), "bus": BUSES[m[4]],
                    "w": int(m[5]), "h": int(m[6]), "sig": ints(m[7]), "data": ints(m[8]), "data_width": int(m[9])})
    return out


def refs(text):
    row = re.compile(r"^    \{" + STR + ", " + STR + ", " + STR + ", " + STR + r", (-?\d+), (-?\d+)\},?$")
    out = []
    for line in block(text, "PROBE_REF").splitlines():
        m = row.match(line)
        if not m:
            sys.exit(f"build_corpus: unreadable reference row: {line[:80]}")
        out.append({"id": unescape(m[1]), "aliases": unescape(m[2]), "mcu": unescape(m[3]), "touch": unescape(m[4]),
                    "sda": int(m[5]), "scl": int(m[6])})
    return out


def build(text, source):
    c = {"format": "probe-corpus", "v": 1, "source": source, "boards": boards(text), "candidates": candidates(text),
         "refs": refs(text)}
    for name, n in (("PROBE_BOARD_COUNT", len(c["boards"])), ("PROBE_CANDIDATE_COUNT", len(c["candidates"])),
                    ("PROBE_REF_COUNT", len(c["refs"]))):
        want = int(re.search(r"#define " + name + r" (\d+)", text)[1])
        if want != n:
            sys.exit(f"build_corpus: read {n} rows for {name} {want}")
    return c


def dumps(c):
    return json.dumps(c, indent=1, ensure_ascii=False) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--profiles", help="display-fleet probe/main/board_profiles.h")
    ap.add_argument("--source", default=None, help="the display-fleet commit it was read at, recorded in corpus.json")
    ap.add_argument("--check", action="store_true", help="exit 1 unless corpus.json is probe-corpus v1 as this writes it")
    a = ap.parse_args()
    if a.check:
        c = json.load(open(OUT))
        ok = c.get("format") == "probe-corpus" and c.get("v") == 1 and c["candidates"] and dumps(c) == open(OUT).read()
        print("corpus.json ok" if ok else "corpus.json is not probe-corpus v1 as build_corpus.py writes it", file=sys.stderr)
        return 0 if ok else 1
    if not a.profiles:
        ap.error("--profiles is required")
    open(OUT, "w").write(dumps(build(open(a.profiles).read(), a.source)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
