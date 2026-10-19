"""rank.js's twin: the probe's former shortlist of corpus.json's pin maps against a pin inventory, where a data line
held low rules no map out. Standard library only; held to vectors/rank.json. @req SRV-36 @req SRV-38
"""

import json
import math
import re

from board_device import classify_answer, i2c_scans, identity_family, parts_named, touch_answer_bus, touch_bus as touch_bus_of
from board_fingerprint import decay_class, drive_order, fold_decay, parse_decay_pins, parse_pins
from board_setup import SCHEMA

RANK_VERSION = "probe-rank/2"
EXPLAIN_VERSION = "rank-explain/1"
# The size bound of `explain`: ruled-out boards kept and I2C addresses listed per list; what is cut is counted in explain.truncated.
EXPLAIN_RULED_OUT_MAX = 8
EXPLAIN_ADDRESSES_MAX = 8
TRY_LIMIT = 6
ADC_GROUND_MV, PULLUP_LIFT_MV, DIVIDER_FLOOR_MV, DIVIDER_CEIL_MV = 150, 2000, 250, 2900
# MR-52: pins an ESP32-S3 board loads whatever its display (USB 19/20, the 38-48 cluster of JTAG, console UART and straps) credit no map; a map needs MIN_CREDITED_PINS of the others loaded before any scores.
COMMON_PINS = {"ESP32-S3": (19, 20, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48)}
MIN_CREDITED_PINS = 3
# Rule agreement/1: a board is offered only when no aspect of its file contradicts what was detected; MEMORY_TOLERANCE_MB is the rounding allowed between sizes both state (MB, PSRAM 0 = none); WEAK_BELOW the agreeing aspects under which a board is `weak`.
MEMORY_TOLERANCE_MB = 1
WEAK_BELOW = 2
ASPECTS = ("chip", "flash", "psram", "touch_pins", "i2c", "pins", "strap", "aux")
# Rule MR-51: the states in which a stated auxiliary pin (button, battery ADC, SD, LED, power enable) agrees; held low, as a ground or a panel line reads, and any other state say nothing. @req SRV-47
AUXILIARY_AGREEING = ("held_high", "analog")
STATES = {"F": "free", "H": "held_high", "L": "held_low", "A": "analog", "X": "active", "U": "unstable", "O": "owned",
          "R": "reserved", "B": "busy", "N": "none"}


def _chip_kind(chip):
    return {"ESP32": "esp32", "ESP32-S2": "s2s3", "ESP32-S3": "s3", "ESP32-P4": "p4"}.get(chip, "spi-only")


def probe_draws(bus, chip, reported=None):
    """Whether the detection probe can draw a test image on a bus of a chip: the buses its hello reported (draws_reported) when it reported any, else this table, which holds for a probe that predates the report (HW-153)."""
    if reported is not None:
        return bus in reported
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


def offerable(bus, chip, reported=None):
    """A bus the probe cannot draw on but whose board is still offered, on its chip's I2C answers (SRV-89): every bus on a P4."""
    return probe_draws(bus, chip, reported) or _chip_kind(chip) == "p4"


def draws_reported(lines, chip):
    """The buses the latest probe hello of the lines reports drawing on, those the chip has a peripheral for, else None (a probe that predates the report). @req HW-153"""
    for line in reversed(lines or []):
        if isinstance(line, dict) and line.get("t") == "hello" and isinstance(line.get("draws"), list):
            return [bus for bus in line["draws"] if bus == "spi" or chip in BUS_CHIPS.get(bus, ())]
    return None


# The chips the panel and probe images are built for (build.yml, plugin/targets.json), and the buses each chip's LCD peripherals carry (soc_caps.h).
BUILT_CHIPS = ("ESP32", "ESP32-S3", "ESP32-C3", "ESP32-P4")
BUS_CHIPS = {"i80": ("ESP32", "ESP32-S3", "ESP32-P4"), "rgb": ("ESP32-S3", "ESP32-P4"), "dsi": ("ESP32-P4",)}
# What panel_display.c drives from a setup line, by bus and controller prefix (tools/mksite.py PANEL_DRIVES; display-fleet's test ties the two).
PANEL_DRIVES = {
    "i80": ("ILI9341", "ILI9342", "ILI9488", "ST7789", "ST7796"),
    "spi": ("ILI9341", "ILI9342", "SSD1683", "UC8179", "GC9A01", "ST7789", "ST7796", "ST7735"),
    "qspi": ("AXS15231B", "SH8601", "CO5300"),
    "rgb": ("ST7701", "ST7262", "EK9716"),
    "dsi": ("EK79007", "JD9365", "JD9165", "ILI9881C", "ST7703", "ST7123", "ST7121", "ST7701"),
}
# The driver combinations the panel image refuses (experimental_boards.py DRIVER_WHY).
REFUSED = {"spi": ("ILI9488", "SSD1683X2")}


def firmware_drives(bus, chip, controller):
    """Whether some firmware in this repository drives a display of this controller on this bus of this chip, whatever the probe can draw (SRV-95). A name listing several controllers is told apart only by reading the panel, which no firmware does yet."""
    if chip not in BUILT_CHIPS or bus not in PANEL_DRIVES or (bus in BUS_CHIPS and chip not in BUS_CHIPS[bus]):
        return False
    names = [name.strip() for name in re.split(r"[/+,]| OR ", str(controller or "").upper())]
    known = [prefix for prefixes in PANEL_DRIVES.values() for prefix in prefixes]
    families = set()
    for name in names:
        prefix = next((candidate for candidate in known if name.startswith(candidate)), None)
        if prefix:
            families.add("ILI9341" if prefix == "ILI9342" else prefix)
    if len(families) > 1 or any(names[0].startswith(prefix) for prefix in REFUSED.get(bus, ())):
        return False
    return any(names[0].startswith(prefix) for prefix in PANEL_DRIVES[bus])


def _bl_slot(bus):
    return SCHEMA["backlight_slot"].get(bus, SCHEMA["backlight_slot"]["i80"])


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
    if c["bus"] == "dsi":
        return c["sig"][1] >= 0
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


