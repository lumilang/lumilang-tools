"""Estimate the matcher's model (probe/FINGERPRINT.md §2): per-attribute likelihoods from the corpus, the library's
own samples and, later, proven setups. Writes model/model.json and the MODEL block both implementations embed.

    python3 python/estimate_model.py                    write model/model.json and the embedded MODEL blocks
    python3 python/estimate_model.py --check            exit 1 unless they are what this writes
    python3 python/estimate_model.py --corpus <boards/reference directory>    first rebuild model/corpus-pins.json (needs PyYAML)
    python3 python/estimate_model.py --setups <export>  also re-estimate answer reliability from proven setups
    python3 python/estimate_model.py --calibration      print the leave-one-out table alpha and thresholds are set by

Each attribute j of a record x is compared with the same attribute of a library sample of board b. Its weight is the
log-likelihood ratio log2 P(x_j | b) / P(x_j | a board not in the library), in centibits (1/100 bit), so a match is
a sum of integers and both implementations agree exactly. P(x_j | b) comes from how often the attribute changes
between scans of one unit (measured on the library's own same-unit pairs) and between units of one model (an
estimate until min_data.unit_boards holds); the background from the corpus and the library's distinct boards.

Learns only from proven data: library samples whose prov.origin is bench or proven (build_library.py admits no
other), and setup rows whose state is "proven". Anything else is refused and counted, never used silently.
@req HW-35
"""

import argparse
import itertools
import json
import math
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import board_fingerprint as bf  # noqa: E402
from corpus_boards import load_boards  # noqa: E402

ROOT = os.path.dirname(HERE)
MODEL_DIR = os.path.join(ROOT, "model")
PRIORS = os.path.join(MODEL_DIR, "priors.json")
CORPUS_PINS = os.path.join(MODEL_DIR, "corpus-pins.json")
OUT = os.path.join(MODEL_DIR, "model.json")
SAMPLES = os.path.join(ROOT, "library", "samples")
CATALOGUE = os.path.join(ROOT, "library", "catalogue.json")
TARGETS = [(os.path.join(ROOT, "index.js"), "// "), (os.path.join(HERE, "board_fingerprint.py"), "# ")]
LOADED = "HLAX"
CLASSES = "F" + LOADED
ORIGINS = ("bench", "proven")


def cb(x, alpha=1.0):
    """alpha * log2(x) in centibits, rounded to an integer."""
    return int(round(100 * alpha * math.log2(max(x, 1e-9))))


def beta(prior, k, n):
    """Posterior mean of a rate with a Beta prior given as [mean, strength], after k events in n trials."""
    m, s = prior
    return (m * s + k) / (s + n)


# ------------------------------------------------------------------------------------------------- inputs

def corpus_pins(path):
    """The corpus's display/touch pin usage per chip family and GPIO (share of that family's maps)."""
    boards = load_boards(path)
    n, use = {}, {}
    for b in boards:
        chip = {"ESP32-S31": "ESP32-S3"}.get((b.get("mcu") or "").strip(), (b.get("mcu") or "").strip())
        if chip not in bf.CHIPS:
            continue
        pins = set()
        for v in list((b.get("pins") or {}).values()) + list((b.get("touch") or {}).values()):
            vals = v if isinstance(v, list) else list(v.values()) if isinstance(v, dict) else [v]
            pins |= {p for p in vals if isinstance(p, int) and not isinstance(p, bool) and 0 <= p <= 63}
        n[chip] = n.get(chip, 0) + 1
        for g in pins:
            use.setdefault(chip, {})[str(g)] = use.get(chip, {}).get(str(g), 0) + 1
    return {"_note": "written by python/estimate_model.py --corpus from boards/reference/esp32-display-pinmaps.yaml",
            "maps": {c: n[c] for c in sorted(n)},
            "use": {c: {g: round(use[c][g] / n[c], 4) for g in sorted(use[c], key=int)} for c in sorted(use)}}


def load_samples():
    """Library samples usable for estimation -> (samples, refused). Only bench and proven origins."""
    out, refused = [], []
    for f in sorted(os.listdir(SAMPLES)):
        if not f.endswith(".json"):
            continue
        s = json.load(open(os.path.join(SAMPLES, f)))
        p = bf.parse_record(s.get("fp"))
        if (s.get("prov") or {}).get("origin") not in ORIGINS or not p["ok"]:
            refused.append(f)
            continue
        out.append({"board": s["board"], "unit": s["unit"], "sample": s["sample"], "fp": p["record"]})
    return out, refused


