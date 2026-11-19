"""Time per icon in the Python (Pillow) path, and how far its 24 px image is from the JavaScript tool's over every icon.

    python bench.py          # time per icon at 24, 40, 96 px (mean, median, p95, ms), all icons, after a warm-up
    python bench.py parity   # JavaScript 24 px against Pillow's own 24 px render of the font, all icons (needs node and the bundle)
"""

from __future__ import annotations

import base64
import json
import statistics
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import PIL  # noqa: E402

import lumilang_icons  # noqa: E402
from lumilang_icons import icon_a8  # noqa: E402


def timing() -> None:
    allnames = lumilang_icons.names()
    for px in (24, 40, 96):
        for n in allnames[:300]:
            icon_a8(n, px)
        ts = []
        for n in allnames:
            a = time.perf_counter()
            icon_a8(n, px)
            ts.append((time.perf_counter() - a) * 1000)
        ts.sort()
        print(f"{px} px: {len(ts)} icons, {12 + px * px} B each; mean {statistics.mean(ts):.3f} ms, median {ts[len(ts) // 2]:.3f} ms, p95 {ts[int(len(ts) * .95)]:.3f} ms, max {ts[-1]:.3f} ms; Pillow {PIL.__version__}, Python {sys.version.split()[0]}")


def parity(px: int = 24) -> None:
    script = (
        'import {iconA8,names} from "./index.js";'
        f'console.log(JSON.stringify(Object.fromEntries(names().map((n)=>[n,iconA8(n,{px}).data]))))'
    )
    js = json.loads(subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True, check=True, cwd=HERE).stdout)
    means, maxes, inks = [], [], []
    for n, b64 in js.items():
        a = base64.b64decode(b64)[12:]
        b = icon_a8(n, px).raw[12:]
        d = [abs(x - y) for x, y in zip(a, b)]
        means.append(sum(d) / len(d))
        maxes.append(max(d))
        inks.append(sum(b) / max(1, sum(a)))
    means_sorted = sorted(means)
    q = lambda xs, p: xs[min(len(xs) - 1, int(len(xs) * p))]  # noqa: E731
    print(f"{px} px, {len(js)} icons, JavaScript vs Pillow {PIL.__version__}: mean |diff| mean {statistics.mean(means):.3f} median {q(means_sorted, .5):.3f} p95 {q(means_sorted, .95):.3f} p99 {q(means_sorted, .99):.3f} max {means_sorted[-1]:.3f}")
    ms = sorted(maxes)
    print(f"  worst pixel: median {q(ms, .5)}, p95 {q(ms, .95)}, max {ms[-1]}; ink ratio (Pillow/JS) min {min(inks):.3f} max {max(inks):.3f}")
    print(f"  icons with mean |diff| under 1: {sum(m < 1 for m in means) * 100 / len(means):.1f}%, under 2: {sum(m < 2 for m in means) * 100 / len(means):.1f}%, under 5: {sum(m < 5 for m in means) * 100 / len(means):.1f}%")


if __name__ == "__main__":
    parity() if sys.argv[1:] == ["parity"] else timing()
