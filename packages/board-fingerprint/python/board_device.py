"""device.js's twin: the probe's I2C answers as evidence for or against a reference-corpus board. Standard library only;
held to vectors/device_evidence.json.
@req SRV-36
"""

import json
import os
import re

DEVICE_VERSION = "device/1"
DEVICE_WEIGHT = {"PAIR": 2, "TOUCH": 3, "PART": 1, "IDENTITY": 1, "ADDRESS": 3, "ELSEWHERE": 2, "SILENT": 1}


def _range(first, last):
    return [format(address, "02x") for address in range(first, last + 1)]


PARTS = [
    {"family": "GT911", "role": "touch", "prefixes": ["GT9", "GT1151"], "addresses": ["14", "5d"]},
    {"family": "FT5x06", "role": "touch", "prefixes": ["FT3", "FT5", "FT6"], "addresses": ["38"]},
    {"family": "CST816", "role": "touch", "prefixes": ["CST816", "CST820", "CST716"], "addresses": ["15"]},
    {"family": "CST328", "role": "touch", "prefixes": ["CST328"], "addresses": ["1a"]},
    {"family": "CST226", "role": "touch", "prefixes": ["CST226"], "addresses": ["5a"]},
    {"family": "TT21100", "role": "touch", "prefixes": ["TT21100"], "addresses": ["24"]},
    {"family": "CHSC6x", "role": "touch", "prefixes": ["CHSC6"], "addresses": ["2e"]},
    {"family": "GSL", "role": "touch", "prefixes": ["GSL"], "addresses": ["40"]},
    {"family": "ST7123", "role": "touch", "prefixes": ["ST7123"], "addresses": ["55"]},
    {"family": "AXS15231", "role": "touch", "prefixes": ["AXS15231"], "addresses": ["3b"]},
    {"family": "PCA9554A", "role": "expander", "prefixes": ["PCA9554A"], "addresses": _range(0x38, 0x3F)},
    {"family": "PCA9554", "role": "expander", "prefixes": ["PCA9554", "TCA9554", "PCA9555", "TCA9555", "XL9535", "XL9555"],
     "addresses": _range(0x20, 0x27)},
    {"family": "TCA6408", "role": "expander", "prefixes": ["TCA6408"], "addresses": ["20", "21"]},
    {"family": "AW9523", "role": "expander", "prefixes": ["AW9523"], "addresses": _range(0x58, 0x5B)},
    {"family": "CH422G", "role": "expander", "prefixes": ["CH422G"], "addresses": ["23", "24", "26", "38"]},
    {"family": "PI4IOE5V6408", "role": "expander", "prefixes": ["PI4IOE5V6408"], "addresses": ["43", "44"]},
    {"family": "AXP192", "role": "pmic", "prefixes": ["AXP192", "AXP2101"], "addresses": ["34"]},
    {"family": "AXP202", "role": "pmic", "prefixes": ["AXP202"], "addresses": ["35"]},
    {"family": "PCF8563", "role": "rtc", "prefixes": ["PCF8563", "BM8563", "PCF85063"], "addresses": ["51"]},
    {"family": "RX8130", "role": "rtc", "prefixes": ["RX8130"], "addresses": ["32"]},
    {"family": "DS3231", "role": "rtc", "prefixes": ["DS3231", "DS1307"], "addresses": ["68"]},
    {"family": "ES8311", "role": "codec", "prefixes": ["ES8311"], "addresses": ["18", "19"]},
    {"family": "ES7210", "role": "codec", "prefixes": ["ES7210"], "addresses": _range(0x40, 0x43)},
    {"family": "ES8388", "role": "codec", "prefixes": ["ES8388"], "addresses": ["10", "11"]},
    {"family": "BMI270", "role": "imu", "prefixes": ["BMI270", "BMI160", "ICM42670", "MPU6050", "MPU6886"], "addresses": ["68", "69"]},
    {"family": "QMI8658", "role": "imu", "prefixes": ["QMI8658"], "addresses": ["6a", "6b"]},
    {"family": "MAG3110", "role": "sensor", "prefixes": ["MAG3110"], "addresses": ["0e"]},
    {"family": "AHT", "role": "sensor", "prefixes": ["AHT"], "addresses": ["38"]},
    {"family": "BH1750", "role": "sensor", "prefixes": ["BH1750"], "addresses": ["23", "5c"]},
    {"family": "HTS221", "role": "sensor", "prefixes": ["HTS221"], "addresses": ["5f"]},
]
TOUCH_ADDRESSES = sorted({address for part in PARTS if part["role"] == "touch" for address in part["addresses"]})
EXPANDER_IDENTITY = re.compile(r"^(PCA9554|TCA9555|AW9523|CH422G)\b")
GOODIX = ["14", "5d"]
I2C_PARTS = json.load(open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "i2c_parts.json")))["parts"]
ADDRESS = re.compile(r"^(?:0x)?([0-9a-f]{1,2})$", re.IGNORECASE)
BUS_SUPPLIES = ("display", "touch", "i2c", "board", "peripherals")


