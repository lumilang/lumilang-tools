"""rank.js's twin: the probe's shortlist of corpus.json's pin maps against a pin inventory, as display-fleet
probe/main/logic.c, discover.c and pins.c rank them. Standard library only; held to vectors/rank.json. @req SRV-36
"""

import math

from board_device import i2c_scans, touch_bus as touch_bus_of
from board_fingerprint import RISKY_STRAPS, decay_classes, fold_decay, parse_decay_pins, parse_pins

RANK_VERSION = "probe-rank/2"
TRY_LIMIT = 6
DECIDES_PINS, ADC_GROUND_MV, PULLUP_LIFT_MV, DIVIDER_FLOOR_MV, DIVIDER_CEIL_MV = 8, 150, 2000, 250, 2900
STATES = {"F": "free", "H": "held_high", "L": "held_low", "A": "analog", "X": "active", "U": "unstable", "O": "owned",
          "R": "reserved", "B": "busy", "N": "none"}


def _chip_kind(chip):
    return {"ESP32": "esp32", "ESP32-S2": "s2s3", "ESP32-S3": "s3", "ESP32-P4": "p4"}.get(chip, "spi-only")


def bus_drivable(bus, chip):
    k = _chip_kind(chip)
    if k == "p4":
        return False
    if bus == "spi":
        return True
    if bus == "i80":
        return k != "spi-only"
    if bus == "rgb":
        return k == "s3"
    return False


def _bl_slot(bus):
    return 6 if bus == "spi" else 4 if bus == "rgb" else 5


def _measured_loaded(s):
    return bool(s) and s not in ("free", "reserved")


def _wired(s):
    return s not in ("free", "reserved", "unusable")


def backlight_tier(state, mv, mv_up):
    if not state or state in ("reserved", "unusable", "busy", "active"):
        return "never"
    if DIVIDER_FLOOR_MV < mv < DIVIDER_CEIL_MV:
        return "never"
    if state == "held_high" and mv >= DIVIDER_CEIL_MV:
        return "never"
    if state == "free":
        return "free"
    if mv_up < 0:
        return "unknown"
    if mv_up >= PULLUP_LIFT_MV:
        return "free"
    return "pulled" if mv_up > ADC_GROUND_MV else "driven"


def _map_drivable(c):
    if len({p for p in c["sig"] if p >= 0}) < 2:
        return False
    data = c["data"][:c["data_width"]]
    sig = c["sig"]
    if c["bus"] == "spi":
        return sig[0] >= 0 and sig[1] >= 0 and sig[4] >= 0
    if c["bus"] == "i80":
        return sig[0] >= 0 and sig[2] >= 0 and c["data_width"] in (8, 16) and all(p >= 0 for p in data)
    if c["bus"] == "rgb":
        return all(p >= 0 for p in sig[:4]) and c["data_width"] == 16 and all(p >= 0 for p in data)
    return False


def _state(inv, pin, missing=None):
    p = inv["pins"].get(str(pin))
    return p["state"] if p else missing


def _score(c, inv, gate_bus):
    def no(why, pin=-1):
        return {"score": -1, "why": why, "pin": pin}
    if not _map_drivable(c):
        return no("degenerate")
    if gate_bus and not bus_drivable(c["bus"], inv["chip"]):
        return no("bus")
    taken = set(inv.get("taken") or [])
    s = 0
    for pins, data in ((c["sig"][:8], False), (c["data"][:c["data_width"]], True)):
        for pin in pins:
            if pin < 0 or pin > 48:
                continue
            st = _state(inv, pin)
            if st in (None, "reserved", "unusable"):
                return no("reserved", pin)
            if pin in taken:
                return no("taken", pin)
            if data and st == "held_low":
                return no("data_grounded", pin)
            if _measured_loaded(st):
                s += 1 if data else 2
    return {"score": s, "why": "ok", "pin": -1}


def _agrees(c, f):
    if c["bus"] != "unknown" and f["bus"] != "unknown" and c["bus"] != f["bus"]:
        return False
    if f["w"] > 0 and f["h"] > 0 and c["w"] > 0 and c["h"] > 0:
        return (c["w"], c["h"]) in ((f["w"], f["h"]), (f["h"], f["w"]))
    return True


def _listed(lst, name):
    return bool(name) and name in [x.strip() for x in lst.split(",")]


def _named_by_ref(c, ref):
    return bool(ref) and (ref["id"] == c["id"] or _listed(ref["aliases"], c["id"]) or _listed(c["aliases"], ref["id"]))


