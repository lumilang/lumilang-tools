"""Write vectors/*.json: the conformance vectors both implementations are held to (HW-35).

    python3 python/make_vectors.py           write them from vectors/inputs/*.json, the bench library and this twin
    python3 python/make_vectors.py --check   exit 1 unless vectors/*.json are what this writes

The expected outputs come from the Python twin; test/vectors.test.js holds index.js to exactly them, so the two
implementations agree case by case. Whether an output is *right* is held by the assertions in the tests and the
probe/FINGERPRINT.md rules each case is named after.
"""

import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import board_fingerprint as bf  # noqa: E402

ROOT = os.path.dirname(HERE)
VEC = os.path.join(ROOT, "vectors")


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
                "plausible": proof == "qr", "digits_ok": proof == "digits", "day": day, **kw}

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
    v["decay_agreement"] = [{"name": c["name"], "in": c["in"], "out": bf.decay_agreement(bf.parse_record(c["in"])["record"])}
                            for c in cases["decay_agreement"]]
    v["scan"] = [{"name": c["name"], "in": c["in"], "out": (lambda sc: {"scan": sc, "errors": bf.check_scan(sc) if sc else []})(
        bf.build_scan(c["in"]))} for c in cases["scan"]]
    v["derive"] = [{"name": c["name"], "in": c["in"], "out": bf.derive_decay(c["in"]["scan"], c["in"]["chip"], **c["in"].get("opts", {}))}
                   for c in cases["derive"]]
    v["variant"] = [{"name": c["name"], "in": c["in"],
                     "out": bf.variant(*(bf.parse_record(x)["record"] for x in c["in"]))} for c in cases["variant"]]
    v["evidence"] = [{"name": c["name"], "in": c["in"],
                      "out": bf.evidence(*(bf.parse_record(x)["record"] for x in c["in"]))} for c in cases["distance"]]
    v["answer_evidence"] = [{"name": c["name"], "in": c["in"], "out": bf.answer_evidence(*c["in"])}
                            for c in cases["answer_evidence"]]
    v["questions"] = []
    for c in cases["questions"]:
        v["questions"].append({"name": c["name"], "in": c["in"], "out": {
            "gains": {q["id"]: bf.gain(q, c["in"]["pool"]) for q in bf.QUESTIONS},
            "choose": bf.choose_question(c["in"]["pool"], c["in"]["asked"])}})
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
    v["match_bench"] = match_cases("bench", bench, q)
    syn_lib = dict(syn["library"], catalogue=[])
    v["match_synthetic"] = match_cases("synthetic", syn_lib, [dict(x, exclude={}) for x in syn["queries"]])
    return {k: {"_note": "generated by python/make_vectors.py; do not edit", "cases": c} for k, c in v.items()}


def dumps(x):
    return json.dumps(x, indent=1, ensure_ascii=False) + "\n"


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
