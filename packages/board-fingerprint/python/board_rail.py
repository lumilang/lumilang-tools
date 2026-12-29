"""rail.js's twin: the rail phase's next step from the probe's records, and the lamp search's candidates. Standard library
only; held to vectors/rail.json, lamp.json and line_risks.json.
@req SRV-36
"""

import math
import re

from board_rank import backlight_tier, is_lit, lamp_answered, lamp_level, lamp_pins, lit_group
from board_device import address_of, classify_answer
from board_setup import line_roles, shown_degrees, turned_flags

RAIL_VERSION = "rail/5"
V_IH_MV = 2310
HOLD_MS = 1000
PAIRS_MAX = 4
GROUP_MAX = 8
USB_PINS = {"ESP32-S2": [19, 20], "ESP32-S3": [19, 20], "ESP32-C3": [18, 19], "ESP32-C6": [12, 13]}
EXPANDER_FAMILY = {"PCA9554": "PCA9554", "TCA9554": "PCA9554", "PCA9554A": "PCA9554", "TCA9555": "TCA9555",
                   "XL9535": "TCA9555", "XL9555": "TCA9555", "AW9523": "AW9523", "CH422G": "CH422G"}
EXPANDER_PINS = {"PCA9554": 8, "TCA9555": 16, "AW9523": 16, "CH422G": 8}
ROLE_ORDER = [2, 3, 1, 0]


def line_risks(fields, chip, con=None):
    """The pins a setup line would drive that the probe never drives on `chip`: native USB in use (a strap is driven like any pin)."""
    usb = USB_PINS.get(chip or "", [])
    out = []
    for r in line_roles(fields):
        if not r["out"]:
            continue
        why = "native USB in use" if (con or {}).get("usj") is True and r["gpio"] in usb else None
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


def _word(p):
    return f"{p['sda']}/{p['scl']}"


def _family(name):
    return EXPANDER_FAMILY.get(str(name if name is not None else "").split(" ")[0].upper())


def _worked(line, sda, scl):
    """rail.js worked(): more answers while held, or a refused pair (-1) now scanned, its lines risen."""
    for index, p in enumerate(line.get("pairs") or []):
        if p[0] == sda and p[1] == scl:
            before, during = line.get("kept_before") or [], line.get("kept_during") or []
            before = before[index] if index < len(before) else -1
            during = during[index] if index < len(during) else -1
            return during > max(0, before) or (before < 0 <= during)
    return False


GROUND_MV = 400


def _near_ground(mv):
    return _is_int(mv) and 0 <= mv < GROUND_MV


def read_probe(lines):
    """rail.js readProbe()."""
    pairs, results, blocked = {}, [], set()
    for ln in lines or []:
        t = ln.get("t")
        if t == "i2cscan" and _is_int(ln.get("sda")) and _is_int(ln.get("scl")):
            found = dict(ln.get("confirmed") or {})
            for addr in ln.get("acked_only") or []:
                found[addr] = None
            expanders = [{"addr": addr, "chip": _family(name)} for addr, name in found.items() if _family(name)]
            devices = [addr for addr in found if not any(e["addr"] == addr for e in expanders)]
            pairs[_key(ln)] = {"sda": ln["sda"], "scl": ln["scl"], "clamped": ln.get("outcome") == "clamped",
                               "low": ln.get("outcome") == "stuck_low" and ln.get("recovered") is not True,
                               "grounded": _near_ground(ln.get("sda_mv")) or _near_ground(ln.get("scl_mv")),
                               "ok": ln.get("outcome") == "ok", "devices": devices, "expanders": expanders}
        elif t == "step" and ln.get("group") == "test" and isinstance(ln.get("pairs"), list):
            asked = [[int(x) for x in word.split(":")] for word in str(ln.get("asked") or "").split(",") if word]
            for sda, scl in ln["pairs"]:
                results.append({"kind": "step", "pair": {"sda": sda, "scl": scl}, "pins": [a[0] for a in asked],
                                "levels": [a[1] if len(a) > 1 else 1 for a in asked],
                                "ok": _worked(ln, sda, scl)})
        elif t == "touch_reset" and _is_int(ln.get("rst")):
            results.append({"kind": "reset", "pair": {"sda": ln.get("sda"), "scl": ln.get("scl")}, "rst": ln["rst"],
                            "ok": (ln.get("kept") or 0) > 0})
        elif t == "expander_step" and isinstance(ln.get("pairs"), list):
            for sda, scl in ln["pairs"]:
                results.append({"kind": "expander", "pair": {"sda": sda, "scl": scl}, "addr": ln.get("addr"), "pin": ln.get("pin"),
                                "ok": _worked(ln, sda, scl)})
        elif t == "expander" and isinstance(ln.get("blacklisted"), str):
            blocked.add(ln["blacklisted"].upper().replace("0X", "0x"))
    return {"pairs": list(pairs.values()), "results": results, "blocked": blocked}


