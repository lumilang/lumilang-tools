"""setup.js's twin: the setup line's fields, the obs/1 vocabulary, the rule table, the touch test's raw evidence
(HW-75) and the touch transform it implies. Standard library only; held to the same vectors. @req SRV-35 @req SRV-36
@req HW-75
"""

import re

from board_fingerprint import secret_key

OBS_SCHEMA = "obs/1"
RULES_VERSION = "rules/1"
FIT_VERSION = "touch-fit/1"
OBS_MAX = 32
OBS_TEXT_MAX = 200
EVENTS_MAX = 24
LINE_MAX = 1024

# ---------------------------------------------------------------------------------------------- the setup line

B, I, L, S, R, P, H, F = "bool", "int", "list", "str", "rot", "power", "holds", "fit"
SETUP_FIELDS = {
    "id": [S], "ctrl": [S], "bus": [S, ["spi", "rgb", "qspi", "dsi", "i80"]], "w": [I], "h": [I], "dw": [I],
    "sig": [L, 8], "data": [L, 16],
    "bl_low": [B], "swap_xy": [B], "mirror_x": [B], "mirror_y": [B], "bgr": [B], "swap_bytes": [B], "invert": [B],
    "rot": [R], "rotm": [R], "rotby": [S, ["auto", "controller", "cpu"]], "madctl": [I],
    "tsda": [I], "tscl": [I], "trst": [I], "tctrl": [S], "tirq": [I], "tadr": [I], "tcs": [I], "tmiso": [I], "tcal": [F],
    "wmm": [I], "hmm": [I], "dmm": [I], "pxa": [I], "pxby": [S, ["auto", "off", "stretch", "ppa"]], "shape": [S, ["rect", "round"]],
    "epd": [S, ["proven", "tricolour"]], "epdopt": [S], "rgb": [L, 8], "rgbrst": [B], "bb": [I], "gap": [L, 2],
    "ispi": [L, 3], "keys": [L, 6],
    "dsi": [L, 4], "exp": [S], "expa": [I], "expbus": [L, 2], "expio": [L, 7], "explow": [I], "expup": [I], "exhold": [H],
    "pwr": [P], "sdio": [L, 7], "batt": [L, 4],
}
KEYS = list(SETUP_FIELDS)
PIN_FIELDS = ["sig", "data", "tsda", "tscl", "trst", "tirq", "tcs", "tmiso", "ispi", "keys", "expbus", "pwr", "sdio"]
# panel_setup.c's pwr= (board_io_power_parse): 1-4 GPIO:level pairs, GPIO 0-48 without a leading zero, each GPIO once.
POWER = re.compile(r"(?:[0-9]|[1-3][0-9]|4[0-8]):[01](?:,(?:[0-9]|[1-3][0-9]|4[0-8]):[01]){0,3}")
# panel_setup.c's exhold= (board_io_expander_holds_parse): 1-4 0xAA:P:L, address 0x08-0x77, pin 0-15, each address and pin once.
HOLD = r"0[xX](?:0[89a-fA-F]|[1-6][0-9a-fA-F]|7[0-7]):(?:[0-9]|1[0-5]):[01]"
HOLDS = re.compile(rf"{HOLD}(?:,{HOLD}){{0,3}}")
FORBIDDEN = {"mac", "ssid", "pass"}
WORD = re.compile(r"[\x21-\x7e]{1,64}")
INT = re.compile(r"-?(?:[0-9]{1,9}|0x[0-9a-fA-F]{1,8})")
BOARD = re.compile(r"[A-Za-z0-9:_.-]{1,32}")


def _to_int(v):
    return int(v, 16) if "x" in v else int(v, 10)


def _fit_ok(v):
    """panel_setup.c's tcal= (xpt2046_fit.h xpt_cal_ok): x0,x1,y0,y1,swap, each axis spanning 400 counts, swap 0 or 1."""
    parts = v.split(",")
    if len(parts) != 5 or not all(INT.fullmatch(p) for p in parts):
        return False
    x0, x1, y0, y1, swap = (_to_int(p) for p in parts)
    return abs(x1 - x0) >= 400 and abs(y1 - y0) >= 400 and swap in (0, 1)


