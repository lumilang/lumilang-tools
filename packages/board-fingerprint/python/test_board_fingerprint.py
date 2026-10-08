"""The Python twin against the conformance vectors, and the library and vectors against their builders. Stdlib only.

    python3 python/test_board_fingerprint.py
"""

import json
import math
import os
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import board_fingerprint as bf  # noqa: E402
import make_vectors as mv  # noqa: E402


def cases(name):
    return json.load(open(os.path.join(ROOT, "vectors", f"{name}.json")))["cases"]


def norm(x):
    return json.loads(json.dumps(mv.finite(x)))


class Vectors(unittest.TestCase):
    def test_every_group(self):
        rec = lambda x: bf.parse_record(x)["record"]  # noqa: E731
        run = {
            "parse": lambda c: bf.parse_record(c["in"]),
            "distance": lambda c: bf.distance(rec(c["in"][0]), rec(c["in"][1])),
            "variant": lambda c: bf.variant(rec(c["in"][0]), rec(c["in"][1])),
            "questions": lambda c: {"gains": {q["id"]: bf.gain(q, c["in"]["pool"]) for q in bf.QUESTIONS},
                                    "choose": bf.choose_question(c["in"]["pool"], c["in"]["asked"])},
            "contradicts": lambda c: bf.contradicts(*c["in"]),
            "labels": lambda c: bf.normalise_label(c["in"]),
            "label_body": lambda c: bf.build_label(*c["in"]),
            "secret_key": lambda c: bf.secret_key(c["in"]),
            "payload": lambda c: bf.build_setup_payload(c["in"]),
            "contribution": lambda c: bf.build_contribution(c["in"]),
            "confirmation_weight": lambda c: bf.confirmation_weight(c["in"]),
            "promote": lambda c: bf.promote(c["in"]["confirmations"], bench),
        }
        bench = bf.load_library(json.load(open(os.path.join(ROOT, "library.json"))))["library"]
        for name, f in run.items():
            for c in cases(name):
                self.assertEqual(norm(f(c)), c["out"], f"{name}: {c['name']}")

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
        for script in ("make_vectors.py", "build_library.py"):
            r = subprocess.run([sys.executable, os.path.join(HERE, script), "--check"], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)


class Rules(unittest.TestCase):
    def test_bench(self):
        for c in cases("match_bench"):
            if c["name"].endswith("its board left out"):
                self.assertNotEqual(c["out"]["decision"], "match", c["name"])

    def test_infinite_across_chips(self):
        a = bf.parse_record({"v": 1, "src": "probe", "fw": "x", "chip": "ESP32", "rev": 1, "flash": {"mb": 4}})["record"]
        b = dict(a, chip="ESP32-S3")
        self.assertTrue(math.isinf(bf.distance(a, b)["d"]))

    def test_no_samples_carry_identity(self):
        text = open(os.path.join(ROOT, "library.json")).read().lower()
        for bad in ("mac", "board_hash", "serial"):
            self.assertNotIn(f'"{bad}"', text)


if __name__ == "__main__":
    unittest.main()
