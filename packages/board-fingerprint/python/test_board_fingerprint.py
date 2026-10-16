"""The Python twin against the conformance vectors, and the library and vectors against their builders. Stdlib only.

    python3 python/test_board_fingerprint.py
"""

import json
import math
import os
import re
import subprocess
import sys
import types
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from board_device import classify_answer  # noqa: E402
import board_fingerprint as bf  # noqa: E402
import board_rail as bl  # noqa: E402
import board_choose as bc  # noqa: E402
import board_rank as br  # noqa: E402
import board_setup as bs  # noqa: E402
import board_touch as bt  # noqa: E402
import build_corpus as bcorp  # noqa: E402
import make_vectors as mv  # noqa: E402


def cases(name):
    """A case's optional "rule" (an MR id or a list) names the matcher rule it demonstrates; it never changes the run."""
    found = json.load(open(os.path.join(ROOT, "vectors", f"{name}.json")))["cases"]
    for case in found:
        ids = case.get("rule", [])
        ids = [ids] if isinstance(ids, str) else ids
        assert all(re.fullmatch(r"MR-[1-9][0-9]*", rule) for rule in ids), f"{name}: {case['name']}"
    return found


def norm(x):
    return json.loads(json.dumps(mv.finite(x)))


class Vectors(unittest.TestCase):
    def test_every_group(self):
        rec = lambda x: bf.parse_record(x)["record"]  # noqa: E731
        run = {
            "parse": lambda c: bf.parse_record(c["in"]),
            "transcript": lambda c: bf.session_from_transcript(c["in"]),
            "distance": lambda c: bf.distance(rec(c["in"][0]), rec(c["in"][1])),
            "variant": lambda c: bf.variant(rec(c["in"][0]), rec(c["in"][1])),
            "evidence": lambda c: bf.evidence(rec(c["in"][0]), rec(c["in"][1])),
            "answer_evidence": lambda c: bf.answer_evidence(*c["in"]),
            "questions": lambda c: {"gains": {q["id"]: bf.gain(q, c["in"]["pool"]) for q in bf.QUESTIONS},
                                    "choose": bf.choose_question(c["in"]["pool"], c["in"]["asked"], None, c["in"].get("measured"))},
            "ask_effects": lambda c: mv.ask_effects(c["in"]),
            "size_score": lambda c: bf.size_score(*c["in"]),
            "contradicts": lambda c: bf.contradicts(*c["in"]),
            "labels": lambda c: bf.normalise_label(c["in"]),
            "label_body": lambda c: bf.build_label(*c["in"]),
            "secret_key": lambda c: bf.secret_key(c["in"]),
            "payload": lambda c: bf.build_setup_payload(c["in"]),
            "contribution": lambda c: bf.build_contribution(c["in"]),
            "confirmation_weight": lambda c: bf.confirmation_weight(c["in"]),
            "promote": lambda c: bf.promote(c["in"]["confirmations"], bench),
            "setup_line": lambda c: {"parse": bs.parse_line(c["in"]["line"], bf.parse_pins(c["in"]["pins"]) if "pins" in c["in"] else None),
                                     "normalised": bs.normalise_line(c["in"]["line"])},
            "rank_inventory": lambda c: br.inventory_from_record(c["in"].get("record"), c["in"].get("answers"), c["in"].get("lines")),
            "rank": lambda c: br.rank_pin_maps(c["in"], corpus),
            "rank_small": lambda c: br.rank_pin_maps(c["in"]["inventory"], c["in"]["corpus"], c["in"].get("exclude", ())),
            "layouts": lambda case: br.rank_layouts(case["in"]["inventory"], corpus, case["in"].get("exclude", ()), case["in"]["answers"], mv.layout_attributes(),
                                                    case["in"].get("limit", br.LAYOUT_LIMIT)),
            "confidence": lambda case: br.rank_confidence(br.rank_pin_maps(next(ranked for ranked in cases("rank") if ranked["name"] == case["in"]["rank"])["in"], corpus,
                                                                         explain=True), case["in"].get("perfect", False)),
            "rank_explain": lambda case: mv.explain_view(br.rank_pin_maps(case["in"]["inventory"], case["in"]["corpus"] or corpus, explain=True)),
            "choose": lambda c: bc.choose_step(c["in"]["state"], c["in"]["actions"]),
            "ai_view": lambda c: bc.ai_view(c["in"]),
            "ledger_class": lambda c: bc.classify_exclusion(c["in"]["entry"], c["in"]["rules"]),
            "ledger": lambda c: bc.ledger(c["in"]["record"], c["in"]["candidates"], c["in"]["rules"]),
            "validate_choice": lambda c: bc.validate_choice(c["in"]["choice"], c["in"]["state"], c["in"]["actions"], c["in"]["consent_state"]),
            "design": lambda c: br.design_distance(c["in"][0], c["in"][1]),
            "rail": lambda c: bl.rail_step(c["in"]),
            "stated_touch": lambda c: bl.stated_touch_step(c["in"]),
            "lamp": lambda c: bl.lamp_step(c["in"], corpus),
            "line_roles": lambda c: bs.line_roles(c["in"]),
            "line_risks": lambda c: bl.line_risks(c["in"]["fields"], c["in"]["chip"], c["in"]["con"]),
            "electrical": lambda c: br.electrical_distance(c["in"][0], c["in"][1]),
            "same_board": lambda c: br.same_board(c["in"][0], c["in"][1]),
            "line_fit": lambda c: br.line_fit(c["in"]["fields"], c["in"]["inventory"]),
            "i2c_pairs": lambda c: br.i2c_pairs(c["in"], corpus),
            "i2c_address": lambda case: mv.i2c_address_case(case["in"]),
            "i2c_class": lambda case: classify_answer(case["in"]["address"], case["in"]["id"]),
            "device_evidence": lambda c: mv.device_case(c["in"]),
            "repair_candidates": lambda c: mv.repair_case(c["in"]),
            "touch_controller_order": lambda c: mv.touch_order_case(c["in"]),
            "observations": lambda c: bs.check_observations(c["in"]),
            "setup_rules": lambda c: bs.next_line(c["in"]["line"], c["in"]["observations"]),
            "touch_evidence": lambda c: bs.check_evidence(c["in"]),
            "touch_judge": lambda c: bt.judge_touch(c["in"]["record"], c["in"]["context"]),
            "touch_fit": lambda c: {"fit": bs.fit_touch(c["in"]["evidence"], c["in"]["line"]),
                                    "observations": bs.evidence_observations(c["in"]["evidence"], c["in"]["line"])},
        }
        bench = bf.load_library(json.load(open(os.path.join(ROOT, "library.json"))))["library"]
        corpus = json.load(open(os.path.join(ROOT, "corpus.json")))
        for name, f in run.items():
            for c in cases(name):
                self.assertEqual(norm(f(c)), c["out"], f"{name}: {c['name']}")

    def test_external_pull_vectors(self):
        """The same file as the firmware's probe/test/vectors/external_pull.json."""
        for c in cases("external_pull"):
            got = bf.external_pull_ohms(c["millivolts"], c["top"], c["up"])
            self.assertEqual([got["ohms"], got["low"], got["high"]], c["ohms"], c["name"])

    def test_match_vectors(self):
        libs = {"bench": json.load(open(os.path.join(ROOT, "library.json"))),
                "synthetic": dict(json.load(open(os.path.join(ROOT, "vectors", "inputs", "synthetic.json")))["library"],
                                  catalogue=[])}
        for name in ("match_bench", "match_synthetic"):
            for c in cases(name):
                got = mv.match_cases(c["in"]["library"], libs[c["in"]["library"]],
                                     [dict(c["in"], name=c["name"])])[0]["out"]
                self.assertEqual(norm(got), c["out"], c["name"])

    def test_generated_files_are_current(self):
        for script in ("make_vectors.py", "build_library.py", "estimate_model.py", "build_corpus.py"):
            r = subprocess.run([sys.executable, os.path.join(HERE, script), "--check"], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)


