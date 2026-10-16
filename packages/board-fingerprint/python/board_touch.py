"""Server-side judge of a touch/1 record (SRV-74, SRV-75); see touch.js, its twin. Stdlib only."""

from board_setup import touch_map

JUDGE_VERSION = "touch-judge/1"
LIMITS = {"TUPLES_MAX": 12, "MARKS_MIN": 4, "MARKS_MAX": 5, "MARGIN_MIN_PX": 12, "REACTION_MIN_MS": 150, "HOLD_MIN_MS": 30,
          "HOLD_MAX_MS": 10000, "TRAVEL_PX_PER_MS": 6, "SPAN_SLACK_MS": 2000, "GAP_SLACK_MS": 1500, "SAME_TAPS": 3,
          "EXACT_PX": 1, "RAW_SPAN_MIN": 400, "CENTRE_REACH_TARGETS": 2}
FLAGS = ["replayed_nonce", "clock_regress", "clock_mismatch", "too_fast", "duplicate_point", "zero_variance", "shape"]
TRANSFORMS = [{"swap_xy": bool(bits & 4), "mirror_x": bool(bits & 2), "mirror_y": bool(bits & 1)} for bits in range(1, 8)]
# a tuple is [shown, down, up, raw_x, raw_y, x, y, pressure, mark, hit]; -1 is unknown and the probe's own hit is never read
SHOWN, DOWN, UP, RAW_X, RAW_Y, POINT_X, POINT_Y, MARK = 0, 1, 2, 3, 4, 5, 6, 8


def _is_int(x):
    return isinstance(x, int) and not isinstance(x, bool)


def _int_in(x, low, high):
    return _is_int(x) and low <= x <= high


def _malformed_marks(record):
    marks = record.get("marks")
    if not isinstance(marks, list) or not LIMITS["MARKS_MIN"] <= len(marks) <= LIMITS["MARKS_MAX"]:
        return "marks"
    return None if all(isinstance(mark, list) and len(mark) == 2 and all(_int_in(value, 0, 4096) for value in mark) for mark in marks) else "marks"


def _malformed_tuples(record):
    tuples = record.get("ev")
    if not isinstance(tuples, list) or len(tuples) > LIMITS["TUPLES_MAX"]:
        return "ev"
    for tap in tuples:
        if not isinstance(tap, list) or len(tap) != 10 or not all(_int_in(value, -1, 65535) for value in tap[:8]):
            return "ev"
        if not _int_in(tap[MARK], 0, len(record["marks"]) - 1) or not _int_in(tap[9], 0, 1):
            return "ev"
    return None


def _malformed(record):
    """The first field that is not what touch/1 allows, or None."""
    if not isinstance(record.get("nonce"), str) or not 1 <= len(record["nonce"]) <= 64:
        return "nonce"
    if record.get("bus") not in ("i2c", "spi"):
        return "bus"
    for key, high in (("w", 4096), ("h", 4096), ("target", 1024)):
        if not _int_in(record.get(key), 1, high):
            return key
    return _malformed_marks(record) or _malformed_tuples(record)


def _quadrant(width, height, x, y):
    return (0 if x * 2 < width else 1) if y * 2 < height else (3 if x * 2 < width else 2)


def _mark_state(record, mark, x, y):
    """hit inside the target box grown by the margin; near in the mark's quadrant (2 targets around a central mark); else miss."""
    target, width, height = record["target"], record["w"], record["h"]
    reach = target // 2 + max(LIMITS["MARGIN_MIN_PX"], target // 4)
    distance = max(abs(x - mark[0]), abs(y - mark[1]))
    if distance <= reach:
        return "hit"
    if abs(mark[0] * 2 - width) < target and abs(mark[1] * 2 - height) < target:
        return "near" if distance <= LIMITS["CENTRE_REACH_TARGETS"] * target else "miss"
    return "near" if _quadrant(width, height, x, y) == _quadrant(width, height, mark[0], mark[1]) else "miss"


def _largest_group(keys):
    return max([keys.count(key) for key in keys], default=0)


def _transform_name(transform):
    return "+".join(name for name in ("swap_xy", "mirror_x", "mirror_y") if transform[name])