def expander_prior(setup_lines):
    """rail.js expanderPrior()."""
    score = {}
    for line in setup_lines or []:
        exp, io = re.search(r"(?:^| )exp=(\S+)", line or ""), re.search(r"(?:^| )expio=(\S+)", line or "")
        chip = _family(exp.group(1)) if exp else None
        if not chip or not io:
            continue
        pins = [int(x) if re.fullmatch(r"-?\d+", x) else None for x in io.group(1).split(",")]
        for rank, role in enumerate(ROLE_ORDER):
            pin = pins[role] if role < len(pins) else None
            if _is_int(pin) and 0 <= pin < EXPANDER_PINS[chip]:
                score.setdefault(chip, {})
                score[chip][pin] = score[chip].get(pin, 0) + 10 * (len(ROLE_ORDER) - rank)
    return {chip: sorted(range(n), key=lambda pin, chip=chip: (-score.get(chip, {}).get(pin, 0), pin))
            for chip, n in EXPANDER_PINS.items()}


def unsafe_pins(ctx, pairs):
    """rail.js unsafePins()."""
    chip, excluded = ctx.get("chip") or "", []
    for g, p in sorted((ctx.get("pins") or {}).items(), key=lambda item: int(item[0])):
        gpio, state = int(g), p.get("state")
        if any(gpio in (pair["sda"], pair["scl"]) for pair in pairs):
            why = "an I2C pair under test"
        elif state in ("reserved", "unusable", "busy", "owned", "none"):
            why = f"{state}"
        elif (ctx.get("con") or {}).get("usj") is True and gpio in USB_PINS.get(chip, []):
            why = "native USB in use"
        elif gpio in (ctx.get("display") or []):
            why = "the display bus of the board the shortlist names"
        elif backlight_tier(state, p.get("mv", -1), p.get("mv_up", -1)) in ("never", "driven"):
            why = "held by something stronger than a pull, a divider or a rail"
        else:
            why = None
        if why:
            excluded.append({"gpio": gpio, "why": why})
    return excluded


def _expander_test(expanders, pair, results, blocked, prior):
    for e in expanders:
        tried = {r["pin"] for r in results if r["kind"] == "expander" and r["addr"] == e["addr"]}
        pins = [pin for pin in prior.get(e["chip"], []) if pin not in tried and f"{e['addr']}:{pin}" not in blocked]
        if not pins:
            continue
        command = (f"expander sda={e['bus']['sda']} scl={e['bus']['scl']} addr={e['addr']} chip={e['chip']} pin={pins[0]} "
                   f"level=1 hold=200 pairs={_word(pair)}")
        return {"remaining": len(pins) - 1, "test": {"command": command, "expander": dict(e), "pin": pins[0], "level": 1,
                "why": f"an {e['chip']} answers at {e['addr']}: its pins are switched one at a time, the ones catalogue boards "
                       "wire to lcd power and touch reset first"}}
    return None


