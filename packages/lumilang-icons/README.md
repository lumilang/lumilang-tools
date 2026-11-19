# @lumilang/icons

Material Design Icons as LVGL A8 images (12-byte header, one alpha byte a pixel) at the exact pixel size a box needs, never stretched from 24 px. Names are Home Assistant's `mdi:<name>` without the prefix. Glyph data is fetched at build from the pinned `@mdi/js` and `@mdi/font` (`deps/*.json`, Apache-2.0) and never committed.

```sh
npm run build -w packages/lumilang-icons                 # dist/lumilang-icons.mjs: rasteriser + all outlines, one dependency-free ES module
node build/bundle.mjs --names list.txt                # the same with only the names in list.txt (dist/lumilang-icons.small.mjs)
lumilang-icons render lock 40 [--out lock.png|lock.a8]   # JSON {name, w, h, bytes, data}, or a file
lumilang-icons shape lock --size 6 --class icon          # a LumiLang shapes node of one vector path: drawn at its box's size, no bitmap
lumilang-icons names [substring]
```

```js
import { iconA8, nearest, names, version } from "./dist/lumilang-icons.mjs";
const { w, h, bytes, data } = iconA8("lock", 40);     // data: base64 of the image; an unknown name throws with the three nearest
```

Python (Home Assistant core already ships Pillow): `python -m lumilang_icons fetch`, then `from lumilang_icons import icon_a8`. It draws the font's glyph with Pillow's FreeType text rendering at the exact size, so edges differ a little from the JavaScript tool (FreeType hints them) and between FreeType versions.

Tests: `npm test -w packages/lumilang-icons` (JavaScript), `python -m unittest discover -s packages/lumilang-icons -p 'test_*.py'` (Python, needs the font fetched and Pillow). The supported Pillow range is the one `.github/workflows/icons.yml` runs.