def _explaining_transform(record, answers):
    """The one swap or mirror, applied to the mapped points, that puts every tapped mark in its box; None if none or several."""
    if len(answers) < 2:
        return None

    def fits(transform):
        for mark, tap in answers.items():
            moved = touch_map(transform, record["w"], record["h"], {"x": tap[POINT_X], "y": tap[POINT_Y]})
            if _mark_state(record, record["marks"][mark], moved["x"], moved["y"]) != "hit":
                return False
        return True

    found = [transform for transform in TRANSFORMS if fits(transform)]
    return found[0] if len(found) == 1 else None


def _identity_flags(record, context):
    out = []
    if context.get("nonce_used") is True:  # guard:replayed_used
        out.append(("replayed_nonce", "replayed_nonce:used"))
    if isinstance(context.get("nonce"), str) and context["nonce"] != record["nonce"]:  # guard:replayed_step
        out.append(("replayed_nonce", "replayed_nonce:wrong_step"))
    return out


def _timing_flags(tuples, timed):
    out = []
    for before, tap in zip(timed, timed[1:]):
        if tap[SHOWN] < before[SHOWN] or tap[DOWN] < before[UP]:  # guard:regress_between
            out.append(("clock_regress", "clock_regress:between"))
    for tap in timed:
        if tap[DOWN] < tap[SHOWN] or tap[UP] < tap[DOWN]:  # guard:regress_within
            out.append(("clock_regress", "clock_regress:within"))
        if tap[DOWN] - tap[SHOWN] < LIMITS["REACTION_MIN_MS"]:  # guard:too_fast_reaction
            out.append(("too_fast", "too_fast:reaction"))
        if 0 <= tap[UP] - tap[DOWN] < LIMITS["HOLD_MIN_MS"]:  # guard:too_fast_hold
            out.append(("too_fast", "too_fast:hold"))
        if tap[UP] - tap[DOWN] > LIMITS["HOLD_MAX_MS"]:  # guard:hold_long
            out.append(("shape", "hold_long"))
    for before, tap in zip(tuples, tuples[1:]):
        if min(before[UP], tap[DOWN], before[POINT_X], before[POINT_Y], tap[POINT_X], tap[POINT_Y]) < 0 or tap[DOWN] < before[UP]:
            continue
        squared = (tap[POINT_X] - before[POINT_X]) ** 2 + (tap[POINT_Y] - before[POINT_Y]) ** 2
        if (tap[DOWN] - before[UP]) ** 2 * LIMITS["TRAVEL_PX_PER_MS"] ** 2 < squared:  # guard:too_fast_travel
            out.append(("too_fast", "too_fast:travel"))
    return out


def _clock_flags(tuples, span, context):
    out = []
    if _is_int(context.get("elapsed_ms")) and span > context["elapsed_ms"] + LIMITS["SPAN_SLACK_MS"]:  # guard:clock_server
        out.append(("clock_mismatch", "clock_mismatch:server"))
    page = context.get("rx")
    if not isinstance(page, list) or not all(_is_int(stamp) for stamp in page):
        return out
    if len(page) != len(tuples):  # guard:clock_page_count
        return out + [("clock_mismatch", "clock_mismatch:page_count")]
    for index in range(1, len(tuples)):
        if page[index] < page[index - 1]:  # guard:regress_page
            out.append(("clock_regress", "clock_regress:page"))
        probe_gap = tuples[index][DOWN] - tuples[index - 1][DOWN]
        if min(tuples[index][DOWN], tuples[index - 1][DOWN]) >= 0 and abs(probe_gap - (page[index] - page[index - 1])) > LIMITS["GAP_SLACK_MS"]:  # guard:clock_page
            out.append(("clock_mismatch", "clock_mismatch:page"))
    return out