def _reset_test(ctx, pair, tried, no):
    touch = ctx.get("touch") or []
    on_pair = [t for t in touch if t.get("sda") == pair["sda"] and t.get("scl") == pair["scl"]]
    named = [t.get("rst") for t in on_pair + touch if _is_int(t.get("rst")) and t["rst"] >= 0]
    pulled = sorted(int(g) for g, p in (ctx.get("pins") or {}).items() if p.get("state") == "held_high")
    order = [g for g in dict.fromkeys(named + pulled) if g not in no and g not in tried]
    if not order:
        return None
    interrupt = next((t["int"] for t in on_pair if _is_int(t.get("int")) and t["int"] >= 0 and t["int"] not in no
                      and t["int"] != order[0]), -1)
    command = f"touchrst rst={order[0]} pair={_word(pair)}" + (f" int={interrupt} level=0" if interrupt >= 0 else "")
    why = ("a reset a board file names, pulsed with INT low (a GT911 then answers at 0x5D)" if order[0] in named
           else "no named reset is left: the safe pins a pull-up holds high, one at a time")
    return {"remaining": len(order) - 1, "test": {"command": command, "rst": order[0], "int": interrupt, "level": 0, "why": why}}


def _same_pair(a, b):
    return a["sda"] == b["sda"] and a["scl"] == b["scl"]


def _holds(pair, gpio):
    return gpio in (pair["sda"], pair["scl"])


def _at_level(c):
    return f"{c['gpio']}:{c['level']}"


def _targets_of(ctx, clamped):
    """rail.js targetsOf()."""
    named = list(ctx.get("touch") or []) + [{"sda": p[0], "scl": p[1]} for c in ctx.get("power_enable") or [] for p in c.get("pairs") or []]

    def count(pair):
        return sum(1 for n in named if n.get("sda") == pair["sda"] and n.get("scl") == pair["scl"])
    out = []
    for pair in sorted(clamped, key=lambda p: -count(p)):
        if not any(_holds(o, pair["sda"]) and _holds(o, pair["scl"]) for o in out):
            out.append(pair)
    return out


def _power_test(ctx, targets, results, no):
    """rail.js powerTest()."""
    pins_in = ctx.get("pins") or {}
    steps = [r for r in results if r["kind"] == "step"]

    def as_pins(r):
        return [{"gpio": gpio, "level": r["levels"][i] if i < len(r["levels"]) else 1} for i, gpio in enumerate(r["pins"])]

    def open_for(c):
        return [t for t in targets if not _holds(t, c["gpio"])]

    def failed(c, pair):
        return any(not r["ok"] and _same_pair(r["pair"], pair) and any(_at_level(a) == _at_level(c) for a in as_pins(r)) for r in steps)
    won = sorted([r for r in steps if r["ok"] and len(r["pins"]) > 1], key=lambda r: len(r["pins"]))

    def fresh(c):
        return c["gpio"] not in no and str(c["gpio"]) in pins_in and bool(open_for(c)) and not failed(c, open_for(c)[0])

    def rank(c):
        tied = c.get("pairs") or []
        return next((i for i, t in enumerate(open_for(c)) if any(p[:2] == [t["sda"], t["scl"]] for p in tied)), len(targets))
    usable = [c for c in ctx.get("power_enable") or [] if _is_int(c.get("gpio"))]
    enables = sorted(usable, key=rank)
    named = [c for c in (ctx.get("learned") or []) + enables if _is_int(c.get("gpio")) and c.get("level") in (0, 1) and fresh(c)]

    def in_target(c):
        return 1 if any(_holds(t, c["gpio"]) for t in targets) else 0
    safe = [c for gpio, state in ((int(g), v.get("state")) for g, v in pins_in.items())
            for c in ({"gpio": gpio, "level": level} for level in _levels(state)) if fresh(c)]
    safe.sort(key=lambda c: (in_target(c), c["gpio"]))
    left = [c for c in as_pins(won[0]) if c["gpio"] not in no and not failed(c, won[0]["pair"])] if won else []
    if left:
        group = left[:math.ceil(len(left) / 2)]
        listed = [won[0]["pair"]]
        why, remaining = f"halving the group that raised {_key(won[0]['pair'])}", len(left) - len(group)
    elif named:
        group = [{"gpio": named[0]["gpio"], "level": named[0]["level"]}]
        listed = open_for(group[0])
        learned = any(c.get("gpio") == named[0]["gpio"] for c in ctx.get("learned") or [])
        why, remaining = ("this fingerprint's enable, learned" if learned else "a board file's power enable"), len(named) - 1
    else:
        if not safe:
            return None
        primary = open_for(safe[0])[0]
        same = [c for c in safe if c["level"] == safe[0]["level"] and not _holds(primary, c["gpio"])]
        group = same[:min(GROUP_MAX, math.ceil(len(same) / 2))]
        listed = [primary]
        why = f"halving the safe pins at level {safe[0]['level']}, at most {GROUP_MAX} at once"
        remaining = len(safe) - len(group)
    free = [t for t in targets if not any(_holds(t, c["gpio"]) for c in group)]
    pairs = (listed + [t for t in free if not any(_same_pair(l, t) for l in listed)])[:PAIRS_MAX]
    command = f"step pins={','.join(_at_level(c) for c in group)} hold={HOLD_MS} pairs={','.join(_word(p) for p in pairs)}"
    may = sorted({c["gpio"] for c in left + named + safe})
    return {"remaining": remaining, "why": why, "may_drive": may,
            "test": {"command": command, "pins": group, "hold_ms": HOLD_MS, "success": {"above_mv": V_IH_MV, "ack": False}, "why": why}}


