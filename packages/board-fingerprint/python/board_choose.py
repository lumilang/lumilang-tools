"""The next owner step, chosen by information gain and bounded by a validator; pure, no I/O. choose.js is its twin, both held to vectors/{choose,ledger,ledger_class,validate_choice,ai_view}.json.

Contract and provenance: see the header of choose.js. Every fact and ledger entry carries a source; ai_view keeps declared and measured only.
"""

import json
import math

from board_rank import _score as score_map
from board_rank import rank_pin_maps

MIN_GAIN_BITS = 0.2
VISIBLE_SOURCES = ("declared", "measured")
DEFAULT_RELIABILITY, DEFAULT_DONT_KNOW = 0.9, 0.02


def _round(value):
    return math.floor(value * 1e6 + 0.5) / 1e6


def _key(candidate, keys):
    values = [candidate["facts"].get(key) for key in keys]
    if any(value is None for value in values):
        return None
    return json.dumps(values[0] if len(keys) == 1 else values, separators=(",", ":"))


def ai_view(state):
    """The state as the AI and the chooser may see it: per candidate only id, config, aspects and declared or measured facts."""
    candidates = []
    for candidate in state["candidates"]:
        facts = {}
        for key, fact in (candidate.get("facts") or {}).items():
            if isinstance(fact, dict) and fact.get("source") in VISIBLE_SOURCES:  # guard:fact_source
                facts[key] = fact.get("value")
        candidates.append({"id": candidate["id"], "config": candidate.get("config"), "aspects": candidate.get("aspects"), "facts": facts})
    ledger = []
    for entry in state.get("ledger") or []:
        if entry.get("source") in VISIBLE_SOURCES:  # guard:ledger_source
            ledger.append(entry)
    return {"candidates": candidates, "taken": state.get("taken") or [], "ledger": ledger}


def _outcome_row(value, outcomes, reliability, dont_know):
    row = {}
    for outcome in outcomes:
        if value is None:
            row[outcome] = 1 / len(outcomes)
        elif len(outcomes) == 1:
            row[outcome] = 1
        else:
            row[outcome] = reliability if outcome == value else (1 - reliability) / (len(outcomes) - 1)
        row[outcome] *= 1 - dont_know
    row["dk"] = dont_know
    return row


def _score_action(candidates, action):
    count, keys = len(candidates), action["reveals"]
    tested = json.dumps(action["test"], separators=(",", ":")) if "test" in action else None
    values = []
    for candidate in candidates:
        value = _key(candidate, keys)
        values.append(value if tested is None or value is None else "ok" if value == tested else "not_ok")
    outcomes = sorted({value for value in values if value is not None}) if tested is None else ["ok", "not_ok"]
    base = {"id": action["id"], "drive": action["drive"]}
    if not outcomes:
        return {**base, "bits": 0, "expected_left": count, "worst": count, "blocks": [count]}
    reliability, dont_know = action.get("reliability", DEFAULT_RELIABILITY), action.get("dont_know", DEFAULT_DONT_KNOW)
    rows = [_outcome_row(value, outcomes, reliability, dont_know) for value in values]
    every = [*outcomes, "dk"]
    marginal = {outcome: sum(row[outcome] / count for row in rows) for outcome in every}
    bits = 0.0
    for row in rows:
        for outcome in every:
            if row[outcome] > 0 and marginal[outcome] > 0:
                bits += (row[outcome] / count) * math.log2(row[outcome] / marginal[outcome])

    def block_of(outcome):
        return sum(1 for value in values if value is None or value == outcome)

    expected_left, worst = 0.0, 0
    for value in values:
        for outcome in outcomes if value is None else [value]:
            share = len(outcomes) if value is None else 1
            expected_left += block_of(outcome) / count / share
            worst = max(worst, block_of(outcome))
    blocks = sorted((block_of(outcome) for outcome in outcomes), reverse=True)
    return {**base, "bits": _round(bits), "expected_left": _round(expected_left), "worst": worst, "blocks": blocks}


def choose_step(state, actions):
    """The action with the most information per owner second, a no-drive action before any drive; `why` is a code."""
    view = ai_view(state)
    candidates, taken = view["candidates"], view["taken"]

    def stop(why, scores=None):
        return {"action": None, "why": why, "bits": 0, "expected_split": None, "scores": scores or []}

    if not candidates:
        return stop("no_candidates")
    configs = {json.dumps(candidate["config"]) for candidate in candidates}
    if len(candidates) == 1 or (len(configs) == 1 and "null" not in configs):
        return stop("one_class")
    scored = [_score_action(candidates, action) for action in actions
              if not (action["reveals"] and all(key in taken for key in action["reveals"]))]
    scored.sort(key=lambda score: (-score["bits"], score["id"]))
    cost_of = {action["id"]: max(action["cost_s"], 1) for action in actions}
    worthwhile = [score for score in scored if score["bits"] >= MIN_GAIN_BITS]

    def best(tier):
        top = None
        for score in tier:
            gain = score["bits"] / cost_of[score["id"]]
            if top is None or gain > top["bits"] / cost_of[top["id"]] or (gain == top["bits"] / cost_of[top["id"]] and score["id"] < top["id"]):
                top = score
        return top

    free = best([score for score in worthwhile if score["drive"] == "none"])
    pick = free or best(worthwhile)
    listed = [{key: score[key] for key in ("id", "drive", "bits", "expected_left", "worst")} for score in scored]
    if pick is None:
        return stop("no_gain", listed)
    return {"action": pick["id"], "why": "best_gain_per_cost" if free else "drive_only", "bits": pick["bits"],
            "expected_split": {"expected_left": pick["expected_left"], "worst": pick["worst"], "blocks": pick["blocks"]}, "scores": listed}


