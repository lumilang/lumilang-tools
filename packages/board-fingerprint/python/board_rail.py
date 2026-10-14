"""rail.js's twin: the rail phase's next step from the probe's lines. Standard library only; held to vectors/rail.json.
@req SRV-36
"""

from board_rank import backlight_tier
from board_setup import line_roles

RAIL_VERSION = "rail/1"
V_IH_MV = 2310
HOLD_MS = 1000
RISKY_STRAPS = {"ESP32-S3": [0, 3, 45, 46], "ESP32-S2": [0, 45, 46], "ESP32": [0, 2, 5, 12, 15], "ESP32-C3": [2, 8, 9],
                "ESP32-C6": [8, 9, 15], "ESP32-P4": [34, 35, 36, 37, 38]}
USB_PINS = {"ESP32-S2": [19, 20], "ESP32-S3": [19, 20], "ESP32-C3": [18, 19], "ESP32-C6": [12, 13]}


def line_risks(fields, chip, con=None):
    """The pins a setup line would drive that the probe never drives on `chip`: a boot strap, or native USB in use."""
    straps, usb = RISKY_STRAPS.get(chip or "", []), USB_PINS.get(chip or "", [])
    out = []
    for r in line_roles(fields):
        if not r["out"]:
            continue
        why = "a boot strap" if r["gpio"] in straps else "native USB in use" if (con or {}).get("usj") is True and r["gpio"] in usb else None
        if why:
            out.append({"field": r["field"], "role": r["role"], "gpio": r["gpio"], "why": why})
    return out


def _is_int(x):
    return isinstance(x, int) and not isinstance(x, bool)


def _levels(state):
    if state == "held_low":
        return [1]
    if state == "held_high":
        return [0]
    return [1, 0]


def _key(p):
    return f"{p['sda']},{p['scl']}"


def rail_step(ctx):
    lines = ctx.get("lines") or []
    pairs = [ln for ln in lines if ln.get("t") == "i2c_pair" and _is_int(ln.get("sda")) and _is_int(ln.get("scl"))]
    tests = [ln for ln in lines if ln.get("t") == "rail_test" and isinstance(ln.get("pins"), list)]
    base = {"version": RAIL_VERSION, "kind": "none", "pair": None, "test": None, "excluded": [], "remaining": 0,
            "why": "no I2C pair has been read yet"}
    if not pairs:
        return base
    answered = next((p for p in pairs if isinstance(p.get("ack"), list) and p["ack"]), None)
    if answered:
        return dict(base, kind="done", pair={"sda": answered["sda"], "scl": answered["scl"]}, why=f"a device answers on {_key(answered)}")
    pair = next((p for p in pairs if p.get("clamped") is True), pairs[-1])
    at = {"sda": pair["sda"], "scl": pair["scl"]}
    for_pair = [t for t in tests if t.get("sda") == pair["sda"] and t.get("scl") == pair["scl"]]
    won = [t for t in for_pair if t.get("ok") is True]
    single = next((t for t in won if len(t["pins"]) == 1), None)
    if single:
        p0 = single["pins"][0]
        return dict(base, kind="found", pair=at, why=f"GPIO {p0['gpio']} at {p0['level']} powers {_key(pair)}")

    if pair.get("clamped") is not True:
        tried = {",".join(str(p["gpio"]) for p in t["pins"]) for t in for_pair}
        rst = [t for t in (ctx.get("touch") or []) if t.get("sda") == pair["sda"] and t.get("scl") == pair["scl"]
               and t.get("rst", -1) >= 0 and str(t["rst"]) not in tried]
        if not rst:
            return dict(base, kind="exhausted", pair=at, why=f"{_key(pair)} is high and silent, and no reset pin is known for it")
        return dict(base, kind="reset_search", pair=at, remaining=len(rst) - 1,
                    test={"pins": [{"gpio": rst[0]["rst"], "level": 0}], "then": [{"gpio": rst[0]["rst"], "level": 1}], "hold_ms": 20,
                          "why": "the reset a board file on this bus names; a GT911's INT level during reset picks 0x5D or 0x14"})

    chip, pins = ctx.get("chip") or "", ctx.get("pins") or {}
    excluded, no = [], set()
    for g, p in sorted(pins.items(), key=lambda kv: int(kv[0])):
        gpio = int(g)
        state = p.get("state")
        if gpio in (pair["sda"], pair["scl"]):
            why = "the clamped pair itself"
        elif state in ("reserved", "unusable", "busy", "owned", "none"):
            why = f"{state}"
        elif gpio in RISKY_STRAPS.get(chip, []):
            why = "a boot strap"
        elif (ctx.get("con") or {}).get("usj") is True and gpio in USB_PINS.get(chip, []):
            why = "native USB in use"
        elif gpio in (ctx.get("display") or []):
            why = "the display bus of the board the shortlist names"
        elif backlight_tier(state, p.get("mv", -1), p.get("mv_up", -1)) in ("never", "driven"):
            why = "held by something stronger than a pull, a divider or a rail"
        else:
            why = None
        if why:
            no.add(gpio)
            excluded.append({"gpio": gpio, "why": why})
    lost = {f"{p['gpio']}:{p['level']}" for t in for_pair if t.get("ok") is not True for p in t["pins"]}

    def fresh(c):
        return c["gpio"] not in no and str(c["gpio"]) in pins and f"{c['gpio']}:{c['level']}" not in lost

    named = [c for c in (ctx.get("learned") or []) + (ctx.get("power_enable") or [])
             if _is_int(c.get("gpio")) and c.get("level") in (0, 1) and fresh({"gpio": c["gpio"], "level": c["level"]})]

    def test(chosen, why, remaining):
        return dict(base, kind="power_search", pair=at, excluded=excluded, remaining=remaining, why=why,
                    test={"pins": chosen, "hold_ms": HOLD_MS, "success": {"above_mv": V_IH_MV, "ack": True}, "release": True,
                          "verify_baseline": True, "why": why})

    groups = sorted([t for t in won if len(t["pins"]) > 1], key=lambda t: len(t["pins"]))
    if groups:
        left = [c for c in groups[0]["pins"] if f"{c['gpio']}:{c['level']}" not in lost]
        half = left[:(len(left) + 1) // 2]
        return test(half, f"halving the group that raised {_key(pair)}", len(left) - len(half))
    if named:
        learned = any(c.get("gpio") == named[0]["gpio"] for c in ctx.get("learned") or [])
        return test([{"gpio": named[0]["gpio"], "level": named[0]["level"]}],
                    "this fingerprint's enable, learned" if learned else "a board file's power enable", len(named) - 1)
    safe = [c for p in sorted(((int(g), v.get("state")) for g, v in pins.items()))
            for c in ({"gpio": p[0], "level": lv} for lv in _levels(p[1])) if fresh(c)]
    if not safe:
        return dict(base, kind="exhausted", pair=at, excluded=excluded, why=f"no safe pin is left to try for {_key(pair)}")
    level = safe[0]["level"]
    same = [c for c in safe if c["level"] == level]
    half = same[:(len(same) + 1) // 2]
    return test(half, f"halving the safe pins at level {level}", len(safe) - len(half))