def _text(value):
    return "" if value is None else str(value)


def _is_pin(value):
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def parts_named(name):
    out = []
    for token in [word for word in re.split(r"[^A-Z0-9]+", _text(name).upper()) if word]:
        part = next((candidate for candidate in PARTS if any(token.startswith(prefix) for prefix in candidate["prefixes"])), None)
        if part and part not in out:
            out.append(part)
    return out


def address_of(text):
    match = ADDRESS.match(_text(text).strip())
    return match[1].lower().rjust(2, "0") if match else None


def _touch_identity():
    """Touch identity reads from i2c_parts.json's sourced rows: a text read names its part anywhere, a byte only at the row's addresses."""
    out = {}
    for row in I2C_PARTS:
        if row["class"] != "touch" or not (row.get("id") or {}).get("kind"):
            continue
        named = parts_named(row["part"])
        for read in row["id"]["reads"]:
            for key in [read] if row["id"].get("text") else [f"{address}:{read}" for address in row["addresses"]]:
                out[key] = named[0]["family"] if named else row["part"]
    return out


TOUCH_IDENTITY = _touch_identity()


def identity_family(address, text):
    for key in (text, f"{address}:{text}"):
        if key in TOUCH_IDENTITY:
            return TOUCH_IDENTITY[key]
    named = parts_named(text)
    return named[0]["family"] if named else None


def _pair_key(sda, scl):
    return f"{sda}/{scl}"


def _identities(value):
    pairs = [(address_of(address), str(name)) for address, name in (value.items() if isinstance(value, dict) else []) if address_of(address)]
    return dict(sorted(pairs))


def _scan_weight(scan):
    """Which of two scans of one pair is kept (device.js scanWeight)."""
    text = "|".join([scan["outcome"], ",".join(scan["a"]), ";".join(f"{address},{name}" for address, name in sorted(scan["id"].items())), ",".join(scan["tried"]), ",".join(scan.get("seen", []))])
    return (1 if scan["outcome"] == "ok" else 0, len(scan["a"]), len(scan["tried"]), text)