def rail_step(ctx):
    """rail.js railStep()."""
    probe = read_probe(ctx.get("lines"))
    pairs, results, blocked = probe["pairs"], probe["results"], probe["blocked"]
    base = {"version": RAIL_VERSION, "kind": "none", "pair": None, "test": None, "excluded": [], "remaining": 0,
            "why": "no I2C pair has been read yet"}
    if not pairs:
        return base
    answered = next((p for p in pairs if p["devices"]), None)
    if answered:
        return dict(base, kind="done", pair={"sda": answered["sda"], "scl": answered["scl"]}, why=f"a device answers on {_key(answered)}")
    def unpowered(p):
        return p["clamped"] or (p["low"] and not p["grounded"])
    targets = _targets_of(ctx, [p for p in pairs if unpowered(p)])
    won = next((r for r in results if r["ok"] and (r["kind"] != "step" or len(r["pins"]) == 1)), None)
    raised = next((r for r in results if r["ok"] and r["kind"] == "step"), None)
    pair = ((won and won["pair"]) or (raised and raised["pair"]) or (targets[0] if targets else None)
            or next((p for p in pairs if p["ok"]), None) or pairs[-1])
    at = {"sda": pair["sda"], "scl": pair["scl"]}
    if won:
        what = (f"GPIO {won['pins'][0]} at {won['levels'][0] if won['levels'] else 1}" if won["kind"] == "step"
                else f"a reset pulse on GPIO {won['rst']}" if won["kind"] == "reset" else f"expander {won['addr']} pin {won['pin']}")
        return dict(base, kind="found", pair=at, why=f"{what} brings {_key(pair)} up")
    expanders = [dict(e, bus={"sda": p["sda"], "scl": p["scl"]}) for p in pairs for e in p["expanders"]]
    via = _expander_test(expanders, at, results, blocked, expander_prior(ctx.get("setup_lines")))
    if via:
        return dict(base, kind="expander_search", pair=at, remaining=via["remaining"], test=via["test"], why=via["test"]["why"])
    if targets or raised:
        held = unsafe_pins(ctx, [p for p in pairs if p["devices"] or p["expanders"]])
        power = _power_test(ctx, [at] if raised else targets, results, {e["gpio"] for e in held})
        if power:
            return dict(base, kind="power_search", pair=at, excluded=held, **power)
    excluded = unsafe_pins(ctx, pairs)
    no = {e["gpio"] for e in excluded}
    if not raised and targets and targets[0]["clamped"]:
        return dict(base, kind="exhausted", pair=at, excluded=excluded, why=f"no safe pin is left to try for {_key(pair)}")
    tried = {r["rst"] for r in results if r["kind"] == "reset"}
    reset = _reset_test(ctx, at, tried, no)
    if reset:
        return dict(base, kind="reset_search", pair=at, excluded=excluded, remaining=reset["remaining"], test=reset["test"],
                    why=reset["test"]["why"])
    level = "low" if pair["low"] else "high"
    return dict(base, kind="exhausted", pair=at, excluded=excluded, why=f"{_key(pair)} is {level} and silent, and no safe reset candidate is left")


