#!/usr/bin/env node
/* lumilang-icons: an icon as an A8 image at an exact size. @req UI-63 */
import { readFileSync, writeFileSync } from "node:fs";
import { png } from "./png.js";

const USAGE = `usage: lumilang-icons render <name> <px> [--out file]   the icon as an LVGL A8 image: JSON {name, w, h, bytes, data} (data base64), or
                                                      a file: .png (grey, for looking), anything else the raw image with its 12-byte header
       lumilang-icons names [substring]                  the names, one a line
       lumilang-icons version                            <font version>+<tool version>
       lumilang-icons set icons.json                     JSON {"<name>@<px>": base64} for the icons and sizes the file lists (the conformance test's reference)
LUMILANG_ICONS_BUNDLE=file.mjs draws from another bundle than dist/lumilang-icons.mjs (a name-list build, say). Exit 0 done, 1 unknown name, 2 usage.`;

const argv = process.argv.slice(2);
const flag = (k) => { const i = argv.indexOf(k); if (i < 0) return null; const [, v] = argv.splice(i, 2); return v ?? ""; };
const fail = (msg, code = 2) => { console.error(msg); process.exit(code); };

if (!argv.length || argv[0] === "--help" || argv[0] === "-h") { console.log(USAGE); process.exit(argv.length ? 0 : 2); }
const out = flag("--out");
if (out === "") fail(USAGE);
const { iconA8, names, version, UnknownIconError } = await import("./index.js");

if (argv[0] === "names" && argv.length <= 2) {
  console.log(names().filter((n) => !argv[1] || n.includes(argv[1])).join("\n"));
} else if (argv[0] === "set" && argv.length === 2) {
  const { icons, sizes } = JSON.parse(readFileSync(argv[1], "utf8"));
  console.log(JSON.stringify(Object.fromEntries(icons.flatMap((n) => sizes.map((px) => [`${n}@${px}`, iconA8(n, px).data])))));
} else if (argv[0] === "version" && argv.length === 1) {
  console.log(version);
} else if (argv[0] === "render" && argv.length === 3 && /^\d+$/.test(argv[2])) {
  let icon;
  try { icon = iconA8(argv[1], Number(argv[2])); } catch (e) {
    if (e instanceof UnknownIconError) fail(`lumilang-icons: ${e.message}`, 1);
    if (e instanceof RangeError) fail(`lumilang-icons: ${e.message}`);
    throw e;
  }
  if (out === null) console.log(JSON.stringify({ name: icon.name, w: icon.w, h: icon.h, bytes: icon.bytes, data: icon.data }));
  else if (out.endsWith(".png")) writeFileSync(out, png(icon.w, icon.h, 1, icon.raw.subarray(12)));
  else writeFileSync(out, icon.raw);
} else fail(USAGE);
