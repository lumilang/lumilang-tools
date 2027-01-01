"""The Python twin against the conformance vectors, and the library and vectors against their builders. Stdlib only.

    python3 python/test_board_fingerprint.py
"""

import importlib.util
import json
import math
import os
import pathlib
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
import build_library as blib  # noqa: E402
import bundle_boards as bb  # noqa: E402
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
            "compose_line": lambda c: (lambda composed: {"compose": composed, "sealed": bs.seal_line(composed["line"]) if composed["ok"] else None})(
                bs.compose_line(c["in"]["fields"], c["in"].get("caps"))),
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

    def test_embedded_model_is_current(self):
        r = subprocess.run([sys.executable, os.path.join(HERE, "estimate_model.py"), "--check"], capture_output=True, text=True)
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


FACT_NAMES = ["chip", "flash_mb", "psram_mb", "display_bus", "display_controller", "display_width", "display_height", "display_pins", "touch_part", "touch_addr",
              "touch_pins", "i2c_buses", "expanders", "battery", "aux_pins", "i2c_complete"]
NONE_OF = {"psram_mb": 0, "i2c_buses": []}


def bundle_record(identifier, curated=False, aliases=(), none=(), revisions=(), **facts):
    """A bundle record: each keyword a stated fact (None leaves it unknown), each name in `none` a fact a source says is none, every other fact unknown."""
    stated = {"layer": "curated" if curated else "reference", "source": ["test"], "unverified": True}
    record_facts = {name: {"state": "unknown", "value": None} for name in FACT_NAMES}
    record_facts.update({name: {**stated, "state": "value", "value": value} for name, value in facts.items() if value is not None})
    record_facts.update({name: {**stated, "state": "none", "value": NONE_OF[name]} for name in none})
    return {"id": identifier, "name": None, "vendor": None, "aliases": list(aliases), "labels": [], "verified": False, "facts": record_facts, "revisions": list(revisions),
            "layers": {"curated": f"boards/{identifier}.yml" if curated else None, "reference": [] if curated else [identifier]}}


# PyYAML is a dev tool; CI's bundle step has it and builds the real files through the same code.
needs_yaml = unittest.skipUnless(importlib.util.find_spec("yaml"), "PyYAML reads the board files")


def write_bundle(directory, records, files=None):
    """boards/board-data.json holding `records`, and the board files named in `files` {id: text}, in `directory`."""
    path = os.path.join(directory, "board-data.json")
    json.dump({"format": "board-data", "v": 1, "facts": FACT_NAMES, "boards": records}, open(path, "w"))
    for identifier, text in (files or {}).items():
        open(os.path.join(directory, f"{identifier}.yml"), "w").write(text)
    return bb.Bundle(path)


SPI_PINS = {"sck": 1, "mosi": 2, "miso": 3, "cs": 4, "dc": 5, "rst": 6, "backlight": 7}
SPI_MAP = {"chip": "ESP32-S3", "display_bus": "spi", "display_controller": "ST7789", "display_width": 240, "display_height": 320}


def spi_record(identifier, pins=None, **change):
    """A reference board on an SPI display; `pins` changes the wiring (None removes a pin), `change` any other fact."""
    wiring = {role: pin for role, pin in {**SPI_PINS, **(pins or {})}.items() if pin is not None}
    return bundle_record(identifier, **{**SPI_MAP, "display_pins": wiring, **change})


class TouchPair(unittest.TestCase):
    def test_a_map_that_states_the_answered_pair_stays_whatever_its_size(self):
        def row(identifier, width, **facts):
            return {"id": identifier, "controller": "ST7789", "bus": "spi", "w": width, "h": width, "sig": [1, 2, -1, -1, 3, -1, -1, -1], "data": [-1] * 16, "data_width": 0, "aliases": "", **facts}
        named, twin, silent = row("named", 240, touch=[19, 45, -1, -1]), row("twin", 320, touch=[19, 45, -1, -1]), row("silent", 320)
        corpus = {"boards": [named], "candidates": [named, twin, silent], "refs": []}
        record = {"chip": "ESP32-S3", "pins": " ".join(f"{gpio}=F10" for gpio in (1, 2, 3, 19, 45))}
        scan = {"t": "i2cscan", "sda": 19, "scl": 45, "outcome": "ok", "confirmed": {}, "acked_only": ["5d"]}
        ranked = br.rank_pin_maps(br.inventory_from_record(record, {}, [scan]), corpus)
        self.assertEqual(ranked["matched"], "named")
        self.assertEqual([entry["id"] for entry in ranked["ruled_out"] if entry["by"] == "i2c"], ["silent"])


