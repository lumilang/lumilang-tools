"""setup.js's twin: the setup line's fields, the obs/1 vocabulary, the rule table, the touch test's raw evidence
(HW-75) and the touch transform it implies. Standard library only; held to the same vectors. @req SRV-35 @req SRV-36
@req HW-75 @req HW-149
"""

import json
import math
import os
import re

from board_fingerprint import secret_key

OBS_SCHEMA = "obs/1"
RULES_VERSION = "rules/1"
FIT_VERSION = "touch-fit/1"
OBS_MAX = 32
OBS_TEXT_MAX = 200
EVENTS_MAX = 24

# ---------------------------------------------------------------------------------------------- the setup line

# setup_fields.json: the schema the panel's table, both twins and the composers are held to (HW-149).
SCHEMA = json.load(open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "setup_fields.json")))
LINE_MAX = SCHEMA["line_max"] - len(SCHEMA["verb"])  # a line body: the panel's 511 bytes hold the verb too
BODY_MAX = SCHEMA["body_max"]
SETUP_FIELDS = {row["key"]: row for row in SCHEMA["fields"]}
KEYS = list(SETUP_FIELDS)
PIN_FIELDS = [row["key"] for row in SCHEMA["fields"] if row.get("pins")]
# panel_setup.c's pwr= (board_io_power_parse): 1-4 GPIO:level pairs, GPIO 0-48 without a leading zero, each GPIO once.
POWER = re.compile(r"(?:[0-9]|[1-3][0-9]|4[0-8]):[01](?:,(?:[0-9]|[1-3][0-9]|4[0-8]):[01]){0,3}")
# panel_setup.c's out= (board_io_out_parse): 1-4 `relay:G:L` or `rgb:R:G:B:L` (one rgb at most) with an optional boot word, GPIO 0-48 without a leading zero, each GPIO once;
# the boot word alone is read tolerantly (an unknown one means off), so any word of 1-8 letters, digits or underscores passes.
PIN = r"(?:[0-9]|[1-3][0-9]|4[0-8])"
OUTPUT = re.compile(rf"(?:relay:{PIN}|rgb:{PIN}:{PIN}:{PIN}):[01](?::[A-Za-z0-9_]{{1,8}})?")


def _output_pins(v):
    return [pin for item in v.split(",") for pin in item.split(":")[1:4 if item.startswith("rgb") else 2]]


# panel_setup.c's wake= (wake_line_parse): 1-8 `id.class.pin.level.pull.modes.action` tokens, a pin 0-63 or `-`, each id and each pin once, at most 96 bytes
# (letters as in setup.js: class gtsnxmripvuc, level lhe, pull nudx, modes aoldhp in order, action cdshpki).
WAKE_TOKEN = re.compile(r"[a-z0-9_]{1,8}\.[gtsnxmripvuc]\.(?:[0-9]|[1-5][0-9]|6[0-3]|-)\.[lhe]\.[nudx]\.(?=[aoldhp])a?o?l?d?h?p?\.[cdshpki]")


def _wake_pins(v):
    return [pin for pin in (token.split(".")[2] for token in v.split(",")) if pin != "-"]


# An I2C address 0x08-0x77, as part= and exhold= write it.
ADDRESS = r"0[xX](?:0[89a-fA-F]|[1-6][0-9a-fA-F]|7[0-7])"
# panel_setup.c's part= (board_io_part_parse): `chip:bus:address:interrupt` then the chip's values, one chip of each purpose and each bus address once;
# bus touch (the line's tsda/tscl) or `sda.scl` (two different GPIOs 0-48 of another I2C bus), interrupt GPIO 0-48 or `-`; ina226 values: shunt micro-ohms,
# orientation 1|-1|0, cells 1-8; the clocks, the light sensor and the motion sensor take none, and neither do the two AXP2101 display rails
# (cores3bl: M5Stack CoreS3 backlight, ws206pwr: Waveshare AMOLED 2.06 panel supply; only some panel images set them).
PART_HEAD = rf"(?:touch|{PIN}\.{PIN}):{ADDRESS}:(?:{PIN}|-)"
PART = re.compile(rf"ina226:{PART_HEAD}:[1-9][0-9]{{0,6}}:(?:1|-1|0):[1-8]|(?:rx8130|pcf85063|pcf8563|veml7700|bmi270|icm42670|cores3bl|ws206pwr):{PART_HEAD}")
PART_PURPOSE = {"ina226": "power monitor", "rx8130": "clock", "pcf85063": "clock", "pcf8563": "clock", "veml7700": "light sensor", "bmi270": "motion sensor", "icm42670": "motion sensor", "cores3bl": "panel rail", "ws206pwr": "panel rail"}


