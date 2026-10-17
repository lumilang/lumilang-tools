"""Write corpus.json: the probe's pin maps, board files and touch-bus references, built from display-fleet's board data bundle (boards/board-data.json).

    python3 python/build_corpus.py --bundle <display-fleet>/boards/board-data.json --source <commit>   write corpus.json
    python3 python/build_corpus.py --bundle <display-fleet>/boards/board-data.json --check            exit 1 unless corpus.json is what the bundle builds
    python3 python/build_corpus.py --check                                                            exit 1 unless corpus.json is probe-corpus v1 as this writes it

A board file the previous corpus had is a `boards` row; the maps are corpus.json's own ids (never dropped) plus every board file on a spi, i80, rgb or MIPI-DSI display and every reference board of a known
ESP32 chip with a complete display map whose wiring no map has yet (unverified, MR-54). A DSI map is complete once its backlight pin is stated: the data lanes are not GPIOs, and the ranker offers it on chip and I2C (MR-55). Each map's facts are the bundle's; an unknown fact is left out, never written as none.
A board file marked `probe: answer_key` is a map only. `--source` is the display-fleet commit the bundle was read at (the CI check reads the bundle there).
@req HW-146
"""

import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from bundle_boards import Bundle  # noqa: E402

ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "corpus.json")
# Signals per bus in the order the ranker reads them (rank.js scoreMap); the bundle's `mipi_dsi` is the corpus's `dsi`, and a qspi display is a bus the probe does not know.
SIGNALS = {"spi": ["sck", "mosi", "miso", "cs", "dc", "rst", "backlight", "busy"], "i80": ["wr", "rd", "dc", "cs", "rst", "backlight"],
           "rgb": ["de", "vsync", "hsync", "pclk", "backlight"], "qspi": ["sck", "d0", "d1", "d2", "d3", "cs", "rst", "backlight"], "mipi_dsi": ["rst", "backlight"]}
CORPUS_BUS = {"spi": "spi", "i80": "i80", "rgb": "rgb", "mipi_dsi": "dsi"}
MAP_BUSES = ("spi", "i80", "rgb", "mipi_dsi")
CHIP = re.compile(r"ESP32(-[A-Z0-9]+)?")
OWN_ALIAS = {False: "verified from schematic", True: "board file, unverified"}
REFERENCE_ALIAS = "reference corpus, unverified"
# The BOOT strap of each chip: every board of it pulls that pin up, so a stated BOOT key tells no board from another.
BOOT_PIN = {"ESP32-C2": 9, "ESP32-C3": 9, "ESP32-C5": 28, "ESP32-C6": 9, "ESP32-H2": 9, "ESP32-P4": 35}


def pin_number(value):
    """An int in the GPIO range, -2 for `none`, else -1 (unknown)."""
    if value == "none":
        return -2
    return value if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 48 else -1


def is_pin(value):
    return isinstance(value, int) and not isinstance(value, bool)


def alias_text(record):
    return ", ".join([*record["aliases"], *record["labels"]])[:120]


def display(bundle, record):
    bus = bundle.fact(record, "display_bus")
    pins = bundle.fact(record, "display_pins") or {}
    data = [pin_number(each) for each in bundle.display_data(record)] if bus in ("i80", "rgb") else []
    return {"controller": bundle.fact(record, "display_controller") or "unknown", "bus": CORPUS_BUS.get(bus, "unknown"),
            "w": bundle.fact(record, "display_width") or 0, "h": bundle.fact(record, "display_height") or 0,
            "sig": ([pin_number(pins.get(role)) for role in SIGNALS.get(bus, [])] + [-1] * 8)[:8],
            "data": (data + [-1] * 16)[:16], "data_width": len(data)}


def touch_pins(bundle, record):
    """[sda, scl, int, rst] in the probe's order."""
    pins = bundle.fact(record, "touch_pins") or {}
    return [pin_number(pins.get(role)) for role in ("sda", "scl", "int", "rst")]