def lamp_pins(record):
    return [int(word.split(":")[0]) for word in str(record.get("asked") or "").split(",") if word]


def lamp_answered(record):
    return record.get("answer") in ("lit", "dark", "steady")


def lamp_level(record):
    first = str(record.get("asked") or "").split(",")[0].split(":")
    return 0 if len(first) > 1 and first[1] == "0" else 1


def is_lit(record):
    return record.get("answer") == "lit" or (record.get("answer") == "steady" and not lamp_pins(record))


def _narrowed(group, later):
    left = lamp_pins(group)
    for record in later:
        pins = lamp_pins(record)
        if not pins or not all(gpio in left for gpio in pins):
            continue
        if len(pins) == len(left):
            left = left if is_lit(record) else []
        else:
            left = pins if is_lit(record) else [gpio for gpio in left if gpio not in pins]
    return left


def lit_group(groups_tried):
    """rank.js litGroup()."""
    for level in (1, 0):
        held = [record for record in groups_tried if lamp_level(record) == level]
        lit = next((record for record in held if is_lit(record)), None)
        if lit is None:
            continue
        left = _narrowed(lit, held[held.index(lit) + 1:])
        alone = len(left) == 1 and any(is_lit(record) and lamp_pins(record) == left for record in held)
        return {"left": left, "gpio": left[0] if alone else None, "level": level}
    return None


def lamp_found(records):
    """rank.js lampFound(): the pin one map's answered white trials found alone, else None."""
    lamps = [record for record in records or [] if record.get("t") == "lamp" and record.get("map")]
    for map_id in dict.fromkeys(record["map"] for record in lamps):
        mine = [record for record in lamps if record["map"] == map_id]
        tried = [record for record in mine if lamp_answered(record)]
        bare = next((record for record in tried if not lamp_pins(record)), None)
        group = lit_group([record for record in tried if lamp_pins(record)])
        if not any(record.get("white") == "failed" for record in mine) and bare and not is_lit(bare) and group and group["gpio"] is not None:
            return group["gpio"]
    return None


def _scores_as_loaded(state, is_data):
    """A data line held low neither rules a map out nor scores for it: an i80 panel holds its lines low, and so does a ground."""
    return _measured_loaded(state) and not (is_data and state == "held_low")


# The console UART's pins per chip: the probe reserves them whenever it cannot tell a UART bridge is absent, so the record speaks for them only with con.u0. @req HW-116
CONSOLE_PINS = {"ESP32": [1, 3], "ESP32-S2": [43, 44], "ESP32-S3": [43, 44], "ESP32-C3": [20, 21], "ESP32-P4": [37, 38]}


def _counts_against(inv, pin, state):
    """rank.js countsAgainst(): not listed, unusable or reserved is evidence against a claim; a reserved console pin is unmeasured."""
    if state in (None, "unusable"):
        return True
    return state == "reserved" and not (pin in CONSOLE_PINS.get(inv.get("chip"), []) and (inv.get("con") or {}).get("u0") is not True)


def _is_common(inv, pin):
    return pin in COMMON_PINS.get(inv.get("chip"), ())


def _score(c, inv, gate_bus, driving=False):
    def no(why, pin=-1):
        return {"score": -1, "why": why, "pin": pin}
    if not _map_drivable(c):
        return no("degenerate")
    if gate_bus and not probe_draws(c["bus"], inv["chip"], inv.get("draws")):
        return no("bus")
    taken = set(inv.get("taken") or [])
    s = credited = 0
    for pins, data in ((c["sig"][:8], False), (c["data"][:c["data_width"]], True)):
        for pin in pins:
            if pin < 0 or pin > 48:
                continue
            st = _state(inv, pin)
            if _counts_against(inv, pin, st) or (driving and st == "reserved"):
                return no("reserved", pin)
            if pin in taken:
                return no("taken", pin)
            if _scores_as_loaded(st, data) and not _is_common(inv, pin):
                s += 1 if data else 2
                credited += 1
    return {"score": s if credited >= MIN_CREDITED_PINS else 0, "why": "ok", "pin": -1}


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


def _stated_touch_parts(candidate, board_file, references):
    """rank.js statedTouchParts(): the file's touch-class devices on its touch pair, and every reference naming the candidate, as [{sda, scl, part}]."""
    touch = _declared_touch(board_file)
    own = [device for device in board_file.get("i2c") or [] if device["sda"] == touch[0] and device["scl"] == touch[1] and _role_of(device.get("part")) == "touch"] if touch and touch[0] >= 0 else []
    return own + [{"sda": reference["sda"], "scl": reference["scl"], "part": reference["touch"]} for reference in references if _named_by_ref(candidate, reference)]


def _touch_confirmed(candidate, board_file, inventory, references):
    """rank.js touchConfirmed(): 2 when the identity read at a stated touch part's address on its stated pair names that part, 1 when the address answered as touch with no identity read, else 0."""
    levels = [0]
    for stated in _stated_touch_parts(candidate, board_file, references):
        for scan in inventory.get("i2c") or []:
            if scan["outcome"] != "ok" or scan["sda"] != stated["sda"] or scan["scl"] != stated["scl"]:
                continue
            identities = scan.get("id") or {}
            for part in parts_named(stated["part"]):
                for address in part["addresses"]:
                    if address in scan["a"] and classify_answer(address, identities.get(address)) == "touch":
                        levels.append(1 if not identities.get(address) else 2 if identity_family(address, identities[address]) == part["family"] else 0)
    return max(levels)


def _pin_matches(inv, corpus):
    out, ruled_out, kept = [], [], []
    for b in corpus["boards"]:
        if b["sig"][0] == -1:
            continue
        claimed = [p for p in b["sig"] + b["data"][:b["data_width"]] if p >= 0]
        bad = [p for p in claimed if _counts_against(inv, p, _state(inv, p, "unusable"))]
        if bad:
            ruled_out.append({"id": b["id"], "by": "pin", "pin": bad[0], "pins": len(bad), "of": len(claimed)})
            continue
        loaded = sum(1 for p in claimed if _wired(_state(inv, p, "unusable")))
        bl = b["sig"][_bl_slot(b["bus"])]
        r = inv["pins"].get(str(bl)) or {}
        tier = backlight_tier(_state(inv, bl, "unusable"), r.get("mv", -1), r.get("mv_up", -1)) if bl >= 0 else "never"
        agreed = loaded == len(claimed) and tier != "never"
        out.append({"id": b["id"], "loaded": loaded, "of": len(claimed), "backlight": bl, "bl_tier": tier, "agreed": agreed})
        if agreed and _score(b, inv, True)["score"] > 0:
            kept.append(b)
    return out, ruled_out, kept