def load_setups(path):
    """Proven setups' answers -> (rows, refused). A row is {state, board, answers}; only state "proven" is used."""
    rows, refused = [], 0
    for r in json.load(open(path)):
        if r.get("state") == "proven" and isinstance(r.get("board"), str) and isinstance(r.get("answers"), dict):
            rows.append(r)
        else:
            refused += 1
    return rows, refused


# ------------------------------------------------------------------------------------------------- counting

def _pairs(samples, same_unit):
    by = {}
    for s in samples:
        by.setdefault(s["board"], []).append(s)
    for b in sorted(by):
        for x, y in itertools.combinations(by[b], 2):
            if (x["unit"] == y["unit"]) == same_unit:
                yield x["fp"], y["fp"]


def _cross_pairs(samples, section="pins"):
    """One pair per two distinct boards of a chip family: each board's first sample that has the section."""
    first = {}
    for s in samples:
        if s["fp"][section]:
            first.setdefault(s["board"], s)
    for x, y in itertools.combinations([first[b] for b in sorted(first)], 2):
        if x["fp"]["chip"] == y["fp"]["chip"]:
            yield x["fp"], y["fp"]


def _shared(a, b):
    pa, pb = a["pins"] or {}, b["pins"] or {}
    return [g for g in pa if g in pb and pa[g]["c"] in bf.MEASURED and pb[g]["c"] in bf.MEASURED]


def pin_counts(pairs):
    """Ordered pair-readings per reference class and how many changed -> {class: [changed, n]}."""
    c = {k: [0, 0] for k in CLASSES}
    for a, b in pairs:
        for g in _shared(a, b):
            x, y = bf._soft(a["pins"][g]["c"]), bf._soft(b["pins"][g]["c"])
            for r, o in ((x, y), (y, x)):
                c[r][1] += 1
                c[r][0] += r != o
    return c


def mv_counts(pairs):
    k = n = 0
    for a, b in pairs:
        for g in _shared(a, b):
            p, q = a["pins"][g], b["pins"][g]
            if bf._soft(p["c"]) == bf._soft(q["c"]) in ("A", "X") and p["mvu"] is not None and q["mvu"] is not None:
                n += 1
                k += abs(p["mvu"] - q["mvu"]) >= bf.K["MV_DIFF"]
    return k, n


def decay_pair_counts(pairs):
    """[(float classes that differ, classes compared)] per pair taken with the same decay method."""
    out = []
    for a, b in pairs:
        if a["decay"] and b["decay"] and bf.decay_method(a) == bf.decay_method(b):
            D = bf.decay_pins(a, b, _shared(a, b))
            out.append((sum(bf.decay_differs(a, b, g) for g in D), len(D)))
    return out


def decay_counts(pairs):
    counts = decay_pair_counts(pairs)
    return sum(k for k, _ in counts), sum(n for _, n in counts)


# ------------------------------------------------------------------------------------------------- the model