class Rules(unittest.TestCase):
    def test_bench(self):
        for c in cases("match_bench"):
            if c["name"].endswith("its board left out"):
                self.assertNotEqual(c["out"]["decision"], "match", c["name"])

    def test_infinite_across_chips(self):
        a = bf.parse_record({"v": 2, "src": "probe", "fw": "x", "chip": "ESP32", "rev": 1, "flash": {"mb": 4}})["record"]
        b = dict(a, chip="ESP32-S3")
        self.assertTrue(math.isinf(bf.distance(a, b)["d"]))

    def test_learns_only_from_proven(self):
        import tempfile
        import estimate_model as em
        rows = [{"state": "proven", "board": "x", "answers": {"shape": "round"}},
                {"state": "user_picked", "board": "x", "answers": {"shape": "rect"}},
                {"state": "detected", "board": "x", "answers": {}}, {"board": "x", "answers": {}}]
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump(rows, f)
        used, refused = em.load_setups(f.name)
        os.unlink(f.name)
        self.assertEqual((len(used), refused), (1, 3))
        samples, refused = em.load_samples()
        self.assertEqual(refused, [])
        self.assertTrue(all(s["board"] for s in samples))

    def test_answer_reliability_needs_min_data(self):
        import estimate_model as em
        priors = json.load(open(os.path.join(ROOT, "model", "priors.json")))
        cat = [{"id": "b", "attrs": {"shape": "round"}}]
        n = priors["min_data"]["answer_n"]
        few = [{"state": "proven", "board": "b", "answers": {"shape": "rect"}}] * (n - 1)
        many = few + few[:1]
        basis = {}
        self.assertEqual(em.reliability(priors, cat, few, basis)["shape"], priors["answers"]["shape"]["rho"])
        self.assertLess(em.reliability(priors, cat, many, basis)["shape"], priors["answers"]["shape"]["rho"])

    def test_scans_rederive_the_recorded_classes_and_the_quick_form_agrees(self):
        # HW-12: the raw scan rebuilds every recorded class; read as the quick sweep it agrees with the full one,
        # m read as n, on at least 97% of the pins (5 real transcripts).
        d = os.path.join(ROOT, "library", "samples")
        n = agree = 0
        for f in sorted(os.listdir(d)):
            s = json.load(open(os.path.join(d, f)))
            for sc in (s.get("scan") or {}).values():
                chip = s["fp"]["chip"]
                full = bf.derive_decay(sc, chip)
                self.assertEqual(full, bf.decay_classes(s["fp"]["decay"], chip), f)
                self.assertEqual(full, {g: p["c"] for g, p in bf.parse_decay_pins(s["fp"]["decay"]["pins"]).items()}, f)
                quick = bf.derive_decay(sc, chip, cap_us=1000, trials=1, skip_held=True)
                folded = bf.fold_decay(full)
                n += len(quick)
                agree += sum(folded[g] == c for g, c in quick.items())
        self.assertGreaterEqual(n, 100)
        self.assertGreaterEqual(agree / n, 0.97, f"{agree}/{n}")

    def test_no_samples_carry_identity(self):
        text = open(os.path.join(ROOT, "library.json")).read().lower()
        for bad in ("mac", "board_hash", "serial"):
            self.assertNotIn(f'"{bad}"', text)