def i2c_scans(lines, record=None):
    scans, tried = {}, {}

    def tried_on(sda, scl, kind):
        key = _pair_key(sda, scl)
        tried[key] = sorted(set(tried.get(key, []) + [kind]))

    for line in lines or []:
        if not isinstance(line, dict):
            continue
        kind = line.get("t")
        if kind == "i2cscan" and _is_pin(line.get("sda")) and _is_pin(line.get("scl")):
            identity = _identities(line.get("confirmed"))
            acked = [address_of(x) for x in (line["acked_only"] if isinstance(line.get("acked_only"), list) else []) if address_of(x)]
            outcome = line.get("outcome")
            seen = sorted({address_of(x) for x in line["seen"] if address_of(x)}) if outcome == "implausible" and isinstance(line.get("seen"), list) else []
            scan = {
                "sda": line["sda"], "scl": line["scl"], "outcome": "unknown" if outcome is None else _js_string(outcome),
                "a": sorted(set(list(identity) + acked)), "id": identity, "source": "i2cscan",
                "tried": tried.get(_pair_key(line["sda"], line["scl"]), []), **({"seen": seen} if seen else {})}
            known = scans.get(_pair_key(line["sda"], line["scl"]))
            if not known or known["source"] != "i2cscan" or _scan_weight(scan) > _scan_weight(known):
                scans[_pair_key(line["sda"], line["scl"])] = scan
        elif kind == "i2c" and _is_pin(line.get("sda")) and _is_pin(line.get("scl")) and address_of(line.get("addr")) \
                and line.get("confirmed") is not False:
            key = _pair_key(line["sda"], line["scl"])
            known = scans.get(key)
            if known and known["source"] != "i2c":
                continue
            scan = known or {"sda": line["sda"], "scl": line["scl"], "outcome": "ok", "a": [], "id": {}, "source": "i2c", "tried": []}
            scan["a"] = sorted(set(scan["a"] + [address_of(line["addr"])]))
            scans[key] = scan
        elif kind == "touch_reset" and _is_pin(line.get("sda")) and _is_pin(line.get("scl")):
            tried_on(line["sda"], line["scl"], "reset")
        elif kind in ("step", "expander_step") and isinstance(line.get("pairs"), list):
            for pair in line["pairs"]:
                if isinstance(pair, list) and len(pair) >= 2 and _is_pin(pair[0]) and _is_pin(pair[1]):
                    tried_on(pair[0], pair[1], "power" if kind == "step" else "expander")
    entries = (record or {}).get("i2c") if isinstance(record, dict) else None
    for entry in entries if isinstance(entries, list) else []:
        if not isinstance(entry, dict) or not _is_pin(entry.get("sda")) or not _is_pin(entry.get("scl")) \
                or _pair_key(entry["sda"], entry["scl"]) in scans:
            continue
        found = [address_of(x) for x in (entry["a"] if isinstance(entry.get("a"), list) else []) if address_of(x)]
        scans[_pair_key(entry["sda"], entry["scl"])] = {"sda": entry["sda"], "scl": entry["scl"], "outcome": "ok", "a": sorted(set(found)),
                                                        "id": _identities(entry.get("id")), "source": "record", "tried": []}
    return sorted(scans.values(), key=lambda scan: (scan["sda"], scan["scl"]))


def _js_string(value):
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


def _confirmed_expander(scan, address):
    return bool(EXPANDER_IDENTITY.match(scan["id"].get(address, "")))


def _chosen_scan_where(scans, accepts):
    """Chosen from all scans, never by arrival (device.js chosenScanWhere)."""
    def certain(scan):
        return any(classify_answer(address, (scan.get("id") or {}).get(address)) == "touch" for address in scan["a"])
    sources = ("i2cscan", "i2c", "record")
    found = sorted((scan for scan in scans or [] if scan["outcome"] == "ok" and accepts(scan)),
                   key=lambda scan: (not certain(scan), sources.index(scan["source"]), scan["sda"], scan["scl"]))
    return {"sda": found[0]["sda"], "scl": found[0]["scl"]} if found else None


def touch_bus(scans):
    return _chosen_scan_where(scans, lambda scan: any(
        address in TOUCH_ADDRESSES and not _confirmed_expander(scan, address) for address in scan["a"]))


def _reads_match(reads, identity):
    return any(identity == read or identity.startswith(read + " ") for read in reads)


def classify_answer(address, identity=None):
    """What answered at `address` given the identity read there (i2c_parts.json): touch, peripheral, ambiguous or unknown."""
    rows = [row for row in I2C_PARTS if address in row["addresses"]]
    named = next((row for row in rows if identity and row["id"] and _reads_match(row["id"]["reads"], str(identity))), None)
    if named:
        return named["class"]
    classes = {row["class"] for row in rows}
    return "unknown" if not classes else classes.pop() if len(classes) == 1 else "ambiguous"


def touch_answer_bus(scans):
    """touch_bus() judged by classify_answer(): an address touch and other parts share counts only when an identity names the touch part."""
    return _chosen_scan_where(scans, lambda scan: any(
        classify_answer(address, (scan.get("id") or {}).get(address)) == "touch" for address in scan["a"]))