def _synthetic_flags(tuples, timed, offsets):
    out = []
    raws = [(tap[RAW_X], tap[RAW_Y]) for tap in tuples if min(tap[RAW_X], tap[RAW_Y]) >= 0]
    points = [(tap[POINT_X], tap[POINT_Y]) for tap in tuples if min(tap[POINT_X], tap[POINT_Y]) >= 0]
    if max(_largest_group(raws), _largest_group(points)) >= LIMITS["SAME_TAPS"]:  # guard:duplicate_point
        out.append(("duplicate_point", "duplicate_point"))
    if _largest_group([(tap[DOWN] - tap[SHOWN], tap[UP] - tap[DOWN]) for tap in timed]) >= LIMITS["SAME_TAPS"]:  # guard:zero_variance
        out.append(("zero_variance", "zero_variance"))
    exact = [offset for offset in offsets if max(abs(offset[0]), abs(offset[1])) <= LIMITS["EXACT_PX"]]
    if len(exact) >= LIMITS["SAME_TAPS"]:  # guard:offset_exact
        out.append(("shape", "offset_exact"))
    if _largest_group(offsets) >= LIMITS["SAME_TAPS"]:  # guard:offset_constant
        out.append(("shape", "offset_constant"))
    return out


def _raw_span(tuples):
    """The range of the controller's own readings per axis, or None when the bus gives none."""
    raws = [(tap[RAW_X], tap[RAW_Y]) for tap in tuples if min(tap[RAW_X], tap[RAW_Y]) >= 0]
    if not raws:
        return None
    return {"x": max(raw[0] for raw in raws) - min(raw[0] for raw in raws), "y": max(raw[1] for raw in raws) - min(raw[1] for raw in raws), "taps": len(raws)}


def _raw_flags(record, raw_span):
    """An SPI panel's readings must travel across the converter's range, which a finger on four corners does."""
    if raw_span and record["bus"] == "spi" and raw_span["taps"] >= LIMITS["SAME_TAPS"] and min(raw_span["x"], raw_span["y"]) < LIMITS["RAW_SPAN_MIN"]:  # guard:raw_span
        return [("shape", "raw_span")]
    return []


def _refusal(record):
    """Why the record cannot be judged at all (a legacy line, another version), or None."""
    if not isinstance(record, dict) or "v" not in record:
        return "legacy_probe"
    return "version" if record["v"] is True or record["v"] != 1 else None


def _judge_absent(record, context):
    """absent only on the probe's clean scan of the touch pins; a bare claim, taps beside it or an unexpected variant stay unclear."""
    scan = record["absent"]
    reasons = []
    if not (isinstance(scan, dict) and scan.get("scan") == "clean" and _int_in(scan.get("pins"), 1, 16)):  # guard:absent_unproven
        reasons.append("absent_unproven")
    if not isinstance(record.get("nonce"), str) or record.get("bus") not in ("i2c", "spi", "none"):
        reasons.append("malformed:absent")
    if record.get("ev"):  # guard:absent_with_taps
        reasons.append("absent_with_taps")
    if context.get("no_touch_variant") is False:  # guard:absent_unexpected
        reasons.append("absent_unexpected")
    found = _identity_flags(record, context) if isinstance(record.get("nonce"), str) else []
    if reasons or found:
        return {"verdict": "unclear", "marks": [], "reasons": reasons + [reason for _, reason in found],
                "flags": [flag for flag in FLAGS if any(flag == name for name, _ in found)], "features": None, "judge": JUDGE_VERSION}
    return {"verdict": "absent", "marks": [], "reasons": [], "flags": [], "features": {"pins": scan["pins"]}, "judge": JUDGE_VERSION}


def _unclear(reasons):
    return {"verdict": "unclear", "marks": [], "reasons": reasons, "flags": [], "features": None, "judge": JUDGE_VERSION}


def _verdict(kinds, doubts, stopped):
    """flags and doubts keep a set from passing; then a miss fails, an untapped mark fails only once the owner stopped."""
    if doubts:
        return "unclear", []
    if "miss" in kinds:
        return "fail", ["mark_missed"]
    if "none" in kinds:
        return ("fail", ["stopped"]) if stopped else ("unclear", ["incomplete"])
    return ("unclear", ["near_only"]) if "near" in kinds else ("pass", [])


def _mark_states(record, answers):
    states = []
    for index, mark in enumerate(record["marks"]):
        tap = answers.get(index)
        if tap is None:
            states.append({"mark": index, "state": "none", "dx": None, "dy": None})
        elif min(tap[POINT_X], tap[POINT_Y]) < 0:
            states.append({"mark": index, "state": "unknown", "dx": None, "dy": None})
        else:
            states.append({"mark": index, "state": _mark_state(record, mark, tap[POINT_X], tap[POINT_Y]),
                           "dx": tap[POINT_X] - mark[0], "dy": tap[POINT_Y] - mark[1]})
    return states