def _value_ok(key, v):
    spec = SETUP_FIELDS[key]
    kind, arg = spec[0], spec[1] if len(spec) > 1 else None
    if kind == B:
        return v in ("0", "1")
    if kind == I:
        return INT.fullmatch(v) is not None
    if kind == R:
        return v in ("0", "90", "180", "270")
    if kind == F:
        return _fit_ok(v)
    if kind == P:
        gpios = [pair.split(":")[0] for pair in v.split(",")]
        return POWER.fullmatch(v) is not None and len(set(gpios)) == len(gpios)
    if kind == H:
        holds = [":".join(hold.split(":")[:2]) for hold in v.lower().split(",")]
        return HOLDS.fullmatch(v) is not None and len(set(holds)) == len(holds)
    if kind == L:
        parts = v.split(",")
        return len(parts) <= arg and all(INT.fullmatch(p) for p in parts)
    if isinstance(arg, list):
        return v in arg
    return WORD.fullmatch(v) is not None and '"' not in v and "\\" not in v


def parse_line(line, pins=None):
    """A setup line -> {ok, errors, fields, board}; `pins` (a record's parsed pins) adds pin_absent / pin_reserved."""
    if not isinstance(line, str) or len(line) > LINE_MAX or not re.fullmatch(r"[\x20-\x7e]*", line):
        return {"ok": False, "errors": ["line:value"], "fields": {}, "board": None}
    errors, fields = [], {}
    for word in [w for w in line.split(" ") if w]:
        at = word.find("=")
        key, value = (word[:at], word[at + 1:]) if at > 0 else (word, "")
        k = key[:16]
        if key.lower() in FORBIDDEN:
            errors.append(f"line.{k}:forbidden")
        elif key not in SETUP_FIELDS:
            errors.append(f"line.{k}:{'forbidden' if secret_key(key) else 'unknown'}")
        elif key in fields:
            errors.append(f"line.{key}:repeated")
        elif not _value_ok(key, value):
            errors.append(f"line.{key}:value")
        else:
            fields[key] = value
    if not fields.get("id") or not BOARD.fullmatch(fields["id"]):
        errors.append("line.id:required")
    if pins:
        for key in PIN_FIELDS:
            if key not in fields:
                continue
            gpios = [g for g in (_to_int(x.split(":")[0]) for x in fields[key].split(",")) if g >= 0]
            if any(str(g) not in pins for g in gpios):
                errors.append(f"line.{key}:pin_absent")
            elif key != "sdio" and any(pins[str(g)]["c"] == "R" for g in gpios):
                errors.append(f"line.{key}:pin_reserved")
    unique = list(dict.fromkeys(errors))
    return {"ok": not unique, "errors": unique, "fields": fields, "board": fields.get("id")}


SIG_ROLES = {"spi": ["sck", "mosi", "miso", "cs", "dc", "rst", "bl", "busy"], "i80": ["wr", "rd", "dc", "cs", "rst", "bl"],
             "rgb": ["de", "vsync", "hsync", "pclk", "bl"], "dsi": ["rst", "bl"]}
ONE_ROLE = {"tsda": "touch_sda", "tscl": "touch_scl", "trst": "touch_rst", "tirq": "touch_int", "tcs": "touch_cs", "tmiso": "touch_miso"}
LIST_ROLES = {"ispi": ["ispi_cs", "ispi_sck", "ispi_sda"], "expbus": ["exp_sda", "exp_scl"],
              "sdio": ["sdio_clk", "sdio_cmd", "sdio_d0", "sdio_d1", "sdio_d2", "sdio_d3", "sdio_reset"]}
READ_ROLES = {"miso", "busy", "touch_int", "touch_miso", *(f"key{i}" for i in range(6))}
PIN_ROLES = list(dict.fromkeys([r for rs in SIG_ROLES.values() for r in rs] + [f"sig{i}" for i in range(8)] + [f"d{i}" for i in range(16)]
                               + list(ONE_ROLE.values()) + [r for rs in LIST_ROLES.values() for r in rs] + [f"key{i}" for i in range(6)] + [f"power{i}" for i in range(4)]))


