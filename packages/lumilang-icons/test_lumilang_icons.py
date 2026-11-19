"""The Python (Pillow) path: the image, the errors, the pin, and the golden hashes for the installed FreeType.

    python -m lumilang_icons fetch                          # once: the pinned font
    python -m unittest discover -s packages/lumilang-icons -p 'test_*.py'

The goldens are keyed by FreeType version, since that is what moves the pixels. A FreeType with no entry
passes on the conformance test alone and says so; LUMILANG_ICONS_STRICT_GOLDEN=1 (the pinned CI matrix) makes it a failure.
@req UI-63
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import struct
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import lumilang_icons  # noqa: E402
from lumilang_icons import UnknownIconError, icon_a8  # noqa: E402

SET = json.loads((HERE / "icons.json").read_text())
GOLDEN = HERE / "golden" / "python.json"


def freetype() -> str:
    """The FreeType version of the installed Pillow (Pillow's own report, or the C module's on a Pillow too old for it)."""
    from PIL import features

    try:
        return features.version("freetype2") or "none"
    except AttributeError:
        from PIL import _imagingft

        return getattr(_imagingft, "freetype2_version", "none")


def pairs():
    return [(n, px) for n in SET["icons"] for px in SET["sizes"]]


class Image(unittest.TestCase):
    def test_header_and_layout(self):
        for px in (1, 24, 30, 40, 48, 96, 256):
            icon = icon_a8("lock", px)
            self.assertEqual((icon.w, icon.h, icon.bytes, len(icon.raw)), (px, px, 12 + px * px, 12 + px * px))
            self.assertEqual(struct.unpack("<BBHHHHH", icon.raw[:12]), (0x19, 0x0E, 0, px, px, px, 0))
            self.assertEqual(base64.b64decode(icon.data), icon.raw)
            self.assertFalse(hasattr(icon, "alt"))
        self.assertGreater(sum(icon_a8("lock", 24).raw[12:]), 24 * 24 * 255 * 0.1, "the lock draws")

    def test_names_and_errors(self):
        self.assertEqual(icon_a8("mdi:lock", 24), icon_a8("lock", 24))
        with self.assertRaises(UnknownIconError) as cm:
            icon_a8("lok", 24)
        self.assertEqual(cm.exception.nearest, ["lock", "book", "box"], "the same three the JavaScript tool names")
        self.assertIn("no icon 'lok'; nearest: lock, book, box", str(cm.exception))
        self.assertEqual(lumilang_icons.nearest("lock-outlined")[0], "lock-outline")
        for bad in (0, 257, 24.5, "24", True, -1):
            with self.assertRaises(ValueError):
                icon_a8("lock", bad)
        names = lumilang_icons.names()
        self.assertGreaterEqual(len(names), 7447)
        self.assertEqual(names, sorted(names))
        self.assertTrue({"lock", "heart-pulse", "home"} <= set(names))

    def test_every_icon_draws_at_24(self):
        empty = [n for n in lumilang_icons.names() if not any(icon_a8(n, 24).raw[12:])]
        self.assertEqual(empty, [], f"icons that draw nothing at 24 px: {empty[:5]}")

    def test_the_pin(self):
        pin = json.loads((HERE / "deps" / "mdi-font.json").read_text())
        self.assertEqual(pin["version"], lumilang_icons.FONT_VERSION)
        self.assertEqual(pin["files"]["package/fonts/materialdesignicons-webfont.ttf"], lumilang_icons.FONT_SHA256)
        self.assertEqual(pin["sha256"], "66131558352dc8df724feac30f3b7bf7ee7311a79e4f8436f3637c0993edb773")
        ttf = lumilang_icons.data_dir() / lumilang_icons.TTF_NAME
        self.assertEqual(hashlib.sha256(ttf.read_bytes()).hexdigest(), lumilang_icons.FONT_SHA256)
        self.assertEqual(lumilang_icons.version(), "7.4.47+1")

    def test_a_wrong_font_is_refused(self):
        import tempfile

        with tempfile.TemporaryDirectory() as d:
            (Path(d) / lumilang_icons.INDEX_NAME).write_text(json.dumps({"font_version": lumilang_icons.FONT_VERSION, "ttf_sha256": lumilang_icons.FONT_SHA256, "codepoints": {"lock": 0xF033E}}))
            (Path(d) / lumilang_icons.TTF_NAME).write_bytes(b"not a font")
            with self.assertRaisesRegex(ValueError, "not the pinned font"):
                icon_a8("lock", 24, directory=d)
            (Path(d) / lumilang_icons.INDEX_NAME).write_text(json.dumps({"font_version": "0", "ttf_sha256": "x", "codepoints": {}}))
            lumilang_icons._index.cache_clear()
            with self.assertRaisesRegex(ValueError, "not the data of font"):
                icon_a8("lock", 24, directory=d)
        with tempfile.TemporaryDirectory() as d, self.assertRaisesRegex(FileNotFoundError, "run python -m lumilang_icons fetch"):
            icon_a8("lock", 24, directory=d)

    def test_fetch_checks_digests(self):
        import io
        import tarfile
        import tempfile

        from lumilang_icons.fetch import fetch

        with tempfile.TemporaryDirectory() as d:
            buf = io.BytesIO()
            with tarfile.open(fileobj=buf, mode="w:gz") as tar:
                data = b"x"
                info = tarfile.TarInfo("package/fonts/materialdesignicons-webfont.ttf")
                info.size = 1
                tar.addfile(info, io.BytesIO(data))
            (Path(d) / "bad.tgz").write_bytes(buf.getvalue())
            with self.assertRaisesRegex(ValueError, "is not the pinned"):
                fetch(Path(d) / "out", tarball=Path(d) / "bad.tgz")


class Command(unittest.TestCase):
    """`python -m lumilang_icons render`: exit 0 done, 1 unknown name, 2 usage (a size out of range, a --out with no file)."""

    def run_main(self, *argv):
        import contextlib
        import io

        from lumilang_icons.__main__ import main

        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return main(list(argv))

    def test_exit_codes(self):
        self.assertEqual(self.run_main("render", "lock", "24"), 0)
        self.assertEqual(self.run_main("render", "lok", "24"), 1)
        for usage in (("render", "lock", "0"), ("render", "lock", "257"), ("render", "lock", "24", "--out"), ()):
            self.assertEqual(self.run_main(*usage), 2, usage)


class Golden(unittest.TestCase):
    """golden/python.json holds `sets`: each a sha256 per image and the FreeType versions known to produce it."""

    def test_hashes_for_this_freetype(self):
        doc = json.loads(GOLDEN.read_text())
        now = {f"{n}@{px}": hashlib.sha256(icon_a8(n, px).raw).hexdigest() for n, px in pairs()}
        ft = freetype()
        if os.environ.get("LUMILANG_ICONS_RECORD"):
            import PIL

            same = [s for s in doc["sets"] if s["sha256"] == now]
            if same:
                same[0]["freetype"] = sorted({*same[0]["freetype"], ft}, key=lambda v: tuple(map(int, v.split("."))))
                same[0]["pillow"] = sorted({*same[0]["pillow"], PIL.__version__}, key=lambda v: tuple(int(p) for p in v.split(".") if p.isdigit()))
            else:
                doc["sets"].append({"freetype": [ft], "pillow": [PIL.__version__], "sha256": now})
            GOLDEN.write_text(json.dumps(doc, indent=1) + "\n")
            return
        mine = [s for s in doc["sets"] if ft in s["freetype"]]
        if not mine:
            msg = f"no golden for FreeType {ft}: the conformance test alone holds this Pillow (record one with LUMILANG_ICONS_RECORD=1)"
            if os.environ.get("LUMILANG_ICONS_STRICT_GOLDEN"):
                self.fail(msg)
            print(f"\nNOTE {msg}", file=sys.stderr)
            return
        self.assertEqual(len(mine), 1, f"FreeType {ft} is listed in two golden sets")
        want = mine[0]["sha256"]
        self.assertEqual(list(want), list(now), "the reference set changed: record again")
        drift = [k for k in now if now[k] != want[k]]
        self.assertEqual(drift, [], f"{len(drift)} of {len(now)} images differ from the golden for FreeType {ft}: {drift[:5]}")


if __name__ == "__main__":
    unittest.main()
