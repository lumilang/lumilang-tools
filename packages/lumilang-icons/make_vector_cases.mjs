/* Writes vector_cases.json: the cases every surface's port of the vector-icon rule (vector.js) is tested against. `node make_vector_cases.mjs` needs the built bundle.
 * Each case: the image node, the board's dpi, the built-in set, and either { node } (the exact group, `d` included), { keep: true } (stays the image) or { unknown: [nearest names] }. @req UI-168 */
import { writeFileSync } from "node:fs";
import { iconShape } from "./index.js";
import { iconNode } from "./vector.js";

const builtins = ["mdi:fan", "mdi:lightbulb", "mdi:lock", "mdi:play"];
const img = (src, extra = {}) => ({ type: "image", src, alt: "x", ...extra });
const rows = [
  ["built-in, no size: its own 24 px bitmap", img("mdi:fan"), 170, "keep"],
  ["built-in, 24 px", img("mdi:fan", { width: 24, height: 24 }), 170, "keep"],
  ["built-in, 4 mm at 170 dpi is 26.8 px: not 24", img("mdi:fan", { width: "4mm", height: "4mm" }), 170, "path"],
  ["built-in, 3.6 mm at 170 dpi is 24.1 px: native", img("mdi:fan", { width: "3.6mm", height: "3.6mm" }), 170, "keep"],
  ["built-in, 6 mm: stretched, so a path", img("mdi:fan", { width: "6mm", height: "6mm" }), 170, "path"],
  ["built-in, fit none keeps its own size", img("mdi:fan", { width: "6mm", height: "6mm", fit: "none" }), 170, "keep"],
  ["built-in, one side only, 6 mm", img("mdi:fan", { width: "6mm" }), 133, "path"],
  ["built-in, percentage: not known when compiling", img("mdi:fan", { width: "100%", height: "100%" }), 170, "path"],
  ["built-in in mm with no dpi: not known", img("mdi:fan", { width: "3.6mm", height: "3.6mm" }), undefined, "path"],
  ["not a built-in, no size", img("mdi:rocket"), 170, "path"],
  ["not a built-in, tint token and id kept", img("mdi:rocket", { id: "go", tint: "ok", width: "6mm", height: "6mm" }), 170, "path"],
  ["not a built-in, tint condition kept", img("mdi:rocket", { tint: "{on == 1 ? 'ok' : 'muted'}", width: 40, height: 40 }), 170, "path"],
  ["two sides: the smaller (letterboxed)", img("mdi:lock-open-variant", { width: "10mm", height: "6mm" }), 170, "path"],
  ["a name that does not exist", img("mdi:rockt"), 170, ["rocket"]],
  ["a bound name is not touched", img({ $: "sky_icon" }, { width: "8mm" }), 170, "keep"],
  ["a link is not touched", img("https://example.org/a.png", { width: "8mm" }), 170, "keep"],
  ["a bitmap name without mdi: is not touched", img("play", { width: "8mm" }), 170, "keep"],
];
const cases = rows.map(([title, node, dpi, want]) => {
  const c = { title, node, dpi };
  if (want === "keep") c.keep = true;
  else if (want === "path") {
    const o = iconNode(node, iconShape(node.src.slice(4)));
    if (o.width !== o.height) { const sizes = { "10mm": 10, "6mm": 6 }; o.width = o.height = sizes[o.width] <= sizes[o.height] ? o.width : o.height; }
    c.node_out = o;
  } else c.unknown_nearest_first = want[0];
  return c;
});
writeFileSync(new URL("./vector_cases.json", import.meta.url), JSON.stringify({ builtins, cases }, null, 1) + "\n");
console.log(cases.length, "cases");