def _part_bus(item):
    """An item's own bus pins, [] on the touch pair."""
    bus = item.split(":")[1]
    return [] if bus == "touch" else bus.split(".")


def _part_pins(v):
    return [pin for item in v.split(",") for pin in [item.split(":")[3], *_part_bus(item)] if pin != "-"]


# panel_setup.c's bsense= (board_io_sense_parse): charging, external power and a fitted cell in that order, 1-3 items, each `G:L` (GPIO 0-48 read at
# level 0 or 1), `current_sign` (the power monitor's current) or `-` (not read), not all `-`.
SENSE = re.compile(rf"(?:{PIN}:[01]|current_sign|-)(?:,(?:{PIN}:[01]|current_sign|-)){{0,2}}")
SENSE_ROLES = ["charging", "external", "present"]


def _sense_pins(v):
    return [item.split(":")[0] for item in v.split(",") if ":" in item]


def _first_pins(v):
    return [item.split(":")[0] for item in v.split(",")]


def _knob_pins(v):
    """knob= ends in the changes a click, which are no GPIO."""
    return v.split(",")[:2]


# A pin field's GPIO texts, by key; every other pin field names its pin first in each item.
PIN_TEXTS = {"out": _output_pins, "part": _part_pins, "wake": _wake_pins, "bsense": _sense_pins, "knob": _knob_pins}


# panel_setup.c's exhold= (board_io_expander_holds_parse): 1-4 0xAA:P:L, address 0x08-0x77, pin 0-15, each address and pin once.
HOLD = rf"{ADDRESS}:(?:[0-9]|1[0-5]):[01]"
HOLDS = re.compile(rf"{HOLD}(?:,{HOLD}){{0,3}}")
FORBIDDEN = {"mac", "ssid", "pass"}
WORD = re.compile(r"[\x21-\x7e]{1,64}")
INT = re.compile(r"-?(?:[0-9]{1,9}|0x[0-9a-fA-F]{1,8})")
BOARD = re.compile(r"[A-Za-z0-9:_.-]{1,31}")


def _to_int(v):
    return int(v, 16) if "x" in v else int(v, 10)


def _fit_ok(v):
    """panel_setup.c's tcal= (xpt2046_fit.h xpt_cal_ok): x0,x1,y0,y1,swap, each axis spanning 400 counts, swap 0 or 1."""
    parts = v.split(",")
    if len(parts) != 5 or not all(INT.fullmatch(p) for p in parts):
        return False
    x0, x1, y0, y1, swap = (_to_int(p) for p in parts)
    return abs(x1 - x0) >= 400 and abs(y1 - y0) >= 400 and swap in (0, 1)


