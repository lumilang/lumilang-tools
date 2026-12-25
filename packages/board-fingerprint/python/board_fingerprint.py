"""The board fingerprint record (v3, and v2 as stored), its matcher, the setup questions, the library loader and the setup payload builder.

Pure standard library. The twin of ../index.js: same names in snake_case, same results on ../vectors/*.json.
@req HW-34 @req HW-35 @req HW-36 @req HW-38 @req SRV-65
"""

import json
import math
import re

VERSION = "0.6.0"
RECORD_V = 4
RISKY_STRAPS = {"ESP32-S3": [0, 3, 45, 46], "ESP32-S2": [0, 45, 46], "ESP32": [0, 2, 5, 12, 15], "ESP32-C3": [2, 8, 9],
                "ESP32-C6": [8, 9, 15], "ESP32-P4": [34, 35, 36, 37, 38]}
# Record versions this build reads: v2 is what panels on older firmware send and what is stored.
RECORD_VERSIONS = [2, 3, 4]
QS = 2
# Question-set versions this build reads; qs 1 answers are a subset of qs 2's and mean the same.
QS_READ = [1, 2]
SETUP_SCHEMA = "setup/1"
# The one line beside "Identify my board" (probe/FINGERPRINT.md §5.2); it links to the explanation.
IDENTIFY_LINK_TEXT = "What identification records"
# The terms-of-service usage sentence (§5.2). [lawyer]
TOS_SENTENCE = (
    "Submitted fingerprints and board configurations may be stored, used to improve detection and published as part "
    "of the board library."
)
# The contribution step's required tick box (§5.7). CC0 is a dedication: no operator is named. [lawyer]
CONTRIBUTION_LICENCE_VERSION = "contribution-licence-2"
CONTRIBUTION_LICENCE_TEXT = (
    "No personal data is in the photo or the text. The photo is only used to verify the settings and is deleted "
    "afterwards. The text is released under CC0 1.0."
)
EXPERIMENTAL = (
    "Board identification is experimental: it only gets better with real setups, so it often says a board is new."
)

K = {
    "T_PINS": 0.4, "T_DECAY": 0.8, "T_UNIT": 0.15, "MARGIN_X": 1.5, "MARGIN_ADD": 0.1, "MIN_LOADED": 4, "MIN_DECAY": 6,
    "MV_DIFF": 3, "W_DECAY": 0.5, "W_I2C": 0.3, "W_USB": 0.1, "W_STRAP": 0.05,
    "Q_MIN_GAIN": 0.1, "Q_MAX": 4, "Q_MAX_OPTIONS": 8, "SIZE_SIGMA": 0.29, "SIZE_FLOOR": 0.1, "SIZE_SNAP": 0.03, "SIZE_HARD": 0.1, "DRIVE_TOP": 3, "MAX_CANDIDATES": 10, "RECORD_MAX_BYTES": 3584,
}

CHIPS = ["ESP32", "ESP32-S2", "ESP32-S3", "ESP32-C3", "ESP32-C5", "ESP32-C6", "ESP32-H2", "ESP32-P4"]
MEASURED = "FHLAXU"
PSRAM_MODES = ["oct", "quad", "hex", "none"]
PSRAM_SRC = ["efuse", "mr", "none"]
RECORD_KEYS = ["t", "v", "src", "fw", "fwk", "build", "chip", "rev", "cores", "cpu_mhz", "pkg", "blk", "strap", "rst", "flash", "psram",
               "con", "usb", "pins", "adc", "temp_dc", "decay", "race", "i2c", "user"]
DECAY_KEYS = ["sweep", "cap_us", "pull_cap_us", "watch_us", "trials", "order", "scan", "method", "input", "polls",
              "poll_cyc", "floor_cyc", "pins"]
ADC_KEYS = ["path", "scheme", "atten", "settle_us", "n", "pull_held", "ref"]
RACE_KEYS = ["n", "pins", "rise", "fall"]
HEX2 = re.compile(r"[0-9a-f]{2}")
HEX4 = re.compile(r"[0-9a-f]{4}")
HEX16 = re.compile(r"[0-9a-f]{16}")
PRINTABLE = re.compile(r"[\x20-\x7e]*")
PIN_ENTRY = re.compile(r"([0-9]{1,2})=([FHLAXUORBN])([01-])([01-])(?::([0-9]{1,2}|-),([0-9]{1,2}|-))?")
# v3: full millivolts under the pull-up, the pull-down and both, and the largest gap between two repeats.
PIN_ENTRY_V3 = re.compile(
    r"([0-9]{1,2})=([FHLAXUORBN])([01-])([01-])(?::([0-9]{1,4}|-),([0-9]{1,4}|-),([0-9]{1,4}|-)(?:~([0-9]{1,4}))?)?")
DECAY_DECLINED = re.compile(r"([0-9]{1,2})=dnn")
# v4 (§1.3): letter-named fields in this order, each written only when measured; a phase that did not cross is absent.
DECAY_FIELDS_V4 = [("u", "rpu", 1e9), ("d", "fpd", 1e9), ("r", "rf", 1e9), ("f", "ff", 1e9), ("a", "er", 999999), ("b", "ef", 999999),
                   ("s", "sp", 999), ("i", "idle", 1)]
# A pulled cell `-` and the pull class `-` occur only in a v2 record re-encoded offline (method cfg).
DECAY_ENTRY = re.compile(
    r"([0-9]{1,2})=([bsvh-])([umn])([umn])([01-]):(-?[0-9]{1,9}|-),(-?[0-9]{1,9}|-),(-?[0-9]{1,9}),(-?[0-9]{1,9}),"
    r"([0-9]{1,6}|-),([0-9]{1,6}|-),([0-9]{1,3}|-)(!?)")
DECLINED = -3  # the codes a decay cell carries instead of a time: -1 no crossing, -2 could not start, -3 declined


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

NESTED = {"flash": ["mb", "mfr", "dev"], "psram": ["mb", "mode", "vid", "src"], "con": ["u0", "usj"], "usb": ["vid", "pid"],
          "user": ["qs", "shape", "diagonal", "touch", "tech"], "decay": DECAY_KEYS, "adc": ADC_KEYS, "race": RACE_KEYS}


def _check_adc(r):
    """A v3 or v4 record's `adc` block (§1.2): how its millivolts were read; path 0 is a v2 record re-encoded offline."""
    a = r["adc"]
    if r.get("v") not in (3, 4) or not _is_obj(a):
        return ["adc:type"]
    e = []
    if not (_is_int(a.get("path")) and 0 <= a["path"] <= 99):
        e.append("adc.path:value")
    s = a.get("scheme")
    if not (isinstance(s, list) and len(s) == 2
            and all(x is None or (isinstance(x, str) and len(x) <= 40 and _full(PRINTABLE, x)) for x in s)):
        e.append("adc.scheme:value")
    for k in ("atten", "settle_us", "n"):
        if not (_is_int(a.get(k)) and 0 <= a[k] <= 1e6):
            e.append(f"adc.{k}:value")
    held = a.get("pull_held", "missing")
    if not (held is None or isinstance(held, bool)):
        e.append("adc.pull_held:value")
    ref = a.get("ref", 0)

    def mv_ok(x):
        return _is_int(x) and 0 <= x <= 3600

    if ref is not None and not (_is_obj(ref) and _is_int(ref.get("pin")) and 0 <= ref["pin"] <= 63 and mv_ok(ref.get("up"))
                                and mv_ok(ref.get("dn")) and (ref.get("both") is None or mv_ok(ref.get("both")))):
        e.append("adc.ref:value")
    if (ref is None) != (held is None):
        e.append("adc.pull_held:ref")
    if "pins" not in r:
        e.append("adc:no_pins")
    return e


def _check_race(r):
    """A record's `race` (§1.6): the raced pins, ascending, and per direction each distinct outcome once. Pins and tallies only."""
    race = r["race"]
    if r.get("v") not in (3, 4) or not _is_obj(race):
        return ["race:type"]
    e, n, pins = [], race.get("n"), race.get("pins")
    n_ok = _is_int(n) and 1 <= n <= 64
    pins_ok = (isinstance(pins, list) and 1 <= len(pins) <= 64 and all(_is_int(g) and 0 <= g <= 63 for g in pins)
               and _ascending(pins))
    if not n_ok:
        e.append("race.n:value")
    if not pins_ok:
        e.append("race.pins:value")
    for side in ("rise", "fall"):
        if not (n_ok and pins_ok and _race_outcomes_ok(race.get(side), n, pins)):
            e.append(f"race.{side}:value")
    return e


