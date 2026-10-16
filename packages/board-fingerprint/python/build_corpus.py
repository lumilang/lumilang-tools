"""Write corpus.json: the probe's candidate pin maps, board files and touch-bus references, read from display-fleet's
generated probe/main/board_profiles.h, so the fleet API ranks against exactly what the probe ranked against.

    python3 python/build_corpus.py --profiles <display-fleet>/probe/main/board_profiles.h [--source <commit>] [--boards <display-fleet>/boards]
    python3 python/build_corpus.py --boards <display-fleet>/boards     only refresh each board file's and candidate's chip, flash, PSRAM, I2C devices and auxiliary pins in corpus.json
    python3 python/build_corpus.py --check     exit 1 unless corpus.json is probe-corpus v1 as this writes it
"""

import argparse
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "corpus.json")
BUSES = {"BUS_UNKNOWN": "unknown", "BUS_SPI": "spi", "BUS_I80": "i80", "BUS_RGB": "rgb", "BUS_DSI": "dsi"}
STR = r'"((?:[^"\\]|\\.)*)"'


def unescape(s):
    return s.replace('\\"', '"').replace("\\\\", "\\")


def ints(s):
    return [int(x) for x in s.split(",") if x.strip()]


def block(text, name):
    m = re.search(r"static const \w+ " + name + r"\[\] = \{\n(.*?)\n\};", text, re.S)
    if not m:
        sys.exit(f"build_corpus: {name} not found")
    return m.group(1)


def boards(text):
    out = []
    for body in re.findall(r"^    \{\n(.*?)\n    \},?$", block(text, "PROBE_BOARDS"), re.S | re.M):
        f = dict(re.findall(r'\.(\w+) = ("(?:[^"\\]|\\.)*"|\{[^}]*\}|[^,\n]+)', body))
        g = lambda k: f[k].strip()  # noqa: E731
        s = lambda k: unescape(g(k)[1:-1])  # noqa: E731
        lst = lambda k: ints(g(k)[1:-1])  # noqa: E731
        out.append({"id": s("id"), "bus": BUSES[g("bus")], "controller": s("controller"), "w": int(g("width")),
                    "h": int(g("height")), "sig": lst("sig"), "data": lst("data"), "data_width": int(g("data_width")),
                    "touch": lst("touch")})
    return out


def i2c_address(value):
    """A board file's `addr` ("0x38" or the int YAML reads it as) as two lowercase hex digits, or None."""
    if isinstance(value, int) and 0 <= value < 128:
        return format(value, "02x")
    found = re.fullmatch(r"(?:0x)?([0-9a-fA-F]{1,2})", str(value).strip()) if value is not None else None
    return found[1].lower().rjust(2, "0") if found else None


def i2c_devices(text):
    """The I2C parts a board file declares with a bus and an address, as [{sda, scl, addr, part}]: the touch controller on its pins, and
    every entry anywhere in the file that names a `buses:` bus (one with sda and scl) in `bus` and an `addr` (HW-48)."""
    import yaml  # only a refresh reads board files
    document = yaml.safe_load(text) or {}
    pin = lambda value: value if isinstance(value, int) and not isinstance(value, bool) else None  # noqa: E731
    buses = {name: (pin(bus.get("sda")), pin(bus.get("scl"))) for name, bus in (document.get("buses") or {}).items() if isinstance(bus, dict)}
    devices = {}

    def take(entry, pair):
        address = i2c_address(entry.get("addr"))
        if address and None not in pair:
            part = str(entry.get("chip") or entry.get("part") or entry.get("controller") or entry.get("name") or "")
            devices[(pair[0], pair[1], address)] = {"sda": pair[0], "scl": pair[1], "addr": address, "part": part}

    def walk(node):
        for entry in node.values() if isinstance(node, dict) else node if isinstance(node, list) else []:
            if isinstance(entry, (dict, list)):
                walk(entry)
        if isinstance(node, dict) and node.get("bus") in buses:
            take(node, buses[node["bus"]])
    walk({key: value for key, value in document.items() if key not in ("touch", "buses")})
    touch = document.get("touch")
    if isinstance(touch, dict) and touch.get("bus") == "i2c":
        take(touch, (pin((touch.get("pins") or {}).get("sda")), pin((touch.get("pins") or {}).get("scl"))))
    return [devices[key] for key in sorted(devices)]