def _value_ok(row, v):
    """A value of its row's kind; the kinds' own checks are code (panel_setup.c's parsers), the sets and limits are the row's."""
    kind = row["kind"]
    if "words" in row:
        return v in row["words"]
    if kind == "bool":
        return v in ("0", "1")
    if kind in ("int", "byte", "aspect"):
        low, high = row.get("range", (None, None))
        return INT.fullmatch(v) is not None and (low is None or low <= _to_int(v) <= high)
    if kind == "power":
        gpios = [pair.split(":")[0] for pair in v.split(",")]
        return POWER.fullmatch(v) is not None and len(set(gpios)) == len(gpios)
    if kind == "wake":
        tokens = v.split(",")
        if len(v) > 96 or len(tokens) > 8 or not all(WAKE_TOKEN.fullmatch(t) for t in tokens):
            return False
        pins = _wake_pins(v)
        return len({t.split(".")[0] for t in tokens}) == len(tokens) and len(set(pins)) == len(pins)
    if kind == "parts":
        items = v.split(",")
        if not all(PART.fullmatch(item) and len(set(_part_bus(item))) == len(_part_bus(item)) for item in items):
            return False
        return len({PART_PURPOSE[item.split(":")[0]] for item in items}) == len({":".join(item.lower().split(":")[1:3]) for item in items}) == len(items)
    if kind == "outputs":
        pins = _output_pins(v)
        items = v.split(",")
        return len(items) <= 4 and all(OUTPUT.fullmatch(item) for item in items) and sum(item.startswith("rgb") for item in items) <= 1 and len(set(pins)) == len(pins)
    if kind == "fit":
        return _fit_ok(v)
    if kind == "holds":
        holds = [":".join(hold.split(":")[:2]) for hold in v.lower().split(",")]
        return HOLDS.fullmatch(v) is not None and len(set(holds)) == len(holds)
    if kind == "sense":
        return SENSE.fullmatch(v) is not None and any(item != "-" for item in v.split(","))
    if kind in ("list", "rgb"):
        parts = v.split(",")
        return (len(parts) == row["count"] if kind == "rgb" else len(parts) <= row["count"]) and all(INT.fullmatch(p) for p in parts)
    return WORD.fullmatch(v) is not None and len(v) < row["size"] and '"' not in v and "\\" not in v


# HW-40: tsck and tmosi give the touch chip an SPI bus of its own, which works only whole: both, its data line and its chip select.
# A line without `id` changes only the fields it names, so the panel judges the whole of that one.
TOUCH_BUS = ("tsck", "tmosi", "tmiso", "tcs")
# The touch keys an image that cannot open TOUCH_BUS gets none of: it would look for the touch on the display's pins.
TOUCH_KEYS = (*TOUCH_BUS, "tctrl", "tcal")


def _stated(fields, key):
    return key in fields and _to_int(fields[key]) >= 0


def _own_touch_bus(fields):
    return _stated(fields, "tsck") or _stated(fields, "tmosi")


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
        elif not _value_ok(SETUP_FIELDS[key], value):
            errors.append(f"line.{key}:value")
        else:
            fields[key] = value
    if not fields.get("id") or not BOARD.fullmatch(fields["id"]) or len(fields["id"]) >= SETUP_FIELDS["id"]["size"]:
        errors.append("line.id:required")
    if fields.get("id") and _own_touch_bus(fields):
        errors.extend(f"line.{key}:required" for key in TOUCH_BUS if not _stated(fields, key) and f"line.{key}:value" not in errors)
    if pins:
        for key in PIN_FIELDS:
            if key not in fields:
                continue
            texts = PIN_TEXTS.get(key, _first_pins)(fields[key])
            gpios = [g for g in (_to_int(x) for x in texts) if g >= 0]
            if any(str(g) not in pins for g in gpios):
                errors.append(f"line.{key}:pin_absent")
            elif key not in COPROCESSOR_FIELDS and any(pins[str(g)]["c"] == "R" for g in gpios):
                errors.append(f"line.{key}:pin_reserved")
    unique = list(dict.fromkeys(errors))
    return {"ok": not unique, "errors": unique, "fields": fields, "board": fields.get("id")}


SIG_ROLES = {"spi": ["sck", "mosi", "miso", "cs", "dc", "rst", "bl", "busy"], "i80": ["wr", "rd", "dc", "cs", "rst", "bl"],
             "rgb": ["de", "vsync", "hsync", "pclk", "bl"], "dsi": ["rst", "bl"]}
ONE_ROLE = {"tsda": "touch_sda", "tscl": "touch_scl", "trst": "touch_rst", "tirq": "touch_int", "tcs": "touch_cs", "tmiso": "touch_miso", "tsck": "touch_sck", "tmosi": "touch_mosi"}
LIST_ROLES = {"ispi": ["ispi_cs", "ispi_sck", "ispi_sda"], "expbus": ["exp_sda", "exp_scl"],
              "sdio": ["sdio_clk", "sdio_cmd", "sdio_d0", "sdio_d1", "sdio_d2", "sdio_d3", "sdio_reset"], "colink": ["colink_tx", "colink_rx"], "knob": ["knob_a", "knob_b"]}