def _board_pairs(board):
    out = []
    for bus in (board or {}).get("i2c") or []:
        if isinstance(bus, dict) and _is_pin(bus.get("sda")) and _is_pin(bus.get("scl")):
            out.append(_pair_key(bus["sda"], bus["scl"]))
    touch = (board or {}).get("touch")
    if touch and touch.get("bus") != "spi" and _is_pin(touch.get("sda")) and _is_pin(touch.get("scl")):
        out.append(_pair_key(touch["sda"], touch["scl"]))
    return list(dict.fromkeys(out))


def _placed(pair, name, address, role):
    parts, stated = parts_named(name), address_of(address)
    if stated:
        addresses = GOODIX if stated in GOODIX and any(part["family"] == "GT911" for part in parts) else [stated]
    else:
        addresses = sorted({x for part in parts for x in part["addresses"]})
    roles = [part["role"] for part in parts]
    return {"pair": pair, "name": _text(name), "families": [part["family"] for part in parts],
            "role": role if role is not None else (roles[0] if roles else "unknown"), "addresses": addresses}


def board_parts(board):
    board = board or {}
    buses = [bus for bus in (board.get("i2c") or []) if isinstance(bus, dict) and _is_pin(bus.get("sda")) and _is_pin(bus.get("scl"))]
    only = _pair_key(buses[0]["sda"], buses[0]["scl"]) if len(buses) == 1 else None

    def by_name(name):
        bus = next((candidate for candidate in buses if candidate.get("name") == name or name in (candidate.get("also_named") or [])), None)
        return _pair_key(bus["sda"], bus["scl"]) if bus else only

    out = []
    touch = board.get("touch") if isinstance(board.get("touch"), dict) else None
    touch_pair = None
    if touch and touch.get("bus") != "spi" and (touch.get("controller") or touch.get("addr")):
        if _is_pin(touch.get("sda")) and _is_pin(touch.get("scl")):
            touch_pair = _pair_key(touch["sda"], touch["scl"])
        else:
            touch_pair = by_name("touch") or by_name("touch_bus")
        out.append(_placed(touch_pair, touch.get("controller"), touch.get("addr"), "touch"))
    for bus in buses:
        for device in bus.get("devices") if isinstance(bus.get("devices"), list) else []:
            device = device if isinstance(device, dict) else {}
            pair = _pair_key(bus["sda"], bus["scl"])
            if device.get("role") == "touch" and pair == touch_pair:
                continue
            out.append(_placed(pair, device.get("chip"), device.get("addr"), device.get("role")))
    for expander in board.get("expanders") if isinstance(board.get("expanders"), list) else []:
        expander = expander if isinstance(expander, dict) else {}
        out.append(_placed(by_name(expander["bus"]) if expander.get("bus") else only, expander.get("chip"), expander.get("addr"), "expander"))
    audio = board.get("audio")
    others = [("pmic", board.get("pmic")), ("rtc", board.get("rtc")), ("codec", {"chip": audio.get("codec")} if isinstance(audio, dict) else None)]
    for sensor in board.get("sensors") if isinstance(board.get("sensors"), list) else []:
        kind = sensor.get("kind") if isinstance(sensor, dict) else None
        others.append(("sensor" if kind is None else kind, sensor))
    for role, part in others:
        if not isinstance(part, dict) or not part:
            continue
        name = part.get("chip") if part.get("chip") is not None else part.get("name")
        if not parts_named(name) and not address_of(part.get("addr")):
            continue
        out.append(_placed(by_name(part["bus"]) if part.get("bus") else only, name, part.get("addr"), role))
    seen, kept = set(), []
    for part in out:
        key = (part["pair"], tuple(part["families"]), tuple(part["addresses"]))
        if part["addresses"] and key not in seen:
            seen.add(key)
            kept.append(part)
    return kept