def module_facts(module):
    """A board file's or reference entry's `module: {flash_mb, psram_mb, fixed, source}` -> sizes and, only when `fixed` is true, {"module": {"fixed", "source"}}; rank.js reads the source."""
    module = module if isinstance(module, dict) else {}
    facts = {key: module[key] for key in ("flash_mb", "psram_mb") if isinstance(module.get(key), int) and not isinstance(module.get(key), bool)}
    if module.get("fixed") is True:
        facts["module"] = {"fixed": True, **({"source": module["source"]} if isinstance(module.get("source"), str) else {})}
    return facts


def i2c_complete(text):
    """True only when the board file says `i2c_complete: true`: it lists every part on its buses; absent or false means unknown."""
    import yaml
    return (yaml.safe_load(text) or {}).get("i2c_complete") is True


# The BOOT strap of each chip: every board of it pulls that pin up, so a stated BOOT key tells no board from another.
BOOT_PIN = {"ESP32-C2": 9, "ESP32-C3": 9, "ESP32-C5": 28, "ESP32-C6": 9, "ESP32-H2": 9, "ESP32-P4": 35}


def auxiliary_pins(entry, chip=None):
    """The GPIOs an entry states for buttons, LEDs, power enables, the battery and the SD card, sorted (rank.js MR-51); a board file's key names its pin in `buses`.
    The chip's BOOT pin (BOOT_PIN, else GPIO0) and a pin on an expander are left out."""
    found, named = set(), entry.get("buses") if isinstance(entry.get("buses"), dict) else {}
    for key in ("buttons", "keys", "leds", "power_enable"):
        for item in entry.get(key) or []:
            if isinstance(item, dict) and "expander" not in item:
                found.update(named.get(value) if isinstance(value, str) else value for value in (item.get(field) for field in ("pin", "r", "g", "b", "data", "clock")))
    for key, fields in (("battery", ("adc", "enable", "charge_status")), ("sd", None)):
        block = entry.get(key) if isinstance(entry.get(key), dict) else {}
        found.update(value for field, value in block.items() if fields is None or field in fields)
    return sorted(pin for pin in found if isinstance(pin, int) and not isinstance(pin, bool) and 0 <= pin <= 48 and pin != BOOT_PIN.get(chip, 0))


def hardware(directory):
    """Each board file's declared chip, flash_mb and psram_mb (0 for `none`) from its mcu block, its I2C devices and its auxiliary pins; a value it does not state is left out."""
    import yaml
    out = {}
    for name in sorted(os.listdir(directory)):
        if not name.endswith(".yml"):
            continue
        text = open(os.path.join(directory, name)).read()
        mcu = re.search(r"^mcu:\n((?:[ #].*\n?)*)", text, re.M)
        ident = re.search(r"^id: *(\S+)", text, re.M)
        if not mcu or not ident:
            continue

        def field(key):
            found = re.search(r"^ +" + key + r": *([^\s#]+)", mcu[1], re.M)
            return found[1] if found else None

        facts = {}
        if field("chip"):
            facts["chip"] = field("chip")
        if field("flash_mb") and field("flash_mb").isdigit():
            facts["flash_mb"] = int(field("flash_mb"))
        if field("psram_mb") == "none" or (field("psram_mb") or "").isdigit():
            facts["psram_mb"] = int(field("psram_mb")) if field("psram_mb") != "none" else 0
        document = yaml.safe_load(text) or {}
        facts = {**module_facts(document.get("module")), **facts}
        facts["i2c"] = i2c_devices(text)
        if pins := auxiliary_pins(document, facts.get("chip")):
            facts["aux"] = pins
        if i2c_complete(text):
            facts["i2c_complete"] = True
        out[ident[1]] = facts
    return out


SIGNALS = {"spi": ["sck", "mosi", "miso", "cs", "dc", "rst", "backlight", "busy"], "i80": ["wr", "rd", "dc", "cs", "rst", "backlight"],
           "rgb": ["de", "vsync", "hsync", "pclk", "backlight"], "qspi": ["sck", "d0", "d1", "d2", "d3", "cs", "rst", "backlight"]}


def pin_number(value):
    """boardgen's pin(): an int in the GPIO range, -2 for `none`, else -1 (unknown)."""
    if value == "none":
        return -2
    return value if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 48 else -1