def _touch_answer(inventory):
    scans, bus = inventory.get("i2c") or [], inventory.get("touch_bus")
    return touch_answer_bus(scans) or (bus if bus and not any(scan["sda"] == bus["sda"] and scan["scl"] == bus["scl"] for scan in scans) else None)


GOODIX = ("14", "5d")


def _declared_at(devices, address):
    """The device the file declares at `address`; a GT911 is also at its other address."""
    return next((device for device in devices if device["addr"] == address), None) or next(
        (device for device in devices if device["addr"] in GOODIX and address in GOODIX and re.search("GT9|GT1151", device.get("part") or "", re.I)), None)


def _role_of(part):
    found = parts_named(part)
    return None if not found else "touch" if found[0]["role"] == "touch" else "peripheral"


def address_rarity(boards):
    """rank.js addressRarity(): {address: 1..3}, 3 when 4c <= T, 2 when 2c <= T, else 1 (T boards declare I2C, c of them the address)."""
    declaring = [board for board in boards or [] if board.get("i2c")]
    count = {}
    for board in declaring:
        for address in {device["addr"] for device in board["i2c"]}:
            count[address] = count.get(address, 0) + 1
    return {address: 3 if 4 * boards <= len(declaring) else 2 if 2 * boards <= len(declaring) else 1 for address, boards in count.items()}


def _address_evidence(scans, board_file, rarity):
    """rank.js addressEvidence(): (weight, against) over the devices the file declares on each ok scan's pair."""
    weight, against = 0, None
    for scan in scans or []:
        devices = [device for device in board_file.get("i2c") or [] if device["sda"] == scan["sda"] and device["scl"] == scan["scl"]]
        if scan["outcome"] != "ok" or not devices:
            continue
        pair = [scan["sda"], scan["scl"]]
        for address in scan["a"]:
            device = _declared_at(devices, address)
            read = classify_answer(address, scan["id"][address]) if scan.get("id", {}).get(address) else None
            declared_role = _role_of(device.get("part")) if device else None
            if device and read in ("touch", "peripheral") and declared_role and read != declared_role:
                against = against or {"why": f"the board file declares a {declared_role} part at {address} on {pair[0]}/{pair[1]}, the identity read there names a {read} part",
                                      "pair": pair, "address": address}
            elif device:
                weight = max(weight, (rarity or {}).get(device["addr"], 1))
            elif board_file.get("i2c_complete") is True:
                against = against or {"why": f"the board file lists every I2C part on {pair[0]}/{pair[1]} and declares none at {address}", "pair": pair, "address": address}
    return weight, against


DENSE_MATCH_MIN = 3


def _dense_match(scans, board_file):
    """rank.js denseMatch(): (scan, matched) for the implausible scan whose `seen` list holds most of the addresses the file declares on that pair."""
    best_scan, best = None, []
    for scan in scans or []:
        if scan["outcome"] != "implausible":
            continue
        devices = [device for device in board_file.get("i2c") or [] if device["sda"] == scan["sda"] and device["scl"] == scan["scl"]]
        found = {device["addr"] for device in (_declared_at(devices, address) for address in scan.get("seen", [])) if device}
        if len(found) > len(best):
            best_scan, best = scan, sorted(found)
    return best_scan, best


def _is_size(mb):
    return isinstance(mb, (int, float)) and not isinstance(mb, bool)


def _sizes_agree(board, record):
    return (board == 0) == (record == 0) and abs(board - record) <= MEMORY_TOLERANCE_MB


FIXED_SOURCES = ("datasheet", "shop")


def _module_fixed(board_file):
    module = board_file.get("module")
    return isinstance(module, dict) and module.get("fixed") is True and module.get("source") in FIXED_SOURCES


def _declared_touch(board_file):
    touch = (board_file or {}).get("touch")
    return touch if isinstance(touch, list) and len(touch) >= 4 else None


def _stated_pair_answered(scans, board_file):
    """rank.js statedPairAnswered(): some device answered on the file's touch pair or a pair it puts an I2C device on."""
    touch = _declared_touch(board_file)
    pairs = ([[touch[0], touch[1]]] if touch and touch[0] >= 0 else []) + [[device["sda"], device["scl"]] for device in board_file.get("i2c") or []]
    return any(scan["outcome"] == "ok" and scan["a"] and [scan["sda"], scan["scl"]] in pairs for scan in scans or [])


def _unmeasured_touch_pin(inventory, touch):
    return next((pin for pin in (touch or []) if pin >= 0 and _counts_against(inventory, pin, _state(inventory, pin))), None)


MEASURED_ASPECTS = ("touch_pins", "i2c", "pins", "strap")


def _evidence(verdict):
    """rank.js evidence(): the measured aspects agreeing; chip and memory sizes never rank."""
    return sum(1 for aspect in MEASURED_ASPECTS if aspect != "pins" and verdict["aspects"][aspect] == "agree")


def _agree_count(aspects):
    """rank.js agreeCount(): the aspects counted in `agree` and `weak`, every one but aux."""
    return sum(1 for name in ASPECTS if name != "aux" and aspects[name] == "agree")


def _own_pins(board_file):
    """rank.js ownPins(): the map's signal and data pins, the touch pins and the I2C pairs a file already accounts for."""
    return {*(board_file.get("sig") or [])[:8], *(board_file.get("data") or [])[:board_file.get("data_width") or 0], *(_declared_touch(board_file) or []),
            *(pin for device in board_file.get("i2c") or [] for pin in (device["sda"], device["scl"]))}


