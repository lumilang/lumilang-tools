/* Writes vector_cases.json: the cases every surface's port of the vector-icon rule (vector.js) is tested against. `node make_vector_cases.mjs` needs the built bundle.
 * Each case: the image node, the board's dpi, the built-in set, and either { node } (the exact group, `d` included), { keep: true } (stays the image) or { unknown: [nearest names] }. @req UI-210 */
import { writeFileSync } from "node:fs";
import icons from "./index.js";
import { vectorIcons } from "./vector.js";

const builtins = ["mdi:fan", "mdi:lightbulb", "mdi:lock", "mdi:play"];
const img = (src, extra = {}) => ({ type: "image", src, alt: "x", ...extra });
const rows = [
  ["built-in, no size: its own 24 px bitmap", img("mdi:fan"), 170, "keep"],
  ["built-in, 24 px", img("mdi:fan", { width: 24, height: 24 }), 170, "keep"],
  ["built-in, 4 mm at 170 dpi is 26.8 px: not 24", img("mdi:fan", { width: "4mm", height: "4mm" }), 170, "path"],
  ["built-in, 3.6 mm at 170 dpi is 24.1 px: native", img("mdi:fan", { width: "3.6mm", height: "3.6mm" }), 170, "keep"],
  ["built-in, 6 mm: stretched, so a path", img("mdi:fan", { width: "6mm", height: "6mm" }), 170, "path"],
  ["built-in, fit none keeps its own size", img("mdi:fan", { width: "6mm", height: "6mm", fit: "none" }), 170, "keep"],
  ["built-in, one side only, 6 mm: the other side is 24 px, the icon 24 px", img("mdi:fan", { width: "6mm" }), 133, "keep"],
  ["not a built-in, one side only: a box of that width and 24 px, the path the smaller side", img("mdi:rocket", { width: "10mm" }), 170, "path"],
  ["built-in, percentage: not known when compiling", img("mdi:fan", { width: "100%", height: "100%" }), 170, "path"],
  ["built-in in mm with no dpi: not known", img("mdi:fan", { width: "3.6mm", height: "3.6mm" }), undefined, "path"],
  ["not a built-in, no size", img("mdi:rocket"), 170, "path"],
  ["not a built-in, tint token and id kept", img("mdi:rocket", { id: "go", tint: "ok", width: "6mm", height: "6mm" }), 170, "path"],
  ["not a built-in, tint condition kept", img("mdi:rocket", { tint: "{on == 1 ? 'ok' : 'muted'}", width: 40, height: 40 }), 170, "path"],
  ["two sides: the box stays, the path is the smaller side, centred", img("mdi:lock-open-variant", { width: "10mm", height: "6mm" }), 170, "path"],
  ["tint pick of two literals: a class pick and the two classes", img("mdi:rocket", { width: "6mm", height: "6mm", tint: "{on == 1 ? 'ok' : 'muted'}" }), 170, "path"],
  ["tint function call stays fill-color", img("mdi:rocket", { width: "6mm", height: "6mm", tint: "{mix(#fff0df, #23375b, night)}" }), 170, "path"],
  ["tint any other expression keeps the image", img("mdi:rocket", { width: "6mm", height: "6mm", tint: "{t0.tint}" }), 170, "keep"],
  ["src pick of two names: two paths, the state shows one", img("{lock == 1 ? 'mdi:lock' : 'mdi:lock-open-variant'}", { width: "6mm", height: "6mm" }), 170, "path"],
  ["src pick of two built-ins at their own size stays", img("{lock == 1 ? 'mdi:lock' : 'mdi:fan'}"), 170, "keep"],
  ["src pick with a name that does not exist", img("{lock == 1 ? 'mdi:lock' : 'mdi:lokc'}", { width: "6mm", height: "6mm" }), 170, ["lock"]],
  ["no tint stated: the class's tint paints the path", img("mdi:rocket", { class: "ic", width: "6mm", height: "6mm" }), 170, "path", { classes: { ic: { tint: "muted" } } }],
  ["style tint moves to the path", img("mdi:rocket", { style: { tint: "ok", opacity: 80 }, width: "6mm", height: "6mm" }), 170, "path"],
  ["a class picked by the state: its tint is not known, the image stays", img("mdi:rocket", { class: ["{on == 1 ? 'a' : 'b'}"], width: "6mm", height: "6mm" }), 170, "keep"],
  ["a look (while) only an image takes: the image stays", img("mdi:rocket", { while: { pressed: { opacity: 50 } }, width: "6mm", height: "6mm" }), 170, "keep"],
  ["inside an each list: the image stays (a group is refused there)", { type: "col", each: "{rows}", children: [img("mdi:rocket", { width: "6mm", height: "6mm" })] }, 170, "keep"],
  ["a name that does not exist", img("mdi:rockt"), 170, ["rocket"]],
  ["a bound name is not touched", img("{sky_icon}", { width: "8mm" }), 170, "keep"],
  ["a link is not touched", img("https://example.org/a.png", { width: "8mm" }), 170, "keep"],
  ["a bitmap name without mdi: is not touched", img("play", { width: "8mm" }), 170, "keep"],
];
const cases = rows.map(([title, node, dpi, want, extra = {}]) => {
  const doc = { ...extra, root: [node] }, c = { title, doc, dpi };
  const r = vectorIcons(doc, { icons, builtins: new Set(builtins), dpi });
  if (want === "keep") c.keep = true;
  else if (want === "path") c.doc_out = r.doc;
  else c.unknown_nearest_first = want[0];
  return c;
});
writeFileSync(new URL("./vector_cases.json", import.meta.url), JSON.stringify({ builtins, cases }, null, 1) + "\n");
console.log(cases.length, "cases");