def answer_keys(directory):
    """Each board file marked `probe: answer_key` as a candidate pin map, so the ranker scores it like any other, with its touch pins [sda, scl, int, rst] (the probe's order) so a
    touch part answering on its pair agrees; as a candidate only, since a board file naming a touch bus would cut the maps of every other board on it."""
    import yaml
    candidates = []
    for name in sorted(os.listdir(directory)):
        document = (yaml.safe_load(open(os.path.join(directory, name))) or {}) if name.endswith(".yml") else {}
        if document.get("probe") != "answer_key":
            continue
        panel = document.get("panel") or {}
        pins, bus = panel.get("pins") or {}, panel.get("interface", "unknown")
        touch_pins = (document.get("touch") or {}).get("pins") or {}
        data = [pin_number(each) for each in pins["data"]] if isinstance(pins.get("data"), list) else []
        candidates.append({"id": document["id"], "aliases": "board file, unverified" if panel.get("unverified") else "verified from schematic",
                           "controller": panel.get("controller", "unknown"), "bus": bus, "w": panel.get("width", 0), "h": panel.get("height", 0),
                           "sig": ([pin_number(pins.get(signal)) for signal in SIGNALS.get(bus, [])] + [-1] * 8)[:8], "data": (data + [-1] * 16)[:16],
                           "data_width": len(data), "touch": [pin_number(touch_pins.get(signal)) for signal in ("sda", "scl", "int", "rst")]})
    return candidates


def with_answer_keys(c, directory):
    """The corpus with each answer-key board file among `candidates`, replacing a candidate of its id."""
    added = answer_keys(directory)
    c["candidates"] = [each for each in c["candidates"] if each["id"] not in {new["id"] for new in added}] + added
    return c


def as_list(value):
    return value if isinstance(value, list) else [] if value is None else [value]


def complete_map(c):
    """rank.js mapDrivable(): a controller is named and the bus's own pins are stated, so a pixel can be sent with the map."""
    known = all(pin >= 0 for pin in c["data"][:c["data_width"]])
    if c["controller"] == "unknown" or len({pin for pin in c["sig"] if pin >= 0}) < 2:
        return False
    if c["bus"] == "spi":
        return c["sig"][0] >= 0 and c["sig"][1] >= 0 and c["sig"][4] >= 0
    if c["bus"] == "i80":
        return c["sig"][0] >= 0 and c["sig"][2] >= 0 and c["data_width"] in (8, 16) and known
    return c["bus"] == "rgb" and all(pin >= 0 for pin in c["sig"][:4]) and c["data_width"] == 16 and known


def reference_maps(path, c):
    """Each reference-corpus board of a known ESP32 chip with a complete display map (MR-54) whose wiring no candidate has yet, as an unverified candidate: the probe can drive it, and the ranker marks it weak.
    A board that shares its wiring with a candidate is offered through that map."""
    wiring = lambda each: (each["bus"], tuple(max(pin, -1) for pin in each["sig"]), tuple(max(pin, -1) for pin in each["data"][:each["data_width"]]))  # noqa: E731
    known = {wiring(each) for each in c["candidates"]}
    taken = {each["id"] for each in c["candidates"]} | {each["id"] for each in c["boards"]}
    added = []
    for entry in json.load(open(path))["boards"]:
        panel, pins = entry.get("panel") or {}, entry.get("pins") or {}
        bus = {"parallel": "i80"}.get(panel.get("bus"), panel.get("bus"))
        if entry["id"] in taken or bus not in SIGNALS or not re.fullmatch(r"ESP32(-[A-Z0-9]+)?", entry.get("mcu") or ""):
            continue
        data = [pin_number(each) for each in pins["data"]] if isinstance(pins.get("data"), list) else []
        candidate = {"id": entry["id"], "aliases": "reference corpus, unverified", "controller": "+".join(as_list(panel.get("controller"))) or "unknown", "bus": bus,
                     "w": panel.get("width", 0), "h": panel.get("height", 0), "sig": ([pin_number(pins.get(signal)) for signal in SIGNALS[bus]] + [-1] * 8)[:8],
                     "data": (data + [-1] * 16)[:16], "data_width": len(data), "unverified": True}
        if complete_map(candidate) and wiring(candidate) not in known:
            known.add(wiring(candidate))
            added.append(candidate)
    c["candidates"] = c["candidates"] + added
    return c


