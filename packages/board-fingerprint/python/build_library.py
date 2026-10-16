"""Build library.json from library/samples/*.json and library/catalogue.json (probe/FINGERPRINT.md §3, HW-36).

    python3 python/build_library.py                      write library.json
    python3 python/build_library.py --check              exit 1 unless library.json is what this writes
    python3 python/build_library.py --boards <dir>       first rebuild catalogue.json from <dir>/*.yml and
                                                         <dir>/reference (corpus.yaml and boards/<id>.yaml) (needs PyYAML)
    python3 python/build_library.py --promoted <export>  first add the promoted clusters of a service export as samples

The package never reaches into another repository or the network: what it reads is passed by path.
@req HW-36
"""

import argparse
import hashlib
import json
import math
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import board_fingerprint as bf  # noqa: E402
from corpus_boards import load_boards  # noqa: E402

ROOT = os.path.dirname(HERE)
LIB = os.path.join(ROOT, "library")
SAMPLES = os.path.join(LIB, "samples")
OUT = os.path.join(ROOT, "library.json")
SAMPLE_KEYS = ["board", "sample", "unit", "prov", "fp"]  # a sample may add `scan`; library.json leaves it out
ORIGINS = ["bench", "confirmed"]
EPD = re.compile(r"^(EPD|SSD16|SSD1675|SSD1677|SSD1619|SSD1608|UC81|IL03|IL38|IT8951|JD79|GDE)", re.I)
MONO = {"SSD1306", "SH1106", "SH1107", "SSD1309", "ST7567"}


def dumps(x):
    return json.dumps(x, indent=1, ensure_ascii=False, sort_keys=False) + "\n"


def load_samples():
    out, problems = [], []
    for f in sorted(os.listdir(SAMPLES)):
        if not f.endswith(".json"):
            continue
        s = json.load(open(os.path.join(SAMPLES, f)))
        if list(s) not in (SAMPLE_KEYS, SAMPLE_KEYS + ["scan"]):
            problems.append(f"{f}: keys must be {SAMPLE_KEYS}, then optionally scan")
            continue
        for sweep, sc in (s.get("scan") or {}).items():
            bad = bf.check_scan(sc) if sc.get("sweep") == sweep else ["scan:sweep"]
            if bad:
                problems.append(f"{f}: scan.{sweep}: {bad}")
        if f != f"{s['board'].replace(':', '_')}--{s['sample']}.json":
            problems.append(f"{f}: file name must be <board>--<sample>.json")
        if s["prov"].get("origin") not in ORIGINS:
            problems.append(f"{f}: prov.origin must be one of {ORIGINS}")
        if not re.fullmatch(r"u[0-9]+", s["unit"] or ""):
            problems.append(f"{f}: unit must be an opaque label u<n>")
        p = bf.parse_record(s["fp"])
        if not p["ok"]:
            problems.append(f"{f}: {p['errors']}")
        out.append(s)
    return out, problems


def build(samples, catalogue, version):
    boards = {}
    for s in samples:
        boards.setdefault(s["board"], {"samples": []})["samples"].append(
            {"sample": s["sample"], "unit": s["unit"], "prov": s["prov"], "fp": s["fp"]})
    boards = {k: boards[k] for k in sorted(boards)}
    body = {"version": version, "boards": boards, "catalogue": catalogue}
    sha = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    return {"format": "board-fingerprint-library", "v": 1, "version": version, "sha256": sha, "boards": boards,
            "catalogue": catalogue}


# ------------------------------------------------------------------------------------------------- the catalogue

RESISTIVE = re.compile(r"XPT2046|STMPE610|ADS7846|TSC2046|NS2009|resistive", re.I)
ROUND_CTL = {"GC9A01", "SPD2010"}
KNOWN = json.load(open(os.path.join(LIB, "attributes.json")))


