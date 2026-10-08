"""The board fingerprint record v1, its matcher, the setup questions, the library loader and the setup payload builder.

Pure standard library. The twin of ../index.js: same names in snake_case, same results on ../vectors/*.json.
@req HW-34 @req HW-35 @req HW-36 @req HW-38
"""

import json
import math
import re

VERSION = "0.1.0"
RECORD_V = 1
QS = 1
SETUP_SCHEMA = "setup/1"
# The one line beside "Identify my board" (probe/FINGERPRINT.md §5.2); it links to the explanation.
IDENTIFY_LINK_TEXT = "What identification records"
# The terms-of-service usage sentence (§5.2). [lawyer]
TOS_SENTENCE = (
    "Submitted fingerprints and board configurations may be stored, used to improve detection and published as part "
    "of the board library."
)
# The contribution step's required tick box (§5.7); {operator} is filled in by the client. [lawyer]
CONTRIBUTION_LICENCE_VERSION = "contribution-licence-1"
CONTRIBUTION_LICENCE_TEXT = (
    "No personal data is in the photo or the text. I took this photo, and I license it and the text to {operator} "
    "under CC0 1.0."
)
EXPERIMENTAL = (
    "Board identification is experimental: it only gets better with real setups, so it often says a board is new."
)

K = {
    "T_PINS": 0.4, "T_DECAY": 0.8, "T_UNIT": 0.15, "MARGIN_X": 1.5, "MARGIN_ADD": 0.1, "MIN_LOADED": 4, "MIN_DECAY": 6,
    "ANSWER_PENALTY": 1.0, "MV_DIFF": 3, "W_DECAY": 0.5, "W_I2C": 0.3, "W_USB": 0.1, "W_STRAP": 0.05,
    "Q_MIN_GAIN": 0.2, "Q_MAX": 3, "Q_MAX_OPTIONS": 8, "Q_TAU": 0.2, "MAX_CANDIDATES": 10, "RECORD_MAX_BYTES": 1536,
}

CHIPS = ["ESP32", "ESP32-S2", "ESP32-S3", "ESP32-C3", "ESP32-C5", "ESP32-C6", "ESP32-H2", "ESP32-P4"]
MEASURED = "FHLAXU"
PSRAM_MODES = ["oct", "quad", "hex", "none"]
PSRAM_SRC = ["efuse", "mr", "none"]
RECORD_KEYS = ["t", "v", "src", "fw", "chip", "rev", "cores", "pkg", "blk", "strap", "rst", "flash", "psram",
               "con", "usb", "pins", "decay", "i2c"]
HEX2 = re.compile(r"[0-9a-f]{2}")
HEX4 = re.compile(r"[0-9a-f]{4}")
PRINTABLE = re.compile(r"[\x20-\x7e]*")
PIN_ENTRY = re.compile(r"([0-9]{1,2})=([FHLAXUORBN])([01-])([01-])(?::([0-9]{1,2}|-),([0-9]{1,2}|-))?")
DECAY_ENTRY = re.compile(r"([0-9]{1,2})=([bsvhd])([umn])([umn])")


def r6(x):
    """floor(x * 1e6 + 0.5) / 1e6: the one rounding both implementations use."""
    return math.floor(x * 1e6 + 0.5) / 1e6


def _is_int(x):
    if isinstance(x, bool):
        return False
    return isinstance(x, int) or (isinstance(x, float) and math.isfinite(x) and x.is_integer())


def _is_num(x):
    return not isinstance(x, bool) and isinstance(x, (int, float)) and math.isfinite(x)


def _is_obj(x):
    return isinstance(x, dict)


def _int_or_null(x, lo, hi):
    return x is None or (_is_int(x) and lo <= x <= hi)


def _full(rx, s):
    return isinstance(s, str) and rx.fullmatch(s) is not None


# ------------------------------------------------------------------------------------------------- the record

NESTED = {"flash": ["mb", "mfr", "dev"], "psram": ["mb", "mode", "vid", "src"], "con": ["u0", "usj"], "usb": ["vid", "pid"]}
I2C_KEYS = ["sda", "scl", "a", "id", "src"]


def _unknown_keys(r):
    w = {f"{k}:unknown" for k in r if k not in RECORD_KEYS}
    for n, keys in NESTED.items():
        if _is_obj(r.get(n)):
            w |= {f"{n}.{k}:unknown" for k in r[n] if k not in keys}
    if isinstance(r.get("i2c"), list):
        for p in r["i2c"]:
            if _is_obj(p):
                w |= {f"i2c.{k}:unknown" for k in p if k not in I2C_KEYS}
    return sorted(w)


def known_record(r):
    """The record with only the fields this version knows, in their order: what is stored and sent on."""
    o = {}
    for k in RECORD_KEYS:
        if k not in r:
            continue
        if k in NESTED and _is_obj(r[k]):
            o[k] = {n: r[k][n] for n in NESTED[k] if n in r[k]}
        elif k == "i2c" and isinstance(r["i2c"], list):
            o["i2c"] = [{n: p[n] for n in I2C_KEYS if n in p} for p in r["i2c"]]
        else:
            o[k] = r[k]
    return o


