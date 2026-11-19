"""python -m lumilang_icons fetch | render <name> <px> [--out file] | names [substring] | version"""

from __future__ import annotations

import json
import sys

from . import MAX_PX, UnknownIconError, icon_a8, names, version

USAGE = """usage: python -m lumilang_icons fetch [dir] [--tarball file]   fetch the pinned font into dir (default: $LUMILANG_ICONS_DATA, else lumilang_icons/data)
       python -m lumilang_icons render <name> <px> [--out file]   the icon as an LVGL A8 image, px 1 to 256: JSON, or the raw image into file (.png for looking)
       python -m lumilang_icons names [substring]
       python -m lumilang_icons version
exit 0 done, 1 unknown name, 2 usage"""


def _flag(argv: list[str], key: str) -> str | None:
    if key not in argv:
        return None
    i = argv.index(key)
    value = argv[i + 1] if i + 1 < len(argv) else ""
    del argv[i : i + 2]
    return value


def main(argv: list[str]) -> int:
    out = _flag(argv, "--out")
    tarball = _flag(argv, "--tarball")
    if argv[:1] == ["fetch"] and len(argv) <= 2:
        from .fetch import fetch

        print(fetch(argv[1] if len(argv) == 2 else None, tarball))
    elif argv[:1] == ["names"] and len(argv) <= 2:
        print("\n".join(n for n in names() if len(argv) < 2 or argv[1] in n))
    elif argv == ["version"]:
        print(version())
    elif len(argv) == 3 and argv[0] == "render" and argv[2].isdigit() and 1 <= int(argv[2]) <= MAX_PX and out != "":
        try:
            icon = icon_a8(argv[1], int(argv[2]))
        except UnknownIconError as e:
            print(f"lumilang_icons: {e}", file=sys.stderr)
            return 1
        if out is None:
            print(json.dumps({"name": icon.name, "w": icon.w, "h": icon.h, "bytes": icon.bytes, "data": icon.data}))
        elif out.endswith(".png"):
            from PIL import Image

            Image.frombytes("L", (icon.w, icon.h), icon.raw[12:]).save(out)
        else:
            with open(out, "wb") as f:
                f.write(icon.raw)
    else:
        print(USAGE, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