def diagonal(bid, stated=None):
    """Inches: the board file's, the product table's (library/attributes.json), or parsed from a Sunton/Guition or
    x_y-style name; else None."""
    if isinstance(stated, (int, float)):
        return float(stated)
    if bid in KNOWN["diag_in"]:
        return KNOWN["diag_in"][bid]
    m = re.search(r"(\d{4})[sa](\d{3})", bid)  # Sunton/Guition ESP32-WWHHsDDD: DDD = inches x 10 (012 = 1.28)
    if m:
        d = m.group(2)
        return 1.28 if d == "012" else 5.0 if d == "550" else int(d) / 10
    m = re.search(r"jc\d{4}w\d(\d{2})", bid)  # Guition JCWWHHWxDD: DD = inches x 10
    if m:
        return int(m.group(1)) / 10
    m = re.search(r"(?:lcd|amoled|tft)_?(\d)[_p](\d{1,2})(?!\d)", bid) or re.search(r"lcd(\d)p(\d)", bid)
    if m:
        return float(f"{m.group(1)}.{m.group(2)}")
    m = re.search(r"lcd_?(\d)(\d{1,2})(?!\d)", bid)
    if m:
        return float(f"{m.group(1)}.{m.group(2)}")
    m = re.search(r"(?:touch_lcd|touchlcd)_?(\d)(?![\d_p])", bid)
    return float(m.group(1)) if m else None


def _attrs(bid, names, panel, touch, stated_diag=None, stated_shape=None, stated_source=None):
    """Shape, technology, touch, diagonal and resolution a person could answer about this board, or None each."""
    ctl = panel.get("controller")
    ctls = [c for c in (ctl if isinstance(ctl, list) else [ctl]) if isinstance(c, str)]
    c0 = ctls[0].split()[0].upper() if ctls else None
    w, h = panel.get("width"), panel.get("height")
    res = (w, h) if isinstance(w, int) and isinstance(h, int) else None
    shape = stated_shape if stated_shape == "round" else None
    if shape is None and (c0 in ROUND_CTL or "round" in names or bid in KNOWN["round"]):
        shape = "round"
    elif shape is None and res:
        shape = "square" if w == h else "rect"
    tech = None
    if c0:
        tech = "epaper" if EPD.match(c0) else "mono" if c0 in MONO else "colour"
    elif panel.get("bus") in ("rgb", "mipi_dsi", "qspi", "i80") or panel.get("interface") in ("rgb", "mipi_dsi", "qspi", "i80"):
        tech = "colour"
    if not touch:
        has_touch = False
    else:
        tc = str(touch.get("controller") or touch.get("type") or "")
        has_touch = None if "-or-" in tc or not tc else True
    attrs = {"shape": shape, "tech": tech, "diag_in": diagonal(bid, stated_diag), "touch": has_touch,
             "res": f"{max(res)}x{min(res)}" if res else None}
    if stated_source in ("declared", "spec", "computed", "name"):
        attrs["diag_src"] = stated_source  # how the diagonal was found; shown in the explain output, never weighed
    return attrs


def catalogue_from(boards_dir):
    import yaml  # dev-time only: the runtime twin is pure stdlib

    out, seen = [], set()
    for f in sorted(os.listdir(boards_dir)):
        if not f.endswith(".yml"):
            continue
        b = yaml.safe_load(open(os.path.join(boards_dir, f))) or {}
        if not b.get("id"):
            continue  # an inert board file is deliberately not in play
        panel = b.get("panel") or {}
        mcu = b.get("mcu") or {}
        names = " ".join([b["id"], str(b.get("name") or "")]).lower()
        out.append({"id": b["id"], "chip": mcu.get("chip"), "vendor": b.get("vendor"), "name": b.get("name"),
                    "sku": b.get("sku"),
                    "attrs": _attrs(b["id"], names, panel, b.get("touch"), b.get("diagonal_inch"), panel.get("shape"), b.get("diagonal_source"))})
        seen.add(b["id"])
    corpus = load_boards(os.path.join(boards_dir, "reference"))
    for b in corpus:
        if b["id"] in seen:
            continue
        seen.add(b["id"])
        aliases = b.get("aliases") or []
        names = " ".join([b["id"]] + [str(x) for x in aliases]).lower()
        out.append({"id": f"corpus:{b['id']}", "chip": b.get("mcu") if b.get("mcu") in bf.CHIPS else None,
                    "vendor": b.get("vendor"), "name": aliases[0] if aliases else None, "sku": None,
                    "attrs": _attrs(b["id"], names, b.get("panel") or {}, b.get("touch"))})
    return out