LAMP_KEYS = ["ctrl", "bus", "w", "h", "dw", "sig", "data", "ispi", "rgb", "invert", "bl_low", "swap_xy", "mirror_x", "mirror_y", "pwr",
             "bgr", "swap_bytes", "gap", "exp", "expa", "expbus", "expio", "explow", "expup", "exhold", "dsi"]
CONSOLE_LINE_MAX = 95
LAMP_HOLD_MS = 20000
LAMP_BLINK_MS = 1000
LAMP_OPTIONS = [{"value": "lit", "label": "Lit or blinking: white, or a faint grey glow"}, {"value": "dark", "label": "Dark"},
                {"value": "steady", "label": "Lit and steady: not blinking"}, {"value": "again", "label": "Show me again"}]
LAMP_QUESTION = {"id": "lamp.lit", "text": "Look at the screen, shaded or at an angle. Is it lit? On an IPS panel a faint grey glow counts as lit.",
                 "options": LAMP_OPTIONS}
LAMP_BLINK_QUESTION = {"id": "lamp.lit", "text": "Watch the screen, not an LED, shaded or at an angle. It blinks about once a second. Is it lit or blinking? A faint grey glow counts.",
                       "options": LAMP_OPTIONS}
MAP_ID = re.compile(r"^[A-Za-z0-9_.-]{1,39}$")
NO_LAMP = ["oled", "amoled", "epaper"]


STRAP_PINS = {"ESP32": [0, 2, 5, 12, 15], "ESP32-S2": [0, 45, 46], "ESP32-S3": [0, 3, 45, 46], "ESP32-C3": [2, 8, 9],
              "ESP32-C6": [8, 9, 15], "ESP32-P4": [34, 35, 36, 37, 38]}
MEASURED = ("free", "held_high", "held_low")


def _pin(value):
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def _touch_found(lines, pair):
    """rail.js touchFound()."""
    scans = [ln for ln in lines or [] if ln.get("t") == "i2cscan" and ln.get("sda") == pair["sda"] and ln.get("scl") == pair["scl"]]
    if not scans:
        return False
    last = scans[-1]
    answered = list((last.get("confirmed") or {}).items()) + [(address, None) for address in last.get("acked_only") or []]
    return any(classify_answer(address_of(address) or "", identity) == "touch" for address, identity in answered)


def _wake_unsafe(gpio, pins, excluded, strap):
    """Why wakeStep() may not drive `gpio`, or None."""
    if gpio in excluded:
        return excluded[gpio]
    state = (pins.get(str(gpio)) or pins.get(gpio) or {}).get("state")
    return "not measured free or held" if state not in MEASURED else "a strap pin" if gpio in strap else None


def _wake_command(target, pair, unsafe_of, refused):
    """wakeStep()'s command for one board, refusals appended to `refused`; (command, pins, what, gpio) or None."""
    def safe(gpio, role):
        why = unsafe_of(gpio) if _pin(gpio) else "absent"
        if why and why != "absent":
            refused.append({"board": target.get("board"), "gpio": gpio, "why": f"{role}: {why}"})
        return not why

    wanted = target.get("enable")
    enable = wanted if wanted and wanted.get("level") in (0, 1) and safe(wanted.get("gpio"), "power enable") else None
    reset = target.get("rst") if safe(target.get("rst"), "reset") and target.get("rst") != (enable or {}).get("gpio") else -1
    interrupt = target.get("int")
    if not (reset >= 0 and _pin(interrupt) and interrupt not in (reset, (enable or {}).get("gpio")) and not unsafe_of(interrupt)):
        interrupt = -1
    word = f"{pair['sda']}/{pair['scl']}"
    if reset >= 0:
        command = (f"touchrst rst={reset} pair={word}" + (f" int={interrupt} level=0" if interrupt >= 0 else "")
                   + (f" pwr={enable['gpio']}:{enable['level']}" if enable else ""))
        return command, [gpio for gpio in ((enable or {}).get("gpio"), reset, interrupt) if _pin(gpio)], "reset", reset
    if enable:
        return f"step pins={enable['gpio']}:{enable['level']} hold={HOLD_MS} pairs={word}", [enable["gpio"]], "power enable", enable["gpio"]
    return None