def _auxiliary_agreeing(inventory, board_file):
    """rank.js auxiliaryAgreeing(): the auxiliary pins a file states that read in an AUXILIARY_AGREEING state, its own pins left out."""
    own = _own_pins(board_file)
    return [pin for pin in board_file.get("aux") or [] if pin not in own and _state(inventory, pin) in AUXILIARY_AGREEING]


def agreement(inv, board_file, fit=None, rarity=None):
    """agreement/1: a board file against what the record detected -> {aspects, agree, weak, contradictions}, as rank.js agreement()."""
    board_file = board_file or {}
    aspects = {name: "unknown" for name in ASPECTS}
    contradictions = []
    memory_off = 0

    def contradict(by, why, **detail):
        aspects[by] = "contradict"
        contradictions.append({"by": by, "why": why, **detail})

    def megabytes(size):
        return "no" if size == 0 else f"{size} MB"
    if board_file.get("chip") and inv.get("chip"):
        if board_file["chip"] == inv["chip"]:
            aspects["chip"] = "agree"
        else:
            contradict("chip", f"the board file is {board_file['chip']}, the record {inv['chip']}")
    for by, label in (("flash", "flash"), ("psram", "PSRAM")):
        board, record = board_file.get(by + "_mb"), inv.get(by + "_mb")
        if not _is_size(board) or not _is_size(record):
            continue
        if _sizes_agree(board, record):
            aspects[by] = "agree"
        elif _module_fixed(board_file):
            contradict(by, f"the board file declares {megabytes(board)} {label} in a fixed module ({board_file['module']['source']}), the record reads {megabytes(record)}", board_mb=board, record_mb=record)
        else:
            aspects[by] = "contradict"
            memory_off += 1
    touch = _declared_touch(board_file)
    unmeasured = _unmeasured_touch_pin(inv, touch)
    if unmeasured is not None:
        contradict("touch_pins", f"the board file's touch pin {unmeasured} is reserved or not measured", pin=unmeasured)
    if touch:
        declared = [touch[0], touch[1]] if touch[0] >= 0 else None
        bus = _touch_answer(inv)
        if bus:
            if declared and declared == [bus["sda"], bus["scl"]]:
                aspects["i2c"] = "agree"
            elif declared:
                contradict("i2c", f"the board file puts touch on {declared[0]}/{declared[1]}, a touch part answered on {bus['sda']}/{bus['scl']}",
                           board_pair=declared, record_pair=[bus["sda"], bus["scl"]])
        elif declared:
            scan = next((entry for entry in inv.get("i2c") or [] if entry["sda"] == declared[0] and entry["scl"] == declared[1]), None)
            tried = scan["tried"] if scan else []
            if scan and scan["outcome"] == "ok" and not scan["a"] and "power" in tried and (touch[3] < 0 or "reset" in tried):
                contradict("i2c", f"the board file's touch pair {declared[0]}/{declared[1]} scanned clean after power and reset were tried",
                           board_pair=declared)
    weight, against = _address_evidence(inv.get("i2c"), board_file, rarity)
    if against:
        contradict("i2c", against["why"], board_pair=None, record_pair=against["pair"], address=against["address"])
    elif aspects["i2c"] == "unknown" and (weight or _stated_pair_answered(inv.get("i2c"), board_file)):
        aspects["i2c"] = "agree"
    dense = len(_dense_match(inv.get("i2c"), board_file)[1]) if aspects["i2c"] == "unknown" else 0
    if dense >= DENSE_MATCH_MIN:
        aspects["i2c"] = "agree"
    if fit and fit["why"] in ("reserved", "taken"):
        why = "is reserved or not measured" if fit["why"] == "reserved" else "was taken by an answer"
        contradict("pins", f"pin {fit['pin']} {why}", pin=fit["pin"])
    elif fit and fit["score"] > 0:
        aspects["pins"] = "agree"
    auxiliary = len(_auxiliary_agreeing(inv, board_file))
    if auxiliary:
        aspects["aux"] = "agree"
    agree = _agree_count(aspects)
    return {"aspects": aspects, "agree": agree, "weak": agree < WEAK_BELOW or board_file.get("unverified") is True,
            "i2c_weight": max(weight, 1) if aspects["i2c"] == "agree" else 0, "i2c_seen": dense if dense >= DENSE_MATCH_MIN else 0, "aux": auxiliary, "memory_off": memory_off, "contradictions": contradictions}


def _touch_bus(lst, sda, scl, get):
    hit = [x for x in lst if get(x)[0] == sda and get(x)[1] == scl] if sda >= 0 else []
    return (hit[0] if len(hit) == 1 else None), len(hit)


def _excluded(entry, ids):
    return entry["id"] in ids or any(alias.strip() in ids for alias in str(entry.get("aliases") or "").split(","))