COPROCESSOR_FIELDS = ("sdio", "colink")   # a coprocessor's declared lines are never pin_reserved
READ_ROLES = {"miso", "busy", "touch_int", "touch_miso", "colink_rx", "knob_a", "knob_b", *(f"key{i}" for i in range(6)), *(f"wake{i}" for i in range(8)), *(f"part{i}" for i in range(4)), *SENSE_ROLES}
OUTPUT_ROLES = [role for i in range(4) for role in (f"output{i}", f"output{i}_red", f"output{i}_green", f"output{i}_blue")]
WAKE_ROLES = [f"wake{i}" for i in range(8)]
PART_ROLES = [f"part{i}" for i in range(4)]
PART_BUS_ROLES = [f"part{i}_{line}" for i in range(4) for line in ("sda", "scl")]
PIN_ROLES = list(dict.fromkeys([r for rs in SIG_ROLES.values() for r in rs] + [f"sig{i}" for i in range(8)] + [f"d{i}" for i in range(16)]
                               + list(ONE_ROLE.values()) + [r for rs in LIST_ROLES.values() for r in rs] + [f"key{i}" for i in range(6)] + [f"power{i}" for i in range(4)] + OUTPUT_ROLES + WAKE_ROLES + PART_ROLES + PART_BUS_ROLES + SENSE_ROLES))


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
        for role, v in zip(roles, items(key)):
            add(key, role, v)
    for i, v in enumerate(items("keys")):
        add("keys", f"key{i}", v)
    for i, v in enumerate(items("pwr")):
        add("pwr", f"power{i}", v.split(":")[0])
    for i, token in enumerate(items("wake")):
        if token.split(".")[2] != "-":
            add("wake", f"wake{i}", token.split(".")[2])
    for i, item in enumerate(items("part")):
        if item.split(":")[3] != "-":
            add("part", f"part{i}", item.split(":")[3])
        for at, pin in enumerate(_part_bus(item)):
            add("part", f"part{i}_{'scl' if at else 'sda'}", pin)
    for i, item in enumerate(items("bsense")):
        if ":" in item:
            add("bsense", SENSE_ROLES[i], item.split(":")[0])
    for i, item in enumerate(items("out")):
        kind, *rest = item.split(":")
        for at, colour in enumerate(("red", "green", "blue") if kind == "rgb" else ("",)):
            add("out", f"output{i}_{colour}" if colour else f"output{i}", rest[at])
    return out


def normalise_line(line):
    p = parse_line(line)
    return " ".join(f"{k}={p['fields'][k]}" for k in KEYS if k in p["fields"]) if p["ok"] else None


def apply_edits(line, edits):
    p = parse_line(line)
    if not p["ok"]:
        return None
    return normalise_line(" ".join(f"{k}={v}" for k, v in {**p["fields"], **edits}.items()))


# ---------------------------------------------------------------------------------------------- the composer


def _need(row, bus):
    need = row["need"]
    return need if isinstance(need, str) else need.get(bus, need["*"])


def _list_of(fields, key):
    return [_to_int(item) for item in fields[key].split(",")] if key in fields else []


def _wired(items, at):
    return at < len(items) and items[at] >= 0


def _config_problems(fields, problems):
    """What the panel refuses of a whole line whose every field passed alone (panel_setup.c config_refused)."""
    bus, sig, rgb, expio = fields["bus"], _list_of(fields, "sig"), _list_of(fields, "rgb"), _list_of(fields, "expio")
    link, expander_pins = _list_of(fields, "dsi"), _list_of(fields, "expbus")
    for key in ("w", "h", *(("dw",) if bus in ("i80", "rgb") else ())):
        if key in fields and _to_int(fields[key]) <= 0:
            problems.append(f"line.{key}:value")
    minimum = SETUP_FIELDS["sig"]["min"].get(bus)
    if "sig" in fields and minimum is not None:
        if len(sig) < minimum:
            problems.append("line.sig:too_short")
        elif bus != "dsi" and not _wired(sig, 0):
            problems.append("line.sig:unwired")
    if bus in ("rgb", "dsi"):
        if "rgb" in fields and rgb[0] <= 0:
            problems.append("line.rgb:value")
        if bus == "dsi" and "dsi" in fields and not (link[0] > 0 and link[1] > 0):
            problems.append("line.dsi:value")
    if bus == "rgb":
        if "sig" in fields and not (_wired(sig, 1) and _wired(sig, 2) and _wired(sig, 3)):
            problems.append("line.sig:unwired")
        init_bus = _list_of(fields, "ispi")   # @req HW-201: each init line on a GPIO or on its expander pin
        on_expander = ["exp" in fields and _wired(expio, 4 + at) for at in range(3)]
        if fields.get("ctrl", "").lower().startswith("st7701") and not all(
                on_expander[at] or _wired(init_bus, at) for at in range(3)):
            problems.append("line.ispi:required")
    if "exp" in fields and not (_wired(expander_pins, 0) and _wired(expander_pins, 1)):
        problems.append("line.expbus:required")
    if fields.get("epd") == "tricolour" and fields.get("epdopt") not in ("bwr", "bwy"):
        problems.append("line.epdopt:required")