def _silence_excused(board, pair, tried):
    board = board or {}
    touch = board.get("touch") or {}
    bus = next((candidate for candidate in (board.get("i2c") or []) if isinstance(candidate, dict)
                and _pair_key(candidate.get("sda"), candidate.get("scl")) == pair), None)

    def feeds(powers):
        return any(word.strip() in BUS_SUPPLIES for word in _text(powers).split(","))
    via_expander = any(isinstance(expander, dict) and (expander.get("roles") or {}).get("touch_rst")
                       for expander in (board.get("expanders") if isinstance(board.get("expanders"), list) else [])) \
        or bool(((board.get("pmic") or {}).get("roles") or {}).get("touch_rst"))
    if _is_pin(touch.get("rst")) and "reset" not in tried:
        return "a touch reset"
    supplied = bool((bus or {}).get("powered_by")) or any(feeds((enable or {}).get("powers")) for enable in (board.get("power_enable") or []))
    if supplied and "power" not in tried:
        return "a supply"
    if via_expander and "expander" not in tried:
        return "a reset behind an expander"
    return None


def device_evidence(scans, board):
    weight, pairs, parts = DEVICE_WEIGHT, _board_pairs(board), board_parts(board)
    touch = next((part for part in parts if part["role"] == "touch" and part["pair"]), None)
    spi_touch = ((board or {}).get("touch") or {}).get("bus") == "spi"
    agree = contradict = unknown = 0
    why = []

    def note(term, pair, address=None):
        why.append(f"{term} {pair}" + (f" {address}" if address else ""))

    for scan in scans or []:
        pair = _pair_key(scan["sda"], scan["scl"])
        claimed = pair in pairs
        if scan["outcome"] != "ok":
            if claimed:
                unknown += 1
                note(f"unknown:{scan['outcome']}", pair)
            continue
        if not scan["a"]:
            if touch is None or touch["pair"] != pair:
                continue
            if _silence_excused(board, pair, scan.get("tried") or []):
                unknown += 1
                note("unknown:silent", pair)
            else:
                contradict += weight["SILENT"]
                note("silent", pair)
            continue
        here = [part for part in parts if part["pair"] == pair or (part["pair"] is None and (claimed or not pairs))]
        if claimed:
            agree += weight["PAIR"]
            note("pair", pair)
        explained = set()
        for part in here:
            hit = [address for address in scan["a"] if address in part["addresses"]]
            if not hit:
                continue
            explained.update(hit)
            agree += weight["TOUCH"] if part["role"] == "touch" else weight["PART"]
            note("touch" if part["role"] == "touch" else "part", pair, hit[0])
            if any(scan["id"].get(address) and identity_family(address, scan["id"][address]) in part["families"] for address in hit):
                agree += weight["IDENTITY"]
                note("identity", pair, hit[0])
        foreign = [address for address in scan["a"]
                   if address in TOUCH_ADDRESSES and address not in explained and not _confirmed_expander(scan, address)]
        if touch is not None and touch["pair"] == pair and not any(address in scan["a"] for address in touch["addresses"]):
            if foreign:
                contradict += weight["ADDRESS"]
                note("address", pair, foreign[0])
            else:
                unknown += 1
                note("unknown:touch_absent", pair)
        elif foreign and not claimed and ((touch is not None and touch["pair"]) or spi_touch):
            contradict += weight["ELSEWHERE"]
            note("elsewhere", pair, foreign[0])
    return {"version": DEVICE_VERSION, "board": (board or {}).get("id"), "score": agree - contradict, "agree": agree,
            "contradict": contradict, "unknown": unknown, "why": why}


def _family_addresses(family):
    return next(part["addresses"] for part in PARTS if part["family"] == family)


def address_table(corpus):
    table = {}
    for board in (corpus or {}).get("boards") or []:
        for part in board_parts(board):
            for address in part["addresses"]:
                entry = table.setdefault(address, {"families": [], "boards": []})
                fitting = [family for family in part["families"] if address in _family_addresses(family)] or part["families"]
                for family in fitting:
                    if family not in entry["families"]:
                        entry["families"].append(family)
                if board["id"] not in entry["boards"]:
                    entry["boards"].append(board["id"])
    return {address: {"families": sorted(table[address]["families"]), "boards": sorted(table[address]["boards"])} for address in sorted(table)}