def _resistive_command(target, ctx, strap, refused):
    """rail.js resistiveCommand()."""
    spi, pins = target["spi"], ctx.get("pins") or {}
    excluded = {entry["gpio"]: entry["why"] for entry in unsafe_pins(ctx, [])}
    unsafe = []
    for role, gpio in (("sck", spi.get("sck")), ("mosi", spi.get("mosi")), ("cs", spi.get("cs")), ("miso", spi.get("miso"))):
        state = (pins.get(str(gpio)) or pins.get(gpio) or {}).get("state") if _pin(gpio) else None
        why = ("not stated" if not _pin(gpio) else "not measured free or held" if role != "miso" and state not in MEASURED
               else excluded.get(gpio) or ("a strap pin" if role != "miso" and gpio in strap else None))
        if why:
            unsafe.append((role, gpio, why))
    for role, gpio, why in unsafe:
        refused.append({"board": target.get("board"), "gpio": gpio if _pin(gpio) else None, "why": f"{role}: {why}"})
    return None if unsafe else f"xpt2046 sck={spi['sck']} mosi={spi['mosi']} miso={spi['miso']} cs={spi['cs']} rest=1"


def stated_touch_step(ctx):
    """rail.js statedTouchStep()."""
    strap, refused, pins = set(STRAP_PINS.get(ctx.get("chip") or "", [])), [], ctx.get("pins") or {}
    sent = {"\n".join(ln["commands"]) for ln in ctx.get("lines") or [] if ln.get("t") == "sent" and isinstance(ln.get("commands"), list)}
    resistive_found = any(ln.get("t") == "tid" and ln.get("tech") == "R" and ln.get("found") for ln in ctx.get("lines") or [])
    for target in ctx.get("touch_stated") or []:
        if target.get("spi"):
            if resistive_found:
                continue
            if target.get("contradicted"):
                refused.append({"board": target.get("board"), "gpio": None, "why": "the record contradicts its board file"})
                continue
            command = _resistive_command(target, ctx, strap, refused)
            if not command or command in sent:
                continue
            spi = target["spi"]
            return {"version": RAIL_VERSION, "kind": "resistive", "board": target.get("board"),
                    "test": {"commands": [command], "pins": [spi["sck"], spi["mosi"], spi["cs"]]}, "refused": refused,
                    "why": f"{target.get('board')} states an SPI touch on CS {spi['cs']}: read at rest, nobody asked"}
        pair = {"sda": target.get("sda"), "scl": target.get("scl")}
        if not _pin(pair["sda"]) or not _pin(pair["scl"]) or _touch_found(ctx.get("lines"), pair):
            continue
        if target.get("contradicted"):
            refused.append({"board": target.get("board"), "gpio": None, "why": "the record contradicts its board file"})
            continue
        excluded = {entry["gpio"]: entry["why"] for entry in unsafe_pins(ctx, [pair])}
        found = _wake_command(target, pair, lambda gpio, excluded=excluded: _wake_unsafe(gpio, pins, excluded, strap), refused)
        if not found or found[0] in sent:
            continue
        command, used, what, gpio = found
        return {"version": RAIL_VERSION, "kind": "wake", "board": target.get("board"), "test": {"commands": [command], "pins": used},
                "refused": refused, "why": f"{target.get('board')} states its touch {what} on GPIO {gpio}; {pair['sda']}/{pair['scl']} shows no touch part yet"}
    return {"version": RAIL_VERSION, "kind": "none", "board": None, "test": None, "refused": refused,
            "why": "no shortlisted board has a safe touch read, reset or enable left to try"}

