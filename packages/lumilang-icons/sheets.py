"""The contact sheets in sheets/: 30 icons at 24, 30, 40, 48 and 96 px from the JavaScript tool and from the Python path,
side by side, and a few icons enlarged next to the 24 px image stretched to the same size (what a renderer does today).

    python sheets.py        # needs Pillow, the fetched font, node and the built bundle; writes sheets/*.png

Ink is dark on white (alpha 255 is black), every icon on its own cell of its size plus a margin.
"""

from __future__ import annotations

import base64
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from lumilang_icons import icon_a8  # noqa: E402

SET = json.loads((HERE / "icons.json").read_text())
OUT = HERE / "sheets"
PER_ROW = 10
PAD = 6
LABEL = 14


def js_icon(name: str, px: int) -> bytes:
    out = subprocess.run(["node", "cli.js", "render", name, str(px)], capture_output=True, text=True, check=True, cwd=HERE).stdout
    return base64.b64decode(json.loads(out)["data"])[12:]


def ink(buf: bytes, px: int) -> Image.Image:
    return Image.frombytes("L", (px, px), bytes(255 - v for v in buf))


def contact(source) -> Image.Image:
    """Five blocks, one per size, 10 icons to a row."""
    font = ImageFont.load_default()
    blocks = []
    for px in SET["sizes"]:
        cell = px + 2 * PAD
        rows = -(-len(SET["icons"]) // PER_ROW)
        label = LABEL if px == SET["sizes"][-1] else 0
        block = Image.new("L", (cell * PER_ROW, LABEL + rows * (cell + label)), 255)
        d = ImageDraw.Draw(block)
        d.text((2, 1), f"{px} px", fill=0, font=font)
        for i, name in enumerate(SET["icons"]):
            x, y = (i % PER_ROW) * cell, LABEL + (i // PER_ROW) * (cell + label)
            d.rectangle([x, y, x + cell - 1, y + cell - 1], outline=225)
            block.paste(ink(source(name, px), px), (x + PAD, y + PAD))
            if label:
                d.text((x + 2, y + cell + 1), name[: cell // 6], fill=90, font=font)
        blocks.append(block)
    sheet = Image.new("L", (blocks[-1].width, sum(b.height for b in blocks) + 6 * len(blocks)), 255)
    y = 0
    for b in blocks:
        sheet.paste(b, (0, y))
        y += b.height + 6
    return sheet


def blur_sheet() -> Image.Image:
    """Per icon: the 24 px image stretched (bilinear) to 96 px, the JavaScript tool's 96 px, Pillow's 96 px."""
    names = ["lock", "thermometer", "fan", "heart-pulse", "weather-partly-cloudy", "television"]
    font = ImageFont.load_default()
    px, gap = 96, 14
    cols = ["24 px stretched to 96", "JavaScript, drawn at 96", "Python, drawn at 96"]
    sheet = Image.new("L", (3 * (px + gap) + gap, LABEL + len(names) * (px + gap) + gap), 255)
    d = ImageDraw.Draw(sheet)
    for c, t in enumerate(cols):
        d.text((gap + c * (px + gap), 2), t, fill=0, font=font)
    for r, n in enumerate(names):
        y = LABEL + gap + r * (px + gap) - gap // 2
        small = ink(js_icon(n, 24), 24).resize((px, px), Image.BILINEAR)
        for c, im in enumerate((small, ink(js_icon(n, px), px), ink(icon_a8(n, px).raw[12:], px))):
            sheet.paste(im, (gap + c * (px + gap), y))
    return sheet


def main() -> None:
    OUT.mkdir(exist_ok=True)
    js = contact(js_icon)
    py = contact(lambda n, px: icon_a8(n, px).raw[12:])
    both = Image.new("L", (js.width * 2 + 20, js.height), 255)
    both.paste(js, (0, 0))
    both.paste(py, (js.width + 20, 0))
    d = ImageDraw.Draw(both)
    d.text((js.width // 2 - 30, 1), "JavaScript tool", fill=0)
    d.text((js.width + 20 + js.width // 2 - 30, 1), "Python (Pillow)", fill=0)
    both.save(OUT / "contact-side-by-side.png", optimize=True)
    blur_sheet().save(OUT / "blur-removed.png", optimize=True)
    print("\n".join(str(p) for p in sorted(OUT.glob("*.png"))))


if __name__ == "__main__":
    main()