def _pin_matches(inv, corpus):
    out, ruled_out, kept = [], [], []
    for b in corpus["boards"]:
        if b["sig"][0] == -1:
            continue
        claimed = [p for p in b["sig"] + b["data"][:b["data_width"]] if p >= 0]
        bad = [p for p in claimed if _state(inv, p, "unusable") in ("reserved", "unusable")]
        if bad:
            ruled_out.append({"id": b["id"], "by": "pin", "pin": bad[0], "pins": len(bad), "of": len(claimed)})
            continue
        loaded = sum(1 for p in claimed if _wired(_state(inv, p, "unusable")))
        bl = b["sig"][_bl_slot(b["bus"])]
        r = inv["pins"].get(str(bl)) or {}
        tier = backlight_tier(_state(inv, bl, "unusable"), r.get("mv", -1), r.get("mv_up", -1)) if bl >= 0 else "never"
        agreed = loaded == len(claimed) and tier != "never"
        out.append({"id": b["id"], "loaded": loaded, "of": len(claimed), "backlight": bl, "bl_tier": tier, "agreed": agreed})
        if agreed or len(claimed) <= DECIDES_PINS:
            kept.append(b)
    return out, ruled_out, kept


def _touch_bus(lst, sda, scl, get):
    hit = [x for x in lst if get(x)[0] == sda and get(x)[1] == scl] if sda >= 0 else []
    return (hit[0] if len(hit) == 1 else None), len(hit)


def rank_pin_maps(inv, corpus):
    tb = inv.get("touch_bus") or {"sda": -1, "scl": -1}
    matched, count = _touch_bus(corpus["boards"], tb["sda"], tb["scl"], lambda b: b["touch"])
    ref, _ = _touch_bus(corpus["refs"], tb["sda"], tb["scl"], lambda r: [r["sda"], r["scl"]])
    base = {"version": RANK_VERSION, "matched": matched["id"] if matched else None, "matched_count": count, "refused": None,
            "pin_matches": [], "ruled_out": [], "candidates": [], "out_of_reach": None, "backlight_filter": None}
    if matched and matched["sig"][0] != -1 and not bus_drivable(matched["bus"], inv["chip"]):
        return dict(base, refused={"id": matched["id"], "bus": matched["bus"],
                                   "why": "the board file this touch bus names is on a bus this chip cannot drive"})
    matches, pm_ruled_out, kept = _pin_matches(inv, corpus)
    C = corpus["candidates"]
    fits = [_score(c, inv, True) for c in C]
    ruled_out = [dict(r, source="pin inventory") for r in pm_ruled_out] + [
        {"id": c["id"], "by": "taken", "pin": f["pin"], "source": "answer"} for c, f in zip(C, fits) if f["why"] == "taken"]
    score = [f["score"] for f in fits]
    if inv.get("panel_class") == "epaper":
        score = [-1 if s >= 0 and C[i]["bus"] in ("i80", "rgb") else s for i, s in enumerate(score)]
    matched_ci = -1
    if matched:
        matched_ci = next((i for i, c in enumerate(C) if c["id"] == matched["id"]), -1)
        score = [-1 if s >= 0 and not _agrees(C[i], matched) else s for i, s in enumerate(score)]
    filtered, before = None, score
    bl = inv.get("backlight")
    if isinstance(bl, int) and not isinstance(bl, bool):
        score = [-1 if s >= 0 and C[i]["sig"][_bl_slot(C[i]["bus"])] != bl else s for i, s in enumerate(score)]
        filtered = "applied"

    def shortlist():
        order, src = [], []
        if matched_ci >= 0 and score[matched_ci] >= 0 and matched["sig"][0] != -1:
            order.append(matched_ci)
            src.append("board file")
        if not order:
            for b in kept:
                i = next((k for k, c in enumerate(C) if c["id"] == b["id"]), -1)
                if i < 0 or score[i] < 0 or i in order or len(order) >= TRY_LIMIT:
                    continue
                pos = len(order)
                while pos > 0 and score[order[pos - 1]] < score[i]:
                    pos -= 1
                order.insert(pos, i)
                src.insert(pos, "pin inventory")
        while len(order) < TRY_LIMIT:
            best = -1
            for i, c in enumerate(C):
                if i in order or score[i] < 0:
                    continue
                if best < 0 or score[i] > score[best] or (
                        score[i] == score[best] and _named_by_ref(c, ref) and not _named_by_ref(C[best], ref)):
                    best = i
            if best < 0:
                break
            order.append(best)
            src.append("corpus")
        return [{"rank": k + 1, "id": C[i]["id"], "controller": C[i]["controller"], "bus": C[i]["bus"], "score": score[i],
                 "source": src[k], "also_known_as": C[i]["aliases"]} for k, i in enumerate(order)]

    candidates = shortlist()
    if not candidates and filtered:
        score, filtered = before, "backed_out"
        candidates = shortlist()
    out_of_reach = None
    if not candidates:
        best = -1
        for c in C:
            if bus_drivable(c["bus"], inv["chip"]) or (matched and not _agrees(c, matched)):
                continue
            s = _score(c, inv, False)["score"]
            if s > best:
                best, out_of_reach = s, {"id": c["id"], "bus": c["bus"], "score": s}
    return dict(base, pin_matches=matches, ruled_out=ruled_out, candidates=candidates, out_of_reach=out_of_reach,
                backlight_filter=filtered)