def _lacks(fields):
    """The fields a board should state and the line lacks, with what the panel does without them: [{field, why}]."""
    lacks, grouped = [], set()
    for name, group in SCHEMA["groups"].items():
        grouped.update(key for keys in group["any"] for key in keys)
        if not any(all(key in fields for key in keys) for keys in group["any"]):
            lacks.append({"field": name, "why": group["lack"]})
    for row in SCHEMA["fields"]:
        if _need(row, fields.get("bus")) != "expected" or row["key"] in grouped:
            continue
        if row["key"] not in fields or (row.get("complete") and any(item < 0 for item in _list_of(fields, row["key"]))):
            lacks.append({"field": row["key"], "why": row.get("lack", "")})
    for rule in SCHEMA["expect_with"]:
        if any(key in fields for key in rule["when"]):
            lacks.extend({"field": key, "why": rule["lack"]} for key in rule["keys"] if key not in fields)
    return lacks


def compose_line(fields_in, caps=None):
    """The setup line for a board's fields (key -> string, number, boolean or a list of them) -> {ok, errors, line, lacks, dropped}:
    the schema's order, `dmm` derived whenever a size is stated, every field the bus requires present, the line the panel accepts.
    `lacks` is what a board should state and the line omits; `caps` (the image's setup_<key> capabilities) drops what it does not
    read into `dropped`. The body is at most BODY_MAX bytes: the sender adds mac=, fp= and share=, then seal_line."""
    def text(value):
        if isinstance(value, (list, tuple)):
            return ",".join(str(item) for item in value)
        return str(int(value)) if isinstance(value, bool) else str(value)

    parsed = parse_line(" ".join(f"{key}={text(value)}" for key, value in fields_in.items() if value is not None))
    if not parsed["ok"]:
        return {"ok": False, "errors": parsed["errors"], "line": None, "lacks": [], "dropped": []}
    fields, problems, dropped = parsed["fields"], [], []
    derive = SCHEMA["derive"]["dmm"]
    width, height = derive["from"]
    for key in (width, height):
        if key in fields and not 0 < _to_int(fields[key]) <= derive["limit_mm"]:
            problems.append(f"line.{key}:value")
    if (width in fields) != (height in fields):
        problems.append(f"line.{height if width in fields else width}:required")
    elif width in fields and not problems:
        derived = math.floor(math.sqrt(_to_int(fields[width]) ** 2 + _to_int(fields[height]) ** 2) + 0.5)
        if "dmm" in fields and abs(_to_int(fields["dmm"]) - derived) > derive["tolerance_mm"]:
            problems.append("line.dmm:size_disagrees")
        fields["dmm"] = str(derived)
    if caps is not None:
        own = _own_touch_bus(fields)
        for key in list(fields):
            row = SETUP_FIELDS[key]
            word_cap = row.get("word_caps", {}).get(fields[key])
            if (row["cap"] != "baseline" and row["cap"] not in caps) or (word_cap and word_cap not in caps):
                dropped.append(key)
                del fields[key]
        for key in [key for key in TOUCH_KEYS if key in fields] if own and not _own_touch_bus(fields) else []:
            dropped.append(key)
            del fields[key]
    for row in SCHEMA["fields"]:
        if _need(row, fields.get("bus")) == "required" and row["key"] not in fields:
            problems.append(f"line.{row['key']}:required")
    if "bus" in fields:
        _config_problems(fields, problems)
    line = " ".join(f"{key}={fields[key]}" for key in KEYS if key in fields)
    if len(line.encode()) > BODY_MAX:
        problems.append("line:too_long")
    errors = list(dict.fromkeys(problems))
    return {"ok": not errors, "errors": errors, "line": None if errors else line, "lacks": [] if errors else _lacks(fields), "dropped": dropped}