def lamp_map_lines(map_):
    """rail.js lampMapLines()."""
    if not MAP_ID.match((map_ or {}).get("id") or ""):
        return None
    allwords = str(map_.get("line") or "").split()

    def field(key):
        return next((w[len(key) + 1:] for w in allwords if w.startswith(key + "=")), None)
    degrees = shown_degrees({"rot": field("rot"), "rotm": field("rotm")})
    keys = ["swap_xy", "mirror_x", "mirror_y"]
    shown = turned_flags([1 if field(k) == "1" else 0 for k in keys], degrees) if degrees % 360 else None
    words = (["id=" + map_["id"]] + [w for w in allwords if w.split("=")[0] in LAMP_KEYS and not (shown and w.split("=")[0] in keys)]
             + ([f"{k}={v}" for k, v in zip(keys, shown)] if shown else []))
    lines, at = ["lamp map clear"], "lamp map"
    for word in words:
        if len("lamp map " + word) > CONSOLE_LINE_MAX:
            return None
        if len(at + " " + word) > CONSOLE_LINE_MAX:
            lines.append(at)
            at = "lamp map"
        at += " " + word
    return lines + [at]


def map_pins(line):
    """rail.js mapPins()."""
    out = set()
    for word in str(line or "").split():
        key, equals, value = word.partition("=")
        if key not in ("sig", "data", "ispi", "pwr", "expbus") or not equals:
            continue
        for item in value.split(","):
            head = item.split(":")[0]
            if re.fullmatch(r"\d+", head):
                out.add(int(head))
    return sorted(out)


def _lamp_search(map_, groups, records):
    staged = lamp_map_lines(map_) if map_ else []
    done = {"test": None, "found": None}
    if staged is None:
        return dict(done, kind="no_map", why="the map's id or a word of its line does not fit the probe's console line")

    def step(pins, white, kind, why, level=1):
        # rail.js lampSearch(): a timed-out question is asked once more, then the search stops.
        silent = sum(1 for record in records if record.get("answer") is None and record.get("white") is white
                     and (not white or record.get("map") == map_["id"]) and lamp_pins(record) == pins
                     and (not pins or lamp_level(record) == level))
        if silent > 1:
            return dict(done, kind="unanswered_twice", why="the lamp question was not answered twice")
        blink = bool(pins) or bool(white)   # nothing to blink in the bare check
        command = ("lamp" + (" pins=" + ",".join(f"{g}:{level}" for g in pins) if pins else "") + (" white=1" if white else "" if map_ else " white=0") + f" hold={LAMP_HOLD_MS}"
                   + (f" blink={LAMP_BLINK_MS}" if blink else ""))
        return {"kind": kind, "found": None, "why": why, "test": {"commands": (staged if white else []) + [command], "command": command, "pins": pins,
                                                                  "level": level, "white": white, "hold_ms": LAMP_HOLD_MS, "blink": blink,
                                                                  **({"blink_ms": LAMP_BLINK_MS} if blink else {}),
                                                                  "question": LAMP_BLINK_QUESTION if blink else LAMP_QUESTION, "why": why,
                                                                  **({"retry": 1} if silent else {})}}

    mine = [l for l in records if l.get("map") == map_["id"]] if map_ else [l for l in records if l.get("white") is False and not l.get("map")]
    tried = [l for l in mine if lamp_answered(l)]
    shown = f"{map_['id']} white" if map_ else "no map drawn"
    if map_:
        if any(l.get("white") == "failed" for l in mine):
            return dict(done, kind="no_frame", why=f"{map_['id']} did not come up on the probe, so no white frame shows a lamp; the board-settings test decides")
        alone = next((l for l in tried if not lamp_pins(l)), None)
        if alone is None:
            return step([], True, "map_trial", f"{map_['id']} drawn white with its own pins: does it light the screen?")
        if is_lit(alone):
            bare = next((l for l in records if l.get("white") is False and not lamp_pins(l) and lamp_answered(l)), None)
            if bare is None:
                return step([], False, "always_on_check", f"{map_['id']} lights the screen: is it lit with nothing driven at all?")
            if is_lit(bare):
                return dict(done, kind="always_on", why="lit with nothing driven: the lamp is always on")
            return dict(done, kind="map_lamp", why=f"the lamp is a pin {map_['id']} drives")
    groups_tried = [l for l in tried if lamp_pins(l)]
    group = lit_group(groups_tried)
    if group is None:
        for level in (1, 0):
            seen = {",".join(map(str, lamp_pins(l))) for l in groups_tried if lamp_level(l) == level}
            nxt = next((i for i, g in enumerate(groups) if ",".join(map(str, g)) not in seen), -1)
            if nxt >= 0:
                return step(groups[nxt], bool(map_), "group_search",
                            f"{shown} with group {nxt + 1} of {len(groups)} held {'high' if level else 'low, for an active-low lamp'}", level)
        return dict(done, kind="exhausted", why=f"every safe group was held high and then low with {shown} and the screen stayed dark")
    left = group["left"]
    if not left:
        return dict(done, kind="lost", why="the answers contradict each other: no pin of the lit group is left")
    if group["gpio"] is not None:
        return dict(done, kind="found", found={"gpio": left[0], "level": group["level"]},
                    why=f"GPIO {left[0]} lights the screen with {shown}, held {'high' if group['level'] else 'low'}")
    half = left if len(left) == 1 else left[:math.ceil(len(left) / 2)]
    return step(half, bool(map_), "halving", f"GPIO {left[0]} alone, to confirm" if len(left) == 1 else f"halving the lit group: {len(half)} of {len(left)}", group["level"])