def _is_int(x):
    return isinstance(x, int) and not isinstance(x, bool)


def _mv(x):
    return x if _is_int(x) else -1


def inventory_from_lines(lines, record=None):
    inv = {"chip": None, "pins": {}, "panel_class": None, "taken": [], "touch_bus": None, "backlight": None, "i2c": i2c_scans(lines, record)}
    for ln in lines:
        if not isinstance(ln, dict):
            continue
        t = ln.get("t")
        if t == "board" and isinstance(ln.get("chip"), str):
            inv["chip"] = ln["chip"]
        elif t == "pin" and _is_int(ln.get("gpio")):
            inv["pins"][str(ln["gpio"])] = {"state": str(ln.get("state")), "mv": _mv(ln.get("mv")), "mv_up": _mv(ln.get("mv_up"))}
        elif t == "panel_class" and isinstance(ln.get("declared"), str):
            inv["panel_class"] = ln["declared"]
        elif t == "verdict" and _is_int(ln.get("backlight")):
            inv["backlight"] = ln["backlight"]
        elif t == "touch_bus" and _is_int(ln.get("sda")) and _is_int(ln.get("scl")):
            inv["touch_bus"] = {"sda": ln["sda"], "scl": ln["scl"]}
    inv["touch_bus"] = touch_bus_of(inv["i2c"]) or inv["touch_bus"]
    return inv


def inventory_from_record(record, answers=None):
    answers = answers or {}
    record = record or {}
    i2c = i2c_scans([], record)
    sweep = record.get("decay") if isinstance(record.get("decay"), dict) else None
    decay = (parse_decay_pins(sweep.get("pins")) if sweep else None) or {}
    settings = {key: value for key, value in (sweep or {}).items() if key != "pins"}
    inv = {"chip": record.get("chip"), "pins": {}, "panel_class": "epaper" if answers.get("tech") == "epaper" else None,
           "taken": [], "touch_bus": touch_bus_of(i2c), "backlight": None, "i2c": i2c, "adc": record.get("adc"),
           "decay": {**settings, "cpu_mhz": record.get("cpu_mhz"), "temp_dc": record.get("temp_dc")} if sweep else None}

    def millivolts(full, hundreds=None):
        return full if type(full) is int else hundreds * 100 if type(hundreds) is int else -1

    # Each entry on its own, v2 (`:up,dn` in hundreds) or v3 (`:up,dn,both~spread` in mV): one it cannot read is left out.
    for part in [p for p in str(record.get("pins") or "").split(" ") if p]:
        parsed = parse_pins(part)
        if not parsed:
            continue
        gpio, pin = next(iter(parsed.items()))
        inv["pins"][gpio] = {"state": STATES[pin["c"]], "mv": millivolts(pin.get("mv_dn"), pin.get("mvd")),
                             "mv_up": millivolts(pin.get("mv_up"), pin.get("mvu")), "mv_both": millivolts(pin.get("mv_both")),
                             "spread": millivolts(pin.get("spread")), "decay": decay.get(gpio)}
    return inv


# ---------------------------------------------------------------------------------------------- design distance

DESIGN_VERSION = "design/2"
DESIGN = {"MIN_PINS": 6, "SAME_UNIT": 0.035, "SAME_MODEL": 0.1, "DIFFERENT": 0.4}