def rank_pin_maps(inv, corpus, exclude=(), explain=False):
    """rank.js rankPinMaps(); `exclude` is the ids left out of the corpus with every entry that lists one as an alias."""
    if exclude:
        corpus = {**corpus, **{key: [entry for entry in corpus[key] if not _excluded(entry, exclude)] for key in ("boards", "candidates", "refs")}}
    tb = _touch_answer(inv) or {"sda": -1, "scl": -1}
    matched, count = _touch_bus(corpus["boards"], tb["sda"], tb["scl"], lambda b: b["touch"])
    ref, _ = _touch_bus(corpus["refs"], tb["sda"], tb["scl"], lambda r: [r["sda"], r["scl"]])
    base = {"version": RANK_VERSION, "matched": matched["id"] if matched else None, "matched_count": count, "refused": None,
            "pin_matches": [], "ruled_out": [], "candidates": [], "out_of_reach": None, "backlight_filter": None}
    if matched and matched["sig"][0] != -1 and not offerable(matched["bus"], inv["chip"], inv.get("draws")):
        refusal = dict(base, refused={"id": matched["id"], "bus": matched["bus"],
                                      "why": "the board file this touch bus names is on a bus this chip cannot drive"})
        return dict(refusal, explain=_explain_refusal(corpus, matched)) if explain else refusal
    matches, pm_ruled_out, kept = _pin_matches(inv, corpus)
    C = corpus["candidates"]
    fits = [_score(c, inv, not offerable(c["bus"], inv["chip"], inv.get("draws"))) for c in C]
    ruled_out = [dict(r, source="pin inventory") for r in pm_ruled_out] + [
        {"id": c["id"], "by": "taken", "pin": f["pin"], "source": "answer"} for c, f in zip(C, fits) if f["why"] == "taken"]
    score = [f["score"] for f in fits]
    files = {b["id"]: b for b in corpus["boards"]}
    rarity = address_rarity(corpus["boards"])
    agreements = [agreement(inv, files.get(c["id"]) or c, f, rarity) for c, f in zip(C, fits)]
    evidences = [_evidence(verdict) for verdict in agreements]
    confirmed = [_touch_confirmed(c, files.get(c["id"]) or c, inv, corpus["refs"]) for c in C]
    for i, c in enumerate(C):
        # A P4's pins cannot be probed: its boards are offered on a chip and an I2C answer that both agree, never on pins.
        if score[i] >= 0 and _chip_kind(inv["chip"]) == "p4" and not (agreements[i]["aspects"]["chip"] == "agree" and agreements[i]["aspects"]["i2c"] == "agree"):
            score[i] = -1
    for i, c in enumerate(C):
        if score[i] >= 0 and agreements[i]["contradictions"]:
            ruled_out.append({"id": c["id"], **agreements[i]["contradictions"][0], "aspects": agreements[i]["aspects"], "source": "board file"})
            score[i] = -1
    if inv.get("panel_class") == "epaper":
        score = [-1 if s >= 0 and C[i]["bus"] in ("i80", "rgb") else s for i, s in enumerate(score)]
    matched_ci = -1
    if matched:
        matched_ci = next((i for i, c in enumerate(C) if c["id"] == matched["id"]), -1)
        for i, c in enumerate(C):
            if score[i] >= 0 and not _agrees(c, matched):
                ruled_out.append({"id": c["id"], "by": "i2c", "why": f"a touch part answered on {tb['sda']}/{tb['scl']}, the pair of {matched['id']}; this map differs in bus or size",
                                  "board_pair": None, "record_pair": [tb["sda"], tb["scl"]], "aspects": agreements[i]["aspects"], "source": "board file"})
                score[i] = -1
    filtered, before, found = None, score, inv.get("backlight")
    off_lamp = []
    if isinstance(found, int) and not isinstance(found, bool):
        off_lamp = [i for i, c in enumerate(C) if score[i] >= 0 and c["sig"][_bl_slot(c["bus"])] != found]
        score = [-1 if i in off_lamp else s for i, s in enumerate(score)]
        filtered = "applied"

    def keys_of(first, second, by_reference):
        return ((evidences[first], evidences[second]), (confirmed[first], confirmed[second]), (score[first], score[second]),
                (agreements[first]["memory_off"], agreements[second]["memory_off"]), (agreements[first]["i2c_weight"], agreements[second]["i2c_weight"]),
                (agreements[first]["aux"], agreements[second]["aux"]),
                (int(_named_by_ref(C[first], ref)), int(_named_by_ref(C[second], ref))) if by_reference else (0, 0))

    def outranks(first, second, by_reference):
        for step, (mine, theirs) in zip(ORDER_STEPS, keys_of(first, second, by_reference)):
            if mine != theirs:
                return mine < theirs if step == "memory_off" else mine > theirs
        return C[first]["id"] < C[second]["id"]

    def decisive(first, second, by_reference):
        keys = keys_of(first, second, by_reference)
        steps = list(ORDER_STEPS if by_reference else ORDER_STEPS[:-1])
        deciding = next((index for index, (mine, theirs) in enumerate(keys) if mine != theirs), -1)
        if deciding < 0 or deciding >= len(steps):
            return {"step": "id", "mine": C[first]["id"], "theirs": C[second]["id"], "equal_before": steps}
        return {"step": ORDER_STEPS[deciding], "mine": keys[deciding][0], "theirs": keys[deciding][1], "equal_before": steps[:deciding]}

    def shortlist():
        order, src = [], []
        if matched_ci >= 0 and score[matched_ci] >= 0 and matched["sig"][0] != -1:
            order.append(matched_ci)
            src.append("board file")
        pin_first = set() if order else {next((k for k, c in enumerate(C) if c["id"] == b["id"]), -1) for b in kept}

        def before(first, second):
            """I2C evidence (a confirmed part, then an agreeing pair) outranks the pin-inventory promotion."""
            if confirmed[first] != confirmed[second]:
                return confirmed[first] > confirmed[second]
            if evidences[first] != evidences[second]:
                return evidences[first] > evidences[second]
            if (first in pin_first) != (second in pin_first):
                return first in pin_first
            return outranks(first, second, first not in pin_first)
        while len(order) < TRY_LIMIT:
            best = -1
            for index in range(len(C)):
                if index in order or score[index] < 0:
                    continue
                if best < 0 or before(index, best):
                    best = index
            if best < 0:
                break
            order.append(best)
            src.append("pin inventory" if best in pin_first else "corpus")
        return order, [{"rank": k + 1, "id": C[i]["id"], "controller": C[i]["controller"], "bus": C[i]["bus"], "score": score[i],
                        "source": src[k], "also_known_as": C[i]["aliases"], **({} if probe_draws(C[i]["bus"], inv["chip"], inv.get("draws")) else {"probe_draws": False}), **({} if firmware_drives(C[i]["bus"], inv["chip"], C[i]["controller"]) else {"drivable": False}), "agree": agreements[i]["agree"], "i2c_weight": agreements[i]["i2c_weight"], "touch_confirmed": confirmed[i],
                        **({"i2c_seen": agreements[i]["i2c_seen"]} if agreements[i]["i2c_seen"] else {}), "weak": agreements[i]["weak"], "aspects": agreements[i]["aspects"]} for k, i in enumerate(order)]

    order, candidates = shortlist()
    if not candidates and filtered:
        score, filtered, off_lamp = before, "backed_out", []
        order, candidates = shortlist()
    for i in off_lamp:
        slot = C[i]["sig"][_bl_slot(C[i]["bus"])]
        ruled_out.append({"id": C[i]["id"], "by": "pins", "why": f"the board file puts the backlight on {slot if slot >= 0 else 'no pin'}, the lamp search lit the screen with GPIO {found}",
                          "pin": slot, "found": found, "aspects": dict(agreements[i]["aspects"], pins="contradict"), "source": "board file"})
    out_of_reach = None
    if not candidates:
        best = -1
        for c in C:
            if probe_draws(c["bus"], inv["chip"], inv.get("draws")) or (matched and not _agrees(c, matched)):
                continue
            s = _score(c, inv, False)["score"]
            if s > best:
                best, out_of_reach = s, {"id": c["id"], "bus": c["bus"], "score": s}
    ranked = dict(base, pin_matches=matches, ruled_out=ruled_out, candidates=candidates, out_of_reach=out_of_reach,
                  backlight_filter=filtered)
    if not explain:
        return ranked
    per_candidate, header = _explain_ranking(inv, corpus, C, files, fits, agreements, confirmed, ranked, order, decisive)
    return dict(ranked, candidates=[dict(row, explain=per_candidate[position]) for position, row in enumerate(candidates)], explain=header)