def line_roles(fields):
    """What each GPIO of a parsed line's fields does: [{field, role, gpio, out}] in field order, -1 left out; data counts to dw."""
    out = []

    def add(field, role, v):
        gpio = _to_int(v)
        if gpio >= 0:
            out.append({"field": field, "role": role, "gpio": gpio, "out": role not in READ_ROLES})

    def items(key):
        return fields[key].split(",") if key in fields else []

    slots = SIG_ROLES.get(fields.get("bus", "spi"), [])
    for i, v in enumerate(items("sig")):
        add("sig", slots[i] if i < len(slots) else f"sig{i}", v)
    for i, v in enumerate(items("data")[:max(0, _to_int(fields["dw"]) if "dw" in fields else 0)]):
        add("data", f"d{i}", v)
    for key, role in ONE_ROLE.items():
        if key in fields:
            add(key, role, fields[key])
    for key, roles in LIST_ROLES.items():
        for i, v in enumerate(items(key)):
            add(key, roles[i], v)
    for i, v in enumerate(items("keys")):
        add("keys", f"key{i}", v)
    for i, v in enumerate(items("pwr")):
        add("pwr", f"power{i}", v.split(":")[0])
    return out


def normalise_line(line):
    p = parse_line(line)
    return " ".join(f"{k}={p['fields'][k]}" for k in KEYS if k in p["fields"]) if p["ok"] else None


def apply_edits(line, edits):
    p = parse_line(line)
    if not p["ok"]:
        return None
    return normalise_line(" ".join(f"{k}={v}" for k, v in {**p["fields"], **edits}.items()))


# ---------------------------------------------------------------------------------------------- observations

FLAG, DEG, COUNT, BOOLV, TEXT, OFFSET = "flag", "deg", "count", "bool", "text", "offset"
U, M, UD = ["user"], ["measured"], ["user", "derived"]
OBS_KINDS = {
    "screen.blank": [FLAG, U], "screen.white": [FLAG, U], "screen.black": [FLAG, U],
    "backlight.on": [FLAG, U], "backlight.off": [FLAG, U],
    "colour.inverted": [FLAG, U], "colour.swapped": [FLAG, U],
    "image.mirrored_x": [FLAG, U], "image.mirrored_y": [FLAG, U], "image.rotated": [DEG, U],
    "image.shifted": [FLAG, U], "image.garbled": [FLAG, U], "image.partial": [FLAG, U],
    "touch.none": [FLAG, UD], "touch.offset": [OFFSET, UD], "touch.mirrored_x": [FLAG, UD],
    "touch.mirrored_y": [FLAG, UD], "touch.swapped": [FLAG, UD], "ok": [FLAG, U], "text": [TEXT, U],
    "panel.frames": [COUNT, M], "panel.init_errors": [COUNT, M], "panel.flush_errors": [COUNT, M],
    "touch.samples": [COUNT, M], "touch.errors": [COUNT, M], "touch.answering": [BOOLV, M],
    "test.elapsed_ms": [COUNT, M],
}
OBS_FIELDS = ["kind", "value", "origin", "rule"]
RULE_ID = re.compile(r"[a-z-]{1,24}/[0-9]{1,4}")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")


def _is_int(x):
    return isinstance(x, int) and not isinstance(x, bool)


def _is_true(x):
    return x is True


def _obs_value_ok(kind_type, v, origin):
    if kind_type == FLAG:
        return _is_true(v)
    if kind_type == DEG:
        return _is_int(v) and v in (90, 180, 270)
    if kind_type == COUNT:
        return _is_int(v) and 0 <= v <= 2147483647
    if kind_type == BOOLV:
        return isinstance(v, bool)
    if kind_type == TEXT:
        return isinstance(v, str) and 1 <= len(v) <= OBS_TEXT_MAX and not CONTROL.search(v)
    if origin == "user":
        return _is_true(v)
    return (isinstance(v, dict) and sorted(v) == ["dx", "dy"]
            and all(_is_int(d) and abs(d) <= 65535 for d in (v["dx"], v["dy"])))