def _design_signature(r):
    if not r.get("decay"):
        return None
    pins = parse_pins(r.get("pins")) or {}
    out = {}
    straps = {str(g) for g in RISKY_STRAPS.get(r.get("chip") or "", [])}
    for g, c in fold_decay(decay_classes(r["decay"], r.get("chip"))).items():
        if g in straps:
            continue
        direction = (pins.get(g) or {}).get("c")
        out[g] = f"h{direction if direction in ('H', 'L') else '?'}{c[1:]}" if c[0] == "h" else c
    return out


def _different_chip(a, b):
    return bool((a or {}).get("chip")) and bool((b or {}).get("chip")) and a["chip"] != b["chip"]


def design_distance(a, b):
    if _different_chip(a, b):
        return {"version": DESIGN_VERSION, "n": 0, "differ": 0, "d": None, "verdict": "different_chip"}
    sa = _design_signature(a) if a else None
    sb = _design_signature(b) if b else None
    shared = [g for g in sa if g in sb] if sa and sb else []
    differ, n = sum(1 for g in shared if sa[g] != sb[g]), len(shared)
    if n < DESIGN["MIN_PINS"]:
        return {"version": DESIGN_VERSION, "n": n, "differ": differ, "d": None, "verdict": "insufficient"}
    d = math.floor((differ / n) * 1e6 + 0.5) / 1e6
    verdict = ("same_unit" if d <= DESIGN["SAME_UNIT"] else "same_model" if d <= DESIGN["SAME_MODEL"]
               else "different_design" if d >= DESIGN["DIFFERENT"] else "unsure")
    return {"version": DESIGN_VERSION, "n": n, "differ": differ, "d": d, "verdict": verdict}


# ---------------------------------------------------------------------------------------------- I2C pairs

USJ_PINS = {"ESP32-S2": [19, 20], "ESP32-S3": [19, 20], "ESP32-C3": [18, 19], "ESP32-C6": [12, 13], "ESP32-C5": [13, 14]}


def _mcu(s):
    s = str(s or "").upper()
    for a, b in (("ESP32S", "ESP32-S"), ("ESP32C", "ESP32-C"), ("ESP32P", "ESP32-P")):
        if s.startswith(a):
            return b + s[len(a):]
    return s


def i2c_pairs(record, corpus):
    record = record or {}
    chip = _mcu(record.get("chip"))
    usb = USJ_PINS.get(chip, [])
    by = {}
    for r in corpus["refs"]:
        if _mcu(r["mcu"]) != chip or r["sda"] < 0 or r["scl"] < 0:
            continue
        if (record.get("con") or {}).get("usj") is True and (r["sda"] in usb or r["scl"] in usb):
            continue
        k = (r["sda"], r["scl"])
        by.setdefault(k, {"sda": r["sda"], "scl": r["scl"], "boards": []})["boards"].append(r["id"])
    u = record.get("usb") or {}
    ch340 = u.get("vid") == 0x1A86 and u.get("pid") == 0x7523
    first = lambda p: 0 if ch340 and p["sda"] == 19 and p["scl"] == 20 else 1  # noqa: E731
    return sorted(by.values(), key=lambda p: (first(p), -len(p["boards"]), p["sda"], p["scl"]))


# ---------------------------------------------------------------------------------------------- electrical distance

ELECTRICAL_VERSION = "electrical/1"
ELECTRICAL = {"MIN_PINS": 6, "SAME_MODEL": 0.15, "DIFFERENT": 0.48, "FULL_SCALE_MV": 1650}
MEASURED = {"F", "H", "L", "A", "X", "U"}
SOFT = {"A", "X", "U"}