def touch_part(bundle, record):
    part = bundle.fact(record, "touch_part")
    return part if isinstance(part, str) and part != "none" else None


def i2c_devices(bundle, record):
    """Every I2C part the bundle names with a bus and an address, plus the touch part on its own pins, as [{sda, scl, addr, part}]."""
    found = {}
    for bus in bundle.fact(record, "i2c_buses") or []:
        for part in bus["parts"]:
            for address in part["addr"]:
                found[(bus["sda"], bus["scl"], address[2:])] = part["part"]
    sda, scl = touch_pins(bundle, record)[:2]
    for address in (bundle.fact(record, "touch_addr") or []) if touch_part(bundle, record) and sda >= 0 and scl >= 0 else []:
        found.setdefault((sda, scl, address[2:]), touch_part(bundle, record))
    return [{"sda": key[0], "scl": key[1], "addr": key[2], "part": found[key]} for key in sorted(found)]


def auxiliary_pins(bundle, record, chip):
    """The GPIOs the bundle states for buttons, LEDs, power enables, the battery and the SD card, sorted (rank.js MR-51), without the chip's BOOT pin."""
    found = {pin for pins in (bundle.fact(record, "aux_pins") or {}).values() for pin in pins}
    found.update((bundle.fact(record, "battery") or {}).get(role) for role in ("adc", "adc_enable", "enable", "charge_status"))
    return sorted(pin for pin in found if is_pin(pin) and 0 <= pin <= 48 and pin != BOOT_PIN.get(chip, 0))


def hardware(bundle, record):
    """The chip, flash, PSRAM, I2C parts, touch pins and auxiliary pins a record states; a fact the bundle does not know is left out."""
    facts, chip = {}, bundle.fact(record, "chip")
    if isinstance(chip, str) and CHIP.fullmatch(chip):
        facts["chip"] = chip
    facts.update({name: bundle.fact(record, name) for name in ("flash_mb", "psram_mb") if is_pin(bundle.fact(record, name))})
    if devices := i2c_devices(bundle, record):
        facts["i2c"] = devices
    if any(pin != -1 for pin in touch_pins(bundle, record)[:2]):
        facts["touch"] = touch_pins(bundle, record)
    if pins := auxiliary_pins(bundle, record, facts.get("chip")):
        facts["aux"] = pins
    if bundle.fact(record, "i2c_complete") is True:
        facts["i2c_complete"] = True
    return facts


def is_answer_key(bundle, record):
    return bool(record["layers"]["curated"]) and bundle.curated_document(record).get("probe") == "answer_key"


def board_row(bundle, record):
    return {"id": record["id"], **display(bundle, record), "touch": touch_pins(bundle, record), **hardware(bundle, record)}


def candidate_row(bundle, record, kind, identifier=None):
    """A map: `own` (a board file), `reference` (a reference board, listing its names) or `refresh` (a reference board no probe has driven)."""
    alias = {"own": OWN_ALIAS[bundle.unverified(record, "display_bus")], "reference": alias_text(record), "refresh": REFERENCE_ALIAS}[kind]
    return {"id": identifier or record["id"], "aliases": alias, **display(bundle, record), **({"unverified": True} if kind == "refresh" else {}), **hardware(bundle, record)}


def complete_map(row):
    """rank.js mapDrivable(): a controller is named and the bus's own pins are stated, so a pixel can be sent with the map; a DSI map needs only its backlight."""
    if row["bus"] == "dsi":
        return row["sig"][1] >= 0
    known = all(pin >= 0 for pin in row["data"][:row["data_width"]])
    if row["controller"] == "unknown" or len({pin for pin in row["sig"] if pin >= 0}) < 2:
        return False
    if row["bus"] == "spi":
        return row["sig"][0] >= 0 and row["sig"][1] >= 0 and row["sig"][4] >= 0
    if row["bus"] == "i80":
        return row["sig"][0] >= 0 and row["sig"][2] >= 0 and row["data_width"] in (8, 16) and known
    return row["bus"] == "rgb" and all(pin >= 0 for pin in row["sig"][:4]) and row["data_width"] == 16 and known