def estimate(priors, cpins, samples, catalogue, setups=None):
    P = priors
    al = P["alpha"]
    md = P["min_data"]
    basis = {}
    units = {}
    for s in samples:
        units.setdefault(s["board"], set()).add(s["unit"])
    unit_boards = sum(1 for u in units.values() if len(u) >= 2)
    use_unit = unit_boards >= md["unit_boards"]
    same_unit = list(_pairs(samples, True))
    other_unit = list(_pairs(samples, False))
    cross = list(_cross_pairs(samples))
    cross_decay = list(_cross_pairs(samples, "decay"))

    # pins: P(observed | board) from rescans and unit variation, background per chip and GPIO
    pc, uc = pin_counts(same_unit), pin_counts(other_unit)
    pp = P["pins"]
    eps_r = {k: beta(pp["eps_rescan"][k], *pc[k]) for k in CLASSES}
    u_k = sum(uc[k][0] for k in CLASSES)
    u_n = sum(uc[k][1] for k in CLASSES)
    eps_u = beta(pp["eps_unit"], u_k, u_n) if use_unit else pp["eps_unit"][0]
    basis["pins.eps_rescan"] = {"value": {k: round(eps_r[k], 4) for k in CLASSES},
                                "n": {k: pc[k] for k in CLASSES}, "basis": "measured: same-unit library pairs, Beta prior"}
    basis["pins.eps_contamination"] = {"value": pp["eps_contamination"], "basis": "measured: worst cross-build change"}
    basis["pins.eps_unit"] = {"value": round(eps_u, 4), "n": [u_k, u_n], "unit_boards": unit_boards,
                              "basis": "measured: different-unit pairs" if use_unit else
                              f"estimate: fewer than {md['unit_boards']} boards with two units ({unit_boards})"}
    first = {}
    for s in samples:
        if s["fp"]["pins"]:
            first.setdefault(s["board"], s["fp"])
    phi = dict(pp["phi"])
    lib_loaded = {c: 0 for c in LOADED}
    for fp in first.values():
        for p in fp["pins"].values():
            c = bf._soft(p["c"])
            if c in LOADED:
                lib_loaded[c] += 1
    tot = sum(lib_loaded.values())
    phi = {c: (pp["phi"][c] * 20 + lib_loaded[c]) / (20 + tot) for c in LOADED}
    basis["pins.phi"] = {"value": {c: round(phi[c], 4) for c in LOADED}, "n": lib_loaded,
                         "basis": "measured: loaded classes of the distinct library boards, prior of strength 20"}
    unit_to = {"F": {c: phi[c] for c in LOADED}}
    for r in LOADED:
        rest = 1 - phi[r]
        unit_to[r] = {"F": pp["unit_to_free"], **{c: (1 - pp["unit_to_free"]) * phi[c] / rest for c in LOADED if c != r}}
    cont = pp["eps_contamination"]
    eps = {r: eps_r[r] + eps_u + cont for r in CLASSES}
    a = al["pins"]
    w_same = {r: cb(1 - eps[r], a) for r in CLASSES}
    w_diff = {}
    for r in CLASSES:
        for x in CLASSES:
            if x != r:
                e = eps_r[r] * pp["rescan_to"][r].get(x, 0) + eps_u * unit_to[r].get(x, 0) + cont / (len(CLASSES) - 1)
                w_diff[f"{r}{x}"] = cb(max(e, 1e-4), a)
    lam = {}
    for chip in bf.CHIPS:
        use = cpins["use"].get(chip, {})
        table = {}
        for g in sorted(set(use) | {str(x) for fp in first.values() if fp["chip"] == chip for x in fp["pins"]}, key=int):
            l0 = 1 - (1 - use.get(g, 0) * pp["p_display_loaded"]) * (1 - pp["offdisplay"])
            k = n = 0
            for fp in first.values():
                if fp["chip"] == chip and g in fp["pins"] and fp["pins"][g]["c"] in bf.MEASURED:
                    n += 1
                    k += fp["pins"][g]["c"] != "F"
            lv = beta([l0, pp["lam_strength"]], k, n)
            table[g] = [cb(1 - lv, a), cb(lv, a)]
        l0 = pp["offdisplay"]
        table["_"] = [cb(1 - l0, a), cb(l0, a)]
        lam[chip] = table
    w_phi = {c: cb(phi[c], a) for c in LOADED}

    # mV on A/X pins of the same class
    mk, mn = mv_counts(same_unit + other_unit)
    eps_mv = beta(P["mv"]["eps"], mk, mn)
    bk, bn = mv_counts(cross)
    p_mv = beta(P["mv"]["p_bg"], bn - bk, bn)
    basis["mv"] = {"eps": round(eps_mv, 4), "n_same": [mk, mn], "p_bg": round(p_mv, 4), "n_cross": [bn - bk, bn],
                   "basis": "measured: library pairs, Beta priors"}

    # decay classes
    dk, dn = decay_counts(same_unit)
    eps_d_r = beta(P["decay"]["eps_rescan"], dk, dn)
    duk, dun = decay_counts(other_unit)
    eps_d_u = beta(P["decay"]["eps_unit"], duk, dun) if use_unit else P["decay"]["eps_unit"][0]
    ck, cn = decay_counts(cross_decay)
    p_d = beta(P["decay"]["p_bg"], cn - ck, cn)
    eps_d = eps_d_r + eps_d_u
    # the cap leaves the prior only when unit pairs exist: then no same-board pair may cost more than the cap
    cap_classes = max([P["decay"]["cap_classes"]] + [k for k, _ in decay_pair_counts(other_unit)]) if use_unit else P["decay"]["cap_classes"]
    basis["decay"] = {"cap_classes": cap_classes, "eps_rescan": round(eps_d_r, 4), "n_rescan": [dk, dn], "eps_unit": round(eps_d_u, 4),
                      "n_unit": [duk, dun], "p_bg": round(p_d, 4), "n_cross": [cn - ck, cn],
                      "basis": "rescan and background measured on library pairs; unit "
                               + ("measured" if use_unit else "estimate")}

    i2, us, st = P["i2c"], P["usb"], P["strap"]
    sk, sn = st["eps"]
    for x, y in same_unit:
        if x["strap"] is not None and y["strap"] is not None:
            sn += 1
            sk += x["strap"] != y["strap"]
    eps_s = (sk + 1) / (sn + 2)
    d_diff = cb(eps_d / (1 - p_d), al["decay"])
    model = {
        "format": "board-fingerprint-model", "v": 1, "unit": "centibit",
        "pins": {"same": w_same, "diff": w_diff, "phi": w_phi, "lam": lam},
        "mv": {"same": cb((1 - eps_mv) / p_mv, al["mv"]), "diff": cb(eps_mv / (1 - p_mv), al["mv"])},
        "decay": {"same": cb((1 - eps_d) / p_d, al["decay"]), "diff": d_diff, "diff_mixed": int(d_diff * P["decay"]["mixed_share"]),
                  "cap": -d_diff * cap_classes},
        "i2c": {"same": cb((1 - i2["eps"]) / i2["p_bg"], al["i2c"]), "diff": cb(i2["eps"] / (1 - i2["p_bg"]), al["i2c"])},
        "usb": {"same": {v: cb((1 - us["eps"]) / p, al["usb"]) for v, p in us["bg"].items()},
                "diff": {v: cb(us["eps"] / (1 - p), al["usb"]) for v, p in us["bg"].items()}},
        "strap": {"same": cb((1 - eps_s) / st["bg"], al["strap"]), "diff": cb(eps_s / (1 - st["bg"]), al["strap"])},
        "answers": answers_model(P, catalogue, setups, basis),
        "thresholds": {k: (int(round(v * 100)) if k.startswith("T_") else v)
                       for k, v in P["thresholds"].items() if k != "basis"},
        "prior": {"new_min": P["prior"]["new_min"], "new_max": P["prior"]["new_max"]},
    }
    basis["strap.eps"] = {"value": round(eps_s, 4), "n": [sk, sn], "basis": "measured: boots and same-unit pairs, Laplace"}
    return model, basis