def _race_outcomes_ok(outcomes, n, pins):
    """Outcomes [repeats, then one list per rank of the pins that flipped in that sample, ascending]: repeats summing to
    n, each raced pin at most once, a pin that did not flip unlisted, no outcome twice."""
    if not isinstance(outcomes, list):
        return False
    seen, total = set(), 0
    for outcome in outcomes:
        if not (isinstance(outcome, list) and outcome and _is_int(outcome[0]) and outcome[0] >= 1):
            return False
        groups = outcome[1:]
        if not all(isinstance(group, list) and group and all(_is_int(g) for g in group) and _ascending(group)
                   for group in groups):
            return False
        flat = [g for group in groups for g in group]
        if any(g not in pins for g in flat) or len(set(flat)) != len(flat):
            return False
        key = json.dumps(groups)
        if key in seen:
            return False
        seen.add(key)
        total += outcome[0]
    return total == n
# The answers a person gave that stay with the fingerprint as attributes (`user`, src user; never firmware).
USER_QUESTIONS = ["shape", "diagonal", "touch", "tech"]


def _user_answer_ok(q, a):
    return _answer_fits(next(x for x in QUESTIONS if x["id"] == q), a)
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
    """The errors of check_record(): empty means a reader accepts the record."""
    return check_record(r)["errors"]


def check_record(r):
    """Record check: v4, and v3 and v2 as the panel and older firmware send them and as they are stored; any other version is refused.
    Fields are only added within a version, all optional. A reader ignores a field it does not know and reports it as a
    warning. -> {errors, warnings}."""
    e = []
    if not _is_obj(r):
        return {"errors": ["record:type"], "warnings": []}
    w = _unknown_keys(r)
    if "t" in r and r["t"] != "fp":
        e.append("t:value")
    if not (_is_int(r.get("v")) and r.get("v") in RECORD_VERSIONS):
        e.append("v:version")
    if r.get("src") not in ("probe", "panel"):
        e.append("src:value")
    fw = r.get("fw")
    if not (isinstance(fw, str) and 1 <= len(fw) <= 40 and _full(PRINTABLE, fw)):
        e.append("fw:value")
    if "fwk" in r and r["fwk"] not in ("probe", "panel"):
        e.append("fwk:value")
    if "build" in r and not (isinstance(r["build"], str) and _full(HEX16, r["build"])):
        e.append("build:value")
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
    if "pins" in r and parse_pins(r["pins"], r.get("v")) is None:
        e.append("pins:syntax")
    if "adc" in r:
        e.extend(_check_adc(r))
    if "cpu_mhz" in r and not (_is_int(r["cpu_mhz"]) and 1 <= r["cpu_mhz"] <= 1000):
        e.append("cpu_mhz:value")
    if "decay" in r:
        e.extend(_check_decay(r))
    elif "temp_dc" in r:
        e.append("temp_dc:no_decay")
    if "race" in r:
        e.extend(_check_race(r))
    if "i2c" in r and parse_i2c(r["i2c"]) is None:
        e.append("i2c:syntax")
    if "user" in r:
        u = r["user"]
        if not _is_obj(u):
            e.append("user:type")
        else:
            if not (_is_int(u.get("qs")) and u["qs"] >= 1):
                e.append("user.qs:value")
            w = w + [f"user.{q}:value" for q in USER_QUESTIONS if q in u and not _user_answer_ok(q, u[q])]
    w = sorted(w)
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


