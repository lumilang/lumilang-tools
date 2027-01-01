"""Write vectors/*.json: the conformance vectors both implementations are held to (HW-35).

    python3 python/make_vectors.py           write them from vectors/inputs/*.json, the bench library and this twin
    python3 python/make_vectors.py --check   exit 1 unless vectors/*.json are what this writes

Cases may carry "rule": "MR-n" (RULE_CASES below), the matcher rule they demonstrate; readers ignore it.
The expected outputs come from the Python twin; test/vectors.test.js holds index.js to exactly them, so the two
implementations agree case by case. Whether an output is *right* is held by the assertions in the tests and the
probe/FINGERPRINT.md rules each case is named after.
"""

import functools
import json
import math
import os
import pathlib
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import board_choose as bc  # noqa: E402
import board_device as bd  # noqa: E402
import board_fingerprint as bf  # noqa: E402
import board_rail as bl  # noqa: E402
import board_rank as br  # noqa: E402
import board_repair as brp  # noqa: E402
import board_setup as bs  # noqa: E402
import board_touch as bt  # noqa: E402
import board_touch as bt  # noqa: E402

ROOT = os.path.dirname(HERE)
VEC = os.path.join(ROOT, "vectors")
GOLDEN_S3 = "fp_host_v4_s3"


def finite(x):
    """JSON has no Infinity: write it as the string "inf"."""
    if isinstance(x, float) and math.isinf(x):
        return "inf"
    if isinstance(x, dict):
        return {k: finite(v) for k, v in x.items()}
    if isinstance(x, list):
        return [finite(v) for v in x]
    return x


def view(result):
    """A match result as the vectors hold it: the question pool by size and ids, not its attributes."""
    r = {k: v for k, v in result.items() if k != "pool"}
    r["pool"] = {"size": len(result["pool"]), "ids": [c["id"] for c in result["pool"]][:12]}
    return r


def match_cases(name, library_json, queries):
    out = []
    for q in queries:
        lj = json.loads(json.dumps(library_json))
        ex = q.get("exclude") or {}
        if "board" in ex:
            lj["boards"].pop(ex["board"], None)
        if "sample" in ex:
            for b in lj["boards"].values():
                b["samples"] = [s for s in b["samples"] if s["sample"] != ex["sample"]]
        lib = bf.load_library(lj)["library"]
        rec = bf.parse_record(q["record"])["record"]
        res = bf.match(rec, lib, answers=q.get("answers"), asked=q.get("asked"), can=q.get("can"))
        case = {"name": q["name"], "in": {"library": name, "exclude": ex, "record": q["record"]}, "out": view(res)}
        for k in ("answers", "asked", "can"):
            if k in q:
                case["in"][k] = q[k]
        if "truth" in q:
            case["truth"] = q["truth"]
        out.append(case)
    return out


def promote_cases(bench):
    """Promotion over the bench library's own scans, confirmed as boards the way setups would."""
    fp = {b: next(s["fp"] for s in bench["boards"][b]["samples"] if "pins" in s["fp"] and "decay" not in s["fp"])
          for b in ("esp32-4848s040c", "nm-epd-420", "corpus:ttgo_t4_display", "corpus:esp32_4827s043c")}
    B, C, D, A = fp["esp32-4848s040c"], fp["nm-epd-420"], fp["corpus:ttgo_t4_display"], fp["corpus:esp32_4827s043c"]

    def conf(i, board, f, proof, day, success=True, **kw):
        return {"id": f"s{i}", "board": board, "variant": "same", "fp": f, "success": success, "proof": proof,
                "plausible": proof in ("glass", "qr"), "digits_ok": proof == "digits", "day": day, **kw}

    b = "esp32-4848s040c"
    cases = [
        ("one QR scan alone is never promoted", [conf(1, b, B, "qr", "2026-10-01")]),
        ("three QR scans on one day are not enough days", [conf(i, b, B, "qr", "2026-10-01") for i in (1, 2, 3)]),
        ("QR, digits, digits, skip: 2.25 is below the score", [conf(1, b, B, "qr", "2026-10-01"),
            conf(2, b, B, "digits", "2026-10-02"), conf(3, b, B, "digits", "2026-10-02"), conf(4, b, B, "none", "2026-10-03")]),
        ("adding a second QR scan reaches 3.25 from five sessions on three days", [conf(1, b, B, "qr", "2026-10-01"),
            conf(2, b, B, "digits", "2026-10-02"), conf(3, b, B, "digits", "2026-10-02"), conf(4, b, B, "none", "2026-10-03"),
            conf(5, b, B, "qr", "2026-10-03")]),
        ("one QR scan plus a maintainer's approval", [conf(1, b, B, "qr", "2026-10-01", approved=True)]),
        ("setups kept on the glass count as QR scans did: three sessions on two days", [conf(1, b, B, "glass", "2026-10-01"),
            conf(2, b, B, "glass", "2026-10-02"), conf(3, b, B, "digits", "2026-10-02"), conf(4, b, B, "digits", "2026-10-02")]),
        ("one setup kept on the glass plus a maintainer's approval", [conf(1, b, B, "glass", "2026-10-01", approved=True)]),
        ("a glass confirmation that failed the plausibility check weighs nothing", [conf(1, b, B, "glass", "2026-10-01",
            plausible=False, approved=True), conf(2, b, B, "digits", "2026-10-02"), conf(3, b, B, "digits", "2026-10-03")]),
        ("digits plus approval: an approval needs a QR scan", [conf(1, b, B, "digits", "2026-10-01", approved=True)]),
        ("failures count against", [conf(i, b, B, "qr", d) for i, d in ((1, "2026-10-01"), (2, "2026-10-02"),
            (3, "2026-10-03"), (4, "2026-10-04"))] + [conf(5, b, B, "qr", "2026-10-05", success=False),
            conf(6, b, B, "qr", "2026-10-05", success=False)]),
        ("a fingerprint far from the board's samples is an outlier and needs approval", [conf(i, b, D, "qr", d)
            for i, d in ((1, "2026-10-01"), (2, "2026-10-02"), (3, "2026-10-03"))]),
        ("a board with no samples is first", [conf(i, "corpus:esp32_8048s043c", A, "qr", d)
            for i, d in ((1, "2026-10-01"), (2, "2026-10-02"), (3, "2026-10-03"))]),
        ("two PCBs confirmed as one board split into two clusters", [conf(1, b, B, "qr", "2026-10-01"),
            conf(2, b, C, "qr", "2026-10-02"), conf(3, b, B, "qr", "2026-10-02"), conf(4, b, B, "qr", "2026-10-03")]),
    ]
    lib = bf.load_library(bench)["library"]
    return [{"name": n, "in": {"library": "bench", "confirmations": cs}, "out": bf.promote(cs, lib)} for n, cs in cases]


def flags(name):
    """"xy" names the set flags: s swap_xy, x mirror_x, y mirror_y."""
    return {"swap_xy": "s" in name, "mirror_x": "x" in name, "mirror_y": "y" in name}


