"""Fetches the pinned @mdi/font (deps/mdi-font.json): the tarball by sha256, then the TTF and the CSS by theirs,
and writes the TTF and `codepoints.json` (name to codepoint, from the font's own CSS) into the data directory.
The glyphs are fetched, never committed. Standard library only. @req REG-7
"""

from __future__ import annotations

import hashlib
import io
import json
import re
import tarfile
import urllib.request
from pathlib import Path

from . import INDEX_NAME, TTF_NAME, data_dir

PIN = Path(__file__).resolve().parent.parent / "deps" / "mdi-font.json"
TTF_PATH = "package/fonts/materialdesignicons-webfont.ttf"
CSS_PATH = "package/css/materialdesignicons.css"


def _sha(blob: bytes) -> str:
    return hashlib.sha256(blob).hexdigest()


def read_pin() -> dict:
    return json.loads(PIN.read_text())


SPACER = "blank"  # the font's empty spacer glyph: no outline in @mdi/js, so neither tool has it as an icon


def codepoints(css: str) -> dict[str, int]:
    """`.mdi-lock::before { content: "\\F033E"; }` to {"lock": 0xF033E}: the icons both tools share, without the spacer."""
    found = {m[1]: int(m[2], 16) for m in re.finditer(r'\.mdi-([a-z0-9-]+)::before\s*\{\s*content:\s*"\\([0-9A-Fa-f]+)"', css)}
    found.pop(SPACER, None)
    return found


def fetch(directory: str | Path | None = None, tarball: str | Path | None = None) -> Path:
    """Fetch (or, with `tarball`, read) the pinned package, check every sha256, write the data directory."""
    pin = read_pin()
    out = Path(directory) if directory else data_dir()
    if tarball:
        blob = Path(tarball).read_bytes()
    else:
        with urllib.request.urlopen(pin["url"], timeout=60) as res:  # noqa: S310 (the pinned https URL)
            blob = res.read()
    if _sha(blob) != pin["sha256"]:
        raise ValueError(f"{pin['url']}: sha256 {_sha(blob)} is not the pinned {pin['sha256']}")
    files = {}
    with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as tar:
        for path in pin["files"]:
            member = tar.extractfile(path)
            if member is None:
                raise ValueError(f"the package holds no {path}")
            files[path] = member.read()
            if _sha(files[path]) != pin["files"][path]:
                raise ValueError(f"{path}: sha256 {_sha(files[path])} is not the pinned {pin['files'][path]}")
    out.mkdir(parents=True, exist_ok=True)
    (out / TTF_NAME).write_bytes(files[TTF_PATH])
    index = {
        "font_version": pin["version"],
        "ttf_sha256": pin["files"][TTF_PATH],
        "codepoints": dict(sorted(codepoints(files[CSS_PATH].decode("utf-8")).items())),
    }
    (out / INDEX_NAME).write_text(json.dumps(index, separators=(",", ":")))
    return out