def validate_record(r):
    """The errors of check_record(): empty means a v1 reader accepts the record."""
    return check_record(r)["errors"]


def check_record(r):
    """Record compatibility (v1): fields are only added within v1, all optional. A reader ignores a field it does not
    know and reports it as a warning; anything else is v2, which a v1 reader refuses. -> {errors, warnings}."""
    e = []
    if not _is_obj(r):
        return {"errors": ["record:type"], "warnings": []}
    w = _unknown_keys(r)
    if "t" in r and r["t"] != "fp":
        e.append("t:value")
    if not (_is_int(r.get("v")) and r.get("v") == RECORD_V):
        e.append("v:version")
    if r.get("src") not in ("probe", "panel"):
        e.append("src:value")
    fw = r.get("fw")
    if not (isinstance(fw, str) and 1 <= len(fw) <= 40 and _full(PRINTABLE, fw)):
        e.append("fw:value")
    if r.get("chip") not in CHIPS:
        e.append("chip:value")
    if not (_is_int(r.get("rev")) and 0 <= r["rev"] <= 9999):
        e.append("rev:value")
    if "cores" in r and not _int_or_null(r["cores"], 1, 8):
        e.append("cores:value")
    for k in ("pkg", "blk", "strap", "rst"):
        if k in r and not _int_or_null(r[k], 0, 0xFFFFFFFF):
            e.append(f"{k}:value")
    f = r.get("flash")
    if not _is_obj(f):
        e.append("flash:type")
    else:
        if not (_is_num(f.get("mb")) and 0 < f["mb"] <= 256):
            e.append("flash.mb:value")
        if "mfr" in f and f["mfr"] is not None and not _full(HEX2, f["mfr"]):
            e.append("flash.mfr:value")
        if "dev" in f and f["dev"] is not None and not _full(HEX4, f["dev"]):
            e.append("flash.dev:value")
    if "psram" in r:
        p = r["psram"]
        if not _is_obj(p):
            e.append("psram:type")
        else:
            if "mb" in p and p["mb"] is not None and not (_is_num(p["mb"]) and 0 <= p["mb"] <= 256):
                e.append("psram.mb:value")
            if "mode" in p and p["mode"] is not None and p["mode"] not in PSRAM_MODES:
                e.append("psram.mode:value")
            if "vid" in p and p["vid"] is not None and not _full(HEX2, p["vid"]):
                e.append("psram.vid:value")
            if p.get("src") not in PSRAM_SRC:
                e.append("psram.src:value")
    if "con" in r:
        c = r["con"]
        if not _is_obj(c):
            e.append("con:type")
        else:
            for k in ("u0", "usj"):
                if k in c and not isinstance(c[k], bool):
                    e.append(f"con.{k}:value")
    if "usb" in r:
        u = r["usb"]
        if not _is_obj(u):
            e.append("usb:type")
        else:
            for k in ("vid", "pid"):
                if not (_is_int(u.get(k)) and 0 <= u[k] <= 0xFFFF):
                    e.append(f"usb.{k}:value")
    if "pins" in r and parse_pins(r["pins"]) is None:
        e.append("pins:syntax")
    if "decay" in r and parse_decay(r["decay"]) is None:
        e.append("decay:syntax")
    if "i2c" in r and parse_i2c(r["i2c"]) is None:
        e.append("i2c:syntax")
    if not e and len(serialise(r)) > K["RECORD_MAX_BYTES"]:
        e.append("record:size")
    return {"errors": e, "warnings": w}


