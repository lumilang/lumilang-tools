"""repair.js's twin: pin repairs proposed from corpus peers, by pin class, and the touch controllers peers use. Standard library
only; held to vectors/repair_candidates.json and touch_controller_order.json.
@req SRV-36 @req SRV-38
"""

from board_device import parts_named
from board_fingerprint import RISKY_STRAPS
from board_rail import USB_PINS
from board_rank import agreement, inventory_from_record


def _is_object(value):
    return isinstance(value, dict)


def _is_pin(value):
    return type(value) is int and value >= 0


def _value_at(value, path):
    for key in path.split("."):
        value = value.get(key) if _is_object(value) else None
    return value


def _pin_at(board, path):
    value = _value_at(board, path)
    return value if _is_pin(value) else -1


TOUCH_SYMPTOMS = [{"kind": "touch.none"}, {"kind": "touch.answering", "value": False}, {"kind": "touch.errors", "min": 1},
                  {"kind": "touch.samples", "value": 0}]
LIGHT_SYMPTOMS = [{"kind": "backlight.off"}, {"kind": "screen.blank"}, {"kind": "screen.black"}]
CONTROL_SYMPTOMS = [{"kind": "screen.blank"}, {"kind": "screen.white"}, {"kind": "screen.black"},
                    {"kind": "panel.init_errors", "min": 1}, {"kind": "panel.flush_errors", "min": 1}]

REPAIR_CLASSES = [
    {"class": "touch", "touch": "i2c", "symptoms": TOUCH_SYMPTOMS, "needs": ["touch_sda", "touch_scl"],
     "roles": {"touch_sda": "touch.sda", "touch_scl": "touch.scl", "touch_rst": "touch.rst", "touch_int": "touch.int"}, "flags": {}},
    {"class": "touch", "touch": "spi", "symptoms": TOUCH_SYMPTOMS, "needs": ["touch_cs"],
     "roles": {"touch_cs": "touch.cs", "touch_miso": "touch.miso", "touch_int": "touch.int"}, "flags": {},
     "shared": {"touch_miso": "pins.miso"}},
    {"class": "backlight", "symptoms": LIGHT_SYMPTOMS, "needs": ["bl"], "roles": {"bl": "pins.backlight"},
     "flags": {"bl_low": "backlight_active"}},
    {"class": "display_control", "buses": ["spi", "i80"], "symptoms": CONTROL_SYMPTOMS, "needs": ["dc"],
     "roles": {"rst": "pins.rst", "dc": "pins.dc", "cs": "pins.cs"}, "flags": {}},
]

READ_ROLES = {"touch_int", "touch_miso"}
NEVER_TARGET = {
    "flash": {"ESP32": list(range(6, 12)), "ESP32-S2": list(range(26, 33)), "ESP32-S3": list(range(26, 33)), "ESP32-C3": list(range(12, 18))},
    "console": {"ESP32": [1, 3], "ESP32-S2": [43, 44], "ESP32-S3": [43, 44], "ESP32-C3": [20, 21], "ESP32-C6": [16, 17]},
}
UNSAFE_STATES = ["reserved", "unusable", "busy", "owned", "none"]
CONTRADICTING_OUTCOMES = ["clamped", "reserved"]
DEVICE_PATHS = ["pins", "touch", "i2c", "power_enable", "sd", "buttons", "leds", "audio", "battery", "sensors", "radio", "other", "camera",
                "microphone", "coprocessor", "rtc", "pmic.int", "reserved", "unknown_roles", "usb"]


def _chip_name(name):
    text = str(name or "").upper()
    for short, full in (("ESP32S", "ESP32-S"), ("ESP32C", "ESP32-C"), ("ESP32P", "ESP32-P")):
        if text.startswith(short):
            return full + text[len(short):]
    return text


def _controllers_of(board):
    controller = ((board or {}).get("panel") or {}).get("controller")
    return [str(name).upper() for name in (controller if isinstance(controller, list) else [] if controller is None else [controller])]


def _size_of(board):
    panel = (board or {}).get("panel") or {}
    return [panel.get("width"), panel.get("height")]


def _same_size(left, right):
    return all(type(side) is int and side > 0 for size in (left, right) for side in size) and (left == right or left == [right[1], right[0]])


