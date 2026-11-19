"""lumilang_icons: a Material Design Icons icon as an LVGL A8 image at the exact pixel size, drawn by Pillow.

    from lumilang_icons import icon_a8
    icon = icon_a8("lock", 40)         # Icon(name, w, h, bytes, data (base64), raw)

The glyph comes from the pinned @mdi/font TTF (deps/mdi-font.json), drawn with Pillow's FreeType text
rendering on a px by px square, em square onto the square, no resizing. No rasteriser of our own and no
other dependency than Pillow, whose range is wide on purpose: Home Assistant core pins Pillow itself.
The font is fetched at build, never committed (`python -m lumilang_icons fetch`, REG-7). The same 12-byte
header and byte layout as the JavaScript tool (packages/lumilang-icons/runtime.js); edge pixels differ by
a few levels, and between FreeType versions (conformance and golden tests hold both). @req UI-63
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import struct
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

__all__ = ["Icon", "UnknownIconError", "icon_a8", "names", "nearest", "version", "FONT_VERSION", "TOOL_VERSION"]

FONT_VERSION = "7.4.47"
TOOL_VERSION = 1
FONT_SHA256 = "61e8aba5a4e981fe22cf7c8e8bcdbea00476e75c62c37f01bf7ee33361d68428"
MAX_PX = 256
TTF_NAME = "materialdesignicons-webfont.ttf"
INDEX_NAME = "codepoints.json"
# The font's em square is 512 units for the 24 grid, with the baseline 448 units below the top: 7/8 of the size.
BASELINE = 448 / 512


@dataclass(frozen=True)
class Icon:
    """`name`, `w`, `h`, `bytes` (the length of `raw`), `data` (`raw` in base64) and `raw` (12-byte header, then alpha)."""

    name: str
    w: int
    h: int
    bytes: int
    data: str
    raw: bytes


class UnknownIconError(KeyError):
    """An icon name the font does not have; `nearest` holds the three closest."""

    def __init__(self, name: str, near: list[str]):
        super().__init__(f"no icon '{name}'; nearest: {', '.join(near)}")
        self.icon = name
        self.nearest = near

    def __str__(self) -> str:
        return self.args[0]


def data_dir() -> Path:
    """Where `fetch` puts the font and its index: $LUMILANG_ICONS_DATA, else lumilang_icons/data beside this file."""
    return Path(os.environ.get("LUMILANG_ICONS_DATA") or Path(__file__).resolve().parent / "data")


@lru_cache(maxsize=None)
def _index(directory: str) -> dict[str, int]:
    path = Path(directory) / INDEX_NAME
    try:
        doc = json.loads(path.read_text())
    except FileNotFoundError:
        raise FileNotFoundError(f"no icon data at {directory}: run python -m lumilang_icons fetch (it fetches the pinned Material Design Icons)") from None
    if doc.get("font_version") != FONT_VERSION or doc.get("ttf_sha256") != FONT_SHA256:
        raise ValueError(f"{path} is not the data of font {FONT_VERSION}: fetch it again")
    return {k: int(v) for k, v in doc["codepoints"].items()}


@lru_cache(maxsize=None)
def _ttf(directory: str) -> str:
    path = Path(directory) / TTF_NAME
    if hashlib.sha256(path.read_bytes()).hexdigest() != FONT_SHA256:
        raise ValueError(f"{path} is not the pinned font (sha256 {FONT_SHA256}): fetch it again")
    return str(path)


@lru_cache(maxsize=64)
def _font(directory: str, px: int):
    from PIL import ImageFont

    engine = getattr(getattr(ImageFont, "Layout", None), "BASIC", None)
    if engine is None:
        engine = getattr(ImageFont, "LAYOUT_BASIC", 0)
    return ImageFont.truetype(_ttf(directory), px, layout_engine=engine)


def _bare(name: str) -> str:
    return name[4:] if name.startswith("mdi:") else name


def names(directory: str | os.PathLike | None = None) -> list[str]:
    """Every icon name of the font, sorted."""
    return sorted(_index(str(directory or data_dir())))


def _lev(a: str, b: str) -> int:
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        row = [i]
        for j, cb in enumerate(b, 1):
            row.append(min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = row
    return prev[-1]


def nearest(name: str, count: int = 3, directory: str | os.PathLike | None = None) -> list[str]:
    """The `count` names closest to `name` by edit distance; one that contains it or is contained counts half a step nearer."""
    q = _bare(name)
    scored = sorted((_lev(q, n) - (0.5 if q in n or n in q else 0), n) for n in names(directory))
    return [n for _, n in scored[:count]]


def header(w: int, h: int) -> bytes:
    """LVGL's image header for A8: magic 0x19, format 0x0e, flags, w, h, stride, reserved."""
    return struct.pack("<BBHHHHH", 0x19, 0x0E, 0, w, h, w, 0)


def icon_a8(name: str, px: int, directory: str | os.PathLike | None = None) -> Icon:
    """The icon `name` (Home Assistant's `mdi:<name>` without the prefix) as an A8 image of px by px pixels."""
    from PIL import Image, ImageDraw

    if not isinstance(px, int) or isinstance(px, bool) or not 1 <= px <= MAX_PX:
        raise ValueError(f"icon size {px!r}: a whole number of pixels from 1 to {MAX_PX}")
    d = str(directory or data_dir())
    bare = _bare(name)
    cps = _index(d)
    if bare not in cps:
        raise UnknownIconError(bare, nearest(bare, 3, d))
    canvas = Image.new("L", (px, px), 0)
    ImageDraw.Draw(canvas).text((0, BASELINE * px), chr(cps[bare]), font=_font(d, px), fill=255, anchor="ls")
    raw = header(px, px) + canvas.tobytes()
    return Icon(bare, px, px, len(raw), base64.b64encode(raw).decode("ascii"), raw)


def version() -> str:
    """`<font version>+<tool version>`, the JavaScript tool's scheme."""
    return f"{FONT_VERSION}+{TOOL_VERSION}"