LAYOUT_VERSION = "layouts/1"
LAYOUT_LIMIT = 8   # the layouts one task consent may try


def rank_layouts(inv, corpus, exclude=(), answers=None, attributes=None, limit=LAYOUT_LIMIT):
    """rank.js rankLayouts(): the corpus maps as pin layouts (board: None) for when no board is recognised or its file is ruled out."""
    scores, pool = {}, []
    for candidate in corpus["candidates"]:
        if _excluded(candidate, exclude) or (candidate.get("chip") and candidate["chip"] != inv["chip"]):
            continue
        score = _score(candidate, inv, True, True)["score"]
        if score < 0:
            continue
        scores[candidate["id"]] = score
        pool.append({"id": candidate["id"], "attrs": (attributes or {}).get(candidate["id"]), "w": score + 1})
    offered = drive_order(pool, answers or {}, None, limit)["offered"]
    by_id = {candidate["id"]: candidate for candidate in corpus["candidates"]}
    layouts = [{"rank": position + 1, "id": board, "controller": by_id[board]["controller"], "bus": by_id[board]["bus"], "score": scores[board],
                "board": None, "source": "layout", "also_known_as": by_id[board]["aliases"]} for position, board in enumerate(offered)]
    return {"version": LAYOUT_VERSION, "layouts": layouts}


# ---------------------------------------------------------------------------------------------- explain

# The comparisons that order two boards of the shortlist, first to decide first (evidence: the measured aspects agreeing; aux: auxiliary pins agreeing); each higher wins except memory_off (fewer wins); then the id.
ORDER_STEPS = ("evidence", "touch_confirmed", "score", "memory_off", "i2c_weight", "aux", "touch_bus_reference")
STEP_RULES = {"memory_off": "fewer first", "source": "board file, then pin inventory, then corpus", "id": "earlier id first"}
# What would measure an aspect the record leaves unknown: choose.js's fact keys for the steps, `record.*` for a size the record lacks.
NEEDS = {"i2c": "touch_sig", "chip": "record.chip", "flash": "record.flash_mb", "psram": "record.psram_mb"}
CORPUS_HASH_BASIS = 0xcbf29ce484222325
CORPUS_HASH_PRIME = 0x100000001b3


def _whole(value):
    """A float with no fraction as the integer JSON.parse would give back, so both languages hash one text."""
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, dict):
        return {key: _whole(item) for key, item in value.items()}
    return [_whole(item) for item in value] if isinstance(value, list) else value