class TouchGuards(unittest.TestCase):
    def test_switching_any_guard_off_fails_a_vector(self):
        source = open(os.path.join(HERE, "board_touch.py")).read().split("\n")
        guards = [line.split("# guard:")[1] for line in source if "# guard:" in line]
        self.assertGreaterEqual(len(guards), 19)
        for guard in guards:
            switched = lambda line: line.replace("if ", "if False and (", 1).replace(":  # guard", "):  # guard", 1)  # noqa: E731
            mutated = "\n".join(switched(line) if line.endswith(f"# guard:{guard}") else line for line in source)
            module = types.ModuleType("mutated_touch")
            exec(compile(mutated, "mutated_touch.py", "exec"), module.__dict__)
            try:
                failed = any(norm(module.judge_touch(c["in"]["record"], c["in"]["context"])) != c["out"] for c in cases("touch_judge"))
            except (IndexError, TypeError):
                failed = True
            self.assertTrue(failed, f"no vector fails with {guard} off")


class ChooseGuards(unittest.TestCase):
    GROUPS = {"fact_source": "ai_view", "ledger_source": "ai_view", "not_whitelisted": "validate_choice", "i2c_write_unselected": "validate_choice",
              "no_consent": "validate_choice", "reopen_unknown": "validate_choice", "reopen_hard": "validate_choice"}

    def test_switching_any_guard_off_fails_a_vector(self):
        source = open(os.path.join(HERE, "board_choose.py")).read().split("\n")
        guards = [line.split("# guard:")[1] for line in source if "# guard:" in line]
        self.assertEqual(sorted(guards), sorted(self.GROUPS))
        runners = {"ai_view": lambda m, c: m.ai_view(c["in"]),
                   "validate_choice": lambda m, c: m.validate_choice(c["in"]["choice"], c["in"]["state"], c["in"]["actions"], c["in"]["consent_state"])}
        for guard in guards:
            mutated = "\n".join(line.replace("if ", "if False and ", 1) if f"# guard:{guard}" in line else line for line in source)
            module = types.ModuleType("mutated_choose")
            exec(compile(mutated, "mutated_choose.py", "exec"), module.__dict__)
            group = self.GROUPS[guard]
            failed = False
            for c in cases(group):
                try:
                    failed = failed or norm(runners[group](module, c)) != c["out"]
                except TypeError:
                    failed = True
            self.assertTrue(failed, f"no vector fails with {guard} off")

    def test_a_scanned_board_reads_like_an_unscanned_one(self):
        views = cases("ai_view")
        self.assertEqual(views[0]["out"], views[1]["out"])
        twins = [c for c in cases("choose") if c["name"].startswith("a scanned board and its unscanned twin")]
        self.assertEqual(twins[0]["out"], twins[1]["out"])