def tapped(w, h, target, round_, wired, configured, corners, shift=(0, 0), raw=True):
    """Evidence of a person pressing each target's centre (plus `shift`) on glass whose controller is `wired`,
    read by a panel set to `configured`: the controller's point, and the panel's mapping of it kept on screen."""
    g = {"w": w, "h": h, "target": target, "round": round_}
    events = []
    for i, corner in enumerate(corners):
        box = bs.corner_box(g, corner)
        press = {"x": box["x"] + target // 2 + shift[0] + i, "y": box["y"] + target // 2 + shift[1] - i}
        r = bs.touch_unmap(flags(wired), w, h, press)
        m = bs.touch_map(flags(configured), w, h, r)
        m = {"x": min(max(m["x"], 0), w - 1), "y": min(max(m["y"], 0), h - 1)}
        hit = int(box["x"] <= m["x"] < box["x"] + target and box["y"] <= m["y"] < box["y"] + target)
        rx, ry = (r["x"], r["y"]) if raw else (-1, -1)
        events.append([400 * i, 400 * i + 350 + 7 * i, 400 * i + 430 + 3 * i, rx, ry, m["x"], m["y"], -1, corner, hit])
    order = list(corners) + [c for c in range(4) if c not in corners]
    return {"w": w, "h": h, "dpi": 160, "target": target, "round": round_, "rotation": 0, "order": order,
            "counters": {"frames": 12, "touch_samples": 40, "touch_errors": 0}, "events": events, "dropped": 0}


def line_of(w, h, configured, extra=""):
    f = flags(configured)
    return (f"id=t bus=spi w={w} h={h} swap_xy={int(f['swap_xy'])} mirror_x={int(f['mirror_x'])} "
            f"mirror_y={int(f['mirror_y'])}{extra}")


def ask_effects(case):
    """The drive order the owner's answers give, and the conflicts with what the probe measured."""
    return {"order": bf.drive_order(case["pool"], case["answers"], None, case.get("cap"), case.get("answered_at")),
            "conflicts": bf.owner_conflicts(case["answers"], case.get("measured"))}


def touch_inputs():
    all4 = [2, 0, 3, 1]
    cases = [
        ("wired as configured: the configured transform, nothing derived", tapped(320, 240, 60, False, "", "", all4), line_of(320, 240, "")),
        ("the controller mirrors x: touch.mirrored_x", tapped(320, 240, 60, False, "x", "", all4), line_of(320, 240, "")),
        ("portrait, swapped and mirrored in y, configured swapped only: touch.mirrored_y", tapped(240, 320, 50, False, "sy", "s", all4),
         line_of(240, 320, "s")),
        ("landscape configured as not swapped, wired swapped: touch.swapped", tapped(320, 240, 60, False, "s", "", all4), line_of(320, 240, "")),
        ("round glass, no raw point: the mapped point unmapped through the line's flags", tapped(240, 240, 40, True, "xy", "", all4, raw=False),
         line_of(240, 240, "")),
        ("two diagonal corners leave two transforms: no fit", tapped(320, 240, 60, False, "", "", [0, 2]), line_of(320, 240, "")),
        ("one press is too few", tapped(320, 240, 60, False, "", "", [1]), line_of(320, 240, "")),
        ("every press 45 px right of its target: touch.offset", tapped(480, 480, 60, False, "", "", all4, shift=(45, 0)), line_of(480, 480, "")),
        ("presses 20 px off stay inside half a target: no offset", tapped(480, 480, 60, False, "", "", all4, shift=(20, -20)), line_of(480, 480, "")),
        ("a line turned to 90 degrees: the fit, but nothing to compare it with", tapped(320, 240, 60, False, "x", "", all4), line_of(320, 240, "", " rot=90")),
        ("no line: the fit from raw points alone", tapped(320, 240, 60, False, "sx", "", all4), None),
        ("no line and no raw point: nothing to fit", tapped(320, 240, 60, False, "", "", all4, raw=False), None),
    ]
    out = [{"name": n, "in": {"evidence": e, "line": ln}} for n, e, ln in cases]
    bad = tapped(320, 240, 60, False, "", "", all4)
    out += [
        {"name": "an event of nine values", "in": {"evidence": dict(bad, events=[bad["events"][0][:9]]), "line": None}},
        {"name": "order repeats a corner", "in": {"evidence": dict(bad, order=[0, 0, 1, 2]), "line": None}},
        {"name": "an unknown key and a missing one", "in": {"evidence": dict({k: v for k, v in bad.items() if k != "dpi"}, mac="02:00:00:00:00:01"), "line": None}},
        {"name": "25 events", "in": {"evidence": dict(bad, events=bad["events"] * 6 + [bad["events"][0]]), "line": None}},
        {"name": "a raw point beyond 16 bits and a corner 4", "in": {"evidence": dict(bad, events=[[0, 1, 2, 70000, 1, 1, 1, -1, 4, 0]]), "line": None}},
        {"name": "counters missing one", "in": {"evidence": dict(bad, counters={"frames": 1, "touch_samples": 0}), "line": None}},
        {"name": "a rotation of 45", "in": {"evidence": dict(bad, rotation=45), "line": None}},
        {"name": "non-square pixels: dpi_x and dpi_y with two decimals", "in": {"evidence": dict(bad, dpi_x=168.11, dpi_y=176.18), "line": None}},
        {"name": "a dpi_y past 2000 and a dpi_x as text", "in": {"evidence": dict(bad, dpi_x="168", dpi_y=2000.5), "line": None}},
        {"name": "an invalid line is refused with valid evidence", "in": {"evidence": bad, "line": "id=t mac=1"}},
    ]
    return out


NONCE = "tVq3x0Zr8KpLm2YdW9aBcE"
TOUCH_MARKS = [[24, 24], [776, 24], [776, 456], [24, 456], [400, 240]]
HUMAN_REACTION = [420, 380, 510, 465, 400, 440, 395, 480, 430, 410]
HUMAN_HOLD = [85, 110, 64, 97, 140, 72, 120, 90, 105, 68]
HUMAN_OFFSET = [(5, -9), (-11, 7), (3, 12), (-8, -4), (10, 6), (-6, 9), (8, -7), (-4, -11), (12, 3), (-9, 5)]


def finger_set(marks=TOUCH_MARKS, order=(0, 1, 2, 3, 4), bus="spi", controller="XPT2046", width=800, height=480, **given):
    """A touch/1 record of a finger on each mark in `order`, with human-sized, varied offsets, reactions and holds."""
    reaction, hold = given.get("reaction", HUMAN_REACTION), given.get("hold", HUMAN_HOLD)
    offset, clock, tuples = given.get("offset", HUMAN_OFFSET), 0, []
    for step, mark in enumerate(order):
        x, y = marks[mark][0] + offset[step][0], marks[mark][1] + offset[step][1]
        down = clock + reaction[step]
        raw_x, raw_y = (x * 4095 // width + 3 * step, y * 4095 // height - 2 * step) if bus == "spi" else (-1, -1)
        tuples.append([clock, down, down + hold[step], raw_x, raw_y, x, y, 30 + 5 * step if bus == "spi" else -1, mark, 1])
        clock = down + hold[step] + 60
    return {"t": "touch", "v": 1, "nonce": NONCE, "bus": bus, "ctrl": controller, "w": width, "h": height, "rot": 0, "target": 48,
            "round": False, "marks": marks, "ev": tuples, "dropped": 0}


def genuine_context(record, **more):
    """The server's view of a set a person made: inside its clock, and the page's arrival times lag the probe's by a steady 140 ms."""
    last = record["ev"][-1][2] if record["ev"] else 0
    return {"nonce": NONCE, "nonce_used": False, "elapsed_ms": last + 3000, "rx": [tap[1] + 140 + 4 * index for index, tap in enumerate(record["ev"])], **more}


def touch_judge_inputs():
    cases = []

    def add(name, record, context="genuine", **more):
        context = genuine_context(record, **more) if context == "genuine" else context
        cases.append({"name": name, "in": {"record": record, "context": context}})

    human = finger_set()
    gt911 = finger_set(bus="i2c", controller="GT911")
    four = finger_set(marks=TOUCH_MARKS[:4], order=(2, 0, 3, 1), bus="i2c", controller="FT5x06")
    add("five finger taps on an XPT2046 pass", human)
    add("a GT911 with no raw point and no pressure passes", gt911)
    add("four marks in the order the server named pass without a centre mark", four, marks=four["marks"])
    stray = [[0, 420, 505, 600, 900, 300, 300, 30, 0, 0]]
    add("a retry round that fixes a missed mark passes", dict(human, ev=stray + [[tap[0] + 600, tap[1] + 600, tap[2] + 600] + tap[3:] for tap in human["ev"]]))
    claimed = [human["ev"][0][:5] + [700, 100] + human["ev"][0][7:]] + human["ev"][1:]
    add("a tap that claims a hit in the wrong place is a fail", dict(human, ev=claimed))

    fast = finger_set(reaction=[60, 70, 55, 80, 65], hold=[12, 15, 10, 14, 11])
    add("taps faster than a finger react are flagged", fast)
    add("one tap a hundred milliseconds after its mark appeared is flagged", dict(human, ev=[human["ev"][0][:1] + [100, 185] + human["ev"][0][3:]] + human["ev"][1:]))
    constant = finger_set(reaction=[400] * 5, hold=[90] * 5)
    add("identical reaction and hold on every tap is flagged", constant)
    perfect = finger_set(offset=[(0, 0)] * 5, reaction=[300] * 5, hold=[80] * 5)
    add("a perfect grid with constant timing carries every synthetic flag", perfect)
    add("exact mark centres with human timing are a shape flag alone", finger_set(offset=[(0, 0), (1, 0), (0, -1), (-1, 1), (0, 0)]))
    add("the same offset from every mark is a shape flag alone", finger_set(offset=[(7, -5)] * 5))
    same_point = [list(tap) for tap in human["ev"]]
    for tap in same_point[:3]:
        tap[5:7], tap[3:5] = [400, 240], [2000, 2000]
    add("three taps on one point are flagged", dict(human, ev=same_point))
    add("raw readings that never move 400 counts on an SPI bus are a shape flag", finger_set(bus="spi", offset=HUMAN_OFFSET) | {"ev": [tap[:3] + [2000 + 20 * index, 2000 + 15 * index] + tap[5:] for index, tap in enumerate(finger_set()["ev"])]})
    first_up = human["ev"][0][2]
    leap = [first_up - 300, first_up + 10, first_up + 100] + human["ev"][1][3:]
    add("a second tap before the finger could cross the glass is flagged", dict(human, ev=[human["ev"][0], leap] + human["ev"][2:]))
    held = human["ev"][4][:2] + [human["ev"][4][1] + 11000] + human["ev"][4][3:]
    add("a hold of eleven seconds is a shape flag", dict(human, ev=human["ev"][:4] + [held]), elapsed_ms=60000)

    add("a replayed nonce is flagged", human, nonce_used=True)
    add("a nonce from another step is flagged", human, nonce="aaaaaaaaaaaaaaaaaaaaaa")
    span = human["ev"][-1][2]
    add("a span two seconds and a millisecond longer than the server's clock is flagged", human, elapsed_ms=span - 2001)
    add("a span two seconds longer than the server's clock passes", human, elapsed_ms=span - 2000)
    add("page gaps two seconds off the probe's gaps are flagged", human, rx=[tap[1] + 140 + (2000 if index >= 3 else 0) for index, tap in enumerate(human["ev"])])
    add("page arrival times that run backwards are flagged", human, rx=[2000 - 100 * index for index in range(5)])
    add("a page that stamped fewer events than the probe sent is flagged", human, rx=[500, 1500])
    add("a pass needs no page stamps", human, rx=None)
    backwards = [list(tap) for tap in human["ev"]]
    backwards[2][1], backwards[2][2] = backwards[2][0] - 30, backwards[2][0] + 40
    add("a finger down before its mark was shown is a clock regress", dict(human, ev=backwards))
    overlap = [list(tap) for tap in human["ev"]]
    overlap[1][1], overlap[1][2] = overlap[0][2] - 20, overlap[0][2] + 60
    add("a tap that lands before the previous finger lifted is a clock regress", dict(human, ev=overlap))
    add("a finger lifted before it landed is a clock regress", dict(human, ev=[human["ev"][0][:2] + [human["ev"][0][1] - 10] + human["ev"][0][3:]] + human["ev"][1:]))

    add("two of five marks tapped while the owner has not stopped is unclear", dict(human, ev=human["ev"][:2]))
    add("two of five marks tapped after the owner stopped is a fail", dict(human, ev=human["ev"][:2]), stopped=True)
    add("no tap at all after the owner stopped is a fail", dict(human, ev=[]), stopped=True)
    add("no tap at all is unclear", dict(human, ev=[]), None)

    def moved(change):
        return dict(human, ev=[tap[:5] + list(change(tap[5], tap[6])) + tap[7:] for tap in human["ev"]])

    add("x mirrored on the way in is a fail with transform:mirror_x", moved(lambda x, y: (800 - x, y)))
    add("y mirrored on the way in is a fail with transform:mirror_y", moved(lambda x, y: (x, 480 - y)))
    add("both axes mirrored is a fail with transform:mirror_x+mirror_y", moved(lambda x, y: (800 - x, 480 - y)))
    square_marks = [[24, 24], [456, 24], [456, 456], [24, 456], [240, 240]]
    square = finger_set(marks=square_marks, width=480, height=480)
    square_swapped = dict(square, ev=[tap[:5] + [tap[6], tap[5]] + tap[7:] for tap in square["ev"]])
    add("x and y swapped on a square glass is a fail with transform:swap_xy", square_swapped)
    one_off = [list(tap) for tap in human["ev"]]
    one_off[1][5], one_off[1][6] = 40, 400
    add("one tap in the wrong corner is a fail without a transform", dict(human, ev=one_off))
    close = [list(tap) for tap in human["ev"]]
    close[0][5], close[0][6] = 60, 70
    add("a tap in the right quadrant but outside the grown box is near and unclear", dict(human, ev=close))
    edge = [list(tap) for tap in human["ev"]]
    edge[0][5], edge[0][6] = 24 + 36, 24 - 24
    add("a tap on the grown box's edge is a hit", dict(human, ev=edge))
    off_centre = [list(tap) for tap in human["ev"]]
    off_centre[4][5], off_centre[4][6] = 400 + 80, 240 + 60
    add("a centre tap within two targets of the centre is near and unclear", dict(human, ev=off_centre))
    unknown = [list(tap) for tap in human["ev"]]
    unknown[2][5] = -1
    add("a tap with an unknown position is unclear", dict(human, ev=unknown))
    untimed = [list(tap) for tap in human["ev"]]
    untimed[2][1] = -1
    add("a tap with an unknown time is unclear", dict(human, ev=untimed), rx=None)

    add("a marks list the server did not draw is unclear", human, marks=[[24, 24], [776, 24], [776, 456], [24, 456], [300, 200]])
    clustered = [[400, 240], [410, 240], [410, 250], [400, 250], [405, 245]]
    add("marks clustered in the middle are unclear", finger_set(marks=clustered, bus="i2c", offset=[(2, 1), (-3, 2), (4, -4), (-1, 3), (3, 3)]), {})
    add("three marks are too few", dict(human, marks=human["marks"][:3], ev=human["ev"][:3]))

    add("a legacy touch line with a verdict and no version is unclear", {"t": "touch", "outcome": "passed", "hits": [[40, 30, -1], [760, 30, -1]]}, {})
    add("an unknown version is unclear", dict(human, v=2))
    add("a version given as text is unclear", dict(human, v="1"))
    add("a tuple of nine values is malformed", dict(human, ev=[human["ev"][0][:9]]))
    add("thirteen tuples are malformed", dict(human, ev=(human["ev"] * 3)[:13]))
    add("a mark id past the marks drawn is malformed", dict(human, ev=[human["ev"][0][:8] + [5, 1]]))
    add("a bus that is neither i2c nor spi is malformed", dict(human, bus="uart"))
    add("a record that is not an object is unclear", ["touch"], {})
    return cases


NONCE = "tVq3x0Zr8KpLm2YdW9aBcE"
TOUCH_MARKS = [[24, 24], [776, 24], [776, 456], [24, 456], [400, 240]]
HUMAN_REACTION = [420, 380, 510, 465, 400, 440, 395, 480, 430, 410]
HUMAN_HOLD = [85, 110, 64, 97, 140, 72, 120, 90, 105, 68]
HUMAN_OFFSET = [(5, -9), (-11, 7), (3, 12), (-8, -4), (10, 6), (-6, 9), (8, -7), (-4, -11), (12, 3), (-9, 5)]


def finger_set(marks=TOUCH_MARKS, order=(0, 1, 2, 3, 4), bus="spi", controller="XPT2046", width=800, height=480, **given):
    """A touch/1 record of a finger on each mark in `order`, with human-sized, varied offsets, reactions and holds."""
    reaction, hold = given.get("reaction", HUMAN_REACTION), given.get("hold", HUMAN_HOLD)
    offset, clock, tuples = given.get("offset", HUMAN_OFFSET), 0, []
    for step, mark in enumerate(order):
        x, y = marks[mark][0] + offset[step][0], marks[mark][1] + offset[step][1]
        down = clock + reaction[step]
        raw_x, raw_y = (x * 4095 // width + 3 * step, y * 4095 // height - 2 * step) if bus == "spi" else (-1, -1)
        tuples.append([clock, down, down + hold[step], raw_x, raw_y, x, y, 30 + 5 * step if bus == "spi" else -1, mark, 1])
        clock = down + hold[step] + 60
    return {"t": "touch", "v": 1, "nonce": NONCE, "bus": bus, "ctrl": controller, "w": width, "h": height, "rot": 0, "target": 48,
            "round": False, "marks": marks, "ev": tuples, "dropped": 0}


def genuine_context(record, **more):
    """The server's view of a set a person made: inside its clock, and the page's arrival times lag the probe's by a steady 140 ms."""
    last = record["ev"][-1][2] if record["ev"] else 0
    return {"nonce": NONCE, "nonce_used": False, "elapsed_ms": last + 3000, "rx": [tap[1] + 140 + 4 * index for index, tap in enumerate(record["ev"])], **more}


def touch_judge_inputs():
    cases = []

    def add(name, record, context="genuine", **more):
        context = genuine_context(record, **more) if context == "genuine" else context
        cases.append({"name": name, "in": {"record": record, "context": context}})

    human = finger_set()
    gt911 = finger_set(bus="i2c", controller="GT911")
    four = finger_set(marks=TOUCH_MARKS[:4], order=(2, 0, 3, 1), bus="i2c", controller="FT5x06")
    add("five finger taps on an XPT2046 pass", human)
    add("a GT911 with no raw point and no pressure passes", gt911)
    add("four marks in the order the server named pass without a centre mark", four, marks=four["marks"])
    stray = [[0, 420, 505, 600, 900, 300, 300, 30, 0, 0]]
    add("a retry round that fixes a missed mark passes", dict(human, ev=stray + [[tap[0] + 600, tap[1] + 600, tap[2] + 600] + tap[3:] for tap in human["ev"]]))
    claimed = [human["ev"][0][:5] + [700, 100] + human["ev"][0][7:]] + human["ev"][1:]
    add("a tap that claims a hit in the wrong place is a fail", dict(human, ev=claimed))

    fast = finger_set(reaction=[60, 70, 55, 80, 65], hold=[12, 15, 10, 14, 11])
    add("taps faster than a finger react are flagged", fast)
    add("one tap a hundred milliseconds after its mark appeared is flagged", dict(human, ev=[human["ev"][0][:1] + [100, 185] + human["ev"][0][3:]] + human["ev"][1:]))
    constant = finger_set(reaction=[400] * 5, hold=[90] * 5)
    add("identical reaction and hold on every tap is flagged", constant)
    perfect = finger_set(offset=[(0, 0)] * 5, reaction=[300] * 5, hold=[80] * 5)
    add("a perfect grid with constant timing carries every synthetic flag", perfect)
    add("exact mark centres with human timing are a shape flag alone", finger_set(offset=[(0, 0), (1, 0), (0, -1), (-1, 1), (0, 0)]))
    add("the same offset from every mark is a shape flag alone", finger_set(offset=[(7, -5)] * 5))
    same_point = [list(tap) for tap in human["ev"]]
    for tap in same_point[:3]:
        tap[5:7], tap[3:5] = [400, 240], [2000, 2000]
    add("three taps on one point are flagged", dict(human, ev=same_point))
    add("raw readings that never move 400 counts on an SPI bus are a shape flag", finger_set(bus="spi", offset=HUMAN_OFFSET) | {"ev": [tap[:3] + [2000 + 20 * index, 2000 + 15 * index] + tap[5:] for index, tap in enumerate(finger_set()["ev"])]})
    first_up = human["ev"][0][2]
    leap = [first_up - 300, first_up + 10, first_up + 100] + human["ev"][1][3:]
    add("a second tap before the finger could cross the glass is flagged", dict(human, ev=[human["ev"][0], leap] + human["ev"][2:]))
    held = human["ev"][4][:2] + [human["ev"][4][1] + 11000] + human["ev"][4][3:]
    add("a hold of eleven seconds is a shape flag", dict(human, ev=human["ev"][:4] + [held]), elapsed_ms=60000)

    add("a replayed nonce is flagged", human, nonce_used=True)
    add("a nonce from another step is flagged", human, nonce="aaaaaaaaaaaaaaaaaaaaaa")
    span = human["ev"][-1][2]
    add("a span two seconds and a millisecond longer than the server's clock is flagged", human, elapsed_ms=span - 2001)
    add("a span two seconds longer than the server's clock passes", human, elapsed_ms=span - 2000)
    add("page gaps two seconds off the probe's gaps are flagged", human, rx=[tap[1] + 140 + (2000 if index >= 3 else 0) for index, tap in enumerate(human["ev"])])
    add("page arrival times that run backwards are flagged", human, rx=[2000 - 100 * index for index in range(5)])
    add("a page that stamped fewer events than the probe sent is flagged", human, rx=[500, 1500])
    add("a pass needs no page stamps", human, rx=None)
    backwards = [list(tap) for tap in human["ev"]]
    backwards[2][1], backwards[2][2] = backwards[2][0] - 30, backwards[2][0] + 40
    add("a finger down before its mark was shown is a clock regress", dict(human, ev=backwards))
    overlap = [list(tap) for tap in human["ev"]]
    overlap[1][1], overlap[1][2] = overlap[0][2] - 20, overlap[0][2] + 60
    add("a tap that lands before the previous finger lifted is a clock regress", dict(human, ev=overlap))
    add("a finger lifted before it landed is a clock regress", dict(human, ev=[human["ev"][0][:2] + [human["ev"][0][1] - 10] + human["ev"][0][3:]] + human["ev"][1:]))

    add("two of five marks tapped while the owner has not stopped is unclear", dict(human, ev=human["ev"][:2]))
    add("two of five marks tapped after the owner stopped is a fail", dict(human, ev=human["ev"][:2]), stopped=True)
    add("no tap at all after the owner stopped is a fail", dict(human, ev=[]), stopped=True)
    add("no tap at all is unclear", dict(human, ev=[]), None)

    def moved(change):
        return dict(human, ev=[tap[:5] + list(change(tap[5], tap[6])) + tap[7:] for tap in human["ev"]])

    add("x mirrored on the way in is a fail with transform:mirror_x", moved(lambda x, y: (800 - x, y)))
    add("y mirrored on the way in is a fail with transform:mirror_y", moved(lambda x, y: (x, 480 - y)))
    add("both axes mirrored is a fail with transform:mirror_x+mirror_y", moved(lambda x, y: (800 - x, 480 - y)))
    square_marks = [[24, 24], [456, 24], [456, 456], [24, 456], [240, 240]]
    square = finger_set(marks=square_marks, width=480, height=480)
    square_swapped = dict(square, ev=[tap[:5] + [tap[6], tap[5]] + tap[7:] for tap in square["ev"]])
    add("x and y swapped on a square glass is a fail with transform:swap_xy", square_swapped)
    one_off = [list(tap) for tap in human["ev"]]
    one_off[1][5], one_off[1][6] = 40, 400
    add("one tap in the wrong corner is a fail without a transform", dict(human, ev=one_off))
    close = [list(tap) for tap in human["ev"]]
    close[0][5], close[0][6] = 60, 70
    add("a tap in the right quadrant but outside the grown box is near and unclear", dict(human, ev=close))
    edge = [list(tap) for tap in human["ev"]]
    edge[0][5], edge[0][6] = 24 + 36, 24 - 24
    add("a tap on the grown box's edge is a hit", dict(human, ev=edge))
    off_centre = [list(tap) for tap in human["ev"]]
    off_centre[4][5], off_centre[4][6] = 400 + 80, 240 + 60
    add("a centre tap within two targets of the centre is near and unclear", dict(human, ev=off_centre))
    unknown = [list(tap) for tap in human["ev"]]
    unknown[2][5] = -1
    add("a tap with an unknown position is unclear", dict(human, ev=unknown))
    untimed = [list(tap) for tap in human["ev"]]
    untimed[2][1] = -1
    add("a tap with an unknown time is unclear", dict(human, ev=untimed), rx=None)

    add("a marks list the server did not draw is unclear", human, marks=[[24, 24], [776, 24], [776, 456], [24, 456], [300, 200]])
    clustered = [[400, 240], [410, 240], [410, 250], [400, 250], [405, 245]]
    add("marks clustered in the middle are unclear", finger_set(marks=clustered, bus="i2c", offset=[(2, 1), (-3, 2), (4, -4), (-1, 3), (3, 3)]), {})
    add("three marks are too few", dict(human, marks=human["marks"][:3], ev=human["ev"][:3]))

    add("a legacy touch line with a verdict and no version is unclear", {"t": "touch", "outcome": "passed", "hits": [[40, 30, -1], [760, 30, -1]]}, {})
    add("an unknown version is unclear", dict(human, v=2))
    add("a version given as text is unclear", dict(human, v="1"))
    add("a tuple of nine values is malformed", dict(human, ev=[human["ev"][0][:9]]))
    add("thirteen tuples are malformed", dict(human, ev=(human["ev"] * 3)[:13]))
    add("a mark id past the marks drawn is malformed", dict(human, ev=[human["ev"][0][:8] + [5, 1]]))
    add("a bus that is neither i2c nor spi is malformed", dict(human, bus="uart"))
    clean = {"t": "touch", "v": 1, "nonce": NONCE, "bus": "none", "absent": {"scan": "clean", "pins": 4}, "ev": []}
    add("touch absent on the probe's clean scan of the touch pins is absent", clean, {"nonce": NONCE, "nonce_used": False, "no_touch_variant": True})
    add("absent with no variant in the board data stated is still absent", clean, {"nonce": NONCE})
    add("absent claimed without scan evidence is unclear", dict(clean, absent=True), {"nonce": NONCE})
    add("absent with a scan that was not clean is unclear", dict(clean, absent={"scan": "answered", "pins": 4}), {"nonce": NONCE})
    add("absent beside taps is unclear", dict(clean, ev=human["ev"]), {"nonce": NONCE})
    add("absent where the board data has no variant without touch is unclear", clean, {"nonce": NONCE, "no_touch_variant": False})
    add("absent with a replayed nonce is unclear", clean, {"nonce": NONCE, "nonce_used": True})
    add("a record that omits touch evidence is unclear", {"t": "touch", "v": 1, "nonce": NONCE}, {"nonce": NONCE})
    add("present with every mark drawn and no tap is unclear", dict(human, ev=[]))
    add("a record that is not an object is unclear", ["touch"], {})
    return cases


def golden(stem):
    """A golden console (fixtures/golden/, HW-34): its fp records and every JSON line."""
    lines = [json.loads(text) for text in (pathlib.Path(ROOT) / "fixtures" / "golden" / f"{stem}.console").read_text().splitlines()]
    return [line for line in lines if line.get("t") == "fp"], lines


def golden_inventory(stem, answers=None, driven=True):
    """A golden console's last record (`driven` False: the last taken with no panel driven, no busy pin) and its I2C lines."""
    records, lines = golden(stem)
    inv = br.inventory_from_record([r for r in records if driven or "=B" not in r.get("pins", "=B")][-1], answers, lines)
    pins = {gpio: {key: pin[key] for key in ("state", "mv", "mv_up")} for gpio, pin in inv["pins"].items()}
    return {key: value for key, value in dict(inv, pins=pins).items() if key not in ("adc", "decay", "race")}


def owner_record(**memory):
    """The owner's ESP32-S3 16 MB flash, 8 MB octal PSRAM record: 38 39 41 42 45 48 held high, 1 2 5-7 9-11 13 held low."""
    high, low, reserved = {38, 39, 41, 42, 45, 48}, {1, 2, 5, 6, 7, 9, 10, 11, 13}, {19, 20}
    pins = " ".join(f"{g}={'R--' if g in reserved else 'H11' if g in high else 'L00' if g in low else 'F10'}" for g in range(0, 49))
    record = {"v": 4, "chip": "ESP32-S3", "rev": 2, "flash": {"mb": 16}, "psram": {"mb": 8, "mode": "oct", "src": "efuse"}, "pins": pins}
    return {**record, **memory}


def reread(record, readings):
    """The record with some pins' entries replaced: {gpio: "F10:2904,0,1156~5"}."""
    return dict(record, pins=" ".join(f"{entry.split('=')[0]}={readings[entry.split('=')[0]]}" if entry.split("=")[0] in readings else entry
                                      for entry in record["pins"].split(" ")))


def band_pairs(owner):
    """The 7-inch record against itself with the pins it reads under 2900 mV (A) read as F at the other side of the line, and the cases that keep A and F apart."""
    near = reread(owner, {g: f"F10:{mv},0,1160~3" for g, mv in (("1", 2904), ("6", 2903), ("9", 2910), ("14", 2901), ("15", 2902), ("16", 2905))})
    far = reread(owner, {g: "F10:3054,0,1160~3" for g in ("1", "6", "9", "14", "15", "16")})
    analog = reread(owner, {"1": "A10:2896,1500,1156~5"})
    wide = reread(owner, {"1": "A10:2790,0,1156~120"})
    return [("A and F within the band of the 2900 mV line on both sides are one class", (owner, near)),
            ("A against F beyond the band stay different classes", (owner, far)),
            ("an A read analog by its pull-down is not folded into F", (analog, near)),
            ("a pin's own spread widens the band round the line", (wide, near)),
            ("without that spread the same reading is outside the band", (reread(wide, {"1": "A10:2790,0,1156~5"}), near)),
            ("a sample with no millivolts leaves the classes as they are", (owner, reread(near, {g: "F10" for g in ("1", "6", "9", "14", "15", "16")})))]


def console_pins_reserved(con):
    """owner_record() with GPIO 43 and 44 marked reserved and the console fact `con` (the probe's `con` block)."""
    record = owner_record(con=con)
    return reread(record, {"43": "R--", "44": "R--"})


def rank_inputs():
    """The golden v4 S3 and v3 classic, then the S3 inventory with one input changed per case."""
    base = golden_inventory(GOLDEN_S3)
    v = lambda **kw: dict(base, **kw)  # noqa: E731
    return [
        (f"golden {GOLDEN_S3} (v4), its last record (panel driven) and console", base),
        ("golden dev-35984978-esp32-classic (v3): a classic's maps", golden_inventory("dev-35984978-esp32-classic")),
        ("an e-paper answer: parallel maps are cut", golden_inventory(GOLDEN_S3, {"tech": "epaper"})),
        ("the touch bus names one board file: it is tried first and maps disagreeing with it are cut", v(touch_bus={"sda": 11, "scl": 12})),
        ("the named board file's bus is out of this chip's reach: refused, nothing ranked", v(chip="ESP32", touch_bus={"sda": 19, "scl": 45})),
        ("a found backlight keeps only maps that put it there", v(backlight=9)),
        ("a backlight no map uses empties the field, so the filter is backed out", v(backlight=40)),
        ("a pin an answer took rules out every map using it", v(taken=[6])),
        ("on a C3 only spi maps are drivable", v(chip="ESP32-C3")),
        ("on a P4 whose probe reports no bus nothing is drivable: the best off-bus map is named", v(chip="ESP32-P4", draws=[])),
        ("a GT911 on 19/20 puts the reference's map first among equals", v(touch_bus={"sda": 19, "scl": 20})),
        ("the owner's 16 MB flash and 8 MB PSRAM rule out m5dial (8 MB, none) and the C3 board; matching boards go first",
         br.inventory_from_record(owner_record())),
        ("a record of 8 MB flash and no PSRAM matches m5dial: it is ranked, first by evidence",
         br.inventory_from_record(owner_record(flash={"mb": 8}, psram={"mb": None, "mode": "none", "src": "none"}))),
        ("a confirmed GT911 on 19/20 and 4 MB flash: no board file in the corpus declares them, none is offered first",
         br.inventory_from_record(owner_record(flash={"mb": 4}, i2c=[{"sda": 19, "scl": 20, "a": ["5d"]}]))),
        ("GPIO 43 and 44 reserved with no line over UART0: the TRMNL file using 44 is not ruled out, the pin is unmeasured",
         br.inventory_from_record(console_pins_reserved({"u0": False, "usj": True}))),
        ("GPIO 43 and 44 reserved after a line over UART0: a bridge is on them, so the TRMNL file using 44 is ruled out",
         br.inventory_from_record(console_pins_reserved({"u0": True, "usj": False}))),
        ("a record that states neither flash nor PSRAM rules nothing out",
         br.inventory_from_record({k: x for k, x in owner_record().items() if k not in ("flash", "psram")})),
        ("the 7-inch Elecrow (4 MB flash, GT911 on 19/20): candidates declaring other flash or chip drop out, a size boards ship in several is not compared, a confirmed GT911 goes before pin score",
         br.inventory_from_record(json.load(open(os.path.join(VEC, "inputs", "seven_inch_gt911.json"))))),
        ("the owner's WZ2432R024 (4 MB, GPIO 27 lit alone with the CYD's map drawn white): the CYD maps on 21 are ruled out by their backlight and esp32_2432s024, whose file states no flash, is offered",
         owner_inventory("owner_wz2432r024")),
        ("the owner's CrowPanel 3.5 Terminal (i80, data lines 3 4 5 6 47 held low, an FT part at 0x38 on 38/39): a data line held low rules nothing out, dlc35010r is offered first",
         owner_inventory("owner_dlc35010r")),
        ("the owner's CrowPanel 7.0 HMI (4 MB flash, 8 MB PSRAM, a GT911 on 19/20): the answer-key file's own touch pair agrees, dis08070h is offered first",
         owner_inventory("owner_dis08070h")),
        *i2c_answer_inputs(),
        *auxiliary_twin_inputs(),
    ]


def auxiliary_twin_inputs():
    """Twin vectors (MR-51): a corpus map's own pins and the auxiliary pins its entry states held high, every other GPIO free."""
    maps = {entry["id"]: entry for entry in json.load(open(os.path.join(ROOT, "corpus.json")))["candidates"]}

    def held(board_id):
        entry = maps[board_id]
        loaded = {*entry["sig"][:8], *entry["data"][:entry["data_width"]], *entry["aux"]}
        return {"chip": entry["chip"], "pins": {str(gpio): {"state": "held_high" if gpio in loaded else "free", "mv": -1, "mv_up": -1} for gpio in range(49)},
                "taken": [], "touch_bus": None, "i2c": []}
    return [("auxiliary pins: the Waveshare 2.8 (C5) with its stated pin held goes before the map of equal score, decided by aux", held("waveshare_esp32_touch_lcd_2_8")),
            ("auxiliary pins: the 7-inch Sunton with its SD card's pins held enters the shortlist ahead of its pin twin esp32_8048s070, which states none", held("esp32_8048s070c"))]


@functools.cache
def layout_attributes():
    """The catalogue's attributes by corpus id (the library lists a corpus board as `corpus:<id>`); the cases of layouts.json run against exactly these."""
    return {entry["id"].split(":")[-1]: entry["attrs"] for entry in json.load(open(os.path.join(ROOT, "library.json")))["catalogue"] if entry.get("attrs")}


def layout_inputs():
    """rank_layouts() on the owner's CrowPanel 1.28 (ESP32-S3, 16 MB flash, 8 MB PSRAM: in no corpus file; inputs/crowpanel_128.json), with the answers it gave and without."""
    crowpanel = br.inventory_from_record(json.load(open(os.path.join(VEC, "inputs", "crowpanel_128.json")))["record"])
    given = lambda inventory=crowpanel, **changes: {"inventory": inventory, "answers": {}, **changes}  # noqa: E731
    return [
        ("the CrowPanel 1.28 with no answer: layouts by loaded pins, the 8 MB board files among them", given()),
        ("round, colour and 1.28 answered: the round 1.28 layouts go first", given(answers={"shape": "round", "tech": "colour", "diagonal": "1.28"})),
        ("a wrong 4.3 answer only reorders: nothing is removed", given(answers={"diagonal": "4.3"})),
        ("an e-paper answer removes the layouts known to be colour", given(answers={"tech": "epaper"})),
        ("an excluded board and its aliases are left out", given(exclude=["lilygo_t_display_s3", "tft_espi_setup206_lilygo_t_display_s3"])),
        ("at most the limit", given(limit=3)),
        ("on a C3 only spi layouts of a C3 or of no stated chip", given(br.inventory_from_record(owner_record(chip="ESP32-C3")))),
        ("on a P4 whose probe reports no bus nothing is drivable", given(dict(br.inventory_from_record(owner_record(chip="ESP32-P4")), draws=[]))),
        ("a layout never rests on a reserved console pin", given(br.inventory_from_record(console_pins_reserved({"u0": False, "usj": True})))),
    ]


def confidence_inputs():
    """Every rank_inputs() case, named as rank.json names it (the owner field units among them), and one perfect match."""
    names = [name for name, _ in rank_inputs()]
    return [(name, {"rank": name}) for name in names] + [
        ("a perfect match is high whatever the shortlist says", {"rank": next(name for name in names if name.startswith("the owner's 16 MB")), "perfect": True})]


def owner_inventory(stem):
    """An owner's record and probe lines (inputs/<stem>.json), as a session trace exported them."""
    export = json.load(open(os.path.join(VEC, "inputs", f"{stem}.json")))
    return br.inventory_from_record(export["record"], None, export["lines"])


def lamp_inventory_inputs():
    """Probe lamp lines alone: the backlight pin only a white trial of one map found alone gives the inventory."""
    def lamp(asked, answer, map_id="cyd", **more):
        return {"t": "lamp", "map": map_id, "pwr": "", "asked": asked, "drove": [], "white": True, "answer": answer, "failed": [], "hold_ms": 20000, "ignored": "", **more}
    dark_map = lamp("", "dark")
    return [("a lamp trial: dark with the map alone, lit with a group, lit with its half, lit with the pin alone, dark with the other", {"lines": [dark_map, lamp("23:1,27:1,4:1,16:1", "lit"), lamp("23:1,27:1", "lit"), lamp("23:1", "dark"), lamp("27:1", "lit")]}),
            ("a lit group not yet narrowed to one pin has found nothing", {"lines": [dark_map, lamp("23:1,27:1,4:1,16:1", "lit"), lamp("23:1,27:1", "lit")]}),
            ("the map lit with nothing driven is its own lamp: no pin found", {"lines": [lamp("", "lit"), lamp("27:1", "lit")]}),
            ("a map that did not come up white found nothing", {"lines": [dark_map, lamp("27:1", "lit"), lamp("", "failed", white="failed")]}),
            ("a trial nobody answered is not dark", {"lines": [lamp("", None), lamp("27:1", "lit")]}),
            ("the first map found nothing, the second found GPIO 5", {"lines": [dark_map, lamp("27:1", "dark"), lamp("", "dark", map_id="other"), lamp("5:1", "lit", map_id="other")]}),
            ("a pin lit alone held low is found as well: the ranker compares the pin", {"lines": [dark_map, lamp("23:0,27:0", "lit"), lamp("27:0", "lit"), lamp("23:0", "dark")]}),
            ("a group that stays lit while it blinks found nothing", {"lines": [dark_map, lamp("23:1,27:1", "steady")]}),
            ("the answers contradict each other: the pin the half cleared is not found", {"lines": [dark_map, lamp("5:1,6:1", "lit"), lamp("5:1", "dark"), lamp("6:1", "dark")]})]


def i2c_answer_inputs():
    """What an I2C answer is (i2c_parts.json), judged against the board files: the NM-EPD-420 session's codec and 0x38, and the touch cases."""
    def scan(sda, scl, confirmed=None, acknowledged=None):
        return {"t": "i2cscan", "sda": sda, "scl": scl, "outcome": "ok", "confirmed": confirmed or {}, "acked_only": acknowledged or []}
    ours = lambda *lines, **memory: br.inventory_from_record(owner_record(**memory), None, list(lines))  # noqa: E731
    no_psram = {"flash": {"mb": 8}, "psram": {"mb": None, "mode": "none", "src": "none"}}
    freed = owner_record()["pins"].replace("19=R-- 20=R--", "19=F10 20=F10")
    return [
        ("the NM-EPD-420 session: a codec (0x18 id 83) and 0x38 on its declared 39/38 are no touch part, nm-epd-420 is offered and agrees on i2c",
         ours(scan(39, 38, {"0x18": "83"}, ["0x38"]))),
        ("a codec and 0x38 on a pair no board file declares: no touch part, nothing contradicts nm-epd-420, nothing agrees",
         ours(scan(8, 9, {"0x18": "83"}, ["0x38"]))),
        ("0x38 reading the FocalTech id 11 on 39/38 is a touch part: nm-epd-420 declares an AHT20 there and is ruled out by that identity read",
         ours(scan(39, 38, {"0x38": "11"}))),
        ("0x38 acked only on an undeclared pair is neither touch nor contradiction",
         ours(scan(8, 9, acknowledged=["0x38"]))),
        ("a GT911 on 19/20 with matching flash: the boards that put touch on another pair are ruled out by i2c, a file that states no touch pair is not",
         ours(scan(19, 20, {"0x5d": "911"}), pins=freed)),
        ("a FocalTech id on m5dial's declared pair 11/12: m5dial agrees on i2c", ours(scan(11, 12, {"0x38": "11"}), **no_psram)),
        ("0x38 acked only on m5dial's declared pair: it agrees through the device the file declares there", ours(scan(11, 12, acknowledged=["0x38"]), **no_psram)),
    ]


def i2c_address_case(case):
    """agreement/1's i2c verdict for scans against one board file, with address rarity taken from the other boards' declared devices."""
    got = br.agreement(dict(case["inventory"], i2c=case["scans"]), case["file"], None, br.address_rarity(case["boards"]))
    return {"i2c": got["aspects"]["i2c"], "i2c_weight": got["i2c_weight"], **({"i2c_seen": got["i2c_seen"]} if got["i2c_seen"] else {}),
            "contradictions": [contradiction["why"] for contradiction in got["contradictions"]]}


def i2c_address_inputs():
    """An answered address as evidence for a board file that declares a device there: rarity weight, completeness, identity class."""
    declare = lambda *pairs: [{"sda": 39, "scl": 38, "addr": address, "part": part} for address, part in pairs]  # noqa: E731
    others = [{"i2c": declare(("38", "AHT20"))}] * 2 + [{"i2c": declare(("38", "FT6236"))}, {"i2c": declare(("18", "ES8311"))}, {}] + [{"i2c": declare(("5d", "GT911"))}] * 4
    crowded = [{"i2c": declare(("38", "AHT20"))}] * 5 + [{"i2c": declare(("5d", "GT911"))}] * 3 + [{}]
    scan = lambda a, ident=None, pair=(39, 38): {"sda": pair[0], "scl": pair[1], "outcome": "ok", "a": a, "id": ident or {}, "source": "i2cscan", "tried": []}  # noqa: E731
    measured = {"chip": None, "pins": {"38": {"state": "free"}, "39": {"state": "free"}}}
    nm = {"touch": [-1, -1, -1, -1], "i2c": declare(("18", "ES8311"), ("38", "AHT20"))}
    complete = dict(nm, i2c_complete=True)
    focaltech = {"touch": [39, 38, -1, -1], "i2c": declare(("38", "FT6236/FT5x06"))}
    goodix = {"touch": [39, 38, -1, -1], "i2c": declare(("5d", "GT911"))}
    case = lambda name, scans, file, boards=others: (name, {"inventory": measured, "scans": scans, "file": file, "boards": boards})  # noqa: E731
    dense = lambda seen, pair=(39, 38): {"sda": pair[0], "scl": pair[1], "outcome": "implausible", "a": [], "id": {}, "source": "i2cscan", "tried": [], "seen": seen}  # noqa: E731
    system = {"touch": [39, 38, -1, -1], "i2c": declare(("10", "ES8388"), ("43", "PI4IOE5V6408"), ("44", "PI4IOE5V6408"), ("55", "ST7123"))}
    return [
        case("a dense bus lists three of the four parts the file declares on its pair: weak agreement at weight 1", [dense(["10", "36", "43", "44", "68"])], system),
        case("the same bus listing only two of them says nothing", [dense(["10", "36", "43", "68"])], system),
        case("a dense bus on another pair says nothing", [dense(["10", "43", "44", "55"], (8, 9))], system),
        case("a dense bus never contradicts a complete file, whatever it lists", [dense(["10", "43", "44", "7f"])], dict(system, i2c_complete=True)),
        case("a dense bus beside an ok scan that answered a declared part: the ok scan decides, the list adds nothing", [dense(["10", "43", "44", "55"]), scan(["10"])], system),
        case("0x38 acked on the pair the file declares an AHT20 on: agrees, 0x38 is declared by 3 of the 8 boards that declare I2C", [scan(["38"])], nm),
        case("the same address declared by 5 of 8 boards weighs least", [scan(["38"])], nm, crowded),
        case("0x18 declared by one board of 8 weighs most", [scan(["18"])], nm),
        case("the rarest of the answered addresses sets the weight", [scan(["18", "38"])], nm),
        case("an address the file does not declare on the pair, list not complete: unknown", [scan(["3b"])], nm),
        case("the same address with the file marked complete: a contradiction", [scan(["3b"])], complete),
        case("a complete file whose declared parts answer: agrees, silence of a declared part is no contradiction", [scan(["18"])], complete),
        case("a complete file and an answer on a pair it declares nothing on: unknown", [scan(["3b"], pair=(8, 9))], complete),
        case("a file that declares no I2C device: unknown", [scan(["38"])], {"touch": [-1, -1, -1, -1]}),
        case("a failed scan says nothing", [dict(scan(["38"]), outcome="stuck")], nm),
        case("a declared touch part and 0x38 without an identity: agrees by address", [scan(["38"])], focaltech),
        case("a declared touch part and the FocalTech id: agrees", [scan(["38"], {"38": "11"})], focaltech),
        case("a declared touch part and 0x38 named CH422G: an expander, a contradiction", [scan(["38"], {"38": "CH422G"})], focaltech),
        case("a declared AHT20 and 0x38 reading the FocalTech id: a touch part the file does not declare", [scan(["38"], {"38": "11"})], nm),
        case("a declared GT911 at 0x5d answered at 0x14: the same part, agrees", [scan(["14"], {"14": "911"})], dict(goodix, i2c_complete=True)),
    ]


def i2c_class_inputs():
    """Address and identity pairs: one per class, and the addresses a touch part shares with another part."""
    return [("a GT911 address alone", "5d", None), ("a GT911 with its product id", "14", "911"), ("0x38 reading the FocalTech id", "38", "11"),
            ("0x38 with no identity: FT touch or AHT20 or an expander", "38", None), ("0x38 named by the CH422G identity", "38", "CH422G"),
            ("0x38 reading another byte names nothing", "38", "18"), ("the ES8311 with its chip id", "18", "83"), ("0x18 alone: a codec or an expander", "18", None),
            ("a PCA9554 expander by its defaults", "20", "PCA9554 defaults"), ("a CST816 chip id", "15", "b5"), ("a CST328", "1a", None),
            ("0x24 is a TT21100 or a CH422G", "24", None), ("0x3b is an AXS15231 or an expander", "3b", None), ("an RTC", "51", None),
            ("the other RTC", "68", None), ("an address no part uses", "77", None)]


def memory_rank_inputs():
    """A record of 4 MB flash and 8 MB PSRAM against two maps whose files declare 16 MB: a size disagreement demotes before pin score, and rules out only a fixed module with a cited source."""
    def candidate(name, signals, **file):
        return {"id": name, "aliases": "", "controller": "ST7701", "bus": "spi", "w": 480, "h": 480, "sig": signals, "data": [], "data_width": 0, **file}
    loaded, spare = [1, 2, -1, -1, 3, -1, -1, -1], [10, 11, -1, -1, 12, -1, -1, -1]
    pins = {str(g): {"state": "held_high" if g < 4 else "free"} for g in (1, 2, 3, 10, 11, 12)}
    inv = {"chip": "ESP32-S3", "flash_mb": 4, "psram_mb": 8, "pins": pins, "taken": [], "touch_bus": {"sda": -1, "scl": -1}}
    rival = lambda sig: candidate("b_rival", sig, chip="ESP32-S3")  # noqa: E731
    corpus = lambda truth, sig=loaded, other=loaded: {"boards": [], "candidates": [candidate("a_truth", sig, chip="ESP32-S3", **truth), rival(other)], "refs": []}  # noqa: E731
    fixed = lambda source: {"module": {"fixed": True, **({"source": source} if source else {})}}  # noqa: E731
    stated = {"boards": [], "candidates": [candidate("a_truth", loaded, chip="ESP32-S3"), candidate("b_rival", spare, chip="ESP32-S3", flash_mb=4, psram_mb=8)], "refs": []}
    return [("4 MB measured against a 16 MB declaration keeps the board and ranks it behind one that states no size, whatever the pin score", inv, corpus({"flash_mb": 16}, loaded, spare)),
            ("the same disagreement on equal pin score ranks the board behind one that states no size", inv, corpus({"flash_mb": 16})),
            ("a PSRAM size disagreement demotes the same way", inv, corpus({"psram_mb": 16})),
            ("a map that states no size keeps its higher pin score over one that states the measured sizes", inv, stated),
            ("a fixed module with a datasheet source rules the board out on flash", inv, corpus({"flash_mb": 16, **fixed("datasheet")})),
            ("a fixed module with a shop source rules the board out on PSRAM", inv, corpus({"psram_mb": 16, **fixed("shop")})),
            ("a fixed module without a source does not rule the board out", inv, corpus({"flash_mb": 16, **fixed(None)})),
            ("a fixed module sourced from our own scans does not rule the board out", inv, corpus({"flash_mb": 16, **fixed("scan")})),
            ("a module not marked fixed with a datasheet source does not rule the board out", inv, corpus({"flash_mb": 16, "module": {"fixed": False, "source": "datasheet"}}))]


def small_rank_inputs():
    """Two spi maps, the one a reference gives a GT911 on 19/20 unloaded and the other loaded, ranked after scans that confirm that GT911 or not."""
    candidate = lambda name, signals: {"id": name, "aliases": "", "controller": "ST7789", "bus": "spi", "w": 240, "h": 320, "sig": signals, "data": [], "data_width": 0}  # noqa: E731
    corpus = {"boards": [], "candidates": [candidate("confirmed", [10, 11, -1, -1, 12, -1, -1, -1]), candidate("loaded", [1, 2, -1, -1, 3, -1, -1, -1])],
              "refs": [{"id": "confirmed", "aliases": "", "mcu": "ESP32-S3", "touch": "GT911", "sda": 19, "scl": 20}]}
    pins = {str(g): {"state": "held_high" if g < 4 else "free"} for g in (1, 2, 3, 10, 11, 12)}

    def scanned(outcome="ok", a=("5d",), pair=(19, 20)):
        return {"chip": "ESP32-S3", "pins": pins, "taken": [], "touch_bus": {"sda": 19, "scl": 20},
                "i2c": [{"sda": pair[0], "scl": pair[1], "outcome": outcome, "a": list(a), "id": {}, "source": "i2cscan", "tried": []}]}
    aliased = dict(corpus, refs=[dict(corpus["refs"][0], id="other", aliases="confirmed")])
    focal = dict(corpus, refs=[dict(corpus["refs"][0], touch="FT6336")])

    def read_as(identity):
        found = scanned(a=("38",))
        found["i2c"][0]["id"] = {"38": identity} if identity else {}
        return found
    return [("a GT911 answered at 5d on the pair the reference gives it: that map goes before the one of higher pin score", scanned(), corpus),
            ("the other GT911 address confirms too", scanned(a=("14",)), corpus),
            ("another family's address on the pair confirms nothing", scanned(a=("38",)), corpus),
            ("a scan that did not complete confirms nothing", scanned(outcome="clamped"), corpus),
            ("the part answered on another pair confirms nothing", scanned(pair=(8, 18)), corpus),
            ("a reference names a candidate by an alias too", scanned(), aliased),
            ("an address touch shares with other parts is confirmed by the touch identity read there", read_as("11"), focal),
            ("the same address without an identity read confirms nothing", read_as(None), focal),
            ("an address a register read named an expander confirms nothing", read_as("CH422G"), focal),
            *memory_rank_inputs(), *stated_i2c_inputs(), *auxiliary_inputs(), *p4_inputs()]


def p4_inputs():
    """MR-55: a P4 board is offered on its chip and I2C answers although the probe cannot drive its bus, marked not drivable; the Tab5's facts and a second DSI board."""
    def part(address, name, sda=31, scl=32):
        return {"sda": sda, "scl": scl, "addr": address, "part": name}
    blank = [-1] * 16
    tab5 = {"id": "m5stack-tab5", "aliases": "m5stack_tab5, m5stack_tab5_v2", "controller": "ST7123", "bus": "dsi", "w": 720, "h": 1280, "sig": [-1, 22, -1, -1, -1, -1, -1, -1],
            "data": blank, "data_width": 0, "touch": [31, 32, 23, -1], "chip": "ESP32-P4", "flash_mb": 16, "psram_mb": 32,
            "i2c": [part("43", "PI4IOE5V6408"), part("44", "PI4IOE5V6408"), part("10", "ES8388"), part("40", "ES7210"), part("68", "BMI270"), part("32", "RX8130"), part("55", "ST7123")]}
    seven = {"id": "waveshare-p4-7b", "aliases": "", "controller": "EK79007", "bus": "dsi", "w": 1024, "h": 600, "sig": [33, 32, -1, -1, -1, -1, -1, -1], "data": blank, "data_width": 0,
             "touch": [7, 8, -1, -1], "chip": "ESP32-P4", "flash_mb": 16, "psram_mb": 32, "i2c": [part("5d", "GT911", 7, 8)]}
    corpus = {"boards": [tab5, seven], "candidates": [tab5, seven], "refs": []}
    pins = {str(gpio): {"state": "free"} for gpio in (7, 8, 22, 23, 31, 32, 33)}

    def scanned(addresses, pair=(31, 32), chip="ESP32-P4"):
        scans = [{"sda": pair[0], "scl": pair[1], "outcome": "ok", "a": list(addresses), "id": {}, "source": "i2cscan", "tried": []}] if addresses else []
        return {"chip": chip, "flash_mb": 16, "psram_mb": 32, "pins": pins, "taken": [], "touch_bus": {"sda": pair[0], "scl": pair[1]} if addresses else {"sda": -1, "scl": -1}, "i2c": scans, "draws": []}
    def dense(seen):
        scan = {"sda": 31, "scl": 32, "outcome": "implausible", "a": [], "id": {}, "source": "i2cscan", "tried": [], **({"seen": seen} if seen else {})}
        return dict(scanned([]), i2c=[scan], touch_bus=None)   # the touch bus is null while no scan names a touch part
    return [("a P4 with the Tab5's parts answering on 31/32: the Tab5 is offered first, marked not drivable", scanned(["43", "44", "10", "40", "68", "32", "55"]), corpus),
            ("a P4 with three of the Tab5's parts on 31/32: offered the same", scanned(["43", "44", "10"]), corpus),
            ("a P4 with no I2C answer offers no board: the best map out of the probe's reach is named", scanned([]), corpus),
            ("a GT911 on 7/8 of a P4: the board declaring it is offered, not the Tab5", scanned(["5d"], (7, 8)), corpus),
            ("the Tab5's parts on an S3 offer nothing: only a chip the probe cannot drive is offered on I2C answers", scanned(["43", "44", "10", "40", "68", "32", "55"], chip="ESP32-S3"), corpus),
            ("a dense 31/32 bus the probe called implausible lists the Tab5's parts and a camera: the Tab5 is offered first on the weak list, marked not drivable",
             dense(["10", "32", "36", "40", "41", "43", "44", "55", "68"]), corpus),
            ("a dense P4 bus listing only two of the Tab5's parts offers no board", dense(["10", "36", "43", "7f"]), corpus),
            ("a dense P4 bus that listed no address, as the probe reported it before, offers no board", dense([]), corpus),
            ("a P4 whose probe reports drawing on dsi: the Tab5 is offered first with no probe_draws mark (HW-153)", dict(scanned(["43", "44", "10", "40", "68", "32", "55"]), draws=["dsi"]), corpus)]


def auxiliary_inputs():
    """Two maps on the same pins, a button or battery pin stated for one or both (MR-51): agreement only, a tie-break after memory_off and score."""
    candidate = lambda name, signals, aux=None: {"id": name, "aliases": "", "controller": "ST7789", "bus": "spi", "w": 240, "h": 320, "sig": signals, "data": [], "data_width": 0,  # noqa: E731
                                                 **({"aux": aux} if aux else {})}
    twin = [1, 2, -1, -1, 3, -1, -1, -1]
    states = {1: "held_high", 2: "held_high", 3: "held_high", 4: "held_high", 5: "held_high", 6: "free", 7: "analog", 8: "held_low"}

    def ranked(*maps):
        return {"chip": "ESP32-S3", "pins": {str(gpio): {"state": state} for gpio, state in states.items()}, "taken": [], "touch_bus": None, "i2c": []}, {"boards": [], "refs": [], "candidates": list(maps)}
    return [("auxiliary pins: of two maps on the same pins, the one whose stated button reads held high goes first", *ranked(candidate("a_free", twin, [6]), candidate("b_held", twin, [5]))),
            ("auxiliary pins: a map that states none is unknown, never ruled out, and goes after the one that agrees", *ranked(candidate("a_silent", twin), candidate("b_held", twin, [5]))),
            ("auxiliary pins: a stated button read free is unknown, never a contradiction", *ranked(candidate("a_silent", twin), candidate("b_free", twin, [6]))),
            ("auxiliary pins: a battery divider read analog agrees, more agreeing pins first", *ranked(candidate("a_one", twin, [7]), candidate("b_two", twin, [5, 7]))),
            ("auxiliary pins: a stated pin held low says nothing, as a ground or a panel's data line reads low too", *ranked(candidate("a_silent", twin), candidate("b_low", twin, [8]))),
            ("auxiliary pins: a stated pin that is the map's own display pin, a shared SD bus, says nothing", *ranked(candidate("a_silent", twin), candidate("b_shared", twin, [1, 2]))),
            ("auxiliary pins: never outweigh a pin, a map of higher score goes first", *ranked(candidate("a_held", twin, [5]), candidate("b_scored", [1, 2, -1, -1, 3, 4, -1, -1])))]


def stated_i2c_inputs():
    """An I2C pair with a device on it selects the maps that state it: a stated part read by its id leads, pin-inventory files included, a stated pair alone
    goes before maps silent on I2C, a map stating another touch pair is ruled out, and a map stating nothing is unknown, never ruled out."""
    candidate = lambda name, signals, **stated: {"id": name, "aliases": "", "controller": "ST7789", "bus": "spi", "w": 240, "h": 320, "sig": signals, "data": [], "data_width": 0, **stated}  # noqa: E731
    gt911 = lambda sda, scl: {"touch": [sda, scl, -1, -1], "i2c": [{"sda": sda, "scl": scl, "addr": "5d", "part": "GT911"}]}  # noqa: E731
    silent_file = candidate("file_silent", [1, 2, -1, -1, 3, -1, -1, -1], touch=[-1, -1, -1, -1])
    touch_corpus = {"boards": [silent_file], "refs": [], "candidates": [silent_file, candidate("silent", [1, 2, -1, -1, 3, 4, -1, -1]), candidate("stated", [10, 11, -1, -1, 12, -1, -1, -1], **gt911(19, 20)),
                    candidate("pair_only", [13, 14, -1, -1, 15, -1, -1, -1], touch=[19, 20, -1, -1]), candidate("other_pair", [16, 17, -1, -1, 18, -1, -1, -1], **gt911(8, 9))]}
    expanders = [{"sda": 21, "scl": 22, "addr": "18", "part": "PCA9557"}, {"sda": 21, "scl": 22, "addr": "20", "part": "TCA9554"}]
    device_corpus = {"boards": [], "refs": [], "candidates": [candidate("silent", [1, 2, -1, -1, 3, 4, -1, -1]), candidate("expanders", [10, 11, -1, -1, 12, -1, -1, -1], i2c=expanders),
                     candidate("expanders_elsewhere", [13, 14, -1, -1, 15, -1, -1, -1], i2c=[dict(device, sda=4, scl=5) for device in expanders])]}
    pins = {str(gpio): {"state": "held_high" if gpio < 5 else "free"} for gpio in (1, 2, 3, 4, 8, 9, *range(10, 23))}

    def scanned(pair, answered, identities=None):
        return {"chip": "ESP32-S3", "pins": pins, "taken": [], "touch_bus": {"sda": pair[0], "scl": pair[1]} if any(address in ("5d", "38") for address in answered) else None,
                "i2c": [{"sda": pair[0], "scl": pair[1], "outcome": "ok", "a": list(answered), "id": identities or {}, "source": "i2cscan", "tried": []}]}
    return [("a GT911 read by its id on the pair a map states it on leads, the pair alone comes next, maps silent on I2C stay and another stated pair is ruled out",
             scanned((19, 20), ["5d"], {"5d": "911"}), touch_corpus),
            ("the same GT911 answered without an identity read still confirms the stated part", scanned((19, 20), ["5d"]), touch_corpus),
            ("a FocalTech part read on the stated pair: the pair agrees, the stated GT911 confirms nothing", scanned((19, 20), ["38"], {"38": "11"}), touch_corpus),
            ("an expander at 0x18 and a TCA9554 by its defaults at 0x20 on the pair a map states them on: it agrees and leads; stated elsewhere is unknown",
             scanned((21, 22), ["18", "20"], {"20": "TCA9554 defaults"}), device_corpus)]


def exclude_inputs():
    """Two maps and a reference for one of them: ids left out with `exclude`, by id or by an alias an entry lists, take the reference with them."""
    candidate = lambda name, signals, aliases="": {"id": name, "aliases": aliases, "controller": "ST7789", "bus": "spi", "w": 240, "h": 320, "sig": signals, "data": [], "data_width": 0}  # noqa: E731
    corpus = {"boards": [], "candidates": [candidate("confirmed", [10, 11, -1, -1, 12, -1, -1, -1], "twin, board file"), candidate("loaded", [1, 2, -1, -1, 3, -1, -1, -1])],
              "refs": [{"id": "confirmed", "aliases": "", "mcu": "ESP32-S3", "touch": "GT911", "sda": 19, "scl": 20}]}
    pins = {str(g): {"state": "held_high" if g < 4 else "free"} for g in (1, 2, 3, 10, 11, 12)}
    inv = {"chip": "ESP32-S3", "pins": pins, "taken": [], "touch_bus": {"sda": 19, "scl": 20}, "i2c": [{"sda": 19, "scl": 20, "outcome": "ok", "a": ["5d"], "id": {}, "source": "i2cscan", "tried": []}]}
    return [("an id in exclude leaves its map out and the other is offered", inv, corpus, ["confirmed"]),
            ("an alias a map lists is excluded by the same id", inv, corpus, ["twin"]),
            ("an id no entry has leaves the corpus as it is", inv, corpus, ["nothing"]),
            ("every map excluded: nothing is offered", inv, corpus, ["confirmed", "loaded"])]


def line_inputs():
    """Lines whose pins land on straps (driven like any pin), native USB, inputs and an unknown bus, each with the chip and console it is judged on."""
    tds3 = "id=t ctrl=ST7789 bus=i80 w=170 h=320 dw=8 sig=8,9,7,6,5,38,-1 data=39,40,41,42,45,46,47,48"
    usj = {"u0": False, "usj": True}
    cases = [("T-Display-S3: data on straps 45 and 46 is driven like any pin", tds3, "ESP32-S3", usj),
             ("the backlight on GPIO0 is driven like any pin", tds3.replace("5,38,-1", "5,0,-1"), "ESP32-S3", usj),
             ("spi: MISO and BUSY on straps are read, not driven", "id=s bus=spi sig=12,11,3,10,9,8,7,0", "ESP32-S3", None),
             ("spi: touch on native USB while it is in use", "id=s bus=spi sig=12,11,-1,10,9,8,7 tsda=19 tscl=20 tirq=0 trst=46", "ESP32-S3", usj),
             ("the same touch pins with UART0 as console", "id=s bus=spi sig=12,11,-1,10,9,8,7 tsda=19 tscl=20 tirq=0 trst=46", "ESP32-S3", {"u0": True, "usj": False}),
             ("keys are read: GPIO0 as the boot key", "id=k bus=spi sig=12,11,-1,10,9,8,7 keys=0,14", "ESP32-S3", None),
             ("rgb with ispi, data past dw left out", "id=r bus=rgb dw=2 sig=18,17,16,21,38 data=4,0,45,46 ispi=39,48,47", "ESP32-S3", None),
             ("ESP32: the flash-voltage strap is driven like any pin", "id=e bus=spi sig=14,13,12,15,2,-1,21", "ESP32", None),
             ("an unknown bus names its slots", "id=q bus=qspi sig=0x9,10,-1,3 expbus=8,46", "ESP32-S3", None),
             ("a chip without a table", "id=c bus=spi sig=0,1,2,3,4,5,6", "ESP32-H2", None),
             ("pwr= drives its pins: one on a strap is no risk (HW-83)", "id=p bus=i80 sig=8,9,7,6,5,38 pwr=15:1,0:1", "ESP32-S3", None),
             ("bsense= reads its pins in their fact's slot, current_sign names none (HW-183)", "id=b bus=spi sig=12,11,-1,10,9,8,7 bsense=current_sign,14:1,0:0", "ESP32-S3", None),
             ("part= reads its interrupt and drives its own bus pair, none on the touch pair (HW-172)",
              "id=n bus=spi sig=12,11,-1,10,9,8,7 part=rx8130:touch:0x32:4,veml7700:19.20:0x10:-", "ESP32-S3", {"u0": True, "usj": False})]
    return [(n, bs.parse_line(line)["fields"], chip, con) for n, line, chip, con in cases]


def rail_inputs():
    """The golden S3 inventory with a predicted touch pair, step by step in the records the probe writes (rail/2)."""
    inv = golden_inventory(GOLDEN_S3, driven=False)
    # The golden S3 holds no safe pin high and its GPIO 5 is analog: 38 held by a pull-up and 5 free, as the owner's board read them.
    reset_pins = dict(inv["pins"], **{"5": inv["pins"]["1"], "38": {"state": "held_high", "mv": -1, "mv_up": -1}})
    base = {"chip": "ESP32-S3", "con": {"usj": True}, "pins": inv["pins"], "display": [39, 40, 41, 42], "lines": []}
    pair = {"t": "i2cscan", "sda": 8, "scl": 18, "outcome": "clamped", "sda_mv": 640, "scl_mv": 700}
    high = {"t": "i2cscan", "sda": 8, "scl": 18, "outcome": "ok", "sda_mv": 3100, "scl_mv": 3100, "confirmed": {}, "acked_only": []}
    expander = {"t": "i2cscan", "sda": 1, "scl": 2, "outcome": "ok", "confirmed": {"0x20": "PCA9554 defaults"}, "acked_only": []}

    def step(test, kept):
        asked = ",".join(f"{c['gpio']}:{c['level']}" for c in test["pins"])
        return {"t": "step", "group": "test", "asked": asked, "pairs": [[8, 18]], "kept_before": [-1], "kept_during": [kept]}

    def switched(pin, kept):
        return {"t": "expander_step", "addr": "0x20", "chip": "PCA9554", "pin": pin, "level": 1, "pairs": [[8, 18]],
                "kept_before": [-1], "kept_during": [kept]}
    first = bl.rail_step(dict(base, lines=[pair]))["test"]
    lost = step(first, -1)
    second = bl.rail_step(dict(base, lines=[pair, lost]))["test"]
    won = step(second, 1)
    narrow = bl.rail_step(dict(base, lines=[pair, lost, won]))["test"]
    one = step({"pins": narrow["pins"][:1]}, 1)
    lines = ["id=a exp=TCA9554 expa=32 expbus=1,2 expio=-1,2,3,1", "id=b exp=PCA9554 expbus=1,2 expio=0,-1,3,-1"]
    c = lambda **kw: dict(base, **kw)  # noqa: E731
    return [
        ("nothing read yet", c()),
        ("a device answers: done", c(lines=[dict(high, confirmed={"0x5D": "9110"})])),
        ("an expander alone is not a touch controller", c(lines=[dict(high, confirmed={"0x20": "PCA9554 defaults"})])),
        ("a clamped pair: halve the safe pins, at most eight, USB, the display bus and stiff pins left out", c(lines=[pair])),
        ("the first half did not raise it: the next", c(lines=[pair, lost])),
        ("a group raised it: halve inside the group", c(lines=[pair, lost, won])),
        ("one pin raised it: found", c(lines=[pair, lost, won, one])),
        ("a learned enable goes first", c(lines=[pair], learned=[{"gpio": 47, "level": 1}])),
        ("a board file's power enable goes first", c(lines=[pair], power_enable=[{"gpio": 21, "level": 0, "board": "x"}])),
        ("a named enable on a strap goes first like any other", c(lines=[pair], power_enable=[{"gpio": 45, "level": 1}])),
        ("high and silent with a known reset: pulse it with INT low", c(lines=[high], pins=reset_pins, touch=[{"sda": 8, "scl": 18, "rst": 2, "int": 5}])),
        ("the named reset did not answer: the safe pins next", c(lines=[high, {"t": "touch_reset", "rst": 2, "int": 5, "sda": 8, "scl": 18, "kept": 0}], pins=reset_pins,
                                                                   touch=[{"sda": 8, "scl": 18, "rst": 2, "int": 5}])),
        ("a reset brought it up: found", c(lines=[high, {"t": "touch_reset", "rst": 2, "int": 5, "sda": 8, "scl": 18, "kept": 1}])),
        ("high and silent, no reset named: the safe pins one at a time", c(lines=[high], pins=reset_pins)),
        ("an expander on a found bus: its pins first, the catalogue's power and reset roles first", c(lines=[pair, expander], setup_lines=lines)),
        ("that pin did not raise it: the next", c(lines=[pair, expander, switched(3, -1)], setup_lines=lines)),
        ("a latch pin is skipped", c(lines=[pair, expander, {"t": "expander", "blacklisted": "0x20:3"}], setup_lines=lines)),
        ("an expander pin raised it: found", c(lines=[pair, expander, switched(3, -1), switched(1, 1)], setup_lines=lines)),
        ("every expander pin tried: back to the GPIOs", c(lines=[pair, expander] + [switched(pin, -1) for pin in range(8)])),
    ]


def device_inputs():
    """Recorded probe lines and corpus boards (vectors/inputs/device.json), and the cases each I2C rule is named after."""
    d = json.load(open(os.path.join(VEC, "inputs", "device.json")))
    board = {b["id"]: b for b in d["boards"]}
    s3 = [b for b in d["boards"] if b.get("mcu") == "ESP32-S3"]

    def scan(sda, scl, outcome="ok", confirmed=None, acked=None, **extra):
        return dict({"t": "i2cscan", "sda": sda, "scl": scl, "outcome": outcome, "sda_mv": 3100, "scl_mv": 3100,
                     "recovered": False, "confirmed": confirmed or {}, "acked_only": acked or []}, **extra)
    gt911 = scan(19, 20, confirmed={"0x14": "911"})
    ft = scan(19, 20, acked=["0x38"])
    cst = scan(33, 32, confirmed={"0x15": "b5"})
    silent_tds3 = scan(18, 17)
    reset_tds3 = {"t": "touch_reset", "rst": 21, "int": 16, "sda": 18, "scl": 17, "kept": 0}
    ch422g = scan(8, 9, confirmed={"0x23": "CH422G", "0x24": "CH422G", "0x26": "CH422G", "0x38": "CH422G"})
    cores3 = scan(12, 11, confirmed={"0x58": "AW9523"}, acked=["0x34", "0x38", "0x51"])
    record = {"i2c": [{"sda": 19, "scl": 45, "a": ["14", "5d"]}]}
    cases = [
        ("the 4827S043 run's stage-2 GT911 on 19/20", d["run_4827s043"], None, s3),
        ("DEV session 740c506e (QEMU): every pair stuck low, nothing is evidence", d["dev_740c506e"], None, s3),
        ("a GT911 at 0x14 with its id read: the 0x5D boards agree", [gt911], None, s3),
        ("an FT part at 0x38 on 19/20: another touch part on the GT911 boards' pair", [ft], None, s3),
        ("a CST816 on 33/32: the capacitive variant agrees, the resistive one has SPI touch", [cst], None,
         [board["esp32_2432s024c"], board["esp32_2432s024r"], board["esp32_2432s024"]]),
        ("the T-Display-S3's pair high and silent: its reset may still wake it", [silent_tds3], None, [board["lilygo_t_display_s3"], board["m5dial"]]),
        ("silent after its reset and supply were tried: weak evidence against", [{"t": "step", "group": "test", "asked": "15:1", "pairs": [[18, 17]],
                                                                                  "kept_before": [-1], "kept_during": [-1]}, reset_tds3, silent_tds3], None,
         [board["lilygo_t_display_s3"]]),
        ("a CH422G alone on 8/9 with the GT911 asleep: unknown, not against", [ch422g], None, [board["esp32_s3touchlcd4p3"], board["esp32_4827s043c"]]),
        ("an expander, a PMU and FT on 12/11: CoreS3's parts agree", [cores3], None, s3),
        ("the record's i2c section: 0x14 and 0x5D both on 19/45", [], record, s3),
        ("a clamped pair is unknown, never against", [scan(18, 17, "clamped", sda_mv=640, scl_mv=700)], None, [board["lilygo_t_display_s3"]]),
        ("a bare 0x38 on 11/12 then a GT911 read on 19/45: the GT911 pair is the touch bus", [scan(11, 12, acked=["0x38"]), scan(19, 45, confirmed={"0x5d": "911"})], None, [board["m5dial"]]),
        ("the same two scans the other way round: the same scans, the same touch bus", [scan(19, 45, confirmed={"0x5d": "911"}), scan(11, 12, acked=["0x38"])], None, [board["m5dial"]]),
        ("a failed re-scan after an answered one: the answered scan stays", [gt911, scan(19, 20, "failed")], None, s3),
        ("a failed scan then the answered one: the same", [scan(19, 20, "failed"), gt911], None, s3),
    ]
    return [(name, lines, rec, boards) for name, lines, rec, boards in cases]


def device_case(given):
    """device_evidence.json's output: the scans, the touch bus and the boards ranked, or the address table."""
    if "lines" not in given:
        return {"table": bd.address_table({"boards": given["boards"]})}
    scans = bd.i2c_scans(given["lines"], given["record"])
    return {"scans": scans, "touch_bus": bd.touch_bus(scans), "touch_answer": bd.touch_answer_bus(scans), "evidence": [bd.device_evidence(scans, board) for board in given["boards"]]}


def stated_touch_inputs():
    """The wake step before selection (DEC-170) on the owner's CrowPanel 1.28 record: its board file's CST816 reset and enable."""
    record = json.load(open(os.path.join(VEC, "inputs", "crowpanel_128.json")))["record"]
    base = {"chip": "ESP32-S3", "con": record["con"], "pins": br.inventory_from_record(record)["pins"], "display": [], "lines": []}
    crow = {"board": "crowpanel_128", "sda": 6, "scl": 7, "rst": 13, "int": 5, "enable": {"gpio": 1, "level": 1}, "contradicted": False}
    first = bl.stated_touch_step(dict(base, touch_stated=[crow]))["test"]["commands"]
    spi = {"board": "esp32_2432s028", "spi": {"sck": 4, "mosi": 8, "miso": 9, "cs": 10}, "contradicted": False}
    found = {"t": "tid", "tech": "R", "fired": True, "found": "XPT2046", "at": "4/10", "ms": 320}
    c = lambda **kw: dict(base, **kw)  # noqa: E731
    return [
        ("the stated reset pulsed with the stated enable held", c(touch_stated=[crow])),
        ("its wake was sent: nothing is left", c(touch_stated=[crow], lines=[{"t": "sent", "kind": "rail", "commands": first}])),
        ("a board the record contradicts is refused", c(touch_stated=[dict(crow, contradicted=True)])),
        ("a strap pin as reset is refused: the enable alone", c(touch_stated=[dict(crow, rst=0)])),
        ("a pin the run did not measure is refused", c(touch_stated=[dict(crow, rst=22, enable=None)])),
        ("native USB in use is refused", c(touch_stated=[dict(crow, rst=19, enable=None)])),
        ("a touch part answered on the pair: no wake", c(touch_stated=[crow], lines=[{"t": "i2cscan", "sda": 6, "scl": 7, "outcome": "ok", "confirmed": {"0x15": "b6"}, "acked_only": []}])),
        ("the second board is tried once the first is spent", c(touch_stated=[dict(crow, rst=30, enable=None), dict(crow, board="other", rst=4, enable=None, int=-1)])),
        ("a stated SPI set is read at rest first", c(touch_stated=[spi, crow])),
        ("an SPI set on a reserved pin is refused", c(touch_stated=[dict(spi, spi=dict(spi["spi"], cs=30)), crow])),
        ("an SPI chip select on a strap is refused", c(touch_stated=[dict(spi, spi=dict(spi["spi"], cs=46))])),
        ("an XPT2046 found: no more SPI reads", c(touch_stated=[spi, crow], lines=[found])),
    ]

def device_rail_inputs():
    """The rail step on DEV session 740c506e's records (QEMU): every pair stuck low on pins without an ADC."""
    d = json.load(open(os.path.join(VEC, "inputs", "device.json")))
    inv = br.inventory_from_record(d["dev_740c506e_record"])
    base = {"chip": "ESP32-S3", "con": d["dev_740c506e_record"].get("con"), "pins": inv["pins"], "display": [], "lines": []}
    scans = [line for line in d["dev_740c506e"] if line["t"] == "i2cscan"]
    first = scans[:6]
    low_adc = [dict(line, sda_mv=120, scl_mv=3100) for line in first]
    pins = {g: dict(p, state="held_high") if g in ("38", "21") else p for g, p in inv["pins"].items()}
    tied = [{"gpio": 15, "level": 1}, {"gpio": 21, "level": 0, "pairs": [[19, 20]]}]
    c = lambda **kw: dict(base, **kw)  # noqa: E731
    return [
        ("stuck low without an ADC: the supply first, not eleven resets", c(lines=first)),
        ("the session as recorded: the supply first still", c(lines=d["dev_740c506e"])),
        ("stuck low where an ADC reads it near ground: the reset search", c(lines=low_adc)),
        ("the reset search is capped to named resets and pins a pull-up holds high",
         c(lines=low_adc, pins=pins, touch=[{"sda": 19, "scl": 20, "rst": 38, "int": -1}])),
        ("an enable a board ties to this pair goes first", c(lines=first, power_enable=tied)),
    ]


def lamp_inputs():
    """The lamp search over the golden S3 inventory (HW-76): every safe pin, the corpus's backlight pins first."""
    inv = golden_inventory(GOLDEN_S3, driven=False)
    base = {"chip": "ESP32-S3", "con": {"usj": True}, "pins": inv["pins"], "display": [8, 9, 7, 6, 5, 39, 40, 41, 42, 45, 46, 47, 48]}
    c = lambda **kw: dict(base, **kw)  # noqa: E731
    return [
        ("every safe pin, the corpus's backlight pins first", c()),
        ("a shortlisted map's backlight counts ten", c(shortlist=["lilygo_t_display_s3"])),
        ("the map's power enable and the live touch bus are left out", c(power_enable=[{"gpio": 15, "level": 1}], touch_bus={"sda": 18, "scl": 17})),
    ] + lamp_search_inputs(c)


def lamp_search_inputs(c):
    """The white-first search through one map (HW-76, probe HW-86): its records as the probe prints them."""
    line = ("id=lilygo_t_display_s3 ctrl=ST7789 bus=i80 w=170 h=320 dw=8 sig=8,9,7,6,5,38,-1 data=39,40,41,42,45,46,47,48 "
            "bl_low=0 swap_xy=0 mirror_x=0 mirror_y=0 bgr=0 swap_bytes=0 invert=0 tsda=-1 tscl=-1 pwr=15:1")
    m = {"id": "lilygo_t_display_s3", "line": line}
    corpus = json.load(open(os.path.join(ROOT, "corpus.json")))
    groups = bl.lamp_step(c(map=m), corpus)["groups"]

    def rec(pins, answer, white=True, map_id=m["id"], level=1):
        return {"t": "lamp", "asked": ",".join(f"{g}:{level}" for g in pins), "map": map_id if white is not False else "", "white": white,
                "answer": answer}
    alone_dark, first = rec([], "dark"), groups[0]
    half = first[:(len(first) + 1) // 2]
    rest = first[len(half):]
    behind = {"id": "m5stack-tab5", "line": line.replace("id=lilygo_t_display_s3", "id=m5stack-tab5") + " exp=PI4IOE5V6408 expa=67 expbus=1,2 expio=-1,4,-1,5,-1,-1,-1 explow=10 expup=2 exhold=0x44:0:1"}
    return [
        ("a DSI map stages its link, timing and the backlight at slot 1", c(map={"id": "m5stack-tab5", "line": "ctrl=ST7123 bus=dsi w=720 h=1280 sig=-1,22 rgb=60000000,40,140,40,4,20,20,0 dsi=2,730,3,1800"})),
        ("a map behind an IO expander stages the expander's keys, and its I2C pair is no lamp candidate", c(map=behind)),
        ("a map and no record: the map alone, drawn white", c(map=m)),
        ("the map alone lights it: is it lit with nothing driven?", c(map=m, lines=[rec([], "lit")])),
        ("lit with nothing driven: always on", c(map=m, lines=[rec([], "lit"), rec([], "lit", white=False)])),
        ("dark with nothing driven: the map's own pin", c(map=m, lines=[rec([], "lit"), rec([], "dark", white=False)])),
        ("the map alone is dark: the first group held with it white", c(map=m, lines=[alone_dark])),
        ("the first group dark: the next", c(map=m, lines=[alone_dark, rec(first, "dark")])),
        ("a group lit: its first half", c(map=m, lines=[alone_dark, rec(first, "lit")])),
        ("the first half dark: the other half is halved", c(map=m, lines=[alone_dark, rec(first, "lit"), rec(half, "dark")])),
        ("one pin left by elimination: it alone, to confirm",
         c(map=m, lines=[alone_dark, rec(first, "lit")] + [rec([g], "dark") for g in first[:-1]])),
        ("that pin lit alone: found", c(map=m, lines=[alone_dark, rec(first, "lit")] + [rec([g], "dark") for g in first[:-1]] + [rec(first[-1:], "lit")])),
        ("both halves dark: the answers contradict", c(map=m, lines=[alone_dark, rec(first, "lit"), rec(half, "dark"), rec(rest, "dark")])),
        ("every group dark: exhausted", c(map=m, lines=[alone_dark] + [rec(g, "dark") for g in groups])),
        ("the map did not come up: no frame", c(map=m, lines=[rec([], "dark", white="failed")])),
        ("another map's records count for nothing", c(map=m, lines=[rec([], "lit", map_id="other")])),
        ("a question not answered counts as neither lit nor dark: the same trial again, marked retry", c(map=m, lines=[rec([], None)])),
        ("not answered twice: the search stops, nothing is driven", c(map=m, lines=[rec([], None), rec([], None)])),
        ("not answered twice is not dark: the groups are not searched", c(map=m, lines=[rec([], None), rec([], None), rec(first, "dark")])),
        ("a group question not answered is asked again once", c(map=m, lines=[alone_dark, rec(first, None)])),
        ("a group question not answered twice stops the search", c(map=m, lines=[alone_dark, rec(first, None), rec(first, None)])),
        ("the bare check not answered is asked again once", c(map=m, lines=[rec([], "lit"), rec([], None, white=False)])),
        ("one silence, then an answer: the answer decides", c(map=m, lines=[rec([], None), rec([], "dark")])),
        ("steady with a group blinking is not the lamp: the next group", c(map=m, lines=[alone_dark, rec(first, "steady")])),
        ("steady with nothing driven is lit: the bare check", c(map=m, lines=[rec([], "steady")])),
        ("every group dark held high: the first group held low", c(map=m, lines=[alone_dark] + [rec(g, "dark") for g in groups])),
        ("the second group held low after the first", c(map=m, lines=[alone_dark] + [rec(g, "dark") for g in groups] + [rec(first, "dark", level=0)])),
        ("a group lit held low: its first half, held low", c(map=m, lines=[alone_dark] + [rec(g, "dark") for g in groups] + [rec(first, "lit", level=0)])),
        ("that pin lit alone held low: found with level 0",
         c(map=m, lines=[alone_dark] + [rec(g, "dark") for g in groups] + [rec(first, "lit", level=0)] + [rec([g], "dark", level=0) for g in first[:-1]]
           + [rec(first[-1:], "lit", level=0)])),
        ("a silence held low is asked again at that level", c(map=m, lines=[alone_dark] + [rec(g, "dark") for g in groups] + [rec(first, None, level=0)])),
        ("every group dark held high and low: exhausted", c(map=m, lines=[alone_dark] + [rec(g, "dark") for g in groups] + [rec(g, "dark", level=0) for g in groups])),
        ("an OLED has no lamp", c(map=m, tech="oled")),
        *lamp_blind_inputs(c, rec),
        ("an id the console cannot carry", c(map={"id": "x" * 40, "line": line})),
    ]


def lamp_blind_inputs(c, rec):
    """The search with no map (nothing drawn, white=0): every group blinks held alone, high and then low (DEC-165); strap pins are searched like any other (DEC-161)."""
    no_map = lambda **changes: c(display=[], **changes)  # noqa: E731
    groups = bl.lamp_step(no_map(), json.load(open(os.path.join(ROOT, "corpus.json"))))["groups"]
    first = groups[0]
    half = first[:(len(first) + 1) // 2]
    held = lambda pins, answer, **changes: rec(pins, answer, white=False, **changes)  # noqa: E731
    return [
        ("no map: the first group held alone with white=0, blinking", no_map()),
        ("no map, the first group dark: the next", no_map(lines=[held(first, "dark")])),
        ("no map, a group lit: its first half", no_map(lines=[held(first, "lit")])),
        ("no map, the first half dark: the other half is halved", no_map(lines=[held(first, "lit"), held(half, "dark")])),
        ("no map, one pin lit alone by elimination: found", no_map(lines=[held(first, "lit")] + [held([gpio], "dark") for gpio in first[:-1]] + [held(first[-1:], "lit")])),
        ("no map, every group dark held high: the first group held low", no_map(lines=[held(group, "dark") for group in groups])),
        ("no map, a group question not answered twice stops the search", no_map(lines=[held(first, None), held(first, None)])),
        ("no map, every group dark held high and low: exhausted", no_map(lines=[held(group, "dark") for group in groups] + [held(group, "dark", level=0) for group in groups])),
    ]


REPAIR_INPUTS = os.path.join(VEC, "inputs", "repair.json")


def repair_case(given):
    """repair_candidates.json's output: the cut corpus plus the case's own extra peers, run through repair_candidates."""
    corpus = {"boards": json.load(open(REPAIR_INPUTS))["corpus"]["boards"] + given["extra"]}
    return brp.repair_candidates(given["record"], given["board"], given["symptoms"], corpus, given["lines"])


def repair_cases():
    """The repair vectors: the cut corpus (inputs/repair.json), the owner's two Elecrow boards and one rule per case."""
    given = json.load(open(REPAIR_INPUTS))
    by_id = {board["id"]: board for board in given["corpus"]["boards"]}
    copy = lambda value: json.loads(json.dumps(value))  # noqa: E731
    seven = dict(copy(by_id["wz8048c050"]), mcu="ESP32-S3", touch=gt911_touch(8, 9, -1, -1))
    seven["panel"]["controller"] = "ST7262"
    terminal = copy(by_id["dlc35010r"])
    terminal["panel"].update(width=480, height=320)
    yellow_display = copy(by_id["cyd_2432s028r_2usb"])
    scan = dict(given["records"]["s3_scan"], con={"u0": True, "usj": False})
    scan_text = scan["pins"]
    pin_scan = scan_text + " 30=F10 43=F10"
    printed = dict(given["records"]["elecrow_terminal"], pins=pin_scan)
    silicon = {key: value for key, value in printed.items() if key != "i2c"}
    esp32_pins = " ".join(f"{pin}=F10" for pin in [0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 37, 38, 39])
    esp32_record = {"v": 2, "src": "probe", "fw": "x", "chip": "ESP32", "pins": esp32_pins}
    none = [{"kind": "touch.none", "value": True, "origin": "user"}]
    dark = [{"kind": "backlight.off", "value": True, "origin": "user"}]
    white = [{"kind": "screen.white", "value": True, "origin": "user"}]
    answered = lambda sda, scl: [{"t": "i2cscan", "sda": sda, "scl": scl, "outcome": "ok", "confirmed": {"5d": "GT911"}}]  # noqa: E731
    i80_base = {"mcu": "ESP32-S3", "panel": {"bus": "i80", "controller": "ILI9488", "width": 320, "height": 480}}
    spi_base = {"mcu": "ESP32", "panel": {"bus": "spi", "controller": "ST7789", "width": 240, "height": 320}}
    rgb_base = {"mcu": "ESP32-S3", "panel": {"bus": "rgb", "controller": "ST7262", "width": 800, "height": 480}}
    cases = []

    def add(name, board, record, symptoms, extra=(), lines=()):
        entry = {"record": record, "board": board, "symptoms": symptoms, "extra": list(extra), "lines": list(lines)}
        cases.append({"name": name, "in": entry, "out": repair_case(entry)})

    add("the Elecrow 7 inch, chosen with touch on 8/9 and no touch answering: the GT911 pins five 800x480 boards share; the Waveshare unit on a data pin is dropped", seven, scan, none)
    add("a touch answering with errors counts as a touch symptom", seven, scan, [{"kind": "touch.errors", "value": 4, "origin": "measured"}])
    add("a touch that does not answer counts too", seven, scan, [{"kind": "touch.answering", "value": False, "origin": "measured"}])
    add("no touch errors is no symptom", seven, scan, [{"kind": "touch.errors", "value": 0, "origin": "measured"}])
    add("a mirrored touch is not a pin symptom", seven, scan, [{"kind": "touch.mirrored_x", "value": True, "origin": "derived", "rule": "touch-fit/1"}])
    add("no symptom, no repair", seven, scan, [])
    add("native USB in use (no UART0 input): the pair 19/20 is never targeted", seven, dict(scan, con={"u0": False, "usj": True}), none)
    add("a record without the console flags does not free 19/20", seven, {key: value for key, value in scan.items() if key != "con"}, none)
    add("the touch part measured on 19/20 keeps that candidate", seven, scan, none, lines=answered(19, 20))
    add("the touch part measured on another pair drops it", seven, scan, none, lines=answered(17, 18))
    add("a pair measured clamped is dropped", seven, scan, none, lines=[{"t": "i2cscan", "sda": 19, "scl": 20, "outcome": "clamped"}])
    add("a pin the record measured reserved is dropped", seven, dict(scan, pins=scan_text.replace("38=L00", "38=R00")), none)
    add("a pin the record does not list is dropped", seven, dict(scan, pins=scan_text.replace("18=A10:23,0 ", "")), none)
    add("a second unit with fewer peers comes after the first", seven, scan, none,
        extra=[dict(rgb_base, id="fixture_peer_17_18", touch=gt911_touch(17, 18, 38, -1))])
    add("screen.white names no class on an RGB panel", seven, scan, white)

    decoy = [dict(i80_base, id="fixture_peer_decoy", touch=panel_touch(41, 42, -1, 2))]
    add("the Elecrow 3.5 inch terminal, 0x38 acked on 38/39 without an identity: the one S3 peer gives the interrupt; a decoy pair is kept, 0x38 may be no touch part",
        terminal, printed, none, extra=decoy)
    add("the same terminal with the FocalTech id read at 0x38: the decoy pair is dropped",
        terminal, printed, none, extra=decoy, lines=[{"t": "i2cscan", "sda": 38, "scl": 39, "outcome": "ok", "confirmed": {"0x38": "11"}, "acked_only": []}])
    add("another chip's boards are no peers: GPIO numbers mean other pins there", terminal, dict(printed, chip="ESP32"), none)
    add("a board with no display controller has no peers", dict(terminal, panel=dict(terminal["panel"], controller=None)), printed, none)
    add("a board without a known size has no peers", dict(terminal, panel={"bus": "i80", "controller": "ILI9488"}), printed, none)

    rule = lambda name, extra, board=terminal, record=silicon: add(name, board, record, none, extra=extra)  # noqa: E731
    rule("a boot strap is a new target like any pin", [dict(i80_base, id="fixture_strap", touch=panel_touch(41, 42, 0, 2)),
                                                dict(i80_base, id="fixture_strap_twin", touch=panel_touch(41, 42, 1, 2))])
    rule("a pin the board file already has in that role may be a strap", [dict(i80_base, id="fixture_strap", touch=panel_touch(41, 42, 0, 2))],
         board=dict(terminal, touch=panel_touch(38, 39, 0, -1)))
    rule("the same strap is a target when the board file has another pin there", [dict(i80_base, id="fixture_strap", touch=panel_touch(41, 42, 0, 2))],
         board=dict(terminal, touch=panel_touch(38, 39, 1, -1)))
    rule("native USB pins are refused without UART0 input", [dict(i80_base, id="fixture_usb", touch=panel_touch(19, 20, 1, 2))])
    rule("native USB pins are allowed behind a UART bridge", [dict(i80_base, id="fixture_usb", touch=panel_touch(19, 20, 1, 2))],
         record=dict(silicon, con={"u0": True, "usj": False}))
    rule("flash and console pins are never targets", [dict(i80_base, id="fixture_flash", touch=panel_touch(38, 39, -1, 30)),
                                                      dict(i80_base, id="fixture_console", touch=panel_touch(38, 39, -1, 43)),
                                                      dict(i80_base, id="fixture_twin", touch=panel_touch(38, 39, -1, 2))])
    rule("a pin the display claims is refused", [dict(i80_base, id="fixture_data", touch=panel_touch(38, 39, -1, 47)),
                                                 dict(i80_base, id="fixture_twin", touch=panel_touch(38, 39, -1, 41))])
    rule("a pin another device owns is refused; an expander's pin is not a GPIO", [
        dict(i80_base, id="fixture_sd", touch=panel_touch(38, 39, -1, 40)), dict(i80_base, id="fixture_power", touch=panel_touch(38, 39, -1, 42)),
        dict(i80_base, id="fixture_expander", touch=panel_touch(38, 39, -1, 41)), dict(i80_base, id="fixture_free", touch=panel_touch(38, 39, -1, 2))],
         board=dict(terminal, sd={"cs": 40, "sck": 1}, power_enable=[{"name": "LCD_EN", "pin": 42, "level": "high", "powers": "display"}],
                    expanders=[{"name": "X", "chip": "PCA9554", "roles": {"touch_rst": {"pin": 41}}}]))
    rule("one pin in two roles is refused", [dict(i80_base, id="fixture_twice", touch=panel_touch(41, 41, -1, 2)),
                                             dict(i80_base, id="fixture_twin", touch=panel_touch(41, 42, -1, 2))])
    rule("only peers with the board's touch controller family on its bus count", [
        dict(i80_base, id="fixture_gt911", touch=gt911_touch(41, 42, -1, 2)), dict(i80_base, id="fixture_ft5206", touch=dict(panel_touch(1, 2, -1, 41), controller="FT5206")),
        dict(i80_base, id="fixture_xpt", touch={"bus": "spi", "controller": "XPT2046", "cs": 41, "miso": 2, "int": 1})],
         board=dict(terminal, touch=panel_touch(38, 39, -1, -1)))

    yellow_light = dict(yellow_display, pins=dict(yellow_display["pins"], backlight=22))
    add("a wrong backlight pin: the pins four ESP32 peers share come before the two with 21", yellow_light, esp32_record, dark)
    add("a backlight on the same pin with the other polarity is the rule table's, not a pin repair", yellow_light, esp32_record, dark,
        extra=[dict(spi_base, id="fixture_same_pin_low", pins={"backlight": 22}, backlight_active="low"),
               dict(spi_base, id="fixture_other_pin_low", pins={"backlight": 4}, backlight_active="low")])
    add("a backlight pin the record measured reserved is dropped", yellow_light, dict(esp32_record, pins=esp32_pins.replace("27=F10", "27=R00")), dark)
    add("a backlight pin the record did not measure is dropped", yellow_light, dict(esp32_record, pins=esp32_pins.replace("27=F10 ", "")), dark)
    yellow_control = dict(yellow_display, pins=dict(yellow_display["pins"], rst=4))
    add("a white screen: the peers wire no reset, and the straps the board file already uses for dc and cs stay allowed", yellow_control, esp32_record, white)
    add("symptoms of two classes: most peers first, then the class order", dict(yellow_control, pins=dict(yellow_control["pins"], backlight=22)), esp32_record, dark + white)
    add("without a record no pin was measured, so nothing is proposed", yellow_light, None, dark)
    add("a resistive touch unit on the display's SPI bus may share its MISO pin", dict(yellow_display, touch=dict(yellow_display["touch"], cs=22)), esp32_record, none)
    return cases, touch_order_cases(by_id, terminal, seven)


def gt911_touch(sda, scl, rst, interrupt):
    return {"bus": "i2c", "controller": "GT911", "sda": sda, "scl": scl, "rst": rst, "int": interrupt}


def panel_touch(sda, scl, rst, interrupt):
    return dict(gt911_touch(sda, scl, rst, interrupt), controller="FT6236")


def touch_order_cases(by_id, terminal, seven):
    corpus = {"boards": list(by_id.values())}
    cases = []

    def add(name, board):
        cases.append({"name": name, "in": {"board": board}, "out": brp.touch_controller_order(board, corpus)})

    def display(controller, bus, width, height):
        return {"id": "fixture_board", "panel": {"bus": bus, "controller": controller, "width": width, "height": height}}

    add("ST7789 240x320 on SPI: XPT2046 first, the capacitive controllers once each", display("ST7789", "spi", 240, 320))
    add("ILI9341 240x320 on SPI: a part named twice counts for both", display("ILI9341", "spi", 240, 320))
    add("the Elecrow 7 inch: GT911 before the resistive XPT2046", seven)
    add("the Elecrow 3.5 inch terminal: FT5x06, chips not compared", dict(terminal))
    add("a display no board shares gets none", display("ST7701", "rgb", 480, 480))
    add("a display without a size gets none", {"id": "fixture_board", "panel": {"bus": "spi", "controller": "ST7789"}})
    return cases


def touch_order_case(given):
    return brp.touch_controller_order(given["board"], {"boards": json.load(open(REPAIR_INPUTS))["corpus"]["boards"]})


def sub_corpus(corpus, keep):
    """The reference corpus cut to the boards a ledger case names."""
    return {**corpus, "boards": [b for b in corpus["boards"] if b["id"] in keep],
            "candidates": [c for c in corpus["candidates"] if c["id"] in keep], "refs": []}


def choose_cases():
    """chooseStep on the 7-inch family (inputs/choose.json, the design's baseline table) and the cases that pin each reason code."""
    given = json.load(open(os.path.join(VEC, "inputs", "choose.json")))
    family, actions = given["candidates"], given["actions"]
    inch = lambda c: c["facts"]["diag_name"]["value"]  # noqa: E731
    by_inch = lambda size: [c for c in family if inch(c) == size]  # noqa: E731
    state = lambda candidates, **extra: dict({"candidates": candidates}, **extra)  # noqa: E731
    fact = lambda value, source="declared": {"value": value, "source": source}  # noqa: E731
    paper = [{"id": f"paper_{size}", "config": f"paper_{size}", "aspects": {}, "facts": {"tech": fact("epaper"), "diag": fact(size), "bl": fact("none")}}
             for size in (4.2, 5.8, 7.5)]
    ask = lambda name, cost=10, drive="none", **extra: dict({"id": name, "drive": drive, "consent": "none" if drive == "none" else "candidate",  # noqa: E731
                                                              "cost_s": cost, "reveals": [name.removeprefix("ask_")]}, **extra)
    lamp = {"id": "lamp", "drive": "pins", "consent": "candidate", "cost_s": 25, "reveals": ["bl"], "test": "gpio2", "reliability": 0.9, "dont_know": 0.02}
    same = [{"id": f"twin_{x}", "config": "one", "aspects": {}, "facts": {"diag": fact(x)}} for x in (1, 2)]
    pair = [{"id": f"pair_{x}", "config": f"c{x}", "aspects": {}, "facts": {"a": fact("x" if x else "y"), "b": fact("x" if x else "y")}} for x in (0, 1)]
    cases = [
        ("the 7-inch family: the free question with the most bits per second goes first, a photo (0.89 bits) costs 45 s and a map trial is a drive", state(family), actions),
        ("seven inches answered: no free action reaches 0.2 bits, a map trial is the only step left", state(by_inch(7.0), taken=["diag_name"]), actions),
        ("5.5 inches answered: the photo reading splits the three", state(by_inch(5.5), taken=["diag_name"]), actions),
        ("a lamp trial where every backlight is the same gains nothing: no step", state(family), [a for a in actions if a["id"].startswith("lamp")]),
        ("an e-paper family has no backlight to find: the lamp is scored 0 and the diagonal is asked", state(paper), [lamp, ask("diag", 15)]),
        ("one config class left: nothing to choose", state(same), actions[:1]),
        ("no candidates: nothing to choose", state([]), actions[:1]),
        ("equal gain and cost: the lower id", state(pair), [ask("b"), ask("a")]),
        ("a fact this session measured counts like a declared one", state([dict(c, facts={"a": fact(c["facts"]["a"]["value"], "measured"), "b": fact(c["facts"]["b"]["value"])}) for c in pair]),
         [ask("a"), ask("b", 20)]),
    ]
    return [{"name": name, "in": {"state": s, "actions": a}, "out": bc.choose_step(s, a)} for name, s, a in cases]


def hidden_state():
    """Two boards with the same declared data; one carries what a scan of it left behind, which the AI and the chooser must not see."""
    declared = {"res": {"value": "800x480", "source": "declared"}, "diag": {"value": 7.0, "source": "declared"}}
    scanned = {"id": "scanned", "config": "x", "aspects": {"chip": "agree"}, "facts": {
        **declared, "pin_states": {"value": "H11 L00", "source": "library"}, "i2c_part": {"value": "GT911", "source": "answer_key"},
        "untagged": {"value": 1}, "photo": {"value": "sha256:aa", "source": "answer_key"}}, "unit": "scan-17", "photos": ["sha256:aa"], "samples": 3}
    plain = {"id": "scanned", "config": "x", "aspects": {"chip": "agree"}, "facts": dict(declared)}
    other = {"id": "other", "config": "y", "aspects": {"chip": "agree"}, "facts": {"res": {"value": "480x272", "source": "declared"}, "diag": {"value": 4.3, "source": "declared"}}}
    entry = lambda source: {"id": "scanned", "rule": "MR-2", "evidence": "x", "class": "soft", "source": source}  # noqa: E731
    return scanned, plain, other, entry


def visible_view_cases():
    scanned, plain, other, entry = hidden_state()
    states = [("a scanned board: library and answer-key facts, an untagged fact and every scan field are dropped", {"candidates": [scanned, other]}),
              ("a board with the same declared data and no scan reads the same", {"candidates": [plain, other]}),
              ("a library or answer-key ledger entry is dropped, a measured one kept", {"candidates": [plain], "ledger": [entry("library"), entry("answer_key"), entry("measured")]})]
    return [{"name": name, "in": s, "out": bc.ai_view(s)} for name, s in states]


def choose_fairness_cases():
    """The same declared data with and without a scan: the same step."""
    scanned, plain, other, _ = hidden_state()
    actions = [{"id": "ask_diag", "drive": "none", "consent": "none", "cost_s": 15, "reveals": ["diag"]}]
    return [{"name": name, "in": {"state": s, "actions": actions}, "out": bc.choose_step(s, actions)} for name, s in
            [("a scanned board and its unscanned twin: the step with the scanned board", {"candidates": [scanned, other]}),
             ("a scanned board and its unscanned twin: the step with the unscanned board", {"candidates": [plain, other]})]]


def ledger_class_cases():
    entry = lambda by, source="board file", **extra: dict({"id": "x", "by": by, "source": source}, **extra)  # noqa: E731
    cases = [("a chip mismatch is final", entry("chip")), ("a flash disagreement is soft", entry("flash")), ("a PSRAM disagreement is soft", entry("psram")),
             ("a declared touch pin the record reserves is final", entry("touch_pins")), ("a pin the map claims and the record reserves is final", entry("pin", "pin inventory")),
             ("a pin an answer took is final", entry("taken", "answer")), ("a map rule failing on a pin is final", entry("pins")),
             ("a touch part on another pair is soft", entry("i2c", board_pair=None, record_pair=[39, 38])),
             ("a declared pair scanned clean is soft", entry("i2c", board_pair=[39, 38])),
             ("an answered address the declared list lacks is soft, and has no MR id yet", entry("i2c", board_pair=None, record_pair=[39, 38], address="3b")),
             ("an exclusion nobody classified is final", entry("shape", "owner"))]
    out = [{"name": name, "in": {"entry": e, "rules": {}}, "out": bc.classify_exclusion(e, {})} for name, e in cases]
    for name, e, rules in [("a rule the registry marks defect is reopenable though its class is soft", entry("i2c", board_pair=None, record_pair=[39, 38]), {"MR-4": "defect"}),
                           ("a defect mark outranks a final class", entry("chip"), {"MR-1": "defect"}),
                           ("another rule's defect mark changes nothing", entry("flash"), {"MR-4": "defect"})]:
        out.append({"name": name, "in": {"entry": e, "rules": rules}, "out": bc.classify_exclusion(e, rules)})
    return out


def ledger_cases():
    corpus = json.load(open(os.path.join(ROOT, "corpus.json")))
    family = ["esp32_4827s043c", "esp32_8048s043c", "esp32_8048s050c", "esp32_8048s070", "esp32_8048s070c", "esp32_8048s550c", "jc8048w550c"]
    named = {"esp32-2424s012", "esp32-4848s040c", "m5dial", "nm-epd-420", "dlc35010r"}
    seven = br.inventory_from_record(json.load(open(os.path.join(VEC, "inputs", "seven_inch_gt911.json"))))
    owner = br.inventory_from_record(owner_record())
    answers = dict(i2c_answer_inputs())
    nm = answers["0x38 reading the FocalTech id 11 on 39/38 is a touch part: nm-epd-420 declares an AHT20 there and is ruled out by that identity read"]
    small = owner_record(flash={"mb": 8}, psram={"mb": None, "mode": "none", "src": "none"})
    reserved = br.inventory_from_record(dict(small, pins=" ".join("11=R--" if entry.startswith("11=") else entry for entry in small["pins"].split(" "))))
    reach = golden_inventory(GOLDEN_S3)
    cases = [
        ("the 7-inch family against a 4 MB record: declared sizes that differ are soft, a map pin is final", seven, set(family) | named, {}),
        ("a chip mismatch and a size disagreement on the owner's 16 MB record", owner, named, {}),
        ("a declared touch pin the record reserves", reserved, {"m5dial", "nm-epd-420", "dlc35010r"}, {}),
        ("nm-epd-420 ruled out because 0x38 read a FocalTech id: soft, so it can be reopened", nm, {"nm-epd-420", "m5dial"}, {}),
        ("the same exclusion when the registry marks its rule defect", nm, {"nm-epd-420", "m5dial"}, {"MR-4": "defect"}),
        ("a pin an answer took", dict(reach, taken=[6]), {"esp32-4848s040c", "dlc35010r", "m5dial"}, {}),
        ("the board file the touch bus names is on a bus this chip cannot drive", dict(reach, chip="ESP32", touch_bus={"sda": 19, "scl": 45}), {"esp32-4848s040c", "m5dial"}, {}),
        ("an e-paper answer drops the parallel maps: soft", dict(reach, panel_class="epaper"), {"nm-epd-420", "esp32_8048s070"}, {}),
    ]
    return [{"name": name, "in": {"record": inv, "candidates": sub_corpus(corpus, keep), "rules": rules},
             "out": bc.ledger(inv, sub_corpus(corpus, keep), rules)} for name, inv, keep, rules in cases]


def validate_cases():
    entry = lambda board, kind: {"id": board, "rule": "x", "evidence": "y", "class": kind, "source": "measured"}  # noqa: E731
    state = {"candidates": [], "ledger": [entry("soft_board", "soft"), entry("defect_board", "defect"), entry("hard_board", "hard"), entry("mixed_board", "soft"), entry("mixed_board", "hard"),
                            dict(entry("library_board", "soft"), source="library")]}
    action = lambda name, drive, consent: {"id": name, "drive": drive, "consent": consent, "cost_s": 10, "reveals": ["k"]}  # noqa: E731
    actions = [action("ask", "none", "none"), action("lamp", "pins", "candidate"), action("draw", "panel", "candidate"), action("poke", "i2c_write", "candidate"), action("rogue", "pins", "none")]
    consent = {"boards": ["board_a"], "selected": False}
    cases = [("a no-drive step needs no consent", {"action_id": "ask"}, consent),
             ("an action not on the whitelist", {"action_id": "format_flash"}, consent),
             ("a drive with consent for that board", {"action_id": "lamp", "board": "board_a"}, consent),
             ("a drive for a board no consent covers", {"action_id": "draw", "board": "board_b"}, consent),
             ("a drive naming no board", {"action_id": "lamp"}, consent),
             ("a drive whose action asks for no consent is still refused", {"action_id": "rogue", "board": "board_a"}, consent),
             ("an I2C write before a board was selected with confidence", {"action_id": "poke", "board": "board_a"}, consent),
             ("an I2C write after the board was selected", {"action_id": "poke", "board": "board_a"}, dict(consent, selected=True)),
             ("an I2C write needs the board's consent too", {"action_id": "poke", "board": "board_b"}, dict(consent, selected=True)),
             ("reopening a soft exclusion", {"action_id": "ask", "reopen": ["soft_board"]}, consent),
             ("reopening a defect-prone exclusion", {"action_id": "ask", "reopen": ["defect_board"]}, consent),
             ("reopening a hard exclusion refuses the whole reply", {"action_id": "ask", "reopen": ["soft_board", "hard_board"]}, consent),
             ("a board with a hard and a soft entry stays closed", {"action_id": "ask", "reopen": ["mixed_board"]}, consent),
             ("reopening a board that is not in the ledger", {"action_id": "ask", "reopen": ["other_board"]}, consent),
             ("a library-sourced ledger entry is not the AI's to reopen", {"action_id": "ask", "reopen": ["library_board"]}, consent)]
    return [{"name": name, "in": {"choice": choice, "state": state, "actions": actions, "consent_state": consent_state},
             "out": bc.validate_choice(choice, state, actions, consent_state)} for name, choice, consent_state in cases]


# The matcher rule each case demonstrates (DEC-139): rule id -> group -> case-name prefixes. A prefix that matches no case fails the build.
RULE_CASES = {
    "MR-1": {"ledger_class": ["a chip mismatch"], "ledger": ["a chip mismatch and"], "rank": ["golden fp_host_v4_s3"]},
    "MR-2": {"ledger_class": ["a flash disagreement", "a PSRAM disagreement"], "ledger": ["the 7-inch family", "a chip mismatch and"], "rank": ["golden fp_host_v4_s3", "the owner's 16 MB", "a record of 8 MB flash", "a record that states neither", "on a C3 only spi"], "rank_small": ["4 MB measured", "the same disagreement", "a PSRAM size", "a fixed module", "a module not marked"]},
    "MR-3": {"ledger_class": ["a declared touch pin"], "ledger": ["a declared touch pin"]},
    "MR-4": {"ledger_class": ["a touch part on another pair", "a rule the registry marks defect"], "ledger": ["nm-epd-420 ruled out", "the same exclusion"]},
    "MR-5": {"ledger_class": ["a declared pair scanned clean"]},
    "MR-6": {"ledger_class": ["a pin the map claims", "a pin an answer took", "a map rule failing"], "ledger": ["the 7-inch family", "a pin an answer took"], "rank": ["golden fp_host_v4_s3", "a pin an answer took", "the owner's CrowPanel"], "line_fit": ["a pin an answer took"]},
    "MR-55": {"rank_small": ["a P4 "]},
    "MR-7": {"ledger": ["the board file the touch bus names"], "rank": ["on a C3 only spi", "on a P4 whose probe reports no bus", "the named board file's bus"], "line_fit": ["rgb on a C3"]},
    "MR-8": {"ledger": ["an e-paper answer drops the parallel maps"], "rank": ["an e-paper answer"]},
    "MR-9": {"rank": ["the touch bus names one board file"]},
    "MR-10": {"rank": ["a found backlight", "a backlight no map uses", "the owner's WZ2432R024"], "rank_inventory": ["a lamp trial", "a lit group", "the map lit", "a map that did not", "a trial nobody", "the first map", "the answers contradict"]},
    "MR-11": {"rank": ["the owner's 16 MB"]},
    "MR-12": {"rank": ["the owner's 16 MB", "a record that states neither", "the owner's CrowPanel 7.0"], "i2c_address": [""]},
    "MR-13": {"rank": ["the owner's 16 MB", "a record that states neither"]},
    "MR-14": {"rank": ["golden fp_host_v4_s3"]},
    "MR-15": {"variant": ["same module", "other module", "PSRAM unknown"], "evidence": ["capacity never enters"]},
    "MR-16": {"evidence": ["different chip families", "costs: free vs loaded", "owned, reserved and missing"],
              "match_bench": ["bench corpus:ttgo_t4_display", "bench esp32-4848s040c 2026-09-18a-inv, its sample"]},
    "MR-17": {"evidence": ["i2c: shared pair"], "match_bench": ["the best sample has no I2C scan"]},
    "MR-18": {"evidence": ["decay compared on six", "decay on five shared", "a stored full-sweep", "a v4 scan against", "one float class"]},
    "MR-19": {"evidence": ["mV differs by 3 classes"]},
    "MR-20": {"evidence": ["capacity never enters"]},
    "MR-21": {"rank": ["the touch bus names one board file", "a GT911 on 19/20 puts", "the owner's 16 MB", "the owner's WZ2432R024"], "rank_small": ["a map that states no size"]},
    "MR-22": {"device_evidence": ["the 4827S043 run", "a GT911 at 0x14", "an FT part at 0x38", "a CST816 on 33/32", "silent after its reset", "a CH422G alone", "an expander, a PMU"]},
    "MR-23": {"rank": ["golden dev-35984978-esp32-classic"]},
    "MR-24": {"match_bench": ["silicon only", "bench esp32-4848s040c 2026-09-18a-inv, its sample", "a 7-inch panel with a GT911"]},
    "MR-27": {"same_board": [""]},
    "MR-28": {"design": [""], "electrical": [""]},
    "MR-29": {"repair_candidates": ["the Elecrow 7 inch", "the Elecrow 3.5 inch", "another chip's boards", "a board with no display controller", "a board without a known size"]},
    "MR-30": {"repair_candidates": ["native USB", "a record without the console flags", "a boot strap", "a pin the board file already has", "the same strap", "flash and console pins"]},
    "MR-31": {"repair_candidates": ["a pin the record measured reserved", "a pin the record does not list", "a pin the display claims", "a pin another device owns", "one pin in two roles",
                                    "a backlight pin the record", "without a record no pin"]},
    "MR-32": {"repair_candidates": ["the touch part measured on", "a pair measured clamped"]},
    "MR-33": {"repair_candidates": ["a second unit with fewer peers", "symptoms of two classes", "a wrong backlight pin"]},
    "MR-34": {"rank_small": [""], "rank": ["the 7-inch Elecrow (4 MB flash"]},
    "MR-35": {"rank": ["the 7-inch Elecrow (4 MB flash"]},
    "MR-36": {"distance": ["A and F within", "A against F beyond", "an A read analog", "a pin's own spread", "without that spread", "a sample with no millivolts"],
              "evidence": ["A and F within", "A against F beyond", "an A read analog", "a pin's own spread", "without that spread", "a sample with no millivolts"]},
    "MR-47": {"choose": [""]},
    "MR-48": {"validate_choice": [""]},
    "MR-49": {"ledger_class": [""], "ledger": [""]},
    "MR-50": {"ai_view": [""], "choose": ["a scanned board and its unscanned twin"], "validate_choice": ["a library-sourced"]},
    "MR-51": {"rank": ["auxiliary pins"], "rank_small": ["auxiliary pins"]},
}


def tag_rules(v):
    """Add "rule" (an id, or a list) right after "name" in the cases RULE_CASES names."""
    tags = {}
    for rule, groups in RULE_CASES.items():
        for group, prefixes in groups.items():
            for prefix in prefixes:
                hits = [case for case in v[group] if case["name"].startswith(prefix)]
                assert hits, f"{rule}: no {group} case starts with {prefix!r}"
                for case in hits:
                    tags.setdefault(id(case), (case, set()))[1].add(rule)
    for case, rules in tags.values():
        ordered = sorted(rules, key=lambda rule: int(rule[3:]))
        rest = {key: value for key, value in case.items() if key != "name"}
        name = case["name"]
        case.clear()
        case.update({"name": name, "rule": ordered[0] if len(ordered) == 1 else ordered, **rest})


def build():
    cases = json.load(open(os.path.join(VEC, "inputs", "cases.json")))
    syn = json.load(open(os.path.join(VEC, "inputs", "synthetic.json")))
    bench = json.load(open(os.path.join(ROOT, "library.json")))
    v = {}
    v["parse"] = [{"name": c["name"], "in": c["in"], "out": bf.parse_record(c["in"])} for c in cases["parse"]]
    v["transcript"] = [{"name": c["name"], "in": c["in"], "out": bf.session_from_transcript(c["in"])}
                       for c in cases["transcript"]]
    v["distance"] = [{"name": c["name"], "in": c["in"],
                      "out": finite(bf.distance(*(bf.parse_record(x)["record"] for x in c["in"])))} for c in cases["distance"]]
    v["scan"] = [{"name": c["name"], "in": c["in"], "out": (lambda sc: {"scan": sc, "errors": bf.check_scan(sc) if sc else []})(
        bf.build_scan(c["in"]))} for c in cases["scan"]]
    v["derive"] = [{"name": c["name"], "in": c["in"], "out": bf.derive_decay(c["in"]["scan"], c["in"]["chip"], **c["in"].get("opts", {}))}
                   for c in cases["derive"]]
    v["variant"] = [{"name": c["name"], "in": c["in"],
                     "out": bf.variant(*(bf.parse_record(x)["record"] for x in c["in"]))} for c in cases["variant"]]
    v["evidence"] = [{"name": c["name"], "in": c["in"],
                      "out": bf.evidence(*(bf.parse_record(x)["record"] for x in c["in"]))} for c in cases["distance"]]
    owner = json.load(open(os.path.join(VEC, "inputs", "seven_inch_gt911.json")))
    sunton = next(s["fp"] for s in bench["boards"]["corpus:esp32_4827s043c"]["samples"] if "decay" in s["fp"])
    no_fall = dict(owner, decay=dict(owner["decay"], pins=" ".join(re.sub(r"f\d+", "", p) if p.split("=")[0] in ("3",) else p
                                                                    for p in owner["decay"]["pins"].split(" "))))
    for name, pair in (("a v4 scan against an old-sweep sample: the methods differ and no float class does", (owner, sunton)),
                       ("one float class differs across methods: half a class", (no_fall, sunton)),
                       ("one float class differs on one method: a whole class", (no_fall, owner))):
        v["evidence"].append({"name": name, "in": list(pair), "out": bf.evidence(*(bf.parse_record(x)["record"] for x in pair))})
    for name, pair in band_pairs(owner):
        records = [bf.parse_record(x)["record"] for x in pair]
        v["distance"].append({"name": name, "in": list(pair), "out": finite(bf.distance(*records))})
        v["evidence"].append({"name": name, "in": list(pair), "out": bf.evidence(*records)})
    v["answer_evidence"] = [{"name": c["name"], "in": c["in"], "out": bf.answer_evidence(*c["in"])}
                            for c in cases["answer_evidence"]]
    v["questions"] = []
    for c in cases["questions"]:
        v["questions"].append({"name": c["name"], "in": c["in"], "out": {
            "gains": {q["id"]: bf.gain(q, c["in"]["pool"]) for q in bf.QUESTIONS},
            "choose": bf.choose_question(c["in"]["pool"], c["in"]["asked"], None, c["in"].get("measured"))}})
    v["size_score"] = [{"name": c["name"], "in": c["in"], "out": bf.size_score(*c["in"])} for c in cases["size_score"]]
    v["ask_effects"] = [{"name": c["name"], "in": c["in"], "out": ask_effects(c["in"])} for c in cases["ask_effects"]]
    v["contradicts"] = [{"name": c["name"], "in": c["in"], "out": bf.contradicts(*c["in"])} for c in cases["contradicts"]]
    v["labels"] = [{"name": c["name"], "in": c["in"], "out": bf.normalise_label(c["in"])} for c in cases["labels"]]
    v["label_body"] = [{"name": c["name"], "in": c["in"], "out": bf.build_label(*c["in"])} for c in cases["label_body"]]
    v["secret_key"] = [{"name": c["name"], "in": c["in"], "out": bf.secret_key(c["in"])} for c in cases["secret_key"]]
    v["payload"] = [{"name": c["name"], "in": c["in"], "out": bf.build_setup_payload(c["in"])} for c in cases["payload"]]
    v["contribution"] = [{"name": c["name"], "in": c["in"], "out": bf.build_contribution(c["in"])}
                         for c in cases["contribution"]]
    v["confirmation_weight"] = [{"name": c["name"], "in": c["in"], "out": bf.confirmation_weight(c["in"])}
                                for c in cases["confirmation_weight"]]
    v["promote"] = promote_cases(bench)
    setup = json.load(open(os.path.join(VEC, "inputs", "setup.json")))

    def line_case(c):
        pins = bf.parse_pins(c["in"]["pins"]) if "pins" in c["in"] else None
        return {"parse": bs.parse_line(c["in"]["line"], pins), "normalised": bs.normalise_line(c["in"]["line"])}

    v["setup_line"] = [{"name": c["name"], "in": c["in"], "out": line_case(c)} for c in setup["setup_line"]]

    def compose_case(c):
        composed = bs.compose_line(c["in"]["fields"], c["in"].get("caps"))
        return {"compose": composed, "sealed": bs.seal_line(composed["line"]) if composed["ok"] else None}

    v["compose_line"] = [{"name": c["name"], "in": c["in"], "out": compose_case(c)} for c in setup["compose_line"]]
    v["observations"] = [{"name": c["name"], "in": c["in"], "out": bs.check_observations(c["in"])} for c in setup["observations"]]
    v["setup_rules"] = [{"name": c["name"], "in": c["in"], "out": bs.next_line(c["in"]["line"], c["in"]["observations"])}
                        for c in setup["setup_rules"]]
    corpus = json.load(open(os.path.join(ROOT, "corpus.json")))
    run = json.load(open(os.path.join(VEC, "inputs", "rank_run.json")))
    v["rank_inventory"] = [*golden_inventories(),
                           {"name": "record", "in": {"record": run["record"]}, "out": br.inventory_from_record(run["record"])},
                           {"name": "record with an e-paper answer", "in": {"record": run["record"], "answers": {"tech": "epaper"}},
                            "out": br.inventory_from_record(run["record"], {"tech": "epaper"})}]
    dev = json.load(open(os.path.join(VEC, "inputs", "device.json")))
    v["rank_inventory"] += [{"name": name, "in": {"record": record}, "out": br.inventory_from_record(record)} for name, record in [
        ("flash and PSRAM as the record states them", owner_record()),
        ("PSRAM mode none with no size is no PSRAM", owner_record(psram={"mb": None, "mode": "none", "src": "none"})),
        ("an unread PSRAM size is unstated, not none", owner_record(psram={"mb": None, "mode": None, "src": "mr"})),
        ("a record without flash or psram states neither", {k: x for k, x in owner_record().items() if k not in ("flash", "psram")})]]
    v["rank_inventory"] += [{"name": n, "in": i, "out": br.inventory_from_record(i.get("record"), None, i.get("lines"))} for n, i in lamp_inventory_inputs()]
    v["rank_inventory"] += [{"name": n, "in": i, "out": br.inventory_from_record(i.get("record"), None, i.get("lines"))} for n, i in [
        ("the 4827S043 run: its stage-2 GT911 names the touch bus", {"lines": dev["run_4827s043"]}),
        ("DEV session 740c506e: every pair scanned stuck low, no touch bus", {"lines": dev["dev_740c506e"]}),
        ("a record's i2c section names the touch bus", {"record": dict(run["record"], i2c=[{"sda": 19, "scl": 45, "a": ["5d"]}])}),
        ("an expander alone is no touch bus; lines and record together", {"lines": [{"t": "i2cscan", "sda": 8, "scl": 9, "outcome": "ok",
                                                                                   "confirmed": {"0x20": "PCA9554 defaults"}, "acked_only": []}],
                                                                        "record": {"i2c": [{"sda": 19, "scl": 45, "a": ["5d"]}]}})]]
    v["rank"] = [{"name": n, "in": inv, "out": br.rank_pin_maps(inv, corpus)} for n, inv in rank_inputs()]
    v["rank_small"] = [{"name": n, "in": {"inventory": inv, "corpus": small}, "out": br.rank_pin_maps(inv, small)} for n, inv, small in small_rank_inputs()]
    v["rank_small"] += [{"name": n, "in": {"inventory": inv, "corpus": small, "exclude": exclude}, "out": br.rank_pin_maps(inv, small, exclude)} for n, inv, small, exclude in exclude_inputs()]
    v["rank_explain"] = [{"name": case_name, "in": {"inventory": inventory, "corpus": None}, "out": explain_view(br.rank_pin_maps(inventory, corpus, explain=True))} for case_name, inventory in rank_inputs()] + [
        {"name": case_name, "in": {"inventory": inventory, "corpus": small}, "out": explain_view(br.rank_pin_maps(inventory, small, explain=True))} for case_name, inventory, small in small_rank_inputs()]
    attributes = layout_attributes()
    v["layouts"] = [{"name": name, "in": given, "out": br.rank_layouts(given["inventory"], corpus, given.get("exclude", ()), given["answers"], attributes,
                                                                         given.get("limit", br.LAYOUT_LIMIT))} for name, given in layout_inputs()]
    inventories = dict(rank_inputs())
    v["confidence"] = [{"name": name, "in": given, "out": br.rank_confidence(br.rank_pin_maps(inventories[given["rank"]], corpus, explain=True), given.get("perfect", False))}
                       for name, given in confidence_inputs()]
    decayed = [(b, sm["sample"], sm["fp"]) for b, x in bench["boards"].items() for sm in x["samples"] if sm["fp"].get("decay")]
    pairs = [(f"{b1} {s1} / {b2} {s2}", f1, f2) for i, (b1, s1, f1) in enumerate(decayed) for (b2, s2, f2) in decayed[i + 1:]]
    undecayed = {k: x for k, x in run["record"].items() if k not in ("decay", "temp_dc", "cpu_mhz")}
    pairs.append(("a record without decay is insufficient", undecayed, decayed[0][2]))
    v["design"] = [{"name": n, "in": [a, b], "out": br.design_distance(a, b)} for n, a, b in pairs]
    pinned = [(b, sm["sample"], sm["fp"]) for b, x in bench["boards"].items() for sm in x["samples"] if sm["fp"].get("pins")]
    epairs = [(f"{b1} {s1} / {b2} {s2}", f1, f2) for i, (b1, s1, f1) in enumerate(pinned) for (b2, s2, f2) in pinned[i + 1:]]
    epairs.append(("the owner's run against the 4848", run["record"], pinned[0][2]))
    v["rail"] = [{"name": n, "in": c, "out": bl.rail_step(c)} for n, c in rail_inputs() + device_rail_inputs()]
    v["stated_touch"] = [{"name": n, "in": c, "out": bl.stated_touch_step(c)} for n, c in stated_touch_inputs()]
    subset = json.load(open(os.path.join(VEC, "inputs", "device.json")))["boards"]
    v["device_evidence"] = [{"name": n, "in": i, "out": device_case(i)} for n, i in
                            [(n, {"lines": lines, "record": rec, "boards": boards}) for n, lines, rec, boards in device_inputs()]
                            + [("the corpus subset's address table", {"boards": subset})]]
    v["lamp"] = [{"name": n, "in": c, "out": bl.lamp_step(c, corpus)} for n, c in lamp_inputs()]
    v["line_roles"] = [{"name": n, "in": f, "out": bs.line_roles(f)} for n, f, _chip, _con in line_inputs()]
    v["line_risks"] = [{"name": n, "in": {"fields": f, "chip": chip, "con": con}, "out": bl.line_risks(f, chip, con)} for n, f, chip, con in line_inputs()]
    v["electrical"] = [{"name": n, "in": [a, b], "out": br.electrical_distance(a, b)} for n, a, b in epairs]
    first = pinned[0][2]
    spairs = pairs[:-1] + epairs[-1:] + [("flash size differs", first, dict(first, flash=dict(first["flash"], mb=16.0))),
                       ("PSRAM mode differs", first, dict(first, psram=dict(first.get("psram") or {}, mode="quad", src="efuse"))),
                       ("PSRAM absent on one side", first, {k: x for k, x in first.items() if k != "psram"})]
    v["same_board"] = [{"name": n, "in": [a, b], "out": br.same_board(a, b)} for n, a, b in spairs]
    inv = golden_inventory(GOLDEN_S3, driven=False)

    def fields_of(c, **extra):
        f = {"id": c["id"], "bus": c["bus"], "sig": ",".join(map(str, c["sig"])), "data": ",".join(map(str, c["data"])),
             "dw": str(c["data_width"])}
        return dict(f, **extra)

    fits = [(f"{c['id']} ({c['bus']}) on golden {GOLDEN_S3}", fields_of(c), inv) for c in corpus["candidates"][:24]]
    spi = next(c for c in corpus["candidates"] if c["bus"] == "spi")
    fits += [("a touch bus the probe measured elsewhere", fields_of(spi, tsda="11", tscl="12"), dict(inv, touch_bus={"sda": 19, "scl": 20})),
             ("the measured touch bus", fields_of(spi, tsda="19", tscl="20"), dict(inv, touch_bus={"sda": 19, "scl": 20})),
             ("a touch part answered and the line names no touch pair: a penalty, not a refusal", fields_of(spi), dict(inv, touch_bus={"sda": 19, "scl": 20})),
             ("a bare 0x38 answered elsewhere is no touch answer: the line's touch pair stands", fields_of(spi, tsda="19", tscl="20"),
              dict(inv, touch_bus={"sda": 11, "scl": 12}, i2c=[{"sda": 11, "scl": 12, "outcome": "ok", "a": ["38"], "id": {}, "source": "i2cscan", "tried": []}])),
             ("a backlight the probe found elsewhere", fields_of(spi), dict(inv, backlight=47)),
             ("a pin an answer took", fields_of(spi), dict(inv, taken=[spi["sig"][0]])),
             ("rgb on a C3 is out of reach", {"id": "x", "bus": "rgb", "sig": "1,2,3,4", "dw": "16"}, dict(inv, chip="ESP32-C3")),
             ("qspi is not gated by the probe's bus table; hex pins read", {"id": "x", "bus": "qspi", "sig": "0x9,0xa", "dw": "0x0"}, inv)]
    v["line_fit"] = [{"name": n, "in": {"fields": f, "inventory": i}, "out": br.line_fit(f, i)} for n, f, i in fits]
    s3 = run["record"]
    i2c = [("ESP32-S3 with USB-Serial-JTAG in use: no pair on 19/20", s3),
           ("ESP32-S3 on a UART bridge: 19/20 allowed", dict(s3, con={"u0": True, "usj": False})),
           ("behind a CH340 (1a86:7523): 19/20 first", dict(s3, con={"u0": True, "usj": False}, usb={"vid": 0x1A86, "pid": 0x7523})),
           ("classic ESP32", dict(s3, chip="ESP32", con={"u0": True, "usj": False})),
           ("ESP32-C3", dict(s3, chip="ESP32-C3")),
           ("ESP32-P4", dict(s3, chip="ESP32-P4"))]
    v["i2c_class"] = [{"name": name, "in": {"address": address, "id": identity}, "out": bd.classify_answer(address, identity)}
                      for name, address, identity in i2c_class_inputs()]
    v["i2c_address"] = [{"name": n, "in": i, "out": i2c_address_case(i)} for n, i in i2c_address_inputs()]
    v["i2c_pairs"] = [{"name": n, "in": r, "out": br.i2c_pairs(r, corpus)} for n, r in i2c]
    touch = setup["touch_real"] + touch_inputs()
    v["touch_evidence"] = [{"name": c["name"], "in": c["in"]["evidence"], "out": bs.check_evidence(c["in"]["evidence"])} for c in touch]
    v["touch_fit"] = [{"name": c["name"], "in": c["in"], "out": {
        "fit": bs.fit_touch(c["in"]["evidence"], c["in"]["line"]),
        "observations": bs.evidence_observations(c["in"]["evidence"], c["in"]["line"])}} for c in touch]
    v["touch_judge"] = [{"name": c["name"], "in": c["in"], "out": bt.judge_touch(c["in"]["record"], c["in"]["context"])} for c in touch_judge_inputs()]
    v["touch_judge"] = [{"name": c["name"], "in": c["in"], "out": bt.judge_touch(c["in"]["record"], c["in"]["context"])} for c in touch_judge_inputs()]
    # the bench: every sample with pins, against the library without that sample and without its whole board,
    # with no further step possible; plus answers on one board and the staged first step.
    q = []
    for bid, b in bench["boards"].items():
        for s in b["samples"]:
            if "pins" not in s["fp"]:
                continue
            q.append({"name": f"bench {bid} {s['sample']}, its sample left out", "record": s["fp"],
                      "exclude": {"sample": s["sample"]}, "can": [], "truth": bid})
            q.append({"name": f"bench {bid} {s['sample']}, its board left out", "record": s["fp"],
                      "exclude": {"board": bid}, "can": [], "truth": None})
    b = bench["boards"]["esp32-4848s040c"]["samples"][0]["fp"]
    silicon = {k: v for k, v in b.items() if k not in ("pins", "decay", "i2c")}
    q.append({"name": "silicon only: pins next", "record": silicon, "exclude": {}})
    q.append({"name": "a contradicting answer demotes the right board", "record": b, "exclude": {"sample": "2026-09-18a-inv"},
              "answers": {"shape": "round"}, "can": []})
    q.append({"name": "answers stored in the record's user section count like answers", "record": dict(b, user={"qs": 2, "shape": "round"}),
              "exclude": {"sample": "2026-09-18a-inv"}, "can": []})
    q.append({"name": "a consistent answer changes nothing", "record": b, "exclude": {"sample": "2026-09-18a-inv"},
              "answers": {"shape": "square", "tech": "dont_know"}, "can": []})
    q.append({"name": "new board, probe can still run decay", "record": b, "exclude": {"board": "esp32-4848s040c"}})
    # a 7-inch panel (GT911 on 19/20, 4 MB/8 MB) that agrees with the 4.3-inch Sunton board on decay: new, with or without it
    seven = json.load(open(os.path.join(VEC, "inputs", "seven_inch_gt911.json")))
    for label, rec in (("with decay", seven), ("without decay", {k: x for k, x in seven.items() if k not in ("decay", "temp_dc")})):
        q.append({"name": f"a 7-inch panel with a GT911 is new {label}", "record": rec, "exclude": {}, "can": [], "truth": None})
    sunton = bench["boards"]["corpus:esp32_4827s043c"]["samples"]
    decayed = next(s["fp"] for s in sunton if "decay" in s["fp"])
    scanned = next(s["fp"] for s in sunton if s["fp"].get("i2c"))
    q.append({"name": "the best sample has no I2C scan: its board's scan stands in", "record": dict(decayed, i2c=scanned["i2c"]),
              "exclude": {"sample": "2026-09-18-inv"}, "can": [], "truth": "corpus:esp32_4827s043c"})
    v["match_bench"] = match_cases("bench", bench, q)
    syn_lib = dict(syn["library"], catalogue=[])
    v["match_synthetic"] = match_cases("synthetic", syn_lib, [dict(x, exclude={}) for x in syn["queries"]])
    v["repair_candidates"], v["touch_controller_order"] = repair_cases()
    v["choose"] = choose_cases() + choose_fairness_cases()
    v["ai_view"] = visible_view_cases()
    v["ledger_class"] = ledger_class_cases()
    v["ledger"] = ledger_cases()
    v["validate_choice"] = validate_cases()
    tag_rules(v)
    return {k: {"_note": "generated by python/make_vectors.py; do not edit", "cases": c} for k, c in v.items()}


def explain_view(ranked):
    """rank_explain.json's output: the offered ids, each one's explain and the header; the ranking itself is held by rank.json."""
    return {"ids": [row["id"] for row in ranked["candidates"]], "candidates": [row["explain"] for row in ranked["candidates"]], "explain": ranked["explain"]}


def dumps(x):
    return json.dumps(x, indent=1, ensure_ascii=False) + "\n"


def golden_inventories():
    """The last record of each golden console (fixtures/golden/, HW-34) as the inventory both languages read from it."""
    out = []
    for path in sorted((pathlib.Path(ROOT) / "fixtures" / "golden").glob("*.console")):
        record = golden(path.stem)[0][-1]
        out.append({"name": f"golden {path.stem}", "in": {"record": record}, "out": br.inventory_from_record(record)})
    return out


def main():
    check = "--check" in sys.argv
    bad = []
    for name, body in build().items():
        path = os.path.join(VEC, f"{name}.json")
        text = dumps(body)
        if check:
            if not os.path.exists(path) or open(path).read() != text:
                bad.append(name)
        else:
            open(path, "w").write(text)
    if bad:
        print(f"stale vectors: {', '.join(bad)} - run python3 python/make_vectors.py", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