def wiring(row):
    return (row["bus"], tuple(max(pin, -1) for pin in row["sig"]), tuple(max(pin, -1) for pin in row["data"][:row["data_width"]]))


def candidates(bundle, previous):
    """The maps: each of the previous corpus's ids from its record, then each board file and each complete reference board that has none yet."""
    rows, taken = [], set()
    for old in previous["candidates"]:
        record = bundle.find(old["id"])
        if not record or record["id"] in taken:
            raise SystemExit(f"build_corpus: map {old['id']} is in no bundle record, or in the one of another map")
        taken.add(record["id"])
        kind = "own" if record["layers"]["curated"] else "refresh" if old.get("unverified") else "reference"
        row = candidate_row(bundle, record, kind, old["id"])
        if bundle.fact(record, "display_bus") not in MAP_BUSES:
            raise SystemExit(f"build_corpus: map {old['id']} is on bus {row['bus']} in the bundle")
        rows.append(row)
    drawable = [record for record in bundle.records if record["id"] not in taken and bundle.fact(record, "display_bus") in MAP_BUSES]
    rows += [candidate_row(bundle, record, "own") for record in drawable if record["layers"]["curated"]]
    known = {wiring(each) for each in rows}
    for record in drawable:
        row = candidate_row(bundle, record, "refresh")
        if not record["layers"]["curated"] and "chip" in row and complete_map(row) and wiring(row) not in known:
            known.add(wiring(row))
            rows.append(row)
    return rows


def references(bundle):
    """A touch-bus reference per board whose touch part sits on a stated I2C pair: the part each revision names beside the board's own, in one row."""
    rows = []
    for record in bundle.records:
        sda, scl = touch_pins(bundle, record)[:2]
        facts = [record["facts"]["touch_part"]] + [revision["facts"].get("touch_part", {}) for revision in record["revisions"]]
        parts = list(dict.fromkeys(fact["value"] for fact in facts if fact.get("state") == "value" and fact["value"] != "none"))
        if parts and min(sda, scl) >= 0:
            rows.append({"id": record["id"], "aliases": alias_text(record), "mcu": bundle.fact(record, "chip") or "unknown", "touch": " / ".join(parts), "sda": sda, "scl": scl})
    return rows


def build(bundle, source, previous):
    # A board file new to the bundle is a map but not yet a `boards` row: smart-86-box as one leads 9 of 300 shuffled readings (offer_order.test.js), past its 5 % bound.
    kept = {each["id"] for each in previous["boards"]}
    boards = [board_row(bundle, record) for record in bundle.records if record["id"] in kept and not is_answer_key(bundle, record)]
    return {"format": "probe-corpus", "v": 1, "source": source, "boards": boards, "candidates": candidates(bundle, previous), "refs": references(bundle)}


def dumps(corpus):
    return json.dumps(corpus, indent=1, ensure_ascii=False) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--bundle", help="display-fleet boards/board-data.json")
    ap.add_argument("--source", help="the display-fleet commit the bundle was read at, recorded in corpus.json (default: the recorded one)")
    ap.add_argument("--check", action="store_true", help="exit 1 unless corpus.json is what the bundle builds (with --bundle) or probe-corpus v1 as this writes it")
    args = ap.parse_args()
    previous = json.load(open(OUT))
    if args.bundle:
        text = dumps(build(Bundle(args.bundle), args.source or previous["source"], previous))
    else:
        text = dumps(previous)
        args.check = True
    if args.check:
        ok = previous.get("format") == "probe-corpus" and previous.get("v") == 1 and previous["candidates"] and text == open(OUT).read()
        print("corpus.json ok" if ok else "corpus.json is not what build_corpus.py writes", file=sys.stderr)
        return 0 if ok else 1
    open(OUT, "w").write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