def _hundreds(mv):
    """Full millivolts -> the hundreds a v2 record carried (0-31), so the matcher compares both versions alike."""
    return None if mv is None else min(31, (mv + 50) // 100)


def parse_pins(s, v=None):
    """`pins` string -> {gpio: {c, up, dn, mvu, mvd}} with string keys in ascending GPIO order, or None. A v3 entry also
    carries {mv_up, mv_dn, mv_both, spread} in full mV, and its mvu/mvd are those in hundreds. `v` holds the string to
    one version's grammar; without it either is read."""
    if not isinstance(s, str) or not s:
        return None
    out, gs = {}, []

    def mv(x):
        return None if x is None or x == "-" else int(x)

    def bit(x):
        return None if x == "-" else int(x)

    for part in s.split(" "):
        m2 = None if v in (3, 4) else PIN_ENTRY.fullmatch(part)
        m3 = None if m2 or v == 2 else PIN_ENTRY_V3.fullmatch(part)
        m = m2 or m3
        if not m:
            return None
        g = int(m.group(1))
        if g > 63:
            return None
        gs.append(g)
        p = {"c": m.group(2), "up": bit(m.group(3)), "dn": bit(m.group(4))}
        if m3:
            p.update({"mv_up": mv(m.group(5)), "mv_dn": mv(m.group(6)), "mv_both": mv(m.group(7)), "spread": mv(m.group(8))})
            if any(x is not None and x > 3600 for x in (p["mv_up"], p["mv_dn"], p["mv_both"])):
                return None
            p.update({"mvu": _hundreds(p["mv_up"]), "mvd": _hundreds(p["mv_dn"])})
        else:
            p.update({"mvu": mv(m.group(5)), "mvd": mv(m.group(6))})
            if (p["mvu"] is not None and p["mvu"] > 31) or (p["mvd"] is not None and p["mvd"] > 31):
                return None
        out[str(g)] = p
    return out if _ascending(gs) else None


def external_pull_ohms(millivolts, top, up):
    """The external resistance a reading implies (HW-12), the firmware's board_fingerprint_external_pull_ohms(): read
    under the internal pull-up (`up`) a pin held low has R·V/(top−V) to ground, under the pull-down a pin held high has
    R·(top−V)/V to the rail; `top` is a free pin's pull-up reading in the same run. -> {ohms, low, high} at the 45k pull
    and its 30k and 80k ends, rounded half up, -1 within 30 mV of either rail. ../vectors/external_pull.json is shared."""
    if millivolts < 30 or millivolts > top - 30:
        return {"ohms": -1, "low": -1, "high": -1}
    lower, upper = (millivolts, top - millivolts) if up else (top - millivolts, millivolts)
    return {k: (r * lower + upper // 2) // upper for k, r in (("ohms", 45000), ("low", 30000), ("high", 80000))}


def parse_decay_pins(s, v=3):
    """`decay.pins` string -> {gpio: {c, idle, rpu, fpd, rf, ff, er, ef, sp, unstable}} in ascending GPIO order, or None.
    `c` is the written class; the rest are the raw values (§1.3). A declined pin has the code -3 in the four cells.
    `v` 4 reads the v4 grammar instead (_parse_decay_pins_v4)."""
    if v == 4:
        return _parse_decay_pins_v4(s)
    if not isinstance(s, str) or not s:
        return None
    out, gs = {}, []

    def num(x):
        return None if x == "-" else int(x)

    for part in s.split(" "):
        m = DECAY_ENTRY.fullmatch(part)
        g = int(part.split("=")[0]) if re.match(r"[0-9]+=", part) else 0
        if DECAY_DECLINED.fullmatch(part):
            out[str(g)] = {"c": "dnn", "idle": None, "rpu": DECLINED, "fpd": DECLINED, "rf": DECLINED, "ff": DECLINED,
                           "er": None, "ef": None, "sp": None, "unstable": False}
        elif m:
            cells = [num(m.group(i)) for i in (6, 7, 8, 9)]
            if any(x is not None and x <= DECLINED for x in cells):  # -3 is the declined pin's alone
                return None
            out[str(g)] = {"c": m.group(2) + m.group(3) + m.group(4), "idle": num(m.group(5)), "rpu": cells[0],
                           "fpd": cells[1], "rf": cells[2], "ff": cells[3], "er": num(m.group(10)),
                           "ef": num(m.group(11)), "sp": num(m.group(12)), "unstable": m.group(13) == "!"}
        else:
            return None
        if g > 63:
            return None
        gs.append(g)
    return out if _ascending(gs) else None


def _parse_decay_pins_v4(s):
    """A v4 `decay.pins` string -> {gpio: {rpu, fpd, rf, ff, er, ef, sp, idle, unstable}}, None for a field not written,
    or None for bad syntax. A pin is written only when one of its four phases crossed; "" is a sweep where none did."""
    if not isinstance(s, str):
        return None
    out, gs = {}, []
    for part in s.split(" ") if s else []:
        m = re.fullmatch(r"([0-9]{1,2})=((?:[a-z][0-9]{1,9})+)(!?)", part)
        if not m or int(m.group(1)) > 63:
            return None
        p = {"rpu": None, "fpd": None, "rf": None, "ff": None, "er": None, "ef": None, "sp": None, "idle": None,
             "unstable": m.group(3) == "!"}
        at = 0
        for letter, digits in re.findall(r"([a-z])([0-9]+)", m.group(2)):
            index = next((i for i, (name, _, _) in enumerate(DECAY_FIELDS_V4) if name == letter), -1)
            if index < at or int(digits) > DECAY_FIELDS_V4[index][2]:
                return None
            p[DECAY_FIELDS_V4[index][1]] = int(digits)
            at = index + 1
        if all(p[k] is None for k in ("rpu", "fpd", "rf", "ff")):
            return None
        gs.append(int(m.group(1)))
        out[m.group(1)] = p
    return out if _ascending(gs) else None


def decay_eligible(record, sweep=None):
    """The pins a decay sweep and the pin race take, ascending: GPIO 0-48 listed in `pins` and not reserved, owned or busy,
    and for the quick sweep not held. The one rule: a pin it names that a v4 `decay.pins` leaves out did not cross. A record
    taken while a panel is driven (pins B) may carry the session's decay: its written pins stand, and a busy pin left
    out is not known."""
    record = record or {}
    if sweep is None:
        sweep = record.get("decay", {}).get("sweep", "quick") if _is_obj(record.get("decay")) else "quick"
    pins = parse_pins(record.get("pins"), 2 if record.get("v") == 2 else 3) or {}
    return [int(g) for g, p in pins.items() if int(g) <= 48 and p["c"] not in "ORB" and not (sweep == "quick" and p["c"] in "HL")]


def decay_class(record):
    """A record's decay classes {gpio: "bmn"}: v4 from the phases written over decay_eligible, absent read as no
    crossing; v2/v3 as decay_classes."""
    d = record["decay"]
    if record.get("v") != 4:
        return decay_classes(d, record.get("chip"))
    written = parse_decay_pins(d["pins"], 4) or {}

    def cell(x):
        return -1 if x is None else x

    pins = {}
    for g in sorted(set(decay_eligible(record)) | {int(g) for g in written}):
        p = written.get(str(g), {"rpu": None, "fpd": None, "rf": None, "ff": None})
        pins[str(g)] = {"seq": 0, "state": "", "tr": [[cell(p["rpu"]), cell(p["fpd"]), cell(p["rf"]), cell(p["ff"])]]}
    return derive_decay({"cap_us": d["cap_us"], "trials": 1, "pins": pins}, record.get("chip"), pad_groups=False)


def held_direction(p):
    """The held direction a pin's codes show: H (pulled rise -2, pulled fall -1), L (-1, -2), else "-"."""
    return "H" if (p["rpu"], p["fpd"]) == (-2, -1) else "L" if (p["rpu"], p["fpd"]) == (-1, -2) else "-"


def decay_classes(decay, chip):
    """The sweep's classes per pin, {gpio: "bmn"}, derived from the raw values with the sweep's own ceiling. A v3 sweep
    (it names its `method`) has one median; v2's gpio_config timing split the S3 into pad groups."""
    pins = parse_decay_pins(decay["pins"])
    scan = {"cap_us": decay["cap_us"], "trials": 1,
            "pins": {g: {"seq": 0, "state": "", "tr": [[p["rpu"], p["fpd"], p["rf"], p["ff"]]]} for g, p in pins.items()}}
    return derive_decay(scan, chip, pad_groups="method" not in decay)


def _check_decay_method(d, v):
    """The pulled-phase method (§1.3): `reg`, or in v3 also `cfg` for a v2 record re-encoded offline; the poll period and
    floor raw."""
    e = []
    if d.get("method") not in (("reg",) if v == 4 else ("reg", "cfg")):
        e.append("decay.method:value")
    if d.get("input") not in (None, "dedic", "gpio_in"):
        e.append("decay.input:value")
    if not (_is_int(d.get("polls")) and 1 <= d["polls"] <= 1e6):
        e.append("decay.polls:value")
    for k in ("poll_cyc", "floor_cyc"):
        if k not in d or not _int_or_null(d[k], 0, 1e9):
            e.append(f"decay.{k}:value")
    return e


def _check_decay(r):
    """A record's `decay` section -> `field:code` strings; empty means complete and consistent."""
    d = r["decay"]
    if not _is_obj(d):
        return ["decay:type"]
    e = []
    if "cpu_mhz" not in r:
        e.append("cpu_mhz:missing")
    if "temp_dc" not in r:
        e.append("temp_dc:missing")
    elif not _int_or_null(r["temp_dc"], -400, 1500):
        e.append("temp_dc:value")
    if d.get("sweep") not in ("quick", "full"):
        e.append("decay.sweep:value")
    for k, lo, hi in (("cap_us", 1, 1e7), ("pull_cap_us", 1, 1e7), ("watch_us", 0, 1e7), ("trials", 1, 9)):
        if not (_is_int(d.get(k)) and lo <= d[k] <= hi):
            e.append(f"decay.{k}:value")
    if d.get("order") not in ("up", "down"):
        e.append("decay.order:value")
    if "scan" in d and not (_is_int(d["scan"]) and d["scan"] >= 1):
        e.append("decay.scan:value")
    if r.get("v") in (3, 4):
        e.extend(_check_decay_method(d, r.get("v")))
    pins = parse_decay_pins(d.get("pins"), r.get("v"))
    if pins is None:
        return e + ["decay.pins:syntax"]
    if r.get("v") == 4:
        eligible, busy = set(decay_eligible(r)), parse_pins(r.get("pins"), 3) or {}
        if any(int(g) not in eligible and busy.get(g, {}).get("c") != "B" for g in pins):
            e.append("decay.pins:eligible")
        if any(us is not None and us >= d["cap_us"] for p in pins.values() for us in (p["rf"], p["ff"])):
            e.append("decay.pins:cap")
        return e
    unread = any(p["rpu"] is None or p["fpd"] is None for p in pins.values())
    if unread and not (r.get("v") == 3 and d.get("method") == "cfg"):
        e.append("decay.pins:unread")
    if d.get("sweep") == "quick" and any("m" in p["c"] for p in pins.values()):
        e.append("decay.pins:alphabet")
    if not e:
        derived = decay_classes(d, r["chip"])
        if any(derived.get(g) != p["c"] for g, p in pins.items()):
            e.append("decay.pins:class")
    return e


def fold_decay(d):
    """The quick sweep cannot tell m from n, so the matcher reads m as n on both sides, at compare time only."""
    return None if d is None else {g: c.replace("m", "n") for g, c in d.items()}


# ------------------------------------------------------------------------------------------------- the raw scan
# A scan is what a decay sweep measured, per pin and per trial: [pulled rise cycles, pulled fall cycles, first rise
# crossing us, first fall crossing us]; a negative number is a code (-1 no crossing, -2 no start, -3 declined). Classes
# are derived from it with whatever thresholds the reader wants and are never what is stored.

SCAN_HELD = ("held_high", "held_low")
PULL_B_PCT = 105  # percent of the pad group's median pulled rise that still counts as the median's class b


def build_scan(lines):
    """The `fpscan` console lines of one sweep (a list of objects) -> the scan, or None when begin or done is missing."""
    begin = done = None
    pins = {}
    for ln in lines:
        if not _is_obj(ln) or ln.get("t") != "fpscan":
            continue
        if ln.get("phase") == "begin":
            begin = ln
        elif ln.get("phase") == "done":
            done = ln
        elif "g" in ln:
            pins[str(ln["g"])] = {"seq": ln["seq"], "state": ln["state"], "tr": ln["tr"]}
    if begin is None or done is None:
        return None
    out = {"v": 1}
    for k in ("sweep", "cap_us", "trials", "pull_cap_us", "watch_us", "order", "cpu_mhz"):
        out[k] = begin[k]
    for k in ("input", "polls", "poll_cyc"):  # a register-flip sweep (v3)
        if k in begin:
            out[k] = begin[k]
    out["temp_dc"] = [begin.get("temp_dc"), done.get("temp_dc")]
    out["ms"] = done["ms"]
    out["pins"] = dict(sorted(pins.items(), key=lambda kv: int(kv[0])))
    return out


def check_scan(sc):
    """-> `field:code` strings; empty means a reader accepts the scan."""
    if not _is_obj(sc) or sc.get("v") != 1 or sc.get("sweep") not in ("quick", "full"):
        return ["scan:type"]
    e = []
    for k in ("cap_us", "trials", "pull_cap_us", "watch_us", "cpu_mhz", "ms"):
        if not _is_int(sc.get(k)):
            e.append(f"{k}:value")
    if sc.get("order") not in ("up", "down"):
        e.append("order:value")
    t = sc.get("temp_dc")
    if not (isinstance(t, list) and len(t) == 2 and all(_int_or_null(x, -400, 1500) for x in t)):
        e.append("temp_dc:value")
    if not _is_obj(sc.get("pins")):
        return e + ["pins:type"]
    for g, p in sc["pins"].items():
        ok = (g.isdigit() and int(g) <= 63 and _is_obj(p) and _is_int(p.get("seq")) and isinstance(p.get("state"), str)
              and isinstance(p.get("tr"), list) and all(isinstance(x, list) and len(x) == 4 and all(_is_int(y) for y in x)
                                                          for x in p["tr"]))
        if not ok:
            e.append(f"pins.{g}:value")
    return e


def derive_decay(sc, chip, cap_us=None, trials=None, skip_held=False, pad_groups=None):
    """Decay classes from a scan: the record's `decay` string form {gpio: "bmn"}. `cap_us` counts a crossing at or after
    it as none, `trials` uses the first trials only, `skip_held` leaves out the pins the inventory found held,
    `pad_groups` judges the S3's GPIO 26 and up against their own median (v2 timing; a register-flip scan names its
    `input`). The defaults are the sweep's own settings, which reproduce what the firmware wrote. A pulled time that is
    unread (None) gives the pull class `-`."""
    groups = "input" not in sc if pad_groups is None else pad_groups
    cap = sc["cap_us"] if cap_us is None else cap_us
    k = sc["trials"] if trials is None else trials
    obs = {}
    for g, p in sc["pins"].items():
        tr = p["tr"][:k]
        if not tr or (skip_held and p["state"] in SCAN_HELD):
            continue
        unread = any(t[0] is None for t in tr)
        rp = [] if unread else [t[0] for t in tr if t[0] >= 0]
        fall = [t[3] for t in tr if 0 <= t[3] < cap]
        rise = [t[2] for t in tr if 0 <= t[2] < cap]
        obs[int(g)] = {"declined": tr[0][0] == -3, "rp": None if unread else min(rp) if rp else -1,
                       "fall": min(fall) if fall else -1,
                       "rise": min(rise) if rise else -1}

    def grp(g):
        return 1 if groups and chip == "ESP32-S3" and g >= 26 else 0

    med = {}
    for gr in (0, 1):
        v = sorted(o["rp"] for g, o in obs.items() if not o["declined"] and o["rp"] is not None and o["rp"] >= 0 and grp(g) == gr)
        n = len(v)
        med[gr] = 0 if not n else v[n // 2] if n % 2 else (v[n // 2 - 1] + v[n // 2]) // 2

    def cross(us):
        return "n" if us < 0 else "u" if us < 1000 else "m"

    out = {}
    for g in sorted(obs):
        o = obs[g]
        if o["declined"]:
            out[str(g)] = "dnn"
            continue
        m = med[grp(g)]
        pull = ("-" if o["rp"] is None else "h" if o["rp"] < 0 else "b" if o["rp"] * 100 < m * PULL_B_PCT
                else "s" if o["rp"] < m * 3 else "v")
        out[str(g)] = pull + cross(o["fall"]) + cross(o["rise"])
    return out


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


# ------------------------------------------------------------------------------------------------- the probe's console
# What a probe session uploads is its whole console, line by line, in order. Only a line that carries a credential is
# dropped (and counted); everything else is kept verbatim, JSON or not. The typed lines are indexed, not rewritten.

_CRED_VERB = re.compile(r"^\s*(?:>\s*)?(?:setup|wifi)(?:\s|$)", re.I | re.A)
_CRED_T = re.compile(r'"t"\s*:\s*"(?:setup|wifi)"', re.A)
_CRED_KV = re.compile(r"""\b(?:ssid|pass|passwd|password|psk|pwd|token|secret|apikey|api_key|auth|bearer|credentials?)\b["']?\s*[:=]\s*\S""",
                      re.I | re.A)
_CRED_JWT = re.compile(r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)?", re.A)
LOG_MAX_BYTES = 1048576


def credential_line(s):
    """True for a line that echoes a `setup` or `wifi` verb, holds a credential-shaped `key=value`, or looks like a JWT."""
    return bool(_CRED_VERB.search(s) or _CRED_T.search(s) or _CRED_KV.search(s) or _CRED_JWT.search(s))


def session_from_transcript(text, max_bytes=LOG_MAX_BYTES):
    """A console transcript -> {v, log, dropped, truncated, index, records, malformed}; see index.js sessionFromTranscript."""
    lines = re.split(r"\r?\n", str(text))
    if lines and lines[-1] == "":
        lines.pop()
    out = {"v": 1, "log": [], "dropped": 0, "truncated": False, "index": [], "records": [], "malformed": 0}
    size = 0
    for ln in lines:
        if credential_line(ln):
            out["dropped"] += 1
            continue
        size += len(ln.encode("utf-8")) + 1
        if size > max_bytes:
            out["truncated"] = True
            break
        at = len(out["log"])
        out["log"].append(ln)
        if '{"t":"fp"' in ln:
            p = parse_record(ln)
            out["index"].append({"line": at, "t": "fp", "ok": p["ok"]})
            if p["ok"]:
                out["records"].append({"line": at, "record": p["record"], "warnings": p["warnings"]})
            else:
                out["malformed"] += 1
        elif ln.lstrip().startswith("{"):
            try:
                o = json.loads(ln.strip(), parse_constant=_no_constant)
            except ValueError:
                o = None
            if _is_obj(o) and isinstance(o.get("t"), str):
                out["index"].append({"line": at, "t": o["t"]})
    return out


def _no_constant(name):
    raise ValueError(name)


def _normalise_decay(r):
    """`decay_mode` (the sweep that ran), `decay_raw` as written and `decay`, the form the matcher compares: classes
    derived from the raw values, m as n."""
    if "decay" not in r:
        return {"decay_mode": None, "decay_raw": None, "decay": None}
    d = r["decay"]
    settings = {k: d[k] for k in DECAY_KEYS if k != "pins" and k in d}
    return {"decay_mode": d["sweep"],
            "decay_raw": {**settings, "cpu_mhz": r.get("cpu_mhz"), "temp_dc": r.get("temp_dc"),
                          "pins": parse_decay_pins(d["pins"], r.get("v"))},
            "decay": fold_decay(decay_class(r))}


def _normalise(r):
    ps, cn, us = r.get("psram"), r.get("con"), r.get("usb")
    return {
        "v": r["v"], "src": r["src"], "fw": r["fw"], "chip": r["chip"], "rev": r["rev"],
        "cores": r.get("cores"), "cpu_mhz": r.get("cpu_mhz"), "pkg": r.get("pkg"), "blk": r.get("blk"), "strap": r.get("strap"), "rst": r.get("rst"),
        "flash": {"mb": r["flash"]["mb"], "mfr": r["flash"].get("mfr"), "dev": r["flash"].get("dev")},
        "psram": {"mb": ps.get("mb"), "mode": ps.get("mode"), "vid": ps.get("vid"), "src": ps["src"]} if ps else None,
        "con": {"u0": cn.get("u0"), "usj": cn.get("usj")} if cn else None,
        "usb": {"vid": us["vid"], "pid": us["pid"]} if us else None,
        "pins": parse_pins(r["pins"], r["v"]) if "pins" in r else None,
        "adc": dict(r["adc"]) if _is_obj(r.get("adc")) else None,
        **_normalise_decay(r),
        "temp_dc": r.get("temp_dc"),
        "race": r["race"] if _is_obj(r.get("race")) else None,
        "i2c": parse_i2c(r["i2c"]) if "i2c" in r else None,
        "user": {q: r["user"][q] for q in USER_QUESTIONS if _user_answer_ok(q, r["user"].get(q))}
        if _is_obj(r.get("user")) else None,
    }


# ------------------------------------------------------------------------------------------------- the distance

def _soft(c):
    return "X" if c == "U" else c


# The probe's A/F line (bfp_mv_says_analog) and half the width of the band round it where A and F are one class; a pin's own `spread` widens it.
A_F_LINE_MV = 2900
A_F_BAND_MV = 50


def _near_line(pin):
    pulled_up, pulled_down = pin.get("mv_up"), pin.get("mv_dn")
    return pulled_up is not None and not (pulled_down is not None and 700 <= pulled_down <= 2400) \
        and abs(pulled_up - A_F_LINE_MV) <= max(A_F_BAND_MV, pin.get("spread") or 0)


def _compared_classes(first, second):
    """Two pins' classes to compare: A against F is one class (F) when both read within the band, which needs both millivolts."""
    x, y = _soft(first["c"]), _soft(second["c"])
    return ("F", "F") if x != y and x in ("A", "F") and y in ("A", "F") and _near_line(first) and _near_line(second) else (x, y)


def distance(a, b):
    """PCB distance between two normalised records (probe/FINGERPRINT.md §2.1). Capacity is not in it."""
    if a["chip"] != b["chip"]:
        return {"d": math.inf, "pins": 0, "decay": 0, "i2c": 0, "board": 0, "loaded": 0, "compared": 0,
                "decayCompared": False}
    pa, pb = a["pins"] or {}, b["pins"] or {}
    G = sorted((g for g in pa if pa[g]["c"] in MEASURED and g in pb and pb[g]["c"] in MEASURED), key=int)
    cost, nload = 0.0, 0
    for g in G:
        x, y = _compared_classes(pa[g], pb[g])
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
        for raw in a["i2c"]:
            found = pairs.get(f"{raw['sda']}/{raw['scl']}")
            if found is None:
                continue
            p, q = fold_goodix(raw), fold_goodix(found)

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

DIAG = [("lt2", 0, 2), ("2to3", 2, 3), ("3to4", 3, 4), ("4to5", 4, 5), ("5to6", 5, 6), ("6to8", 6, 8), ("gt8", 8, 1000)]
# Sizes a seller prints, in inches; the size question offers those the candidates snap to.
MARKETED_SIZES = [0.96, 1.28, 1.3, 1.5, 1.69, 1.8, 1.9, 2.0, 2.4, 2.8, 3.2, 3.5, 4.0, 4.3, 5.0, 5.5, 6.0, 7.0, 8.0, 9.0, 10.1, 11.6]
_SIZE_ANSWER = re.compile(r"[0-9]{1,2}(?:\.[0-9]{1,2})?")


def _answer_fits(q, answer):
    """A diagonal answer is a printed size ("7", "3.5"), "other", or one of the model's bucket ids; the offered ones are the pool's own."""
    if q["id"] == "diagonal":
        return isinstance(answer, str) and (answer == "other" or _SIZE_ANSWER.fullmatch(answer) is not None
                                            or any(d[0] == answer for d in DIAG))
    return answer in q["answers"]


QUESTIONS = [
    {"id": "shape", "text": "What shape is the screen?", "answers": ["rect", "square", "round"], "pdk": 0.02},
    {"id": "tech", "text": "What kind of screen is it?", "answers": ["epaper", "colour", "mono"], "pdk": 0.05},
    {"id": "touch", "text": "Does the screen react to touch?", "answers": ["yes", "no"], "pdk": 0.1},
    {"id": "diagonal", "text": "How big is the screen, corner to corner?", "answers": [d[0] for d in DIAG],
     "pdk": 0.3},
    {"id": "resolution", "text": "What resolution is the screen?", "answers": None, "pdk": 0.9},
]
ANSWER_TEXT = {
    "rect": "Rectangular", "square": "Square", "round": "Round", "epaper": "E-paper (keeps its picture without power)",
    "colour": "A lit colour screen", "mono": "A lit screen in one colour", "yes": "Yes", "no": "No", "lt2": "Under 2 in", "2to3": "2 to 3 in",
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


def _p_answer(qid, t, a, answers, model):
    """P(the person answers a | the board's attribute is t): the answer channel of the model (rho, adjacency)."""
    if t is None:
        return 1 / len(answers)
    A = model["answers"][qid]
    rho = A["rho"]
    if a == t:
        return rho
    if t not in answers:
        return (1 - rho) / len(answers)
    if qid == "diagonal" and "adjacent" in A:
        i, j = answers.index(t), answers.index(a)
        near = [x for x in (i - 1, i + 1) if 0 <= x < len(answers)]
        far = len(answers) - 1 - len(near)
        if j in near:
            return (1 - rho) * (A["adjacent"] if far else 1) / len(near)
        return (1 - rho) * (1 - A["adjacent"]) / far
    return (1 - rho) / (len(answers) - 1)


def diagonal_fact(attrs):
    """A board's recorded diagonal as it is (inches, or None) and the marker of how it was found, for the explain output only."""
    inches = (attrs or {}).get("diag_in")
    return {"inches": inches if _is_num(inches) and inches > 0 else None, "source": (attrs or {}).get("diag_src")}


def _snap_size(inches, tolerance):
    """The marketed size within `tolerance` (relative) of a diagonal, nearest first, or None."""
    best = None
    for size in MARKETED_SIZES:
        gap = abs(size - inches) / size
        if gap <= tolerance and (best is None or gap < best[1]):
            best = (size, gap)
    return None if best is None else best[0]


def offered_sizes(pool):
    """The marketed sizes the pool's trusted diagonals snap to, ascending, at most Q_MAX_OPTIONS - 1; never a measured value like 6.94."""
    found = {}
    for c in pool:
        inches = diagonal_fact(c["attrs"])["inches"]
        size = None if inches is None else _snap_size(inches, K["SIZE_SNAP"])
        if size is not None:
            found[size] = found.get(size, 0) + c["w"]
    ranked = sorted(found.items(), key=lambda kv: (-kv[1], kv[0]))[:K["Q_MAX_OPTIONS"] - 1]
    return sorted(size for size, _ in ranked)


def size_score(answer, attrs):
    """How well an answered size fits a board's recorded diagonal, 0.1 to 1: a log-distance bell, never zero; `source` is the diagonal's marker, information only."""
    fact = diagonal_fact(attrs)
    if fact["inches"] is None or not isinstance(answer, str) or _SIZE_ANSWER.fullmatch(answer) is None:
        return {"score": None, "source": fact["source"]}
    kernel = math.exp(-(math.log(float(answer) / fact["inches"]) ** 2) / (2 * K["SIZE_SIGMA"] ** 2))
    return {"score": r6(max(K["SIZE_FLOOR"], kernel)), "source": fact["source"]}


def _size_outcome(attrs, sizes):
    """A board's answer to the size question: its snapped size when offered, "other" when it has a trusted size that is not, None when unknown."""
    inches = diagonal_fact(attrs)["inches"]
    if inches is None:
        return None
    size = _snap_size(inches, K["SIZE_SNAP"])
    return _g(size) if size is not None and size in sizes else "other"


def _g(x):
    """A size as its answer id spells it: 7 not 7.0, so the ids equal the JavaScript twin's."""
    return str(int(x)) if x == int(x) else repr(x)


def _channel(q, pool, model):
    """The answers, each candidate's P(answer), their marginal and the total weight; None when the question cannot split."""
    answers = _answers_for(q, pool)
    if len(answers) < 2:
        return None
    W = 0.0
    for c in pool:
        W += c["w"]
    if not W > 0:
        return None
    rows = [[_p_answer(q["id"], _size_outcome(c["attrs"], q["sizes"]) if q.get("sizes") is not None else outcome(q["id"], c["attrs"]), a, answers, model) for a in answers]
            for c in pool]
    marginal = []
    for j in range(len(answers)):
        s = 0.0
        for i, c in enumerate(pool):
            s += c["w"] / W * rows[i][j]
        marginal.append(s)
    return {"answers": answers, "rows": rows, "marginal": marginal, "total": W}


def gain(q, pool, model=None):
    """Expected information gain of a question over a weighted pool [{attrs, w}], in bits, rounded to 6 decimals:
    the mutual information between the board and the answer when answers are as reliable as the model says."""
    split = _channel(q, pool, model or MODEL)
    if split is None:
        return 0
    info = 0.0
    for i, c in enumerate(pool):
        for j in range(len(split["answers"])):
            p = split["rows"][i][j]
            if p > 0 and split["marginal"][j] > 0:
                info += c["w"] / split["total"] * p * math.log2(p / split["marginal"][j])
    return r6(max(0.0, info))


def expected_left(q, pool, model=None):
    """Expected candidates left after the answer: the mean of 2^entropy of the posterior weights."""
    split = _channel(q, pool, model or MODEL)
    if split is None:
        return r6(2 ** _entropy([c["w"] for c in pool]))
    left = 0.0
    for j in range(len(split["answers"])):
        if split["marginal"][j] > 0:
            left += split["marginal"][j] * 2 ** _entropy([c["w"] * split["rows"][i][j] for i, c in enumerate(pool)])
    return r6(left)


def _settled(qid, measured):
    """The probe's measurement settles resolution (panel size) and tech (panel class)."""
    m = measured or {}
    return (qid == "resolution" and _is_int(m.get("width")) and _is_int(m.get("height"))) or \
        (qid == "tech" and isinstance(m.get("panel_class"), str))


def choose_question(pool, asked=(), model=None, measured=None):
    """The highest gain x (1 - pdk) over questions not asked or measured, if >= Q_MIN_GAIN and under Q_MAX asked; `measured` is {width, height, panel_class}."""
    m = model or MODEL
    if not pool or len(pool) < 2 or len(asked) >= K["Q_MAX"]:
        return None
    best = None
    for base in QUESTIONS:
        if base["id"] in asked or _settled(base["id"], measured):
            continue
        sizes = offered_sizes(pool) if base["id"] == "diagonal" else None
        q = {**base, "sizes": sizes, "answers": [*map(_g, sizes), "other"] if len(sizes) > 1 else []} if sizes is not None else base
        g = r6(gain(q, pool, m) * (1 - m["answers"][q["id"]]["pdk"]))
        if g >= K["Q_MIN_GAIN"] and (best is None or g > best["gain"]):
            best = {"id": q["id"], "text": q["text"], "answers": [*_answers_for(q, pool), "dont_know"], "gain": g,
                    "left": expected_left(q, pool, m)}
            if sizes is not None:
                best["sizes"] = sizes
    return best


# ------------------------------------------------------------------------------------------------- the matcher

# BEGIN MODEL (generated by python/estimate_model.py from model/model.json; do not edit)
MODEL = json.loads(r'''{"answers":{"diagonal":{"adjacent":0.8,"pdk":0.3,"rho":0.75,"w":{"2to3":{"2to3":141,"3to4":-65,"4to5":-336,"5to6":-228,"6to8":-226,"gt8":-76,"lt2":-154},"3to4":{"2to3":-150,"3to4":226,"4to5":-36,"5to6":-228,"6to8":-226,"gt8":-76,"lt2":-454},"4to5":{"2to3":-450,"3to4":-65,"4to5":255,"5to6":72,"6to8":-226,"gt8":-76,"lt2":-454},"5to6":{"2to3":-450,"3to4":-365,"4to5":-36,"5to6":363,"6to8":74,"gt8":-76,"lt2":-454},"6to8":{"2to3":-450,"3to4":-365,"4to5":-336,"5to6":72,"6to8":365,"gt8":224,"lt2":-454},"gt8":{"2to3":-482,"3to4":-397,"4to5":-368,"5to6":-260,"6to8":174,"gt8":515,"lt2":-486},"lt2":{"2to3":-50,"3to4":-397,"4to5":-368,"5to6":-260,"6to8":-258,"gt8":-108,"lt2":137}}},"resolution":{"diff":-174,"pdk":0.9,"rho":0.7,"same":{"1024x600":483,"1168x540":729,"1200x825":670,"1232x568":729,"1280x720":629,"1280x800":548,"128x128":448,"128x64":670,"1360x480":729,"152x152":729,"1600x1200":529,"160x128":729,"160x80":570,"1872x1404":629,"200x200":729,"240x135":448,"240x240":320,"250x122":729,"250x128":729,"280x240":570,"284x240":629,"294x126":729,"296x128":670,"296x240":670,"320x170":496,"320x172":548,"320x240":200,"320x320":670,"360x360":548,"400x300":629,"412x412":729,"416x240":729,"448x368":629,"456x280":629,"466x466":548,"480x222":596,"480x272":496,"480x320":283,"480x480":383,"502x410":596,"536x240":670,"600x448":729,"600x450":629,"640x172":729,"640x180":729,"720x720":629,"72x40":729,"792x272":729,"800x480":243,"800x800":729,"960x376":729,"960x540":570,"_":829}},"shape":{"pdk":0.02,"rho":0.97,"w":{"rect":{"rect":44,"round":-302,"square":-345},"round":{"rect":-557,"round":300,"square":-345},"square":{"rect":-557,"round":-302,"square":256}}},"tech":{"pdk":0.05,"rho":0.95,"w":{"colour":{"colour":6,"epaper":-110,"mono":-49},"epaper":{"colour":-519,"epaper":415,"mono":-49},"mono":{"colour":-519,"epaper":-110,"mono":476}}},"touch":{"pdk":0.1,"rho":0.85,"w":{"no":{"no":38,"yes":-122},"yes":{"no":-212,"yes":129}}}},"decay":{"cap":140,"diff":-70,"diff_mixed":-35,"same":41},"format":"board-fingerprint-model","i2c":{"diff":-272,"same":140},"mv":{"diff":-304,"same":118},"pins":{"diff":{"AF":-268,"AH":-290,"AL":-307,"AX":-236,"FA":-291,"FH":-274,"FL":-301,"FX":-287,"HA":-295,"HF":-268,"HL":-303,"HX":-305,"LA":-303,"LF":-268,"LH":-293,"LX":-244,"XA":-136,"XF":-190,"XH":-295,"XL":-226},"lam":{"ESP32":{"0":[-24,-90],"10":[-16,-115],"12":[-40,-61],"13":[-40,-62],"14":[-42,-60],"15":[-35,-69],"16":[-19,-106],"17":[-17,-113],"18":[-26,-86],"19":[-33,-72],"2":[-40,-61],"21":[-33,-73],"22":[-28,-82],"23":[-37,-66],"25":[-32,-74],"26":[-27,-83],"27":[-40,-62],"32":[-33,-72],"33":[-26,-86],"34":[-16,-115],"36":[-21,-98],"37":[-16,-115],"38":[-17,-112],"39":[-20,-102],"4":[-33,-73],"5":[-31,-75],"9":[-17,-113],"_":[-16,-116]},"ESP32-C3":{"0":[-27,-85],"1":[-24,-91],"10":[-39,-63],"2":[-36,-68],"21":[-19,-107],"3":[-33,-73],"4":[-33,-73],"5":[-50,-50],"6":[-43,-58],"7":[-36,-68],"8":[-30,-79],"9":[-21,-99],"_":[-16,-116]},"ESP32-C5":{"0":[-24,-91],"1":[-24,-91],"10":[-37,-65],"15":[-20,-103],"2":[-20,-103],"23":[-28,-82],"24":[-33,-73],"25":[-24,-91],"26":[-37,-65],"27":[-28,-82],"3":[-24,-91],"4":[-20,-103],"5":[-43,-58],"6":[-43,-58],"7":[-43,-58],"8":[-43,-58],"9":[-28,-82],"_":[-16,-116]},"ESP32-C6":{"0":[-23,-94],"1":[-40,-61],"10":[-27,-84],"11":[-33,-72],"14":[-21,-98],"15":[-29,-80],"16":[-17,-111],"17":[-17,-111],"18":[-29,-80],"19":[-27,-84],"2":[-30,-77],"20":[-27,-84],"21":[-26,-87],"22":[-26,-87],"23":[-19,-106],"3":[-30,-77],"4":[-39,-64],"5":[-39,-64],"6":[-32,-74],"7":[-35,-69],"8":[-33,-72],"_":[-16,-116]},"ESP32-H2":{"_":[-16,-116]},"ESP32-P4":{"0":[-15,-119],"1":[-14,-123],"10":[-25,-89],"11":[-24,-91],"12":[-25,-89],"13":[-24,-91],"14":[-19,-105],"15":[-19,-105],"16":[-19,-105],"17":[-19,-105],"18":[-18,-109],"19":[-18,-109],"2":[-15,-119],"20":[-16,-116],"21":[-30,-78],"22":[-34,-70],"23":[-38,-65],"24":[-16,-116],"25":[-16,-116],"26":[-24,-90],"27":[-26,-85],"28":[-24,-91],"29":[-15,-119],"3":[-15,-119],"30":[-14,-123],"31":[-28,-82],"32":[-25,-89],"33":[-15,-119],"34":[-23,-94],"35":[-23,-94],"36":[-24,-91],"37":[-17,-112],"38":[-17,-112],"39":[-23,-94],"4":[-17,-112],"40":[-27,-84],"41":[-27,-84],"42":[-27,-84],"43":[-23,-94],"44":[-23,-94],"45":[-18,-109],"46":[-18,-109],"47":[-15,-119],"48":[-14,-123],"49":[-14,-123],"5":[-18,-109],"50":[-15,-119],"51":[-15,-119],"52":[-14,-123],"53":[-14,-123],"54":[-16,-116],"6":[-15,-119],"7":[-35,-69],"8":[-45,-55],"9":[-25,-89],"_":[-16,-116]},"ESP32-S2":{"10":[-26,-87],"11":[-33,-73],"12":[-26,-87],"13":[-29,-80],"14":[-26,-87],"15":[-33,-73],"16":[-26,-87],"21":[-22,-96],"3":[-19,-105],"33":[-22,-96],"34":[-22,-96],"35":[-29,-80],"36":[-29,-80],"37":[-22,-96],"38":[-19,-105],"39":[-26,-87],"4":[-19,-105],"40":[-29,-80],"41":[-22,-96],"42":[-19,-105],"45":[-26,-87],"5":[-22,-96],"6":[-26,-87],"7":[-26,-87],"8":[-26,-87],"9":[-26,-87],"_":[-16,-116]},"ESP32-S3":{"0":[-36,-68],"1":[-25,-90],"10":[-35,-69],"11":[-45,-56],"12":[-56,-45],"13":[-52,-48],"14":[-37,-65],"15":[-34,-71],"16":[-32,-73],"17":[-31,-77],"18":[-33,-72],"19":[-32,-74],"2":[-33,-72],"20":[-32,-74],"21":[-21,-99],"26":[-16,-116],"27":[-16,-116],"28":[-16,-116],"29":[-16,-116],"3":[-36,-68],"30":[-16,-116],"31":[-16,-116],"32":[-16,-116],"33":[-17,-113],"34":[-17,-112],"35":[-17,-111],"36":[-17,-111],"37":[-17,-112],"38":[-43,-58],"39":[-27,-84],"4":[-20,-101],"40":[-35,-69],"41":[-25,-88],"42":[-24,-90],"43":[-15,-122],"44":[-16,-118],"45":[-35,-69],"46":[-18,-108],"47":[-35,-69],"48":[-20,-101],"5":[-36,-67],"6":[-35,-69],"7":[-23,-95],"8":[-28,-82],"9":[-30,-79],"_":[-16,-116]}},"phi":{"A":-96,"H":-51,"L":-137,"X":-175},"same":{"A":-7,"F":-6,"H":-5,"L":-7,"X":-24}},"prior":{"new_max":0.9,"new_min":0.1},"strap":{"diff":-487,"same":196},"thresholds":{"MIN_DECAY":6,"MIN_LOADED":4,"T_MARGIN":200,"T_MATCH":300,"T_NEW":0},"unit":"centibit","usb":{"diff":{"1027":-417,"12346":-391,"4292":-400,"6790":-358,"_":-425},"same":{"1027":325,"12346":193,"4292":225,"6790":125,"_":425}},"v":1}''')
# END MODEL


def _cb(x):
    """log2(x) in centibits, rounded half up: the one rounding of a probability both implementations use."""
    return math.floor(100 * math.log2(x) + 0.5)


def r3(x):
    return math.floor(x * 1e3 + 0.5) / 1e3


def decay_pins(a, b, G):
    """The pins whose decay classes are compared: decay read on both, not declined on either, and not held on both (a
    held pin's decay class follows from its pin class)."""
    return [g for g in G if g in a["decay"] and g in b["decay"] and a["decay"][g][0] != "d" and b["decay"][g][0] != "d"
            and not (a["pins"][g]["c"] in ("H", "L") and a["pins"][g]["c"] == b["pins"][g]["c"])]


def decay_differs(a, b, g):
    """index.js decayDiffers(): only the fall and rise letters; a v2 sweep's pull letter times gpio_config()."""
    return a["decay"][g][1:] != b["decay"][g][1:]


def decay_method(r):
    """The decay method a record was taken with; None is the old sweep."""
    return (r.get("decay_raw") or {}).get("method")


def fold_goodix(p):
    """index.js foldGoodix(): 0x14 read as 0x5D when its id says "911" or 0x5D did not answer."""
    if "14" not in p["a"] or (p["id"].get("14") != "911" and "5d" in p["a"]):
        return p
    identity = dict(p["id"])
    if "14" in identity and "5d" not in identity:
        identity["5d"] = identity["14"]
    identity.pop("14", None)
    return dict(p, a=sorted({"5d" if x == "14" else x for x in p["a"]}), id=identity)


def _i2c_tokens(p, q):
    def tok(x, own, other):
        if x in own["id"] and x in other["id"]:
            return f"{p['sda']}/{p['scl']}/{x}:{own['id'][x]}"
        return f"{p['sda']}/{p['scl']}/{x}"
    return sorted(tok(x, p, q) for x in p["a"]), sorted(tok(x, q, p) for x in q["a"])


def evidence(x, s, model=None):
    """How much likelier record x is as a scan of the board library sample s was taken from than as a scan of a board
    not in the library: log2 of the likelihood ratio in centibits, per attribute (probe/FINGERPRINT.md §2). Integer
    sums only. None across chip families. Capacity (flash, PSRAM) is never in it."""
    m = model or MODEL
    if x["chip"] != s["chip"]:
        return None
    px, ps = x["pins"] or {}, s["pins"] or {}
    G = sorted((g for g in px if px[g]["c"] in MEASURED and g in ps and ps[g]["c"] in MEASURED), key=int)
    W = m["pins"]
    lam = W["lam"].get(x["chip"]) or {}
    default = lam.get("_") or [0, 0]
    pins = mv = nload = 0
    for g in G:
        r, o = _compared_classes(ps[g], px[g])
        if r != "F" or o != "F":
            nload += 1
        bg = lam.get(g) or default
        pins += (W["same"][r] if r == o else W["diff"][r + o]) - (bg[0] if o == "F" else bg[1] + W["phi"][o])
        if r == o and r in ("A", "X") and ps[g]["mvu"] is not None and px[g]["mvu"] is not None:
            mv += m["mv"]["same"] if abs(ps[g]["mvu"] - px[g]["mvu"]) < K["MV_DIFF"] else m["mv"]["diff"]
    decay, dc = 0, False
    if x["decay"] and s["decay"]:
        D = decay_pins(x, s, G)
        if len(D) >= m["thresholds"]["MIN_DECAY"]:
            dc = True
            each = m["decay"]["diff"] if decay_method(x) == decay_method(s) else m["decay"]["diff_mixed"]
            decay = max(-m["decay"]["cap"], each * sum(1 for g in D if decay_differs(x, s, g)))
    i2c = 0
    if x["i2c"] and s["i2c"]:
        pairs = {f"{p['sda']}/{p['scl']}": p for p in s["i2c"]}
        for p in x["i2c"]:
            q = pairs.get(f"{p['sda']}/{p['scl']}")
            if q is None or not p["a"] or not q["a"]:
                continue
            A, B = _i2c_tokens(fold_goodix(p), fold_goodix(q))
            i2c += m["i2c"]["same"] if A == B else m["i2c"]["diff"]
    usb = 0
    if x["usb"] and s["usb"]:
        k = str(s["usb"]["vid"])
        t = m["usb"]["same"] if x["usb"]["vid"] == s["usb"]["vid"] else m["usb"]["diff"]
        usb = t[k] if k in t else t["_"]
    strap = 0
    if x["strap"] is not None and s["strap"] is not None:
        strap = m["strap"]["same"] if x["strap"] == s["strap"] else m["strap"]["diff"]
    return {"e": pins + mv + decay + i2c + usb + strap, "pins": pins, "mv": mv, "decay": decay, "i2c": i2c,
            "usb": usb, "strap": strap, "loaded": nload, "compared": len(G), "decayCompared": dc}


def answer_evidence(qid, answer, attrs, model=None):
    """An answer's evidence for a board with these catalogue attributes, centibits: log2 P(answer | board) /
    P(answer | a board not in the library). 0 for dont_know, an unknown attribute or an unknown answer. A printed size
    answer ("7") weighs by size_score, never positive: the best fit is 0."""
    m = model or MODEL
    if not isinstance(answer, str) or answer == "dont_know" or qid not in m["answers"]:
        return 0
    t = outcome(qid, attrs)
    if t is None:
        return 0
    A = m["answers"][qid]
    if "w" in A:
        row = A["w"].get(t) or {}
        if answer in row:
            return row[answer]
        score = size_score(answer, attrs)["score"] if qid == "diagonal" else None
        return 0 if score is None else _cb(score)
    if not _full(_RES, answer):
        return 0
    if answer == t:
        return A["same"].get(answer, A["same"]["_"])
    return A["diff"]


def owner_contradicts(qid, answer, attrs):
    """Whether the owner's answer rules a board out on a fact its file states (index.js ownerContradicts); a fact the board does not state, and dont_know, never do."""
    if not isinstance(answer, str) or answer == "dont_know" or not attrs:
        return False
    if qid == "shape":
        return isinstance(attrs.get("shape"), str) and (answer == "round") != (attrs["shape"] == "round")
    if qid == "tech":
        return answer in QUESTIONS[1]["answers"] and isinstance(attrs.get("tech"), str) and (answer == "epaper") != (attrs["tech"] == "epaper")
    if qid == "touch":
        return contradicts(qid, answer, attrs)
    inches = attrs.get("diag_in")
    if qid != "diagonal" or not isinstance(inches, (int, float)) or isinstance(inches, bool) or inches <= 0:
        return False
    if _full(_SIZE_ANSWER, answer):
        return abs(math.log(float(answer) / inches)) > math.log(1 + K["SIZE_HARD"])
    return contradicts(qid, answer, attrs)


def answer_effects(answers, pool, model=None, answered_at=None):
    """Per candidate and answer {id, question, answer, weight (centibits), class, at?}: soft, or hard-by-owner where owner_contradicts; dont_know adds nothing."""
    m = model or MODEL
    effects = []
    for q in QUESTIONS:
        answer = (answers or {}).get(q["id"])
        if not isinstance(answer, str) or answer == "dont_know":
            continue
        for c in pool:
            final = q["id"] != "resolution" and owner_contradicts(q["id"], answer, c["attrs"])
            weight = answer_evidence(q["id"], answer, c["attrs"], m)
            if final or weight != 0:
                effect = {"id": c["id"], "question": q["id"], "answer": answer, "weight": weight,
                          "class": "hard-by-owner" if final else "soft"}
                if (answered_at or {}).get(q["id"]):
                    effect["at"] = answered_at[q["id"]]
                effects.append(effect)
    return effects


def drive_order(pool, answers, model=None, cap=None, answered_at=None):
    """Drive order: pool weight x 2^(weights / 100), ties by id; `offered` is the first `cap`, `removed` the hard-by-owner ones, never driven. If they would be every board, none is removed and `fallback` is true."""
    cap = K["DRIVE_TOP"] if cap is None else cap
    effects = answer_effects(answers, pool, model, answered_at)
    hard = sorted({e["id"] for e in effects if e["class"] == "hard-by-owner"})
    fallback = bool(hard) and all(c["id"] in hard for c in pool)
    removed = [] if fallback else hard

    def shift(board):
        return sum(e["weight"] for e in effects if e["id"] == board)

    ranked = sorted(((c["id"], c["w"] * 2 ** (shift(c["id"]) / 100)) for c in pool if c["id"] not in removed),
                    key=lambda row: (-row[1], row[0]))
    order = [row[0] for row in ranked]
    return {"offered": order[:cap], "rest": order[cap:], "removed": removed, "fallback": fallback, "effects": effects}


def owner_conflicts(answers, measured):
    """[{question, answer, measured}] when the tech answer and the measured panel class disagree on e-paper: a conflict, never an override."""
    answer = (answers or {}).get("tech")
    panel = (measured or {}).get("panel_class")
    tech = next(q for q in QUESTIONS if q["id"] == "tech")
    if answer not in tech["answers"] or not isinstance(panel, str) or (answer == "epaper") == (panel == "epaper"):
        return []
    return [{"question": "tech", "answer": answer, "measured": panel}]


def _priors(play, model):
    """Prior log-odds in centibits: P(new) is the Good-Turing missing mass of the chip family's library (boards with
    one unit / all units, clipped), and a board's prior is proportional to its units + 1."""
    units = {b: len({s["unit"] for s in ss}) for b, ss in play.items()}
    n = sum(units.values())
    n1 = sum(1 for u in units.values() if u == 1)
    pn = min(max(n1 / n, model["prior"]["new_min"]), model["prior"]["new_max"])
    z = sum(u + 1 for u in units.values())
    return {b: _cb((1 - pn) * (u + 1) / z) for b, u in units.items()}, _cb(pn)


def _best_sample(record, samples, model):
    """A board's best sample by total evidence; one without an I2C scan takes the i2c term of the board's best scanned
    sample, as unknown is not absent."""
    rows = [(s, evidence(record, s["fp"], model), record["i2c"] is not None and s["fp"]["i2c"] is not None) for s in samples]
    known = None
    for _, ev, scanned in rows:
        if scanned and (known is None or ev["e"] > known["e"]):
            known = ev
    best = None
    for s, ev, scanned in rows:
        if not scanned and known is not None:
            ev = {**ev, "e": ev["e"] + known["i2c"], "i2c": known["i2c"]}
        if best is None or ev["e"] > best[0]["e"]:
            best = (ev, s)
    return best


def match(record, library, answers=None, asked=None, can=None, model=None, measured=None):
    """Match a normalised record against a loaded library (probe/FINGERPRINT.md §2.2-2.3, §4): each board's
    log-odds L = prior + evidence of its best sample + evidence of the answers, against an unseen board's prior."""
    m = model or MODEL
    T = m["thresholds"]
    answers = {**(record.get("user") or {}), **(answers or {})}
    asked = list(asked) if asked is not None else list(answers)
    can = [s for s in (can if can is not None else ["decay", "i2c"]) if record.get(s) is None]
    cat = library.get("catalogue") or {}
    base = {"matcher": VERSION, "qs": QS, "v": RECORD_V, "library": library.get("version")}
    play = {}
    for bid in sorted(library["boards"]):
        ss = [s for s in library["boards"][bid]["samples"] if s["fp"]["chip"] == record["chip"] and s["fp"]["pins"]]
        if ss:
            play[bid] = ss
    cands, p_new, l_new = [], None, None
    if record["pins"] and play:
        prior, l_new = _priors(play, m)
        for bid, ss in play.items():
            ev, s = _best_sample(record, ss, m)
            attrs = (cat.get(bid) or {}).get("attrs")
            ans = 0
            for q in QUESTIONS:
                ans += answer_evidence(q["id"], answers.get(q["id"]), attrs, m)
            cands.append({"board": bid, "L": prior[bid] + ev["e"] + ans, "p": 0, "e": ev["e"], "prior": prior[bid],
                          "answers": ans, "terms": {k: ev[k] for k in ("pins", "mv", "decay", "i2c", "usb", "strap")},
                          "d": distance(record, s["fp"])["d"], "loaded": ev["loaded"], "decay": ev["decayCompared"],
                          "variant": variant(record, s["fp"]), "sample": s["sample"]})
        cands.sort(key=lambda c: (-c["L"], c["board"]))
        top = max(cands[0]["L"], l_new)
        z = 2 ** ((l_new - top) / 100)
        for c in cands:
            z += 2 ** ((c["L"] - top) / 100)
        for c in cands:
            c["p"] = r3(2 ** ((c["L"] - top) / 100) / z)
        p_new = r3(2 ** ((l_new - top) / 100) / z)
    shown = cands[:K["MAX_CANDIDATES"]]

    def done(decision, extra, nxt):
        pool = _question_pool(record, library, cands, decision, extra.get("group") or [], m)
        question = None
        if nxt == "questions":
            question = choose_question(pool, asked, m, measured)
            if question is None:
                nxt = None
        return {**base, "decision": decision, **extra, "p_new": p_new, "candidates": shown, "next": nxt,
                "question": question, "pool": pool}

    def collect(fallback):
        return "decay" if "decay" in can else fallback

    if not record["pins"]:
        return done("insufficient", {"reason": "pins", "best": None}, "pins")
    if not play:
        return done("new", {"reason": "chip", "best": None}, "questions")
    b = cands[0]
    if b["loaded"] < T["MIN_LOADED"]:
        return done("insufficient", {"reason": "evidence", "best": b["board"]}, collect("questions"))
    if b["L"] - l_new < T["T_MATCH"]:
        more = l_new - b["L"] < T["T_NEW"] and "decay" in can
        return done("new", {"reason": "evidence", "best": b["board"]}, "decay" if more else "questions")
    group = [c["board"] for c in cands if c["L"] > b["L"] - T["T_MARGIN"]]
    if len(group) > 1:
        nxt = "decay" if "decay" in can else "i2c" if "i2c" in can else "questions"
        return done("ambiguous", {"best": b["board"], "group": group}, nxt)
    return done("match", {"best": b["board"], "d": b["d"], "p": b["p"], "unit": "seen" if b["d"] < K["T_UNIT"] else "new",
                          "variant": b["variant"]}, None)


def _question_pool(record, library, cands, decision, group, model=None):
    """Weighted candidates for questions, weight = posterior relative to the best: an ambiguous group; for
    insufficient, the boards within T_MATCH of the best when two or more are; else the catalogue entries of the
    record's chip. A confident match asks nothing."""
    m = model or MODEL
    if decision == "match":
        return []
    cat = library.get("catalogue") or {}

    def weigh(cs):
        top = cs[0]["L"]
        return [{"id": c["board"], "attrs": (cat.get(c["board"]) or {}).get("attrs"),
                 "w": 2 ** ((c["L"] - top) / 100)} for c in cs]

    if decision == "ambiguous":
        return weigh([c for c in cands if c["board"] in group])
    if decision == "insufficient" and cands:
        in_play = [c for c in cands if c["L"] > cands[0]["L"] - m["thresholds"]["T_MATCH"]]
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
            if isinstance(a, str) and (a == "dont_know" or (_answer_fits(q, a) if q["answers"] else _full(_RES, a))):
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

PROMOTE = {"v": 2, "W_GLASS": 1.0, "W_QR": 1.0, "W_DIGITS": 0.5, "W_NONE": 0.25, "W_FAILED": -1.0, "SCORE": 3.0, "SESSIONS": 3,
           "DAYS": 2, "PER_BOARD": 20}


TOUCH_COUNTS = ["pass", "no", "untestable", "absent"]


def _proof_weight(c):
    if c.get("proof") == "glass":
        return PROMOTE["W_GLASS"] if c.get("plausible") is True else 0
    if c.get("proof") == "qr":
        return PROMOTE["W_QR"] if c.get("plausible") is True else 0
    if c.get("proof") == "digits":
        return PROMOTE["W_DIGITS"] if c.get("digits_ok") is True else 0
    if c.get("proof") in ("none", "skipped"):
        return PROMOTE["W_NONE"]
    return 0


def confirmation_weight(c):
    """One confirmation's weight; see index.js confirmationWeight."""
    if not _is_obj(c) or c.get("success") is not True:
        return PROMOTE["W_FAILED"] if _is_obj(c) and c.get("success") is False else 0
    if c.get("touch_required") is True and c.get("touch") not in TOUCH_COUNTS:
        return 0
    weight = _proof_weight(c)
    return min(weight, PROMOTE["W_NONE"]) if c.get("touch_denied") is True else weight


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
            glass = len([x for x in cl["items"] if x.get("proof") == "glass" and x["w"] == PROMOTE["W_GLASS"]])
            qr = len([x for x in cl["items"] if x.get("proof") == "qr" and x["w"] == PROMOTE["W_QR"]])
            approved = any(x.get("approved") is True for x in cl["items"])
            first = not samples
            outlier = not first and min(distance(cl["rep"]["rec"], s["fp"])["d"] for s in samples) > 2 * K["T_DECAY"]
            by_rule = (score >= PROMOTE["SCORE"] and sessions >= PROMOTE["SESSIONS"] and days >= PROMOTE["DAYS"]
                       and glass + qr >= 1 and not outlier)
            rep_fp = cl["rep"].get("fp")
            out.append({"board": board, "rep": cl["rep"].get("id"),
                        "fp": known_record(rep_fp) if _is_obj(rep_fp) else None,
                        "variant": cl["rep"].get("variant"), "score": score, "sessions": sessions, "days": days,
                        "glass": glass, "qr": qr, "approved": approved, "first": first, "outlier": outlier,
                        "promotable": by_rule or (approved and glass + qr >= 1),
                        "members": [x.get("id") for x in cl["items"]]})
    return out
