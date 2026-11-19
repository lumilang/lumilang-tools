"""The declared Pillow range is the one the matrix runs, and the workflow runs exactly the matrix.

    python -I -m unittest discover -s packages/lumilang-icons -p 'test_matrix.py'   (standard library only; needs no Pillow)
@req UI-63
"""

from __future__ import annotations

import re
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import matrix  # noqa: E402


class Matrix(unittest.TestCase):
    def test_pyproject_declares_the_matrix_range(self):
        text = (HERE / "pyproject.toml").read_text()
        deps = re.findall(r'"([^"]+)"', re.search(r"^dependencies = \[(.*)\]$", text, re.M).group(1))
        self.assertEqual(deps, [matrix.requirement()], "pyproject.toml's dependencies are Pillow's range from matrix.json and nothing else")
        self.assertNotIn("==", deps[0], "never an exact pin: Home Assistant core pins Pillow")

    def test_the_range_holds_the_pillow_core_pins(self):
        low, high = (matrix.version(v) for v in re.findall(r"\d+(?:\.\d+)*", matrix.requirement()))
        for core in ("12.2.0", "12.3.0", "13.0.0"):  # Home Assistant core's pins in 2026.6, 2026.10 and 2026.11
            self.assertTrue(low <= matrix.version(core) < high, f"Pillow=={core} is inside {matrix.requirement()}")

    def test_the_matrix_covers_each_edge_on_each_python(self):
        entries = matrix.entries()
        for py in ("3.13", "3.14"):
            pillows = [e["pillow"] for e in entries if e["python"] == py]
            self.assertIn("13.0.0", pillows, f"Python {py}: the current core pin")
            self.assertIn("latest", pillows, f"Python {py}: the newest the range allows")
            self.assertGreaterEqual(len(pillows), 3, f"Python {py}: the oldest that installs, the core pin, the newest")
        self.assertIn(matrix.requirement().split(",")[0][len("Pillow>="):], [e["pillow"] for e in entries], "the range's floor is a tested entry")
        self.assertEqual(len({(e["python"], e["pillow"]) for e in entries}), len(entries), "no entry twice")

    def test_the_workflow_runs_the_matrix(self):
        flow = (HERE.parents[1] / ".github" / "workflows" / "icons.yml").read_text()
        self.assertIn("matrix: ${{ fromJSON(needs.matrix.outputs.include) }}", flow)
        self.assertIn("packages/lumilang-icons/matrix.py", flow)
        self.assertIn("scientific-python-nightly-wheels", flow, "a scheduled run on Pillow's nightly builds")
        self.assertRegex(flow, r"schedule:\s+- cron:")


if __name__ == "__main__":
    unittest.main()