def lamp_step(ctx, corpus):
    """rail.js lampStep()."""
    live = [ctx["touch_bus"]] if ctx.get("touch_bus") else []
    excluded = unsafe_pins(ctx, live)
    for e in ctx.get("power_enable") or []:
        if _is_int(e.get("gpio")) and not any(x["gpio"] == e["gpio"] for x in excluded):
            excluded.append({"gpio": e["gpio"], "why": "the map's power enable"})
    for gpio in map_pins((ctx.get("map") or {}).get("line")):
        if not any(x["gpio"] == gpio for x in excluded):
            excluded.append({"gpio": gpio, "why": "a pin of the map drawn white"})
    no = {e["gpio"] for e in excluded}
    shortlist, prior = set(ctx.get("shortlist") or []), {}
    for c in (corpus or {}).get("candidates") or []:
        sig = c.get("sig") or []
        slot = 6 if c.get("bus") == "spi" else 4 if c.get("bus") == "rgb" else 5
        bl = sig[slot] if slot < len(sig) else None
        if _is_int(bl) and bl >= 0:
            prior[bl] = prior.get(bl, 0) + (10 if c.get("id") in shortlist else 1)
    tier = {"free": 0, "pulled": 1, "unknown": 2}
    rows = [(int(g), tier.get(backlight_tier(p.get("state"), p.get("mv", -1), p.get("mv_up", -1)), 3)) for g, p in (ctx.get("pins") or {}).items()]
    pins = [gpio for gpio, rank in sorted((r for r in rows if r[0] not in no and r[1] < 3), key=lambda r: (-prior.get(r[0], 0), r[1], r[0]))]
    groups = [pins[at:at + GROUP_MAX] for at in range(0, len(pins), GROUP_MAX)]
    if ctx.get("tech") in NO_LAMP:
        search = {"kind": "skip", "test": None, "found": None, "why": f"{ctx['tech']} glass has no lamp to find"}
    else:
        search = _lamp_search(ctx.get("map") or None, groups, [l for l in ctx.get("lines") or [] if l.get("t") == "lamp"])
    return {"version": RAIL_VERSION, "pins": pins, "groups": groups, "prior": {str(g): prior[g] for g in pins if prior.get(g)},
            "excluded": excluded,
            "why": "every safe pin, the ones corpus maps name as a backlight first" if pins else "no safe pin is left for the lamp",
            "search": search}