def _mark_doubts(record, context):
    columns, rows = [mark[0] for mark in record["marks"]], [mark[1] for mark in record["marks"]]
    out = []
    if (max(columns) - min(columns)) * 3 < record["w"] or (max(rows) - min(rows)) * 3 < record["h"]:  # guard:marks_clustered
        out.append("marks_clustered")
    if isinstance(context.get("marks"), list) and context["marks"] != record["marks"]:  # guard:marks_changed
        out.append("marks_changed")
    return out


def _span(timed):
    return max([tap[UP] for tap in timed], default=0) - min([tap[SHOWN] for tap in timed], default=0)


def _offsets(marks, tuples):
    """Each tap's distance from its mark's centre, for the taps whose position is known."""
    return [(tap[POINT_X] - marks[tap[MARK]][0], tap[POINT_Y] - marks[tap[MARK]][1]) for tap in tuples if min(tap[POINT_X], tap[POINT_Y]) >= 0]


def _features(tuples, timed, kinds, offsets, raw_span, transform):
    reaction, hold = [tap[DOWN] - tap[SHOWN] for tap in timed], [tap[UP] - tap[DOWN] for tap in timed]
    return {"taps": len(tuples), "hits": kinds.count("hit"), "span_ms": _span(timed) if timed else None,
            "reaction_ms": [min(reaction), max(reaction)] if timed else None, "hold_ms": [min(hold), max(hold)] if timed else None,
            "offset_px": max((max(abs(offset[0]), abs(offset[1])) for offset in offsets), default=None), "raw_span": raw_span, "transform": transform}


def judge_touch(record, context=None):
    """touch/1 record + server context -> {verdict: pass|fail|unclear|absent, marks, reasons, flags, features, judge}.

    context, all optional: nonce (the step's), nonce_used, elapsed_ms (server clock, step issue to arrival), rx (page
    arrival ms per tuple), marks (the marks the step drew), stopped (the owner ended the test before every mark), no_touch_variant (false
    when the board data has no variant without touch, so an absent claim is unexpected).
    """
    context = context if isinstance(context, dict) else {}
    refusal = _refusal(record)
    if refusal:
        return _unclear([refusal])
    if "absent" in record:
        return _judge_absent(record, context)
    bad = _malformed(record)
    if bad:
        return _unclear([f"malformed:{bad}"])
    marks, tuples = record["marks"], record["ev"]
    doubts = _mark_doubts(record, context)
    # the last tuple for a mark is its answer, so a retry round replaces a miss
    answers = {tap[MARK]: tap for tap in tuples}
    states = _mark_states(record, answers)
    kinds = [state["state"] for state in states]
    if "unknown" in kinds:
        doubts.append("position_unknown")
    timed = [tap for tap in tuples if min(tap[SHOWN:UP + 1]) >= 0]
    if len(timed) < len(tuples):
        doubts.append("timing_missing")
    span = _span(timed)
    offsets = _offsets(marks, tuples)
    raw_span = _raw_span(tuples)
    found = (_identity_flags(record, context) + _timing_flags(tuples, timed) + _clock_flags(tuples, span, context)
             + _synthetic_flags(tuples, timed, offsets) + _raw_flags(record, raw_span))
    verdict, reasons = _verdict(kinds, doubts + [flag for flag, _ in found], context.get("stopped") is True)
    tapped = {mark: tap for mark, tap in answers.items() if states[mark]["state"] in ("hit", "near", "miss")}
    transform = _explaining_transform(record, tapped) if "miss" in kinds else None
    if transform:
        reasons.append(f"transform:{_transform_name(transform)}")
    return {"verdict": verdict, "marks": states, "reasons": list(dict.fromkeys(doubts + [reason for _, reason in found] + reasons)),
            "flags": [flag for flag in FLAGS if any(flag == name for name, _ in found)],
            "features": _features(tuples, timed, kinds, offsets, raw_span, transform), "judge": JUDGE_VERSION}