class ModuleField(unittest.TestCase):
    def test_module_facts_keeps_sizes_and_only_a_true_fixed(self):
        self.assertEqual(bcorp.module_facts({"flash_mb": 4, "psram": True, "psram_type": "oct"}), {"flash_mb": 4})
        self.assertEqual(bcorp.module_facts({"flash_mb": 8, "psram_mb": 0, "fixed": True, "source": "datasheet"}),
                         {"flash_mb": 8, "psram_mb": 0, "module": {"fixed": True, "source": "datasheet"}})
        self.assertEqual(bcorp.module_facts({"fixed": True}), {"module": {"fixed": True}})
        self.assertEqual(bcorp.module_facts({"flash_mb": True, "fixed": "yes", "source": "shop"}), {})
        self.assertEqual(bcorp.module_facts(None), {})


class AnswerKeys(unittest.TestCase):
    def test_a_board_file_marked_answer_key_is_a_candidate_and_the_corpus_has_them(self):
        ids = {entry["id"] for entry in json.load(open(os.path.join(ROOT, "corpus.json")))["candidates"]}
        self.assertTrue({"dis03024h", "dis08070h"} <= ids)
        try:
            import yaml  # noqa: F401
        except ImportError:
            self.skipTest("PyYAML is not installed")
        import tempfile
        text = ("id: key\nprobe: answer_key\npanel: {interface: spi, controller: ST7789, width: 240, height: 320, unverified: true, "
                "pins: {sck: 1, mosi: 2, miso: none, cs: 3, dc: 4, rst: unknown, backlight: 5}}\n")
        with tempfile.TemporaryDirectory() as directory:
            open(os.path.join(directory, "key.yml"), "w").write(text)
            open(os.path.join(directory, "plain.yml"), "w").write(text.replace("id: key", "id: plain").replace("probe: answer_key\n", ""))
            (found,) = bcorp.answer_keys(directory)
        self.assertEqual((found["id"], found["sig"], found["aliases"]), ("key", [1, 2, -2, 3, 4, -1, 5, -1], "board file, unverified"))