DIAG_IDS = next(q for q in bf.QUESTIONS if q["id"] == "diagonal")["answers"]


def _p_answer(q, rho, t, a, answers, adjacent=None):
    """P(person answers a | the board's attribute is t) for a question with a fixed answer list."""
    if a == t:
        return rho
    if q == "diagonal":
        i, j = answers.index(t), answers.index(a)
        near = [x for x in (i - 1, i + 1) if 0 <= x < len(answers)]
        far = len(answers) - 1 - len(near)
        if j in near:
            return (1 - rho) * (adjacent if far else 1) / len(near)
        return (1 - rho) * (1 - adjacent) / far
    return (1 - rho) / (len(answers) - 1)


def answers_model(P, catalogue, setups, basis):
    """Answer likelihood tables: w[t][a] = log2 P(a | attribute t) / P_bg(a), in centibits."""
    out = {}
    al = P["alpha"]["answers"]
    s = P["answers_bg_strength"]
    rel = reliability(P, catalogue, setups, basis)
    for q in bf.QUESTIONS:
        qid = q["id"]
        rho = rel[qid]
        counts = {}
        for c in catalogue:
            o = bf.outcome(qid, c.get("attrs"))
            if o is not None:
                counts[o] = counts.get(o, 0) + 1
        n = sum(counts.values())
        entry = {"rho": round(rho, 4), "pdk": P["answers"][qid]["pdk"]}
        if q["answers"] is not None:
            ans = q["answers"]
            fixed = P.get("answers_bg", {}).get(qid)
            if fixed:
                z = sum(fixed.get(a, 0) + 0.001 for a in ans)
                bg = {a: (fixed.get(a, 0) + 0.001) / z for a in ans}
            else:
                bg = {a: (counts.get(a, 0) + s) / (n + s * len(ans)) for a in ans}
            adj = P["answers"][qid].get("adjacent")
            if adj is not None:
                entry["adjacent"] = adj
            # the background of an answer: a board not in the library, drawn by the attribute shares, answered
            # through the same fallible channel
            pa = {a: sum(bg[t] * _p_answer(qid, rho, t, a, ans, adj) for t in ans) for a in ans}
            entry["w"] = {t: {a: cb(_p_answer(qid, rho, t, a, ans, adj) / pa[a], al) for a in ans} for t in ans}
        else:
            k = len(counts) + 1
            bg = {a: (counts[a] + s) / (n + s * k) for a in sorted(counts)}
            other = s / (n + s * k)
            entry["same"] = {**{a: cb(rho / bg[a], al) for a in bg}, "_": cb(rho / other, al)}
            entry["diff"] = cb(1 - rho, al)
        out[qid] = entry
    return out