def _names_of(board):
    aliases = (board or {}).get("aliases")
    return [name.lower() for name in [(board or {}).get("id")] + (aliases if isinstance(aliases, list) else []) if isinstance(name, str)]


def _touch_kind(touch):
    touch = touch or {}
    return touch.get("bus") or ("i2c" if _is_pin(touch.get("sda")) else None)


def _shares_display(peer, board):
    return ((peer.get("panel") or {}).get("bus") == board["panel"]["bus"] and _same_size(_size_of(peer), _size_of(board))
            and any(name in _controllers_of(board) for name in _controllers_of(peer)))


def peers_of(board, corpus, chip=None):
    own = _names_of(board)
    if not _controllers_of(board) or not ((board or {}).get("panel") or {}).get("bus"):
        return []
    boards = (corpus or {}).get("boards")
    return [peer for peer in (boards if isinstance(boards, list) else []) if peer is not board
            and not any(name in own for name in _names_of(peer)) and _shares_display(peer, board)
            and (not chip or _chip_name(peer.get("mcu")) == chip)]


def _families_of(name):
    known = [part["family"] for part in parts_named(name) if part["role"] == "touch"]
    return known or [text for text in [str(name or "").strip().upper()] if text]


def touch_controller_order(board, corpus):
    by = {}
    for peer in peers_of(board, corpus):
        for controller in _families_of((peer.get("touch") or {}).get("controller")):
            entry = by.setdefault(controller, {"controller": controller, "bus": peer["touch"].get("bus") or "i2c", "peers": []})
            entry["peers"].append(peer["id"])
    entries = [dict(entry, peers=sorted(entry["peers"])) for entry in by.values()]
    return sorted(entries, key=lambda entry: (-len(entry["peers"]), entry["controller"]))


def _matches(symptom, observation):
    if not _is_object(observation) or observation.get("kind") != symptom["kind"]:
        return False
    value = observation.get("value")
    if "value" in symptom and not (type(value) is type(symptom["value"]) and value == symptom["value"]):
        return False
    return "min" not in symptom or (type(value) is int and value >= symptom["min"])


def _claimed_pins(board, own):
    touch = (board or {}).get("touch") or {}
    claimed = {}

    def walk(value, path, section):
        if _is_pin(value):
            if path not in own and value not in claimed:
                claimed[value] = section
        elif isinstance(value, list):
            for item in value:
                if not (_is_object(item) and "expander" in item):
                    walk(item, path, section)
        elif _is_object(value):
            if path == "i2c" and value.get("sda") == touch.get("sda") and value.get("scl") == touch.get("scl"):
                return
            for key, item in value.items():
                walk(item, f"{path}.{key}", section)

    for path in DEVICE_PATHS:
        walk(_value_at(board, path), path, path.split(".")[0])
    return claimed


def _unit_of(board, repair_class):
    return ([_pin_at(board, path) for path in repair_class["roles"].values()]
            + [1 if _value_at(board, path) == "low" else 0 for path in repair_class["flags"].values()])


def _fixed_refusal(pin, inherited, context):
    chip = context["chip"]
    if pin in NEVER_TARGET["flash"].get(chip, []):
        return "flash"
    if pin in NEVER_TARGET["console"].get(chip, []):
        return "console"
    if inherited:
        return None
    if pin in RISKY_STRAPS.get(chip, []):
        return "a boot strap"
    return "native USB" if pin in USB_PINS.get(chip, []) and (context["con"] or {}).get("u0") is not True else None


def _declared_refusal(pin, shared, context):
    inventory, claimed = context["inventory"], context["claimed"]
    state = (inventory["pins"].get(str(pin)) or {}).get("state")
    if pin in claimed and not shared:
        return f"claimed by {claimed[pin]}"
    if state is None:
        return "not in the record"
    return f"measured {state}" if state in UNSAFE_STATES else None


def _pair_refusal(pair, inventory):
    sda, scl, contradictions = pair[0], pair[1], agreement(inventory, {"touch": pair})["contradictions"]
    if contradictions:
        return contradictions[0]["why"]
    clamped = any(scan["outcome"] in CONTRADICTING_OUTCOMES and sda in (scan["sda"], scan["scl"]) and scl in (scan["sda"], scan["scl"])
                  for scan in inventory["i2c"])
    return "the pair measured clamped or reserved" if clamped else None