def seal_line(line):
    """`len=N` in front of a composed line, N its UTF-8 bytes: the panel (HW-147) refuses a line that arrives with a different count."""
    return f"len={len(line.encode())} {line}"


# ---------------------------------------------------------------------------------------------- observations

FLAG, DEG, COUNT, BOOLV, TEXT, OFFSET, SHAPE = "flag", "deg", "count", "bool", "text", "offset", "shape"
U, M, UD = ["user"], ["measured"], ["user", "derived"]
OBS_KINDS = {
    "screen.blank": [FLAG, U], "screen.white": [FLAG, U], "screen.black": [FLAG, U],
    "backlight.on": [FLAG, U], "backlight.off": [FLAG, U],
    "colour.inverted": [FLAG, U], "colour.swapped": [FLAG, U], "colour.byteswapped": [FLAG, U],
    "image.mirrored_x": [FLAG, U], "image.mirrored_y": [FLAG, U], "image.rotated": [DEG, U],
    "image.shifted": [FLAG, U], "image.garbled": [FLAG, U], "image.partial": [FLAG, U], "image.shape": [SHAPE, U],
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
    if kind_type == SHAPE:
        return isinstance(v, str) and v in SHAPES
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
    {"id": "swap-bytes-colour", "kind": "colour.byteswapped", "bus": ["spi", "qspi", "i80"], "flip": ["swap_bytes"]},
]
# The shapes a letter F takes on the glass (the probe's `draw letter` answers) as [swap_xy, mirror_x, mirror_y]: the RGB
# driver swaps the axes first and mirrors the result, so a point lands at mirror(swap(point)).
SHAPES = {
    "mirror_x": [0, 1, 0], "upside_down": [0, 1, 1], "mirror_y": [0, 0, 1], "turn_cw": [1, 1, 0],
    "turn_ccw": [1, 0, 1], "transpose": [1, 0, 0], "transpose_anti": [1, 1, 1],
}
SHAPE_KEYS = ["swap_xy", "mirror_x", "mirror_y"]


def _after(a, b):
    return [a[0] ^ b[0], a[1] ^ (b[2] if a[0] else b[1]), a[2] ^ (b[1] if a[0] else b[2])]


def shape_flags(flags, shape):
    """The three flags that draw the picture upright, from the flags it was drawn with and the shape the person saw."""
    turn = SHAPES[shape]
    return _after(flags, [1, turn[2], turn[1]] if turn[0] else turn)


def turned_flags(flags, degrees):
    """setup.js turnedFlags(): the triple that draws what the shown rotation turns and then `flags` draw."""
    return _after(flags, [[0, 0, 0], [1, 1, 0], [0, 1, 1], [1, 0, 1]][int(degrees / 90) % 4])   # _after(a, b): b draws first, then a


def shown_degrees(fields):
    """setup.js shownDegrees(): `rot`, else the mounting `rotm`."""
    value = fields.get("rot") or fields.get("rotm") or "0"
    return int(value) if str(value).isdigit() else 0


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
    wired = {}
    for o in c["observations"]:
        if OBS_KINDS[o["kind"]][1] == M or o["kind"] in NOT_SYMPTOMS:
            continue
        if o["kind"] == "image.shape":
            degrees = shown_degrees(p["fields"])
            drawn = turned_flags([1 if p["fields"].get(k) == "1" else 0 for k in SHAPE_KEYS], degrees)
            wired = {k: str(v) for k, v in zip(SHAPE_KEYS, turned_flags(shape_flags(drawn, o["value"]), -degrees))}
            rules.append("shape-" + o["value"].replace("_", "-"))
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
    flip.update(k for k in SHAPE_KEYS if k in wired and wired[k] != ("1" if p["fields"].get(k) == "1" else "0"))
    fields = [k for k in KEYS if k in flip]
    edits = {k: wired[k] if k in wired else "0" if p["fields"].get(k) == "1" else "1" for k in fields}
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