def check_observations(lst):
    if not isinstance(lst, list):
        return {"ok": False, "errors": ["observations:value"], "observations": []}
    if len(lst) > OBS_MAX:
        return {"ok": False, "errors": ["observations:too_many"], "observations": []}
    errors, out, seen = [], [], set()
    for i, o in enumerate(lst):
        if not isinstance(o, dict):
            errors.append(f"{i}:value")
            continue
        extra = sorted(k for k in o if k not in OBS_FIELDS)
        if extra:
            errors.append(f"{i}.{extra[0][:16]}:unknown")
            continue
        spec = OBS_KINDS.get(o.get("kind")) if isinstance(o.get("kind"), str) else None
        if not spec:
            errors.append(f"{i}.kind:unknown")
            continue
        if o.get("origin") not in spec[1]:
            errors.append(f"{i}.origin:value")
            continue
        if not _obs_value_ok(spec[0], o.get("value"), o["origin"]):
            errors.append(f"{i}.value:value")
            continue
        if (o["origin"] == "derived") != ("rule" in o):
            errors.append(f"{i}.rule:{'required' if o['origin'] == 'derived' else 'unknown'}")
            continue
        if "rule" in o and not (isinstance(o["rule"], str) and RULE_ID.fullmatch(o["rule"])):
            errors.append(f"{i}.rule:value")
            continue
        ident = f"{o['kind']}/{o['origin']}"
        if ident in seen:
            errors.append(f"{i}.kind:repeated")
            continue
        seen.add(ident)
        n = {"kind": o["kind"], "value": o["value"], "origin": o["origin"]}
        if "rule" in o:
            n["rule"] = o["rule"]
        out.append(n)
    return {"ok": not errors, "errors": errors, "observations": [] if errors else out}


# ---------------------------------------------------------------------------------------------- the rule table

RULES = [
    {"id": "invert", "kind": "colour.inverted", "flip": ["invert"]},
    {"id": "bgr", "kind": "colour.swapped", "flip": ["bgr"]},
    {"id": "mirror-x", "kind": "image.mirrored_x", "flip": ["mirror_x"]},
    {"id": "mirror-y", "kind": "image.mirrored_y", "flip": ["mirror_y"]},
    {"id": "rotated-90", "kind": "image.rotated", "value": 90, "flip": ["swap_xy", "mirror_x"]},
    {"id": "rotated-180", "kind": "image.rotated", "value": 180, "flip": ["mirror_x", "mirror_y"]},
    {"id": "rotated-270", "kind": "image.rotated", "value": 270, "flip": ["swap_xy", "mirror_y"]},
    {"id": "backlight-off", "kind": "backlight.off", "flip": ["bl_low"]},
    {"id": "blank", "kind": "screen.blank", "flip": ["bl_low"]},
    {"id": "swap-bytes", "kind": "image.garbled", "bus": ["spi", "qspi", "i80"], "flip": ["swap_bytes"]},
]
TOUCH_BLOCKED = "touch turns with the picture's swap_xy/mirror_x/mirror_y; the setup line has no touch-only field"
BLOCKED = {k: TOUCH_BLOCKED for k in ("touch.mirrored_x", "touch.mirrored_y", "touch.swapped", "touch.offset")}
NOT_SYMPTOMS = {"ok", "text"}


def next_line(line, observations):
    p, c = parse_line(line), check_observations(observations)
    errors = p["errors"] + [f"observations.{e}" for e in c["errors"]]
    if errors:
        return {"ok": False, "errors": errors, "line": None, "rules": [], "flip": [], "blocked": [], "unruled": []}
    bus = p["fields"].get("bus")
    rules, flip, blocked, unruled = [], set(), [], []
    for o in c["observations"]:
        if OBS_KINDS[o["kind"]][1] == M or o["kind"] in NOT_SYMPTOMS:
            continue
        hit = [r for r in RULES if r["kind"] == o["kind"] and r.get("value", o["value"]) == o["value"]
               and (not r.get("bus") or bus in r["bus"])]
        for r in hit:
            if r["id"] not in rules:
                rules.append(r["id"])
                flip.update(r["flip"])
        if not hit and o["kind"] in BLOCKED:
            if not any(b["kind"] == o["kind"] for b in blocked):
                blocked.append({"kind": o["kind"], "why": BLOCKED[o["kind"]]})
        elif not hit and o["kind"] not in unruled:
            unruled.append(o["kind"])
    fields = [k for k in KEYS if k in flip]
    edits = {k: "0" if p["fields"].get(k) == "1" else "1" for k in fields}
    return {"ok": True, "errors": [], "line": apply_edits(line, edits) if fields else None, "rules": rules,
            "flip": fields, "blocked": blocked, "unruled": unruled}