class ReferenceMaps(unittest.TestCase):
    def test_a_reference_board_with_a_complete_map_and_new_wiring_is_an_unverified_candidate(self):
        import tempfile
        pins = {"sck": 1, "mosi": 2, "miso": -1, "cs": 3, "dc": 4, "rst": 5, "backlight": 6}
        board = lambda name, **change: {"id": name, "mcu": "ESP32-S3", "panel": {"bus": "spi", "controller": "ST7789", "width": 240, "height": 320}, "pins": {**pins, **change}}  # noqa: E731
        boards = [board("fresh", sck=11), board("twin_of_fresh", sck=11), board("same_wiring"), board("same_but_none", miso=-2), board("no_dc", dc=None),
                  {**board("no_chip", sck=12), "mcu": "unknown"}, {**board("no_controller", sck=13), "panel": {"bus": "spi"}}]
        existing = {"id": "have", "bus": "spi", "sig": [1, 2, -1, 3, 4, 5, 6, -1], "data": [-1] * 16, "data_width": 0}
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "board-corpus.json")
            json.dump({"boards": boards}, open(path, "w"))
            corpus = bcorp.reference_maps(path, {"candidates": [existing], "boards": []})
        (added,) = corpus["candidates"][1:]
        self.assertEqual((added["id"], added["unverified"], added["controller"], added["sig"][:2]), ("fresh", True, "ST7789", [11, 2]))

    def test_the_corpus_has_the_owner_crowpanel_as_an_unverified_candidate(self):
        found = {entry["id"]: entry for entry in json.load(open(os.path.join(ROOT, "corpus.json")))["candidates"]}
        self.assertEqual((found["elecrow_crowpanel_128_rotary"]["unverified"], found["elecrow_crowpanel_128_rotary"]["sig"][:2]), (True, [10, 11]))


class Transcript(unittest.TestCase):
    def test_bound_and_credentials(self):
        text = "\n".join(["a", "setup ssid=x pass=y", "b", "c"])
        s = bf.session_from_transcript(text)
        self.assertEqual((s["log"], s["dropped"]), (["a", "b", "c"], 1))
        cut = bf.session_from_transcript(text, max_bytes=4)
        self.assertEqual((cut["log"], cut["truncated"]), (["a", "b"], True))


class Asks(unittest.TestCase):
    @staticmethod
    def board(board_id, **over):
        return {"id": board_id, "attrs": {"shape": "rect", "tech": "colour", "diag_in": 3.5, "touch": True, "res": "480x320", **over}, "w": 1}

    def test_every_question_is_asked_on_its_own_pool_and_ends_with_dont_know(self):
        board = self.board
        splits = {"shape": [board("a"), board("b", shape="round")], "tech": [board("a"), board("b", tech="epaper")],
                  "touch": [board("a"), board("b", touch=False)], "diagonal": [board("a"), board("b", diag_in=7)],
                  "resolution": [board(f"r{at}", res=res) for at, res in enumerate(
                      ["320x240", "480x320", "800x480", "1024x600", "240x240", "128x64"])]}
        self.assertEqual(sorted(splits), sorted(q["id"] for q in bf.QUESTIONS))
        for q in bf.QUESTIONS:
            chosen = bf.choose_question(splits[q["id"]], [])
            self.assertEqual(chosen and chosen["id"], q["id"])
            self.assertEqual(chosen["answers"][-1], "dont_know")

    def test_the_size_score_falls_with_distance_and_never_reaches_zero(self):
        scores = [bf.size_score("7", {"diag_in": d, "res": None})["score"] for d in (6.94, 5, 4.3, 3.5, 2.4)]
        self.assertEqual(scores, [0.99956, 0.51013, 0.243716, 0.1, 0.1])
        self.assertEqual(bf.offered_sizes([self.board("a", diag_in=6.94, res=None), self.board("b", diag_in=3.5, res=None)]), [3.5, 7.0])


if __name__ == "__main__":
    unittest.main()
