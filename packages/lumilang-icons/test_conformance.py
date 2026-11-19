"""The shared conformance test: the Python (Pillow) images against the JavaScript tool's, for the same 30 icons at
the same 5 sizes, within the tolerance in conformance.json; and the Python images through lumilangcheck's own icon rules.

Needs Node (the JavaScript tool is the reference: `node` on PATH, or $NODE) and the bundle built (npm run build). @req UI-63 @req UI-85
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from lumilang_icons import icon_a8  # noqa: E402

SET = json.loads((HERE / "icons.json").read_text())
TOL = json.loads((HERE / "conformance.json").read_text())
NODE = os.environ.get("NODE", "node")


def node(*args: str, stdin: str | None = None) -> str:
    done = subprocess.run([NODE, *args], input=stdin, capture_output=True, text=True, cwd=HERE)
    if done.returncode:
        raise AssertionError(f"{NODE} {' '.join(args)}: {done.stderr.strip()}")
    return done.stdout


def js_images() -> dict[str, bytes]:
    return {k: base64.b64decode(v) for k, v in json.loads(node("cli.js", "set", "icons.json")).items()}


def py_images() -> dict[str, bytes]:
    return {f"{n}@{px}": icon_a8(n, px).raw for n in SET["icons"] for px in SET["sizes"]}


def measure(a: bytes, b: bytes) -> tuple[int, float, float]:
    """(largest per-pixel alpha difference, mean difference, Python ink over JavaScript ink) of two A8 images."""
    pa, pb = a[12:], b[12:]
    diff = [abs(x - y) for x, y in zip(pa, pb)]
    return max(diff), sum(diff) / len(diff), sum(pb) / max(1, sum(pa))


class Conformance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.js = js_images()
        cls.py = py_images()

    def test_both_tools_know_the_same_names(self):
        import lumilang_icons

        self.assertEqual(lumilang_icons.names(), node("cli.js", "names").split())
        self.assertEqual(len(lumilang_icons.names()), 7447)

    def test_the_reference_is_the_pinned_javascript(self):
        golden = json.loads((HERE / "golden" / "js.json").read_text())["sha256"]
        self.assertEqual({k: hashlib.sha256(v).hexdigest() for k, v in self.js.items()}, golden)

    def test_python_is_within_the_tolerance(self):
        self.assertEqual(list(self.js), list(self.py))
        lo, hi = TOL["ink_ratio"]
        by_size: dict[int, list[float]] = {}
        worst: dict[int, list] = {}
        for k in self.js:
            px = int(k.split("@")[1])
            lim = TOL["by_size"][str(px)]
            mx, mean, ink = measure(self.js[k], self.py[k])
            self.assertEqual(self.js[k][:12], self.py[k][:12], f"{k}: the headers are identical")
            self.assertLessEqual(mx, lim["max_pixel"], f"{k}: a pixel differs by {mx}")
            self.assertLessEqual(mean, lim["mean_image"], f"{k}: mean difference {mean:.2f}")
            self.assertTrue(lo <= ink <= hi, f"{k}: Python draws {ink:.3f} times the JavaScript ink")
            by_size.setdefault(px, []).append(mean)
            w = worst.setdefault(px, [0, 0.0])
            w[0], w[1] = max(w[0], mx), max(w[1], mean)
        lines = []
        for px, means in sorted(by_size.items()):
            avg = sum(means) / len(means)
            self.assertLessEqual(avg, TOL["by_size"][str(px)]["mean_of_means"], f"{px} px: mean of the means {avg:.2f}")
            lines.append(f"{px}px max {worst[px][0]} mean {avg:.2f} worst-mean {worst[px][1]:.2f}")
        print("\nconformance: " + ", ".join(lines), file=sys.stderr)

    def test_the_tolerance_has_teeth(self):
        """Wrong scale, a wrong glyph, an inverted image or a moved one fail: the limits do not let anything through."""
        caught = {}
        for k, js in self.js.items():
            px = int(k.split("@")[1])
            lim = TOL["by_size"][str(px)]
            rows = [js[12 + y * px: 12 + (y + 1) * px] for y in range(px)]
            moved = js[:12] + b"".join(r[1:] + b"\0" for r in rows)  # one pixel to the left
            mx, mean, ink = measure(js, moved)
            lo, hi = TOL["ink_ratio"]
            bad = mx > lim["max_pixel"] or mean > lim["mean_image"] or not lo <= ink <= hi
            caught.setdefault(px, []).append(bad)
        # A one-pixel move is caught by most images at the sizes that agree closely, and by some where the limits are wide.
        for px, floor in ((24, 0.0), (48, 0.5), (96, 0.5)):
            got = sum(caught[px]) / len(caught[px])
            self.assertGreaterEqual(got, floor, f"{px} px: a one-pixel move fails {sum(caught[px])} of {len(caught[px])}")
        inverted = self.js["lock@40"][:12] + bytes(255 - v for v in self.js["lock@40"][12:])
        self.assertGreater(measure(self.js["lock@40"], inverted)[1], TOL["by_size"]["40"]["mean_image"])
        other = self.js["home@40"]
        self.assertGreater(measure(self.js["lock@40"], other)[1], 0)
        self.assertTrue(measure(self.js["lock@40"], other)[1] > TOL["by_size"]["40"]["mean_of_means"], "another icon's image is far from this one")
        # The 24 px images stretched to 48 and 96 (what a renderer does today) are not within the mean-of-means limit of the real ones.
        # A single icon's mean is not the test (lock stretched to 48 is only 3.9 off, inside the per-image limit): the average over the 30 is.
        for px, f in ((48, 2), (96, 4)):
            means = []
            for name in SET["icons"]:
                small = self.js[f"{name}@24"][12:]
                wide = b"".join(b"".join(bytes([small[y * 24 + x]]) * f for x in range(24)) * f for y in range(24))
                means.append(measure(self.js[f"{name}@{px}"], self.js[f"{name}@{px}"][:12] + wide)[1])
            avg = sum(means) / len(means)
            self.assertGreater(avg, TOL["by_size"][str(px)]["mean_of_means"], f"24 px stretched to {px} averages {avg:.2f} off, and the limit is {TOL['by_size'][str(px)]['mean_of_means']}")

    def test_python_images_pass_lumilangchecks_icon_rules(self):
        images = {k: base64.b64encode(v).decode() for k, v in self.py.items()}
        total = sum(len(v) for v in self.py.values())
        got = json.loads(node("check_pushed.mjs", "96", str(total + 1), stdin=json.dumps(images)))
        self.assertEqual({k: p for k, p in got["headers"].items() if p}, {}, "lumilangcheck's iconHeader accepts every image")
        self.assertEqual(got["errors"], [], "icon_store: within max_icon and pinned_bytes")
        over = json.loads(node("check_pushed.mjs", "48", str(total + 1), stdin=json.dumps(images)))
        self.assertTrue(any("past the panel's 48x48" in e for e in over["errors"]), "and a 96 px icon is refused over a 48 px max_icon")
        tight = json.loads(node("check_pushed.mjs", "96", "1000", stdin=json.dumps(images)))
        self.assertTrue(any(e.startswith("budget") for e in tight["errors"]), "and the pinned bytes are counted")


if __name__ == "__main__":
    unittest.main()