# ---------------------------------------------------------------------------------------------- touch evidence

CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"]
EVIDENCE_KEYS = ["w", "h", "dpi", "target", "round", "rotation", "order", "counters", "events", "dropped"]
DENSITY_KEYS = ["dpi_x", "dpi_y"]
COUNTER_KEYS = ["frames", "touch_samples", "touch_errors"]


def _int_in(x, lo, hi):
    return _is_int(x) and lo <= x <= hi


def check_evidence(e):
    if not isinstance(e, dict):
        return {"ok": False, "errors": ["evidence:value"], "events": []}
    errors = [f"evidence.{k[:16]}:unknown" for k in sorted(e) if k not in EVIDENCE_KEYS + DENSITY_KEYS]
    errors += [f"evidence.{k}:required" for k in EVIDENCE_KEYS if k not in e]
    if errors:
        return {"ok": False, "errors": errors, "events": []}
    for k, lo, hi in (("w", 1, 4096), ("h", 1, 4096), ("dpi", 0, 2000), ("target", 1, 1024)):
        if not _int_in(e[k], lo, hi):
            errors.append(f"evidence.{k}:value")
    errors += [f"evidence.{k}:value" for k in DENSITY_KEYS
               if k in e and not (isinstance(e[k], (int, float)) and not isinstance(e[k], bool) and 0 <= e[k] <= 2000)]
    if not isinstance(e["round"], bool):
        errors.append("evidence.round:value")
    if not (_is_int(e["rotation"]) and e["rotation"] in (0, 90, 180, 270)):
        errors.append("evidence.rotation:value")
    o = e["order"]
    if not (isinstance(o, list) and len(o) == 4 and all(_int_in(x, 0, 3) for x in o) and len(set(o)) == 4):
        errors.append("evidence.order:value")
    n = e["counters"]
    if not (isinstance(n, dict) and sorted(n) == sorted(COUNTER_KEYS) and all(_int_in(n[k], 0, 4294967295) for k in COUNTER_KEYS)):
        errors.append("evidence.counters:value")
    if not _int_in(e["dropped"], 0, 100000):
        errors.append("evidence.dropped:value")
    ev = e["events"]
    if not isinstance(ev, list) or len(ev) > EVENTS_MAX:
        errors.append("evidence.events:value")
    else:
        for i, t in enumerate(ev):
            if not (isinstance(t, list) and len(t) == 10 and all(_int_in(x, -1, 65535) for x in t[:8])
                    and _int_in(t[8], 0, 3) and _int_in(t[9], 0, 1)):
                errors.append(f"evidence.events.{i}:value")
    if errors:
        return {"ok": False, "errors": errors, "events": []}
    events = [{"target": t[8], "shown_ms": t[0], "down_ms": t[1], "up_ms": t[2],
               "raw": {"x": t[3], "y": t[4]} if t[3] >= 0 and t[4] >= 0 else None, "mapped": {"x": t[5], "y": t[6]},
               "strength": t[7] if t[7] >= 0 else None, "hit": t[9] == 1} for t in ev]
    return {"ok": True, "errors": [], "events": events}