def reliability(P, catalogue, setups, basis):
    """Each question's rho: the estimate, or measured from proven setups once min_data.answer_n holds."""
    attrs = {c["id"]: c.get("attrs") for c in catalogue}
    rel = {}
    for q in bf.QUESTIONS:
        qid = q["id"]
        prior = P["answers"][qid]["rho"]
        k = n = 0
        for r in setups or []:
            a = r["answers"].get(qid)
            t = bf.outcome(qid, attrs.get(r["board"]))
            if a in (None, "dont_know") or t is None:
                continue
            n += 1
            k += a == t
        use = n >= P["min_data"]["answer_n"]
        rel[qid] = beta([prior, 20], k, n) if use else prior
        basis[f"answers.{qid}.rho"] = {"value": round(rel[qid], 4), "n": [k, n],
                                       "basis": "measured: proven setups" if use else "estimate"}
    return rel


# ------------------------------------------------------------------------------------------------- writing

BEGIN = "BEGIN MODEL (generated by python/estimate_model.py from model/model.json; do not edit)"
END = "END MODEL"


def compact(model):
    return json.dumps(model, separators=(",", ":"), sort_keys=True)


def embed(text, prefix, model):
    body = compact(model)
    if prefix == "# ":
        line = f"MODEL = json.loads(r'''{body}''')"
    else:
        line = f"export const MODEL = deepFreeze({body});"
    rx = re.compile(re.escape(prefix + BEGIN) + r"\n.*?\n" + re.escape(prefix + END), re.S)
    if not rx.search(text):
        raise SystemExit(f"no {BEGIN} block")
    return rx.sub(lambda _m: f"{prefix}{BEGIN}\n{line}\n{prefix}{END}", text)


def calibration(model, samples):
    """Leave-one-sample-out over the library: posterior of the true board per bin, and the decisions."""
    lib = {"format": "board-fingerprint-library", "v": 1, "version": "loo", "boards": {}}
    raw = {}
    for f in sorted(os.listdir(SAMPLES)):
        if f.endswith(".json"):
            s = json.load(open(os.path.join(SAMPLES, f)))
            raw.setdefault(s["board"], []).append(s)
    rows = []
    for b in sorted(raw):
        for s in raw[b]:
            if "pins" not in s["fp"]:
                continue
            lj = json.loads(json.dumps(dict(lib, boards={k: {"samples": [x for x in v if x is not s]} for k, v in raw.items()})))
            L = bf.load_library(lj)["library"]
            r = bf.match(bf.parse_record(s["fp"])["record"], L, can=[], model=model)
            rows.append((b, s["sample"], r["decision"], r["best"], r["candidates"][0]["p"] if r["candidates"] else None))
    print("| board | sample | decision | best | p(best) |\n|---|---|---|---|---|")
    for row in rows:
        print("| " + " | ".join(str(x) for x in row) + " |")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--corpus")
    ap.add_argument("--setups")
    ap.add_argument("--calibration", action="store_true")
    a = ap.parse_args()
    if a.corpus:
        open(CORPUS_PINS, "w").write(json.dumps(corpus_pins(a.corpus), indent=1) + "\n")
    priors = json.load(open(PRIORS))
    samples, refused = load_samples()
    if refused:
        print(f"refused {len(refused)} samples that are not bench or proven: {', '.join(refused)}", file=sys.stderr)
        return 1
    setups = None
    if a.setups:
        setups, bad = load_setups(a.setups)
        print(f"setups: {len(setups)} proven used, {bad} not proven refused", file=sys.stderr)
    model, basis = estimate(priors, json.load(open(CORPUS_PINS)), samples, json.load(open(CATALOGUE)), setups)
    text = json.dumps({"model": model, "basis": basis}, indent=1, sort_keys=True) + "\n"
    if a.calibration:
        calibration(model, samples)
        return 0
    stale = []
    if a.check:
        if not os.path.exists(OUT) or open(OUT).read() != text:
            stale.append(OUT)
    else:
        open(OUT, "w").write(text)
    for path, prefix in TARGETS:
        src = open(path).read()
        new = embed(src, prefix, model)
        if a.check:
            if new != src:
                stale.append(path)
        elif new != src:
            open(path, "w").write(new)
    if stale:
        print(f"stale: {', '.join(os.path.relpath(p, ROOT) for p in stale)} - run python3 python/estimate_model.py",
              file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