def _canonical(value):
    return json.dumps(_whole(value), sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def corpus_hash(corpus):
    """rank.js corpusHash(): FNV-1a 64 over the corpus as canonical JSON, an identity label and not a security hash."""
    hash_value = CORPUS_HASH_BASIS
    for byte in _canonical(corpus).encode("utf-8"):
        hash_value = ((hash_value ^ byte) * CORPUS_HASH_PRIME) & 0xFFFFFFFFFFFFFFFF
    return f"{hash_value:016x}"


def _explain_header(corpus):
    return {"version": EXPLAIN_VERSION, "matcher": RANK_VERSION,
            "corpus": {"format": corpus.get("format"), "v": corpus.get("v"), "source": corpus.get("source"), "hash": corpus_hash(corpus),
                       "boards": len(corpus["boards"]), "candidates": len(corpus["candidates"]), "refs": len(corpus["refs"])}}


def _auxiliary_trace(decided, matched):
    """rank.js auxiliaryTrace(): the aux technique's `tid` trace line, fired when it decided an order on the shortlist."""
    return {"t": "tid", "tech": "aux", "fired": decided > 0, "decided": decided, "found": None, "verdict": "match" if matched else "no_answer", "ms": 0}


def _explain_refusal(corpus, matched):
    return {**_explain_header(corpus), "summary": f"refused: the board file {matched['id']} is on the {matched['bus']} bus, which this chip cannot drive",
            "ruled_out": [], "truncated": {"ruled_out": 0, "addresses": 0}, "tid": _auxiliary_trace(0, False)}


def _loaded_pins(candidate, inventory):
    """rank.js loadedPins(): the map's loaded pins that can credit it (signal, data) and the common ones that cannot."""
    def loaded(pins, is_data):
        return [pin for pin in pins if 0 <= pin <= 48 and _scores_as_loaded(_state(inventory, pin), is_data)]
    signal, data = loaded(candidate["sig"][:8], False), loaded(candidate["data"][:candidate["data_width"]], True)
    return ([pin for pin in signal if not _is_common(inventory, pin)], [pin for pin in data if not _is_common(inventory, pin)],
            [pin for pin in signal + data if _is_common(inventory, pin)])


def _aspect_evidence(name, inventory, board_file, candidate, fit, weight, dense, cut):
    """rank.js aspectEvidence(): one aspect's evidence, the record's value beside the board file's, or the pins, addresses and rule that decided it."""
    def capped(items):
        cut["addresses"] += max(0, len(items) - EXPLAIN_ADDRESSES_MAX)
        return items[:EXPLAIN_ADDRESSES_MAX]
    if name == "chip":
        return {"board": board_file.get("chip"), "record": inventory.get("chip")}
    if name in ("flash", "psram"):
        board, record = board_file.get(name + "_mb"), inventory.get(name + "_mb")
        return {"board_mb": board if _is_size(board) else None, "record_mb": record if _is_size(record) else None,
                "tolerance_mb": MEMORY_TOLERANCE_MB, "fixed_module": _module_fixed(board_file)}
    if name == "touch_pins":
        touch = _declared_touch(board_file)
        return {"pins": touch, "unmeasured": _unmeasured_touch_pin(inventory, touch)}
    if name == "i2c":
        touch = _declared_touch(board_file)
        declared = [touch[0], touch[1]] if touch and touch[0] >= 0 else None
        bus = _touch_answer(inventory)
        pair = declared or ([bus["sda"], bus["scl"]] if bus else None)
        devices = [device for device in board_file.get("i2c") or [] if pair and device["sda"] == pair[0] and device["scl"] == pair[1]]
        scan = next((entry for entry in inventory.get("i2c") or [] if pair and entry["outcome"] == "ok" and entry["sda"] == pair[0] and entry["scl"] == pair[1]), None)
        seen = scan["a"] if scan else []
        listed, matched = _dense_match(inventory.get("i2c"), board_file) if dense else (None, [])
        return {"board_pair": declared, "record_pair": [bus["sda"], bus["scl"]] if bus else None, "seen": capped(seen),
                "declared": capped([device["addr"] for device in devices]), "matched": capped([address for address in seen if _declared_at(devices, address)]), "weight": weight,
                **({"dense": {"listed": capped(listed["seen"]), "matched": capped(matched), "needed": DENSE_MATCH_MIN}} if dense else {})}
    if name == "pins":
        signal, data, common = _loaded_pins(candidate, inventory)
        claimed = len([pin for pin in candidate["sig"][:8] if pin >= 0]) + len([pin for pin in candidate["data"][:candidate["data_width"]] if pin >= 0])
        return {"signal_loaded": signal, "data_loaded": data, "common_loaded": common, "claimed": claimed,
                "failed": {"rule": fit["why"], "pin": fit["pin"]} if fit and fit["why"] != "ok" else None}
    if name == "aux":
        return {"stated": board_file.get("aux") or [], "agreeing": _auxiliary_agreeing(inventory, board_file)}
    return {"board": None, "record": None}


def _reason_of(entry):
    return entry.get("why") or (f"pin {entry['pin']} was taken by an answer" if entry["by"] == "taken"
                                else f"{entry['pins']} of {entry['of']} claimed pins, first {entry['pin']}, are reserved or not measured")


def _explain_ranking(inventory, corpus, maps, files, fits, agreements, confirmed, ranked, order, decisive):
    """rank.js explainRanking(): (per candidate explain, header) for the shortlist and the best ruled-out boards; ids, numbers and pin lists only."""
    cut = {"ruled_out": 0, "addresses": 0}
    index_of = {candidate["id"]: index for index, candidate in enumerate(maps)}

    def evidence_for(name, index):
        return _aspect_evidence(name, inventory, files.get(maps[index]["id"]) or maps[index], maps[index], fits[index], agreements[index]["i2c_weight"], agreements[index]["i2c_seen"], cut)
    rows = ranked["candidates"]
    candidates = []
    for position, index in enumerate(order):
        row = rows[position]
        above = None
        if position + 1 < len(order):
            following = order[position + 1]
            if rows[position + 1]["source"] != row["source"] and confirmed[index] == confirmed[following] and _evidence(agreements[index]) == _evidence(agreements[following]):
                above = {"id": maps[following]["id"], "step": "source", "mine": row["source"], "theirs": rows[position + 1]["source"], "equal_before": [], "rule": STEP_RULES["source"]}
            else:
                step = decisive(index, following, row["source"] == "corpus")
                above = {"id": maps[following]["id"], **step, "rule": STEP_RULES.get(step["step"], "higher first")}
        aspects = {name: {"verdict": row["aspects"][name], "points": max(0, fits[index]["score"]) if name == "pins" else 0, "evidence": evidence_for(name, index)} for name in ASPECTS}
        board_file = files.get(maps[index]["id"]) or maps[index]
        touch = _declared_touch(board_file)
        testable = bool(touch and touch[0] >= 0) or bool(board_file.get("i2c"))

        def lacking(name):
            if name == "i2c":
                return _touch_answer(inventory) is None and testable
            if name == "chip":
                return not inventory.get("chip") and bool(board_file.get("chip"))
            return not _is_size(inventory.get(name + "_mb")) and _is_size(board_file.get(name + "_mb"))
        changes = {"i2c": ["agree", "touch_confirmed", "i2c_weight"], "chip": ["agree"], "flash": ["agree", "memory_off"], "psram": ["agree", "memory_off"]}
        unmeasured = [{"aspect": name, "needs": NEEDS[name], "changes": changes[name]} for name in ASPECTS if row["aspects"][name] == "unknown" and name in NEEDS and lacking(name)]
        agreeing = [name for name in ASPECTS if row["aspects"][name] == "agree"]
        against = [name for name in ASPECTS if row["aspects"][name] == "contradict"]
        summary = (f"{row['id']}: score {row['score']}, agrees on {', '.join(agreeing) if agreeing else 'nothing'}"
                   f"{', disagrees on ' + ', '.join(against) if against else ''}{' (weak)' if row['weak'] else ''}; "
                   + (f"above {above['id']} on {above['step']} ({above['mine']} against {above['theirs']})" if above else "last on the shortlist"))
        candidates.append({"rank": row["rank"], "summary": summary, "score": row["score"], "agree": row["agree"], "aspects": aspects, "above": above, "unmeasured": unmeasured})
    priority = {"board file": 0, "answer": 1, "pin inventory": 2}

    def closeness(entry):
        if entry["source"] == "board file":
            return -_agree_count(entry["aspects"])
        return entry["pins"] / entry["of"] if entry["source"] == "pin inventory" else 0
    ordered = sorted(ranked["ruled_out"], key=lambda entry: (priority[entry["source"]], closeness(entry), entry["id"]))
    cut["ruled_out"] = max(0, len(ordered) - EXPLAIN_RULED_OUT_MAX)
    ruled_out = []
    for entry in ordered[:EXPLAIN_RULED_OUT_MAX]:
        index = index_of.get(entry["id"])
        name = "pins" if entry["by"] == "taken" else entry["by"]
        evidence = ({"pin": entry["pin"], "claimed_bad": entry["pins"], "claimed": entry["of"]} if entry["source"] == "pin inventory"
                    else {"backlight_pin": entry["pin"], "found_pin": entry["found"]} if "found" in entry
                    else None if index is None else evidence_for(name, index))
        ruled_out.append({"id": entry["id"], "source": entry["source"], "by": entry["by"],
                          "summary": f"{entry['id']}: ruled out by {entry['by']} ({entry['source']}): {_reason_of(entry)}", "evidence": evidence})
    backlight = f", backlight filter {ranked['backlight_filter']}" if ranked["backlight_filter"] else ""
    summary = f"{len(rows)} offered, {len(ranked['ruled_out'])} ruled out{backlight}"
    tid = _auxiliary_trace(sum(1 for candidate in candidates if (candidate["above"] or {}).get("step") == "aux"), any(row["aspects"]["aux"] == "agree" for row in rows))
    return candidates, {**_explain_header(corpus), "summary": summary, "ruled_out_total": len(ranked["ruled_out"]), "ruled_out": ruled_out, "truncated": cut, "tid": tid}


def inventory_from_record(record, answers=None, lines=None):
    answers = answers or {}
    record = record or {}
    i2c = i2c_scans(lines, record)
    sweep = record.get("decay") if isinstance(record.get("decay"), dict) else None
    decay = (parse_decay_pins(sweep.get("pins"), record.get("v")) if sweep else None) or {}
    settings = {key: value for key, value in (sweep or {}).items() if key != "pins"}
    psram = record.get("psram") if isinstance(record.get("psram"), dict) else {}
    psram_mb = 0 if psram.get("mode") == "none" and not _is_size(psram.get("mb")) else psram.get("mb")
    flash_mb = (record.get("flash") or {}).get("mb") if isinstance(record.get("flash"), dict) else None
    inv = {"chip": record.get("chip"), "flash_mb": flash_mb if _is_size(flash_mb) else None,
           "psram_mb": psram_mb if _is_size(psram_mb) else None, "pins": {}, "panel_class": "epaper" if answers.get("tech") == "epaper" else None,
           "taken": [], "touch_bus": touch_bus_of(i2c), "backlight": lamp_found(lines), **({"draws": draws} if (draws := draws_reported(lines, record.get("chip"))) is not None else {}), "i2c": i2c, **({"con": record["con"]} if record.get("con") else {}), "adc": record.get("adc"),
           "decay": {**settings, "cpu_mhz": record.get("cpu_mhz"), "temp_dc": record.get("temp_dc")} if sweep else None,
           "race": record.get("race")}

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
    for g, c in fold_decay(decay_class(r)).items():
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
    sda, scl, measured = _integer(fields.get("tsda", "-1")), _integer(fields.get("tscl", "-1")), _touch_answer(inv)
    touch = "not_measured" if not measured else "none_on_line" if sda < 0 else \
        "agrees" if sda == measured["sda"] and scl == measured["scl"] else "differs"

    def no(why, pin=-1):
        return {"version": LINE_FIT_VERSION, "fit": False, "score": -1, "why": why, "pin": pin, "touch": touch}

    bus = fields.get("bus", "spi")
    if bus in ("spi", "i80", "rgb") and not probe_draws(bus, inv.get("chip"), inv.get("draws")):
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
            if _scores_as_loaded(state, is_data):
                score += 1 if is_data else 2
    if touch == "differs":
        return no("touch_bus", sda)
    backlight = sig[_bl_slot(bus)]
    if isinstance(inv.get("backlight"), int) and not isinstance(inv.get("backlight"), bool) and backlight >= 0 and backlight != inv["backlight"]:
        return no("backlight", backlight)
    return {"version": LINE_FIT_VERSION, "fit": True, "score": score - LINE_TOUCH_PENALTY if touch == "none_on_line" else score,
            "why": "ok", "pin": -1, "touch": touch}


# ---------------------------------------------------------------------------------------------- confidence

CONFIDENCE_VERSION = "confidence/1"   # @req SRV-68
IDENTITY_ASPECTS = ("touch_pins", "i2c")
DECIDING_STEPS = ("evidence", "touch_confirmed")


def confidence(aspects=None, margin=None, leader=False, perfect=False):
    """rank.js confidence(): rule confidence/1 for one candidate."""
    aspects = aspects or {}
    basis = ["perfect_match"] if perfect else [name for name in MEASURED_ASPECTS if aspects.get(name) == "agree"]
    contradicted = any(aspects.get(name) == "contradict" for name in ASPECTS)
    medium = not perfect and leader and margin == "decisive" and not contradicted and any(name in basis for name in IDENTITY_ASPECTS)
    return {"level": "high" if perfect else "medium" if medium else "low", "basis": basis, "tie": margin == "tie", "pct": None, "tier": None}


def rank_confidence(ranked, perfect=False):
    """rank.js rankConfidence(): confidence/1 over a ranking made with explain=True."""
    candidates = []
    for position, row in enumerate(ranked["candidates"]):
        above = (row.get("explain") or {}).get("above")
        margin = (None if "explain" not in row else "decisive" if above is None or above["step"] in DECIDING_STEPS
                  else "tie" if above["step"] == "id" else "minor")
        candidates.append(confidence(row["aspects"], margin, position == 0))
    session = confidence(perfect=True) if perfect else candidates[0] if candidates else confidence()
    return {"version": CONFIDENCE_VERSION, "session": session, "candidates": candidates}