def _div(a, b):
    """C's integer division (towards zero)."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def corner_box(g, corner):
    t = g["target"]
    left, top, right, bottom = 0, 0, g["w"] - t, g["h"] - t
    if g["round"]:
        radius = _div(min(g["w"], g["h"]), 2)
        along = _div(_div(radius * 72, 100) * 7071, 10000)
        left = _div(g["w"], 2) - along - _div(t, 2)
        top = _div(g["h"], 2) - along - _div(t, 2)
        right = _div(g["w"], 2) + along - _div(t, 2)
        bottom = _div(g["h"], 2) + along - _div(t, 2)
    return {"x": left if corner in (0, 3) else right, "y": top if corner in (0, 1) else bottom}


def touch_map(t, w, h, p):
    x_max, y_max = (h, w) if t["swap_xy"] else (w, h)
    x = x_max - p["x"] if t["mirror_x"] else p["x"]
    y = y_max - p["y"] if t["mirror_y"] else p["y"]
    return {"x": y, "y": x} if t["swap_xy"] else {"x": x, "y": y}


def touch_unmap(t, w, h, p):
    x_max, y_max = (h, w) if t["swap_xy"] else (w, h)
    s = {"x": p["y"], "y": p["x"]} if t["swap_xy"] else p
    return {"x": x_max - s["x"] if t["mirror_x"] else s["x"], "y": y_max - s["y"] if t["mirror_y"] else s["y"]}


TRANSFORMS = [{"swap_xy": bool(n & 4), "mirror_x": bool(n & 2), "mirror_y": bool(n & 1)} for n in range(8)]


def _quadrant(w, h, p):
    if p["y"] * 2 < h:
        return 0 if p["x"] * 2 < w else 1
    return 3 if p["x"] * 2 < w else 2


def _lower_median(xs):
    return sorted(xs)[(len(xs) - 1) // 2]


def _flags_of(f):
    return {k: f.get(k) == "1" for k in ("swap_xy", "mirror_x", "mirror_y")}


def fit_touch(evidence, line=None):
    c = check_evidence(evidence)
    p = None if line is None else parse_line(line)
    errors = c["errors"] + (p["errors"] if p and not p["ok"] else [])
    none = {"used": 0, "hits": 0, "transform": None, "ties": 0, "offset": None, "configured": None}
    if errors:
        return {"ok": False, "errors": errors, **none}
    w, h = evidence["w"], evidence["h"]
    upright = bool(p) and evidence["rotation"] == 0 and p["fields"].get("rot", "0") == "0" and p["fields"].get("rotm", "0") == "0"
    configured = _flags_of(p["fields"]) if upright else None
    presses = []
    for e in c["events"]:
        raw = e["raw"] or (touch_unmap(configured, w, h, e["mapped"]) if configured else None)
        if raw:
            presses.append({"target": e["target"], "raw": raw})
    scores = [sum(1 for e in presses if _quadrant(w, h, touch_map(t, w, h, e["raw"])) == e["target"]) for t in TRANSFORMS]
    hits = max([0] + scores)
    ties = scores.count(hits)
    if hits < 2 or ties > 1:
        return {"ok": True, "errors": [], **none, "used": len(presses), "hits": hits, "ties": ties, "configured": configured}
    transform = TRANSFORMS[scores.index(hits)]
    fit = []
    for e in presses:
        m = touch_map(transform, w, h, e["raw"])
        if _quadrant(w, h, m) != e["target"]:
            continue
        box, half = corner_box(evidence, e["target"]), _div(evidence["target"], 2)
        fit.append((m["x"] - box["x"] - half, m["y"] - box["y"] - half))
    offset = {"dx": _lower_median([d[0] for d in fit]), "dy": _lower_median([d[1] for d in fit])}
    return {"ok": True, "errors": [], "used": len(presses), "hits": hits, "transform": transform, "ties": ties,
            "offset": offset, "configured": configured}


def evidence_observations(evidence, line=None):
    c = check_evidence(evidence)
    if not c["ok"]:
        return {"ok": False, "errors": c["errors"], "observations": []}
    n = evidence["counters"]
    out = [{"kind": "panel.frames", "value": n["frames"], "origin": "measured"},
           {"kind": "touch.samples", "value": n["touch_samples"], "origin": "measured"},
           {"kind": "touch.errors", "value": n["touch_errors"], "origin": "measured"}]
    f = fit_touch(evidence, line)
    if not f["ok"]:
        return {"ok": False, "errors": f["errors"], "observations": []}

    def d(kind, value=True):
        out.append({"kind": kind, "value": value, "origin": "derived", "rule": FIT_VERSION})

    if f["transform"] and f["configured"]:
        for flag, kind in (("swap_xy", "touch.swapped"), ("mirror_x", "touch.mirrored_x"), ("mirror_y", "touch.mirrored_y")):
            if f["transform"][flag] != f["configured"][flag]:
                d(kind)
    o = f["offset"]
    if o and (abs(o["dx"]) * 2 > evidence["target"] or abs(o["dy"]) * 2 > evidence["target"]):
        d("touch.offset", o)
    return {"ok": True, "errors": [], "observations": out}