class RoundScreens(unittest.TestCase):
    def test_every_listed_round_screen_is_round_in_the_committed_catalogue(self):
        with open(os.path.join(blib.LIB, "catalogue.json")) as file:
            shapes = {row["id"].removeprefix("corpus:"): row["attrs"]["shape"] for row in json.load(file)}
        self.assertEqual({name: shapes[name] for name in blib.KNOWN["round"] if name in shapes and shapes[name] != "round"}, {})


class BundleMaps(unittest.TestCase):
    @staticmethod
    def built(records, previous=None, files=None):
        import tempfile
        with tempfile.TemporaryDirectory() as directory:
            return bcorp.build(write_bundle(directory, records, files), "commit", previous or {"boards": [], "candidates": []})

    @staticmethod
    def previous_map(identifier):
        return {"boards": [], "candidates": [{"id": identifier}]}

    def test_a_fact_the_bundle_does_not_know_is_left_out_and_a_stated_none_is_kept(self):
        records = [spi_record("unknown_all"), spi_record("says_none", none=("psram_mb", "i2c_buses"))]
        unknown, none = self.built(records, {"boards": [], "candidates": [{"id": "unknown_all"}, {"id": "says_none"}]})["candidates"]
        self.assertTrue(all(key not in unknown for key in ("flash_mb", "psram_mb", "i2c", "touch", "aux")), unknown)
        self.assertEqual((none["psram_mb"], "i2c" in none), (0, False))

    def test_a_previous_map_keeps_its_id_and_takes_the_bundles_facts(self):
        record = spi_record("canonical", aliases=["old_name"], display_controller="GC9A01")
        (found,) = self.built([record], self.previous_map("Old-Name"))["candidates"]
        self.assertEqual((found["id"], found["controller"], found["sig"][:3]), ("Old-Name", "GC9A01", [1, 2, 3]))

    def test_a_map_the_bundle_no_longer_knows_stops_the_build(self):
        with self.assertRaises(SystemExit):
            self.built([spi_record("other")], self.previous_map("gone"))

    def test_a_pin_the_source_says_is_not_wired_is_minus_two_and_an_unstated_one_minus_one(self):
        (found,) = self.built([spi_record("a", {"miso": "none", "rst": None})], self.previous_map("a"))["candidates"]
        self.assertEqual(found["sig"], [1, 2, -2, 4, 5, -1, 7, -1])

    def test_a_reference_board_with_a_complete_map_and_new_wiring_is_an_unverified_map(self):
        records = [spi_record("have"), spi_record("fresh", {"sck": 11}), spi_record("twin_of_fresh", {"sck": 11}), spi_record("same_wiring"),
                   spi_record("no_dc", {"sck": 12, "dc": None}), spi_record("no_chip", {"sck": 13}, chip=None), spi_record("no_controller", {"sck": 14}, display_controller=None)]
        maps = self.built(records, self.previous_map("have"))["candidates"]
        self.assertEqual([each["id"] for each in maps], ["have", "fresh"])
        self.assertEqual((maps[1]["unverified"], maps[1]["aliases"], maps[1]["sig"][:2]), (True, "reference corpus, unverified", [11, 2]))

    def test_a_dsi_reference_board_is_a_map_with_its_backlight_and_an_unstated_reset_stays_unknown(self):
        dsi = {"chip": "ESP32-P4", "display_bus": "mipi_dsi", "display_controller": None}
        records = [bundle_record("first", **dsi, display_pins={"backlight": 23}), bundle_record("reset_none", **dsi, display_pins={"backlight": 24, "rst": "none"}),
                   bundle_record("same_pins", **dsi, display_pins={"backlight": 23}), bundle_record("no_backlight", **dsi, display_pins={"rst": 5}),
                   bundle_record("no_chip", **{**dsi, "chip": None}, display_pins={"backlight": 25})]
        maps = self.built(records)["candidates"]
        self.assertEqual([(each["id"], each["bus"], each["sig"][:2], each["unverified"]) for each in maps],
                         [("first", "dsi", [-1, 23], True), ("reset_none", "dsi", [-2, 24], True)])

    @needs_yaml
    def test_a_board_file_is_a_map_and_a_board_only_when_the_previous_corpus_had_it_and_an_answer_key_is_only_a_map(self):
        text = "id: {}\npanel: {{interface: spi}}\n"
        records = [spi_record(name, curated=True) for name in ("known_file", "new_file", "the_key")]
        files = {"known_file": text.format("known_file"), "new_file": text.format("new_file"), "the_key": text.format("the_key") + "probe: answer_key\n"}
        previous = {"boards": [{"id": "known_file"}, {"id": "the_key"}], "candidates": []}
        corpus = self.built(records, previous, files)
        self.assertEqual([each["id"] for each in corpus["boards"]], ["known_file"])
        self.assertEqual([each["id"] for each in corpus["candidates"]], ["known_file", "new_file", "the_key"])

    @needs_yaml
    def test_the_data_lines_come_from_the_board_file_that_states_the_display_pins(self):
        text = "id: wide\npanel:\n  pins:\n    data: [4, 5, none, 7, 8, 9, 10, 11]\n"
        record = bundle_record("wide", curated=True, **{**SPI_MAP, "display_bus": "i80", "display_pins": {"wr": 1, "dc": 2}})
        (found,) = self.built([record], self.previous_map("wide"), {"wide": text})["candidates"]
        self.assertEqual((found["data"][:8], found["data"][8:], found["data_width"]), ([4, 5, -2, 7, 8, 9, 10, 11], [-1] * 8, 8))

    def test_a_touch_part_on_an_i2c_pair_is_a_device_on_it_and_one_reference_names_every_revision_part(self):
        revision = {"id": "second", "reference": None, "detect": None, "facts": {"touch_part": {"state": "value", "value": "ST7123", "source": ["t"], "unverified": True}}}
        record = spi_record("tablet", revisions=[revision], touch_part="GT911", touch_addr=["0x14", "0x5d"], touch_pins={"sda": 31, "scl": 32, "int": "none"})
        corpus = self.built([record], self.previous_map("tablet"))
        (found,) = corpus["candidates"]
        self.assertEqual([(each["sda"], each["scl"], each["addr"], each["part"]) for each in found["i2c"]], [(31, 32, "14", "GT911"), (31, 32, "5d", "GT911")])
        self.assertEqual(found["touch"], [31, 32, -2, -1])
        self.assertEqual([(each["id"], each["touch"], each["sda"], each["scl"]) for each in corpus["refs"]], [("tablet", "GT911 / ST7123", 31, 32)])

    def test_the_committed_corpus_keeps_the_answer_keys_as_maps_and_not_as_boards(self):
        corpus = json.load(open(os.path.join(ROOT, "corpus.json")))
        self.assertEqual(len({each["id"] for each in corpus["candidates"]}), len(corpus["candidates"]))
        self.assertTrue({"elecrow_crowpanel_128_rotary", "dis03024h", "dis08070h"} <= {each["id"] for each in corpus["candidates"]})
        self.assertFalse({"dis03024h", "dis08070h"} & {each["id"] for each in corpus["boards"]})