# ------------------------------------------------------------------------------------------------- promoted pairs

def add_promoted(export, samples):
    """Promoted clusters from the service's export (GET /v1/boards/promotable) -> new sample files. Each cluster is
    re-checked against the package's rule (FINGERPRINT.md §5.5): promotable by score, sessions, days and a QR scan
    and not an outlier, or approved with a QR scan. At most PER_BOARD per build. Returns the files written."""
    rule = bf.PROMOTE
    written, per_board = [], {}
    have = {}
    for s in samples:
        have.setdefault(s["board"], []).append(s)
    for c in export:
        board = c.get("board")
        if not isinstance(board, str) or not re.fullmatch(r"[a-z0-9:_.-]{1,64}", board):
            continue
        by_rule = (c.get("score", 0) >= rule["SCORE"] and c.get("sessions", 0) >= rule["SESSIONS"]
                   and c.get("days", 0) >= rule["DAYS"] and c.get("qr", 0) >= 1 and not c.get("outlier"))
        if not (by_rule or (c.get("approved") is True and c.get("qr", 0) >= 1)):
            continue
        if not bf.parse_record(c.get("fp"))["ok"] or per_board.get(board, 0) >= rule["PER_BOARD"]:
            continue
        mine = have.setdefault(board, [])
        units = sorted((int(s["unit"][1:]) for s in mine), reverse=True)
        n = len([s for s in mine if s["prov"]["origin"] == "confirmed"]) + 1
        s = {"board": board, "sample": f"confirmed-{n:04d}", "unit": f"u{(units[0] + 1) if units else 1}",
             "prov": {"origin": "confirmed", "date": str(c.get("day", ""))[:10], "confidence": "confirmed",
                      "evidence": f"score {c.get('score')} from {c.get('sessions')} sessions on {c.get('days')} days, "
                                  f"{c.get('qr')} QR scans" + (", maintainer approved" if c.get("approved") else "")},
             "fp": bf.known_record(c["fp"])}
        name = os.path.join(SAMPLES, f"{board.replace(':', '_')}--{s['sample']}.json")
        open(name, "w").write(dumps(s))
        mine.append(s)
        per_board[board] = per_board.get(board, 0) + 1
        written.append(name)
    return written


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--boards")
    ap.add_argument("--promoted", help="a GET /v1/boards/promotable export (JSON list)")
    a = ap.parse_args()
    if a.boards:
        open(os.path.join(LIB, "catalogue.json"), "w").write(dumps(catalogue_from(a.boards)))
    samples, problems = load_samples()
    if a.promoted:
        add_promoted(json.load(open(a.promoted)), samples)
        samples, problems = load_samples()
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1
    meta = json.load(open(os.path.join(LIB, "meta.json")))
    text = dumps(build(samples, json.load(open(os.path.join(LIB, "catalogue.json"))), meta["version"]))
    if a.check:
        if not os.path.exists(OUT) or open(OUT).read() != text:
            print("library.json is not what build_library.py writes: run it and commit the result", file=sys.stderr)
            return 1
        return 0
    open(OUT, "w").write(text)
    lib = json.loads(text)
    print(f"library {lib['version']}: {sum(len(b['samples']) for b in lib['boards'].values())} samples, "
          f"{len(lib['boards'])} boards, {len(lib['catalogue'])} catalogue entries, sha256 {lib['sha256'][:12]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