def electrical_distance(a, b):
    if _different_chip(a, b):
        return {"version": ELECTRICAL_VERSION, "n": 0, "d": None, "mv": 0, "verdict": "different_chip"}
    pa = parse_pins((a or {}).get("pins"))
    pb = parse_pins((b or {}).get("pins"))
    shared = [g for g in pa if g in pb and pa[g]["c"] in MEASURED and pb[g]["c"] in MEASURED] if pa and pb else []
    same_path = bool(a) and bool(b) and a.get("src") == b.get("src") and a.get("fw") == b.get("fw")
    total, mv_pins = 0.0, 0
    for g in shared:
        x, y = pa[g], pb[g]
        parts = [0 if x["c"] == y["c"] else 0.5 if x["c"] in SOFT and y["c"] in SOFT else 1]
        if same_path and None not in (x["mvu"], y["mvu"], x["mvd"], y["mvd"]):
            mv_pins += 1
            for p, q in ((x["mvu"], y["mvu"]), (x["mvd"], y["mvd"])):
                parts.append(min(1, abs(p - q) * 100 / ELECTRICAL["FULL_SCALE_MV"]))
        total += sum(parts) / len(parts)
    n = len(shared)
    if n < ELECTRICAL["MIN_PINS"]:
        return {"version": ELECTRICAL_VERSION, "n": n, "d": None, "mv": mv_pins, "verdict": "insufficient"}
    d = math.floor((total / n) * 1e6 + 0.5) / 1e6
    verdict = "same_model" if d < ELECTRICAL["SAME_MODEL"] else "different_design" if d >= ELECTRICAL["DIFFERENT"] else "unsure"
    return {"version": ELECTRICAL_VERSION, "n": n, "d": d, "mv": mv_pins, "verdict": verdict}


SAME_BOARD_VERSION = "same-board/1"
SAME_BOARD = {"UNIT_MAX": 0.03}
SAME_DESIGN = {"same_unit", "same_model"}


def same_board(a, b):
    decay, electrical = design_distance(a, b), electrical_distance(a, b)

    def psram(r):
        p = (r or {}).get("psram") or {}
        size = p.get("mb") if p.get("mb") is not None else 0
        return (size, p.get("mode") if p.get("mode") is not None else "none")

    a, b = a or {}, b or {}
    if a.get("chip") != b.get("chip"):
        why = "chip"
    elif (a.get("flash") or {}).get("mb") != (b.get("flash") or {}).get("mb"):
        why = "flash"
    elif psram(a) != psram(b):
        why = "psram"
    elif decay["verdict"] not in SAME_DESIGN:
        why = "decay"
    elif electrical["verdict"] != "same_model":
        why = "electrical"
    else:
        why = "ok"
    same = why == "ok"
    unit = same and decay["verdict"] == "same_unit" and decay["d"] is not None and decay["d"] <= SAME_BOARD["UNIT_MAX"]
    return {"version": SAME_BOARD_VERSION, "same": same, "unit": unit, "why": why, "decay": decay, "electrical": electrical}


LINE_FIT_VERSION = "line-fit/2"
LINE_TOUCH_PENALTY = 4


def _integer(x):
    return int(x, 16) if "x" in x else int(x, 10)


def _list_of(v, length):
    out = [_integer(x) for x in str(v if v is not None else "").split(",") if x != ""]
    return (out + [-1] * max(0, length - len(out)))[:length]


def line_fit(fields, inv):
    sda, scl, measured = _integer(fields.get("tsda", "-1")), _integer(fields.get("tscl", "-1")), inv.get("touch_bus")
    touch = "not_measured" if not measured else "none_on_line" if sda < 0 else \
        "agrees" if sda == measured["sda"] and scl == measured["scl"] else "differs"

    def no(why, pin=-1):
        return {"version": LINE_FIT_VERSION, "fit": False, "score": -1, "why": why, "pin": pin, "touch": touch}

    bus = fields.get("bus", "spi")
    if bus in ("spi", "i80", "rgb") and not bus_drivable(bus, inv.get("chip")):
        return no("bus")
    sig = _list_of(fields.get("sig"), 8)
    data = _list_of(fields.get("data"), 16)[:max(0, _integer(fields.get("dw", "0")))]
    taken = set(inv.get("taken") or [])
    score = 0
    for pins, is_data in ((sig, False), (data, True)):
        for pin in pins:
            if pin < 0:
                continue
            state = (inv["pins"].get(str(pin)) or {}).get("state")
            if state is None or state in ("reserved", "unusable"):
                return no("reserved", pin)
            if pin in taken:
                return no("taken", pin)
            if is_data and state == "held_low":
                return no("data_grounded", pin)
            if _measured_loaded(state):
                score += 1 if is_data else 2
    if touch == "differs":
        return no("touch_bus", sda)
    backlight = sig[_bl_slot(bus)]
    if isinstance(inv.get("backlight"), int) and not isinstance(inv.get("backlight"), bool) and backlight >= 0 and backlight != inv["backlight"]:
        return no("backlight", backlight)
    return {"version": LINE_FIT_VERSION, "fit": True, "score": score - LINE_TOUCH_PENALTY if touch == "none_on_line" else score,
            "why": "ok", "pin": -1, "touch": touch}