class CatalogueFromBundle(unittest.TestCase):
    @staticmethod
    def rows(records, files=None):
        import tempfile
        with tempfile.TemporaryDirectory() as directory:
            return blib.catalogue_from(write_bundle(directory, records, files))

    def test_touch_is_true_from_a_stated_part_false_from_none_and_null_when_unknown(self):
        records = [bundle_record("has", touch_part="GT911"), bundle_record("lacks"), bundle_record("silent")]
        records[1]["facts"]["touch_part"] = {"state": "none", "value": "none", "source": ["t"], "unverified": True, "layer": "reference"}
        self.assertEqual([row["attrs"]["touch"] for row in self.rows(records)], [True, False, None])

    @needs_yaml
    def test_a_merged_board_is_one_row_with_its_other_ids_as_aliases_and_a_reference_board_is_prefixed(self):
        records = [spi_record("board-file", curated=True, aliases=["board_file_v2"]), spi_record("only_reference")]
        rows = self.rows(records, {"board-file": "id: board-file\nsku: SKU1\ndiagonal_inch: 3.5\n"})
        self.assertEqual([row["id"] for row in rows], ["board-file", "corpus:only_reference"])
        self.assertEqual((rows[0]["aliases"], rows[0]["sku"], rows[0]["attrs"]["diag_in"], "aliases" in rows[1]), (["board_file_v2"], "SKU1", 3.5, False))

    @needs_yaml
    def test_the_kind_a_file_states_wins_over_the_one_the_controller_suggests(self):
        records = [spi_record("own_file", curated=True, display_controller="GD7965"), spi_record("by_reference", display_controller="GD7965"),
                   spi_record("no_controller", display_controller=None), spi_record("says_tft", display_controller="SSD1681")]
        import tempfile
        with tempfile.TemporaryDirectory() as directory:
            os.makedirs(os.path.join(directory, "reference", "boards"))
            for name, tech in (("by_reference", "epaper"), ("no_controller", "epaper"), ("says_tft", "tft")):
                pathlib.Path(directory, "reference", "boards", f"{name}.yaml").write_text(f"panel: {{tech: {tech}}}\n")
            rows = blib.catalogue_from(write_bundle(directory, records, {"own_file": "panel: {tech: epaper}\n"}))
        self.assertEqual([row["attrs"]["tech"] for row in rows], ["epaper", "epaper", "epaper", "colour"])

    @needs_yaml
    def test_the_shape_the_board_data_states_wins_over_the_controller_and_the_list(self):
        listed = blib.KNOWN["round"][0]
        cases = [("says_round", "ST7701", 480, "round", "round"), ("says_rect", "GC9A01", 128, "rect", "square"), ("wide", "GC9A01", 240, "rect", "rect"),
                 ("silent", "GC9A01", 240, None, "round"), (listed, "ST7701", 480, None, "round"), ("plain", "ST7701", 480, None, "square")]
        records = [spi_record(name, display_controller=controller, display_width=width, display_height=width + 80 * (name == "wide")) for name, controller, width, *_ in cases]
        import tempfile
        with tempfile.TemporaryDirectory() as directory:
            os.makedirs(os.path.join(directory, "reference", "boards"))
            for name, _, _, shape, _ in cases:
                pathlib.Path(directory, "reference", "boards", f"{name}.yaml").write_text(f"panel: {{{f'shape: {shape}' if shape else ''}}}\n")
            rows = blib.catalogue_from(write_bundle(directory, records))
        self.assertEqual({row["id"].removeprefix("corpus:"): row["attrs"]["shape"] for row in rows}, {name: shape for name, *_, shape in cases})

    @unittest.skipUnless(os.environ.get("LUMILANG_BOARD_DATA"), "LUMILANG_BOARD_DATA: the board-data.json the catalogue was built from")
    def test_every_board_whose_file_says_epaper_is_epaper_in_the_catalogue(self):
        bundle = bb.Bundle(os.environ["LUMILANG_BOARD_DATA"])
        rows = {bb.normal(row["id"]): row for row in json.load(open(os.path.join(ROOT, "library", "catalogue.json")))}
        wrong = []
        for record in bundle.records:
            files = [bundle.curated_document(record), *(bundle.reference_document(row) for row in record["layers"]["reference"])]
            if any((file.get("panel") or {}).get("tech") == "epaper" for file in files) and rows[bb.normal(record["id"])]["attrs"]["tech"] != "epaper":
                wrong.append(record["id"])
        self.assertEqual(wrong, [])

    def test_every_sample_board_and_every_corpus_map_resolves_in_the_committed_catalogue(self):
        catalogue = json.load(open(os.path.join(ROOT, "library", "catalogue.json")))
        names = {bb.normal(name) for row in catalogue for name in [row["id"], *row.get("aliases", [])]}
        boards = {sample["board"] for sample in (json.load(open(os.path.join(ROOT, "library", "samples", file))) for file in os.listdir(os.path.join(ROOT, "library", "samples")))}
        maps = {each["id"] for each in json.load(open(os.path.join(ROOT, "corpus.json")))["candidates"]}
        self.assertEqual([name for name in sorted(boards | maps) if bb.normal(name) not in names], [])
        self.assertTrue(any(row["id"] == "m5stack-tab5" and "m5stack_tab5" in row["aliases"] for row in catalogue))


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