def reference(path):
    """Each reference-corpus entry's declared chip, `module` flash_mb and, where given, psram_mb, fixed and source, and its auxiliary pins."""
    out = {}
    for entry in json.load(open(path))["boards"]:
        facts = {}
        if re.fullmatch(r"ESP32(-[A-Z0-9]+)?", entry.get("mcu") or ""):
            facts["chip"] = entry["mcu"]
        facts.update(module_facts(entry.get("module")))
        if pins := auxiliary_pins(entry, facts.get("chip")):
            facts["aux"] = pins
        out[entry["id"]] = facts
    return out


def candidates(text):
    row = re.compile(r"^    \{" + STR + ", " + STR + ", " + STR + r", (BUS_\w+), (-?\d+), (-?\d+), \{([^}]*)\}, \{([^}]*)\}, "
                     r"(\d+), \{([^}]*)\}, (true|false), (true|false), (true|false)\},?$")
    out = []
    for line in block(text, "PROBE_CANDIDATES").splitlines():
        m = row.match(line)
        if not m:
            sys.exit(f"build_corpus: unreadable candidate row: {line[:80]}")
        out.append({"id": unescape(m[1]), "aliases": unescape(m[2]), "controller": unescape(m[3]), "bus": BUSES[m[4]],
                    "w": int(m[5]), "h": int(m[6]), "sig": ints(m[7]), "data": ints(m[8]), "data_width": int(m[9])})
    return out


def refs(text):
    row = re.compile(r"^    \{" + STR + ", " + STR + ", " + STR + ", " + STR + r", (-?\d+), (-?\d+)\},?$")
    out = []
    for line in block(text, "PROBE_REF").splitlines():
        m = row.match(line)
        if not m:
            sys.exit(f"build_corpus: unreadable reference row: {line[:80]}")
        out.append({"id": unescape(m[1]), "aliases": unescape(m[2]), "mcu": unescape(m[3]), "touch": unescape(m[4]),
                    "sda": int(m[5]), "scl": int(m[6])})
    return out


def build(text, source):
    c = {"format": "probe-corpus", "v": 1, "source": source, "boards": boards(text), "candidates": candidates(text),
         "refs": refs(text)}
    for name, n in (("PROBE_BOARD_COUNT", len(c["boards"])), ("PROBE_CANDIDATE_COUNT", len(c["candidates"])),
                    ("PROBE_REF_COUNT", len(c["refs"]))):
        want = int(re.search(r"#define " + name + r" (\d+)", text)[1])
        if want != n:
            sys.exit(f"build_corpus: read {n} rows for {name} {want}")
    return c


def add_hardware(c, facts, declared):
    c["boards"] = [{**b, **facts.get(b["id"], {})} for b in c["boards"]]
    c["candidates"] = [{**b, **facts.get(b["id"], declared.get(b["id"], {}))} for b in c["candidates"]]
    return c


def dumps(c):
    return json.dumps(c, indent=1, ensure_ascii=False) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--profiles", help="display-fleet probe/main/board_profiles.h")
    ap.add_argument("--boards", help="display-fleet boards/: adds each `probe: answer_key` board file as a board and a candidate, and each board file's chip, flash_mb, psram_mb, module {fixed, source}, I2C devices and auxiliary pins to its board and candidate in corpus.json, and each other candidate's chip, flash_mb, module and auxiliary pins from reference/board-corpus.json; and each reference board with a complete display map no candidate has the wiring of, as an unverified candidate")
    ap.add_argument("--source", default=None, help="the display-fleet commit it was read at, recorded in corpus.json")
    ap.add_argument("--check", action="store_true", help="exit 1 unless corpus.json is probe-corpus v1 as this writes it")
    a = ap.parse_args()
    if a.check:
        c = json.load(open(OUT))
        ok = c.get("format") == "probe-corpus" and c.get("v") == 1 and c["candidates"] and dumps(c) == open(OUT).read()
        print("corpus.json ok" if ok else "corpus.json is not probe-corpus v1 as build_corpus.py writes it", file=sys.stderr)
        return 0 if ok else 1
    if not a.profiles and not a.boards:
        ap.error("--profiles or --boards is required")
    c = build(open(a.profiles).read(), a.source) if a.profiles else json.load(open(OUT))
    if a.boards:
        corpus_path = os.path.join(a.boards, "reference", "board-corpus.json")
        c = add_hardware(reference_maps(corpus_path, with_answer_keys(c, a.boards)), hardware(a.boards), reference(corpus_path))
    open(OUT, "w").write(dumps(c))
    return 0


if __name__ == "__main__":
    sys.exit(main())