def _jsonable(x):
    """Integral floats as ints, so the text is JavaScript's JSON.stringify's."""
    if isinstance(x, float) and x.is_integer():
        return int(x)
    if isinstance(x, dict):
        return {k: _jsonable(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_jsonable(v) for v in x]
    return x


def serialise(r):
    """Compact JSON as the firmware writes it; the size budget is measured on this."""
    return json.dumps(_jsonable(r), separators=(",", ":"), ensure_ascii=False)


def _ascending(keys):
    return all(keys[i] > keys[i - 1] for i in range(1, len(keys)))


def parse_pins(s):
    """`pins` string -> {gpio: {c, up, dn, mvu, mvd}} with string keys in ascending GPIO order, or None."""
    if not isinstance(s, str) or not s:
        return None
    out, gs = {}, []
    for part in s.split(" "):
        m = PIN_ENTRY.fullmatch(part)
        if not m:
            return None
        g = int(m.group(1))
        if g > 63:
            return None
        gs.append(g)

        def mv(x):
            return None if x is None or x == "-" else int(x)

        mvu, mvd = mv(m.group(5)), mv(m.group(6))
        if (mvu is not None and mvu > 31) or (mvd is not None and mvd > 31):
            return None

        def bit(x):
            return None if x == "-" else int(x)

        out[str(g)] = {"c": m.group(2), "up": bit(m.group(3)), "dn": bit(m.group(4)), "mvu": mvu, "mvd": mvd}
    return out if _ascending(gs) else None


def parse_decay(s):
    """`decay` string -> {gpio: "bmn"}, or None."""
    if not isinstance(s, str) or not s:
        return None
    out, gs = {}, []
    for part in s.split(" "):
        m = DECAY_ENTRY.fullmatch(part)
        if not m:
            return None
        g = int(m.group(1))
        if g > 63:
            return None
        gs.append(g)
        out[str(g)] = m.group(2) + m.group(3) + m.group(4)
    return out if _ascending(gs) else None


def parse_i2c(a):
    """`i2c` array -> normalised copy, or None."""
    if not isinstance(a, list) or len(a) > 16:
        return None
    out = []
    for p in a:
        if not _is_obj(p):
            return None
        sda, scl = p.get("sda"), p.get("scl")
        if not (_is_int(sda) and _is_int(scl) and 0 <= sda <= 63 and 0 <= scl <= 63):
            return None
        addrs = p.get("a")
        if not isinstance(addrs, list) or len(addrs) > 32 or not all(_full(HEX2, x) for x in addrs):
            return None
        if not _ascending(addrs):
            return None
        ident = p.get("id", {})
        if not _is_obj(ident):
            return None
        for k, v in ident.items():
            if not (_full(HEX2, k) and k in addrs and isinstance(v, str) and 1 <= len(v) <= 16 and _full(PRINTABLE, v)):
                return None
        if "src" in p and p["src"] != "driver":
            return None
        q = {"sda": int(sda), "scl": int(scl), "a": list(addrs), "id": {k: ident[k] for k in sorted(ident)}}
        if p.get("src"):
            q["src"] = p["src"]
        out.append(q)
    return out


def parse_record(inp):
    """A console line (any prefix before the JSON), a JSON text or a dict -> {ok, errors, record}."""
    obj = inp
    if isinstance(inp, str):
        at = inp.find('{"t":"fp"')
        frm = at if at >= 0 else inp.find("{")
        if frm < 0:
            return {"ok": False, "errors": ["record:json"], "warnings": [], "record": None}
        try:
            obj = json.loads(inp[frm:].strip(), parse_constant=_no_constant)
        except ValueError:
            return {"ok": False, "errors": ["record:json"], "warnings": [], "record": None}
    chk = check_record(obj)
    if chk["errors"]:
        return {"ok": False, "errors": chk["errors"], "warnings": chk["warnings"], "record": None}
    return {"ok": True, "errors": [], "warnings": chk["warnings"], "record": _normalise(obj)}


def _no_constant(name):
    raise ValueError(name)


def _normalise(r):
    ps, cn, us = r.get("psram"), r.get("con"), r.get("usb")
    return {
        "v": r["v"], "src": r["src"], "fw": r["fw"], "chip": r["chip"], "rev": r["rev"],
        "cores": r.get("cores"), "pkg": r.get("pkg"), "blk": r.get("blk"), "strap": r.get("strap"), "rst": r.get("rst"),
        "flash": {"mb": r["flash"]["mb"], "mfr": r["flash"].get("mfr"), "dev": r["flash"].get("dev")},
        "psram": {"mb": ps.get("mb"), "mode": ps.get("mode"), "vid": ps.get("vid"), "src": ps["src"]} if ps else None,
        "con": {"u0": cn.get("u0"), "usj": cn.get("usj")} if cn else None,
        "usb": {"vid": us["vid"], "pid": us["pid"]} if us else None,
        "pins": parse_pins(r["pins"]) if "pins" in r else None,
        "decay": parse_decay(r["decay"]) if "decay" in r else None,
        "i2c": parse_i2c(r["i2c"]) if "i2c" in r else None,
    }


# ------------------------------------------------------------------------------------------------- the distance

def _soft(c):
    return "X" if c == "U" else c


def distance(a, b):
    """PCB distance between two normalised records (probe/FINGERPRINT.md §2.1). Capacity is not in it."""
    if a["chip"] != b["chip"]:
        return {"d": math.inf, "pins": 0, "decay": 0, "i2c": 0, "board": 0, "loaded": 0, "compared": 0,
                "decayCompared": False}
    pa, pb = a["pins"] or {}, b["pins"] or {}
    G = sorted((g for g in pa if pa[g]["c"] in MEASURED and g in pb and pb[g]["c"] in MEASURED), key=int)
    cost, nload = 0.0, 0
    for g in G:
        x, y = _soft(pa[g]["c"]), _soft(pb[g]["c"])
        if x != "F" or y != "F":
            nload += 1
        if x == y:
            if x in ("A", "X") and pa[g]["mvu"] is not None and pb[g]["mvu"] is not None \
                    and abs(pa[g]["mvu"] - pb[g]["mvu"]) >= K["MV_DIFF"]:
                cost += 0.5
        elif x == "X" or y == "X":
            cost += 0.5
        elif x == "F" or y == "F":
            cost += 1
        else:
            cost += 0.5
    pins = cost / max(1, nload)
    decay, decay_compared = 0.0, False
    if a["decay"] and b["decay"]:
        D = [g for g in G if g in a["decay"] and g in b["decay"]]
        if len(D) >= K["MIN_DECAY"]:
            decay_compared = True
            decay = K["W_DECAY"] * sum(1 for g in D if a["decay"][g] != b["decay"][g]) / len(D)
    i2c = 0.0
    if a["i2c"] and b["i2c"]:
        pairs = {f"{p['sda']}/{p['scl']}": p for p in b["i2c"]}
        A, B = set(), set()
        for p in a["i2c"]:
            q = pairs.get(f"{p['sda']}/{p['scl']}")
            if q is None:
                continue

            def tok(x, own, other, p=p):
                if x in own["id"] and x in other["id"]:
                    return f"{p['sda']}/{p['scl']}/{x}:{own['id'][x]}"
                return f"{p['sda']}/{p['scl']}/{x}"

            A.update(tok(x, p, q) for x in p["a"])
            B.update(tok(x, q, p) for x in q["a"])
        union = A | B
        if union:
            i2c = K["W_I2C"] * len(A ^ B) / len(union)
    board = 0.0
    if a["usb"] and b["usb"] and a["usb"]["vid"] != b["usb"]["vid"]:
        board += K["W_USB"]
    if a["strap"] is not None and b["strap"] is not None and a["strap"] != b["strap"]:
        board += K["W_STRAP"]
    return {"d": r6(pins + decay + i2c + board), "pins": r6(pins), "decay": r6(decay), "i2c": r6(i2c),
            "board": r6(board), "loaded": nload, "compared": len(G), "decayCompared": decay_compared}


def variant(a, b):
    """Module variant: same / other / unknown, from flash size, PSRAM size and PSRAM mode known on both."""
    ap, bp = a["psram"] or {}, b["psram"] or {}
    pairs = [(x, y) for x, y in ((a["flash"]["mb"], b["flash"]["mb"]), (ap.get("mb"), bp.get("mb")),
                                 (ap.get("mode"), bp.get("mode"))) if x is not None and y is not None]
    if not pairs:
        return "unknown"
    return "same" if all(x == y for x, y in pairs) else "other"


# ------------------------------------------------------------------------------------------------- the library

def load_library(data):
    """A library JSON object -> {ok, errors, library}. A bad sample is an error, never skipped silently."""
    errors = []
    if not _is_obj(data) or data.get("format") != "board-fingerprint-library" or data.get("v") != 1:
        return {"ok": False, "errors": ["library:format"], "library": None}
    boards = {}
    for bid in sorted(data.get("boards") or {}):
        boards[bid] = {"samples": []}
        for s in data["boards"][bid].get("samples") or []:
            p = parse_record(s.get("fp"))
            if not p["ok"]:
                errors.append(f"{bid}/{s.get('sample')}:{','.join(p['errors'])}")
                continue
            boards[bid]["samples"].append({"sample": s.get("sample"), "unit": s.get("unit"), "prov": s.get("prov"),
                                           "fp": p["record"]})
    catalogue = {c["id"]: c for c in data.get("catalogue") or []}
    return {"ok": not errors, "errors": errors,
            "library": {"version": data.get("version"), "sha256": data.get("sha256"), "boards": boards,
                        "catalogue": catalogue}}


# ------------------------------------------------------------------------------------------------- setup questions

DIAG = [("lt2", 0, 2), ("2to3", 2, 3), ("3to4", 3, 4), ("4to5", 4, 5), ("5to6", 5, 6), ("6to8", 6, 8),
        ("gt8", 8, 1000)]

QUESTIONS = [
    {"id": "shape", "text": "What shape is the screen?", "answers": ["rect", "square", "round"], "pdk": 0.02},
    {"id": "tech", "text": "What kind of screen is it?", "answers": ["epaper", "colour"], "pdk": 0.05},
    {"id": "touch", "text": "Does the screen react to touch?", "answers": ["yes", "no"], "pdk": 0.1},
    {"id": "diagonal", "text": "How big is the screen, corner to corner?", "answers": [d[0] for d in DIAG],
     "pdk": 0.3},
    {"id": "resolution", "text": "What resolution is the screen?", "answers": None, "pdk": 0.9},
]
ANSWER_TEXT = {
    "rect": "Rectangular", "square": "Square", "round": "Round", "epaper": "E-paper (keeps its picture without power)",
    "colour": "A lit colour screen", "yes": "Yes", "no": "No", "lt2": "Under 2 in", "2to3": "2 to 3 in",
    "3to4": "3 to 4 in", "4to5": "4 to 5 in", "5to6": "5 to 6 in", "6to8": "6 to 8 in", "gt8": "Over 8 in",
    "dont_know": "Don't know",
}


def outcome(qid, attrs):
    """A candidate's answer to a question from its catalogue attributes, or None when unknown."""
    if not attrs:
        return None
    if qid == "shape":
        return attrs.get("shape")
    if qid == "tech":
        return attrs.get("tech")
    if qid == "touch":
        t = attrs.get("touch")
        return "yes" if t is True else "no" if t is False else None
    if qid == "diagonal":
        d = attrs.get("diag_in")
        if not _is_num(d):
            return None
        for i, lo, hi in DIAG:
            if lo <= d < hi:
                return i
        return None
    if qid == "resolution":
        return attrs.get("res")
    return None


def contradicts(qid, answer, attrs):
    """Whether an answer contradicts a candidate's known attribute (diagonal tolerates 0.2 in past the bucket)."""
    if answer in (None, "dont_know"):
        return False
    o = outcome(qid, attrs)
    if o is None:
        return False
    if qid == "diagonal":
        b = next((x for x in DIAG if x[0] == answer), None)
        if b is None:
            return False
        return not (b[1] - 0.2 <= attrs["diag_in"] < b[2] + 0.2)
    return o != answer


def _entropy(ws):
    t = 0.0
    for w in ws:
        t += w
    h = 0.0
    for w in ws:
        if w > 0:
            h -= (w / t) * math.log2(w / t)
    return h


def _answers_for(q, pool):
    if q["answers"] is not None:
        return q["answers"]
    seen = []
    for c in pool:
        o = outcome(q["id"], c["attrs"])
        if o is not None and o not in seen:
            seen.append(o)
    return [] if len(seen) > K["Q_MAX_OPTIONS"] else sorted(seen)


def gain(q, pool):
    """Expected information gain of a question over a weighted pool [{attrs, w}], in bits, rounded to 6 decimals."""
    answers = _answers_for(q, pool)
    if len(answers) < 2:
        return 0
    W = 0.0
    for c in pool:
        W += c["w"]
    if not W > 0:
        return 0
    H = _entropy([c["w"] for c in pool])
    cond = 0.0
    for a in answers:
        ws = []
        for c in pool:
            o = outcome(q["id"], c["attrs"])
            ws.append(c["w"] / len(answers) if o is None else c["w"] if o == a else 0)
        s = 0.0
        for w in ws:
            s += w
        pa = s / W
        if pa > 0:
            cond += pa * _entropy(ws)
    return r6(H - cond)


def choose_question(pool, asked=()):
    """The question to ask next, or None (probe/FINGERPRINT.md §4)."""
    if not pool or len(pool) < 2 or len(asked) >= K["Q_MAX"]:
        return None
    best = None
    for q in QUESTIONS:
        if q["id"] in asked:
            continue
        g = r6(gain(q, pool) * (1 - q["pdk"]))
        if g >= K["Q_MIN_GAIN"] and (best is None or g > best["gain"]):
            best = {"id": q["id"], "text": q["text"], "answers": [*_answers_for(q, pool), "dont_know"], "gain": g}
    return best


# ------------------------------------------------------------------------------------------------- the matcher

def match(record, library, answers=None, asked=None, can=None):
    """Match a normalised record against a loaded library (probe/FINGERPRINT.md §2.2-2.3, §4)."""
    answers = answers or {}
    asked = list(asked) if asked is not None else list(answers)
    can = [s for s in (can if can is not None else ["decay", "i2c"]) if record.get(s) is None]
    cat = library.get("catalogue") or {}

    def penalty(bid):
        p = 0.0
        for q in QUESTIONS:
            if contradicts(q["id"], answers.get(q["id"]), (cat.get(bid) or {}).get("attrs")):
                p += K["ANSWER_PENALTY"]
        return p

    base = {"matcher": VERSION, "qs": QS, "v": RECORD_V, "library": library.get("version")}
    cands, chip_known = [], False
    for bid in sorted(library["boards"]):
        best = None
        for s in library["boards"][bid]["samples"]:
            if s["fp"]["chip"] != record["chip"] or not s["fp"]["pins"]:
                continue
            chip_known = True
            if not record["pins"]:
                continue
            c = distance(record, s["fp"])
            if best is None or c["d"] < best[0]["d"]:
                best = (c, s)
        if best is None:
            continue
        c, s = best
        p = penalty(bid)
        cands.append({"board": bid, "d": r6(c["d"] + p), "pcb": c["d"], "penalty": p, "loaded": c["loaded"],
                      "decay": c["decayCompared"], "variant": variant(record, s["fp"]), "sample": s["sample"]})
    cands.sort(key=lambda c: (c["d"], c["board"]))
    top = cands[:K["MAX_CANDIDATES"]]

    def done(decision, extra, nxt):
        pool = _question_pool(record, library, cands, decision, extra.get("group") or [])
        question = None
        if nxt == "questions":
            question = choose_question(pool, asked)
            if question is None:
                nxt = None
        return {**base, "decision": decision, **extra, "candidates": top, "next": nxt, "question": question,
                "pool": pool}

    def collect(fallback):
        return "decay" if "decay" in can else fallback

    if not record["pins"]:
        return done("insufficient", {"reason": "pins", "best": None}, "pins")
    if not chip_known:
        return done("new", {"reason": "chip", "best": None}, "questions")
    b = cands[0]
    if b["loaded"] < K["MIN_LOADED"]:
        return done("insufficient", {"reason": "evidence", "best": b["board"]}, collect("questions"))
    T = K["T_DECAY"] if b["decay"] else K["T_PINS"]
    if b["d"] >= T:
        more = b["d"] < K["T_DECAY"] and "decay" in can
        return done("new", {"reason": "distance", "best": b["board"]}, "decay" if more else "questions")
    lim = max(K["MARGIN_X"] * b["d"], b["d"] + K["MARGIN_ADD"])
    group = [c["board"] for c in cands if c["d"] < lim]
    if len(group) > 1:
        nxt = "decay" if "decay" in can else "i2c" if "i2c" in can else "questions"
        return done("ambiguous", {"best": b["board"], "group": group}, nxt)
    return done("match", {"best": b["board"], "d": b["d"], "unit": "seen" if b["d"] < K["T_UNIT"] else "new",
                          "variant": b["variant"]}, None)


def _question_pool(record, library, cands, decision, group):
    if decision == "match":
        return []
    cat = library.get("catalogue") or {}

    def weigh(cs):
        return [{"id": c["board"], "attrs": (cat.get(c["board"]) or {}).get("attrs"),
                 "w": math.exp(-c["d"] / K["Q_TAU"])} for c in cs]

    if decision == "ambiguous":
        return weigh([c for c in cands if c["board"] in group])
    if decision == "insufficient":
        in_play = [c for c in cands if c["d"] < K["T_DECAY"]]
        if len(in_play) >= 2:
            return weigh(in_play)
    return [{"id": i, "attrs": cat[i].get("attrs"), "w": 1} for i in sorted(cat) if cat[i].get("chip") == record["chip"]]


# ------------------------------------------------------------------------------------------------- labels



def _chars(*cs):
    return "".join(chr(c[0]) + "-" + chr(c[1]) if isinstance(c, tuple) else re.escape(chr(c)) for c in cs)


# Whitespace and control characters by code point, the same sets as index.js (no \\s: the two languages differ).
_WS = re.compile("[" + _chars(0x20, 0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0xA0, (0x2000, 0x200A), 0x2028, 0x2029, 0x202F, 0x205F,
                             0x3000, 0xFEFF) + "]+")
_CONTROL = re.compile("[" + _chars((0x00, 0x1F), (0x7F, 0x9F), 0x3C, 0x3E) + "]")
_LINKISH = re.compile(r"(https?://|www\.|[^\s@]+@[^\s@]+\.[^\s@]+|\.[a-z]{2,}/)", re.IGNORECASE | re.ASCII)


def normalise_label(s):
    """Brand or model as typed -> a safe short string, or None (empty, a URL or an e-mail address)."""
    if not isinstance(s, str):
        return None
    t = _WS.sub(" ", _CONTROL.sub("", s)).strip()[:64].strip()
    if not t or _LINKISH.search(t):
        return None
    return t


def suggest_labels(board_ids, library):
    """Suggestions for the brand and model fields from the catalogue entries of the candidates."""
    cat = library.get("catalogue") or {}
    brands, models = [], []
    for bid in board_ids:
        c = cat.get(bid)
        if not c:
            continue
        if c.get("vendor") and c["vendor"] not in brands:
            brands.append(c["vendor"])
        if c.get("name") or c.get("sku"):
            models.append({"board": bid, "name": c.get("name"), "sku": c.get("sku")})
    return {"brands": brands, "models": models}


# ------------------------------------------------------------------------------------------------- the setup record

SECRET_TOKENS = {"wifi", "ssid", "pass", "password", "passwd", "psk", "secret", "token", "key", "apikey", "api", "ota",
                 "mqtt", "broker", "host", "hostname", "ip", "mac", "user", "username", "email", "url", "nvs", "cert",
                 "auth"}
IMPORT_FORMATS = ["esphome", "openhasp", "tft_espi", "platformio", "tasmota"]
HOWS = ["accepted", "picked", "imported", "none"]
STAGES = ["connect", "detect", "questions", "flash", "setup", "wifi", "screen", "other"]
_BOARD_ID = re.compile(r"[a-z0-9:_.-]{1,64}")
_INSTANCE = re.compile(r"[A-Za-z0-9_-]{8,64}")
_RES = re.compile(r"[0-9]{2,5}x[0-9]{2,5}")


def secret_key(k):
    """Whether an object key names something secret-like (tokens of the key, camelCase and separators split)."""
    t = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", str(k)).lower()
    return any(x in SECRET_TOKENS for x in re.split(r"[^a-z0-9]+", t))


def scrub_config(x, depth=0):
    """A board configuration with secret-like keys dropped at any depth; strings cut to 128, depth 8, arrays 256."""
    if depth > 8:
        return None
    if isinstance(x, str):
        return x[:128]
    if isinstance(x, bool) or x is None:
        return x
    if isinstance(x, (int, float)):
        return x if math.isfinite(x) else None
    if isinstance(x, list):
        return [scrub_config(v, depth + 1) for v in x[:256]]
    if isinstance(x, dict):
        return {k: scrub_config(x[k], depth + 1) for k in sorted(x) if not secret_key(k)}
    return None


def _str(x, n):
    return x[:n] if isinstance(x, str) and _full(PRINTABLE, x) else None


def _ms(x):
    return int(x) if _is_int(x) and 0 <= x <= 86400000 else None


def _board_id(x):
    return x if _full(_BOARD_ID, x) else None


def build_setup_payload(inp):
    """The identify session's setup-record body (`schema: setup/1`) by allowlist; see index.js buildSetupPayload.
    `client.instance` is for rate limits only: the service drops it before storing."""
    errors = []
    i = inp if _is_obj(inp) else {}
    p = {"schema": SETUP_SCHEMA, "qs": QS}
    cl = i.get("client") if _is_obj(i.get("client")) else {}
    p["client"] = {
        "kind": cl.get("kind") if cl.get("kind") in ("page", "ha") else None,
        "version": _str(cl.get("version"), 40),
        "instance": cl.get("instance") if _full(_INSTANCE, cl.get("instance")) else None,
    }
    if p["client"]["kind"] is None:
        errors.append("client.kind:value")
    if "record" in i:
        errs = validate_record(i["record"])
        if errs:
            errors.extend(f"record.{e}" for e in errs)
        else:
            p["record"] = json.loads(serialise(known_record(i["record"])))
    else:
        errors.append("record:missing")
    if _is_obj(i.get("result")):
        r = i["result"]
        cs = r.get("candidates") if isinstance(r.get("candidates"), list) else []
        p["detection"] = {
            "matcher": _str(r.get("matcher"), 20), "library": _str(r.get("library"), 40),
            "decision": r.get("decision") if r.get("decision") in ("match", "ambiguous", "new", "insufficient") else None,
            "best": _board_id(r.get("best")),
            "candidates": [{
                "board": _board_id(c.get("board")) if _is_obj(c) else None,
                "d": r6(c["d"]) if _is_obj(c) and _is_num(c.get("d")) else None,
                "variant": c.get("variant") if _is_obj(c) and c.get("variant") in ("same", "other", "unknown") else None,
            } for c in cs[:5]],
        }
    qids = [q["id"] for q in QUESTIONS]
    p["asked"] = [q for q in (i.get("asked") if isinstance(i.get("asked"), list) else []) if q in qids][:K["Q_MAX"] + 2]
    p["answers"] = {}
    if _is_obj(i.get("answers")):
        for q in QUESTIONS:
            a = i["answers"].get(q["id"])
            if isinstance(a, str) and (a == "dont_know" or (a in q["answers"] if q["answers"] else _full(_RES, a))):
                p["answers"][q["id"]] = a
    if _is_obj(i.get("outcome")):
        o = i["outcome"]
        cf = o.get("confirmed") if _is_obj(o.get("confirmed")) else {}
        p["outcome"] = {
            "confirmed": {"board": _board_id(cf.get("board")),
                          "variant": cf.get("variant") if cf.get("variant") in ("same", "other", "unknown") else None,
                          "how": cf.get("how") if cf.get("how") in HOWS else None},
            "success": o.get("success") if isinstance(o.get("success"), bool) else None,
            "failed_stage": o.get("failed_stage") if o.get("success") is False and o.get("failed_stage") in STAGES else None,
        }
    if _is_obj(i.get("import")):
        im = i["import"]
        board = scrub_config(im["board"]) if _is_obj(im.get("board")) else None
        if board is not None and len(serialise(board)) > 8192:
            board = None

        def count(x):
            return len(x) if isinstance(x, list) else int(x) if _is_int(x) else None

        p["import"] = {
            "format": im.get("format") if im.get("format") in IMPORT_FORMATS else None,
            "importer": _str(im.get("importer"), 40), "board": board,
            "unmapped": count(im.get("unmapped")), "warnings": count(im.get("warnings")),
        }
    if _is_obj(i.get("versions")):
        p["versions"] = {k: _str(i["versions"].get(k), 40) for k in ("page", "probe", "panel", "library", "ha")
                         if _str(i["versions"].get(k), 40) is not None}
    if _is_obj(i.get("timing")):
        p["timing"] = {k: _ms(i["timing"].get(k)) for k in STAGES if _ms(i["timing"].get(k)) is not None}
    return {"ok": not errors, "errors": errors, "payload": p}


def build_label(brand, model):
    """The brand/model update body: {label: {brand, model}}, or {label: None} for skip."""
    b, m = normalise_label(brand), normalise_label(model)
    return {"label": None if b is None and m is None else {"brand": b, "model": m}}


# ------------------------------------------------------------------------------------------------- the contribution

PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"]
PHOTO_MAX_BYTES = 10 * 1024 * 1024
PHOTO_MAX_SIDE = 8000
_SHOP_URL = re.compile(r"https://([a-z0-9-]+\.)+[a-z]{2,63}(:[0-9]{1,5})?(/[^\s<>\"'\\]*)?", re.IGNORECASE | re.ASCII)


def _raw128(s):
    return s[:128] if isinstance(s, str) and s.strip() else None


def build_contribution(inp):
    """The optional contribution (probe/FINGERPRINT.md §5.7) -> {ok, errors, meta}; see index.js buildContribution."""
    i = inp if _is_obj(inp) else {}
    errors = []
    maker, model = normalise_label(i.get("maker")), normalise_label(i.get("model"))
    shop = None
    u = i.get("shop_url")
    if isinstance(u, str) and u.strip():
        u = u.strip()
        if len(u) <= 300 and _SHOP_URL.fullmatch(u):
            shop = u
        else:
            errors.append("shop_url:value")
    photo = None
    if _is_obj(i.get("photo")):
        ph = i["photo"]
        if ph.get("type") not in PHOTO_TYPES:
            errors.append("photo.type:value")
        if not (_is_int(ph.get("bytes")) and 0 < ph["bytes"] <= PHOTO_MAX_BYTES):
            errors.append("photo.bytes:value")
        photo = {"type": ph.get("type"), "bytes": ph.get("bytes")}
    if maker is None and model is None and shop is None and photo is None and not errors:
        return {"ok": True, "errors": [], "meta": None}
    lic = i.get("licence") if _is_obj(i.get("licence")) else {}
    if not (lic.get("accepted") is True and lic.get("version") == CONTRIBUTION_LICENCE_VERSION):
        errors.append("licence:required")
    meta = {
        "maker": maker, "maker_raw": None if maker is None else _raw128(i.get("maker")),
        "model": model, "model_raw": None if model is None else _raw128(i.get("model")),
        "shop_url": shop, "photo": photo,
        "licence": {"version": CONTRIBUTION_LICENCE_VERSION, "accepted": lic.get("accepted") is True},
    }
    return {"ok": not errors, "errors": errors, "meta": meta}


# ------------------------------------------------------------------------------------------------- promotion

PROMOTE = {"v": 1, "W_QR": 1.0, "W_DIGITS": 0.5, "W_NONE": 0.25, "W_FAILED": -1.0, "SCORE": 3.0, "SESSIONS": 3,
           "DAYS": 2, "PER_BOARD": 20}


def confirmation_weight(c):
    """One confirmation's weight; see index.js confirmationWeight."""
    if not _is_obj(c) or c.get("success") is not True:
        return PROMOTE["W_FAILED"] if _is_obj(c) and c.get("success") is False else 0
    if c.get("proof") == "qr":
        return PROMOTE["W_QR"] if c.get("plausible") is True else 0
    if c.get("proof") == "digits":
        return PROMOTE["W_DIGITS"] if c.get("digits_ok") is True else 0
    if c.get("proof") == "none":
        return PROMOTE["W_NONE"]
    return 0


def promote(confirmations, library=None):
    """Cluster confirmations per board and say which clusters may enter the library; see index.js promote."""
    by_board = {}
    for c in confirmations or []:
        if not _is_obj(c) or not isinstance(c.get("board"), str):
            continue
        p = parse_record(c.get("fp"))
        if not p["ok"] or not p["record"]["pins"]:
            continue
        by_board.setdefault(c["board"], []).append({**c, "rec": p["record"], "w": confirmation_weight(c)})
    out = []
    for board in sorted(by_board):
        items = sorted(by_board[board], key=lambda x: (-x["w"], x.get("day") or "", x.get("id") or ""))
        clusters = []
        for it in items:
            cl = next((x for x in clusters if distance(it["rec"], x["rep"]["rec"])["d"] < K["T_PINS"]), None)
            if cl:
                cl["items"].append(it)
            else:
                clusters.append({"rep": it, "items": [it]})
        lib_board = ((library or {}).get("boards") or {}).get(board) or {"samples": []}
        samples = [s for s in lib_board["samples"] if s["fp"]["pins"]]
        for cl in clusters:
            score = 0.0
            for x in cl["items"]:
                score += x["w"]
            score = r6(score)
            pos = [x for x in cl["items"] if x["w"] > 0]
            sessions, days = len({x.get("id") for x in pos}), len({x.get("day") for x in pos})
            qr = len([x for x in cl["items"] if x["w"] == PROMOTE["W_QR"]])
            approved = any(x.get("approved") is True for x in cl["items"])
            first = not samples
            outlier = not first and min(distance(cl["rep"]["rec"], s["fp"])["d"] for s in samples) > 2 * K["T_DECAY"]
            by_rule = (score >= PROMOTE["SCORE"] and sessions >= PROMOTE["SESSIONS"] and days >= PROMOTE["DAYS"]
                       and qr >= 1 and not outlier)
            rep_fp = cl["rep"].get("fp")
            out.append({"board": board, "rep": cl["rep"].get("id"),
                        "fp": known_record(rep_fp) if _is_obj(rep_fp) else None,
                        "variant": cl["rep"].get("variant"), "score": score, "sessions": sessions, "days": days,
                        "qr": qr, "approved": approved, "first": first, "outlier": outlier,
                        "promotable": by_rule or (approved and qr >= 1)})
    return out