EXCLUSION_RULES = {
    "board file:chip": ("MR-1", "hard"),
    "board file:flash": ("MR-2", "hard"),
    "board file:psram": ("MR-2", "hard"),
    "board file:touch_pins": ("MR-3", "hard"),
    "board file:pins": ("MR-6", "hard"),
    "pin inventory:pin": ("MR-6", "hard"),
    "answer:taken": ("MR-6", "hard"),
}


def _i2c_rule(entry):
    if entry.get("address") is not None:
        return "i2c_address"
    return "MR-4" if entry.get("record_pair") else "MR-5"


def classify_exclusion(entry, rules=None):
    key = f"{entry['source']}:{entry['by']}"
    if entry["by"] == "i2c" and entry["source"] == "board file":
        rule, kind = _i2c_rule(entry), "soft"
    else:
        rule, kind = EXCLUSION_RULES.get(key, (key, "hard"))
    return {"rule": rule, "class": "defect" if (rules or {}).get(rule) == "defect" else kind}


def _evidence(entry):
    if entry.get("why") is not None:
        return entry["why"]
    if entry["by"] == "taken":
        return f"pin {entry['pin']} was taken by an answer"
    return f"{entry['pins']} of {entry['of']} claimed pins, first {entry['pin']}, are reserved or not measured"


def ledger(record, candidates, rules=None):
    ranked = rank_pin_maps(record, candidates)
    rules = rules or {}

    def entry(board, rule, evidence, kind):
        return {"id": board, "rule": rule, "evidence": evidence, "class": "defect" if rules.get(rule) == "defect" else kind, "source": "measured"}

    if ranked["refused"]:
        return [entry(ranked["refused"]["id"], "MR-7", ranked["refused"]["why"], "hard")]
    entries = [{"id": excluded["id"], **classify_exclusion(excluded, rules), "evidence": _evidence(excluded), "source": "measured"} for excluded in ranked["ruled_out"]]
    listed = {excluded["id"] for excluded in entries}
    for candidate in candidates["candidates"]:
        if candidate["id"] in listed:
            continue
        fit = score_map(candidate, record, True)
        if fit["why"] == "reserved":
            entries.append(entry(candidate["id"], "MR-6", f"pin {fit['pin']} of the map is reserved or not measured", "hard"))
        elif fit["why"] == "data_grounded":
            entries.append(entry(candidate["id"], "MR-6", f"pin {fit['pin']} carries data and is held low", "hard"))
        elif fit["why"] == "bus":
            entries.append(entry(candidate["id"], "MR-7", f"this chip cannot drive the {candidate['bus']} bus", "hard"))
        elif record.get("panel_class") == "epaper" and candidate["bus"] in ("i80", "rgb"):
            entries.append(entry(candidate["id"], "MR-8", f"an e-paper answer drops the {candidate['bus']} map", "soft"))
    return entries


def reopenable(entries):
    hard = {entry["id"] for entry in entries if entry["class"] in ("hard", "hard-by-owner")}
    return sorted({entry["id"] for entry in entries if entry["class"] not in ("hard", "hard-by-owner") and entry["id"] not in hard})


def validate_choice(choice, state, actions, consent_state):
    """Whether a choice may run; reason is a code. Every `guard:` line is held by a test that fails when it is switched off."""
    action = next((entry for entry in actions if entry["id"] == choice["action_id"]), None)
    if action is None:  # guard:not_whitelisted
        return {"ok": False, "reason": "not_whitelisted"}
    if action["drive"] == "i2c_write" and not consent_state.get("selected"):  # guard:i2c_write_unselected
        return {"ok": False, "reason": "i2c_write_unselected"}
    if action["drive"] != "none" and not (action["consent"] == "candidate" and choice.get("board") in consent_state["boards"]):  # guard:no_consent
        return {"ok": False, "reason": "no_consent"}
    entries = ai_view(state)["ledger"]
    open_ids = reopenable(entries)
    for board in choice.get("reopen") or []:
        if not any(entry["id"] == board for entry in entries):  # guard:reopen_unknown
            return {"ok": False, "reason": "reopen_unknown"}
        if board not in open_ids:  # guard:reopen_hard
            return {"ok": False, "reason": "reopen_hard"}
    return {"ok": True, "reason": None}