def _refusal(repair_class, source, target, context):
    roles = list(repair_class["roles"])
    pins = [pin for pin in target[:len(roles)] if pin >= 0]
    if len(set(pins)) != len(pins):
        return "a pin used twice"
    for index, role in enumerate(roles):
        pin = target[index]
        shared = pin == _pin_at(context["board"], repair_class.get("shared", {}).get(role, ""))
        why = (_fixed_refusal(pin, shared or pin == source[index], context) or _declared_refusal(pin, shared, context)) if pin >= 0 else None
        if why:
            return f"{role} {pin}: {why}"
    return _pair_refusal(target[:4], context["inventory"]) if repair_class.get("touch") == "i2c" else None


def _applies(repair_class, board, symptoms):
    kind = _touch_kind(board.get("touch"))
    return (any(_matches(symptom, seen) for seen in (symptoms if isinstance(symptoms, list) else []) for symptom in repair_class["symptoms"])
            and (not repair_class.get("buses") or board["panel"]["bus"] in repair_class["buses"])
            and (not repair_class.get("touch") or not kind or kind == repair_class["touch"]))


def _peer_fits(repair_class, board, peer):
    if not repair_class.get("touch"):
        return True
    if _touch_kind(peer.get("touch")) != repair_class["touch"] or peer["touch"].get("separate_spi_bus"):
        return False
    controller = (board.get("touch") or {}).get("controller")
    return not controller or any(name in _families_of(peer["touch"].get("controller")) for name in _families_of(controller))


def _peer_units(repair_class, board, peers, source):
    roles, units = list(repair_class["roles"]), {}
    for peer in [candidate for candidate in peers if _peer_fits(repair_class, board, candidate)]:
        target = _unit_of(peer, repair_class)
        if not all(target[roles.index(role)] >= 0 for role in repair_class["needs"]) or target[:len(roles)] == source[:len(roles)]:
            continue
        units.setdefault(",".join(str(pin) for pin in target), {"target": target, "ids": []})["ids"].append(peer["id"])
    return list(units.values())


def _why_of(repair_class, board, ids, fields, target):
    display = f"{'/'.join(_controllers_of(board))} {board['panel']['bus']} {board['panel'].get('width')}x{board['panel'].get('height')}"
    wired = ", ".join(f"{field} {target[index]}" for index, field in enumerate(fields))
    return f"{len(ids)} board{'' if len(ids) == 1 else 's'} with the same {display} display wire the {repair_class['class'].replace('_', ' ', 1)} as {wired}"


def _candidate_of(repair_class, board, unit, source):
    target, ids = unit["target"], unit["ids"]
    roles = list(repair_class["roles"])
    fields, pins = roles + list(repair_class["flags"]), target[:len(roles)]
    return {
        "change": {"field": fields, "from": source, "to": target},
        "pins": sorted({pin for pin in pins if pin >= 0}),
        "why": _why_of(repair_class, board, ids, fields, target),
        "class": repair_class["class"],
        "peers": sorted(ids),
        "drives": sorted({pins[index] for index, role in enumerate(roles) if role not in READ_ROLES and pins[index] >= 0}),
    }


def repair_candidates(record, board, symptoms, corpus, lines=None):
    chip = _chip_name((record or {}).get("chip") or (board or {}).get("mcu"))
    peers = peers_of(board, corpus, chip) if chip else []
    if not peers:
        return []
    inventory = inventory_from_record(record, {}, lines)
    found = []
    for rank, repair_class in enumerate(REPAIR_CLASSES):
        if not _applies(repair_class, board, symptoms):
            continue
        source = _unit_of(board, repair_class)
        context = {"chip": chip, "board": board, "con": (record or {}).get("con"), "inventory": inventory,
                   "claimed": _claimed_pins(board, list(repair_class["roles"].values()))}
        for unit in _peer_units(repair_class, board, peers, source):
            if not _refusal(repair_class, source, unit["target"], context):
                found.append((rank, unit["target"], _candidate_of(repair_class, board, unit, source)))
    found.sort(key=lambda entry: (-len(entry[2]["peers"]), entry[0], entry[1]))
    return [entry[2] for entry in found]
