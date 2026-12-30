/* Writes vector_cases.json: the cases every surface's port of the vector-icon rule (vector.js) is tested against. `node make_vector_cases.mjs` needs the built bundle.
 * Each case: the document, the board's dpi and the built-in set; and what the rule makes of it: `doc_out` (the exact document, `d` included), `fixes` (how many lines),
 * `kept` (the icons that stay images, with why) and `unknown` (names left for the checker, the nearest first). @req UI-210 */
import { writeFileSync } from "node:fs";
import icons from "./index.js";
import { vectorIcons } from "./vector.js";

const builtins = ["mdi:fan", "mdi:lightbulb", "mdi:lock", "mdi:play"];
const img = (src, extra = {}) => ({ type: "image", src, alt: "x", ...extra });
const mm = (n) => ({ width: `${n}mm`, height: `${n}mm` });
const wrap = (nodes, extra = {}) => ({ ...extra, root: nodes });
const row = (title, doc, dpi = 170) => ({ title, doc, dpi });
const one = (title, node, dpi = 170, extra = {}) => row(title, wrap([node], extra), dpi);
const cases = [
  one("built-in, no size: its own 24 px bitmap", img("mdi:fan")),
  one("built-in, 24 px", img("mdi:fan", { width: 24, height: 24 })),
  one("built-in, 4 mm at 170 dpi is 26.8 px: not 24", img("mdi:fan", mm(4))),
  one("built-in, 3.6 mm at 170 dpi is 24.1 px: native", img("mdi:fan", mm(3.6))),
  one("built-in, 6 mm: stretched, so a path", img("mdi:fan", mm(6))),
  one("built-in, fit none keeps its own size", img("mdi:fan", { ...mm(6), fit: "none" })),
  one("built-in, one side only, 6 mm: the other side is 24 px, the icon 24 px", img("mdi:fan", { width: "6mm" }), 133),
  one("not a built-in, one side only: a box of that width and 24 px, the path the smaller side", img("mdi:rocket", { width: "10mm" })),
  one("built-in, percentage: not known when compiling, a path as large as the smaller side of the box, as the panel computes it", img("mdi:fan", { width: "100%", height: "100%" })),
  one("built-in, fill on one side: a path on the smaller side of the box", img("mdi:lock", { width: "fill", height: "8mm" })),
  one("built-in in mm with no dpi: the box is not known, a path on its smaller side", img("mdi:fan", mm(3.6)), undefined),
  one("not a built-in, fill on one side: the path takes the smaller side of the box, no squashing", img("mdi:rocket", { width: "fill", height: "9mm" })),
  one("not a built-in, percentage on both: the smaller side of the box", img("mdi:rocket", { width: "100%", height: "100%" })),
  one("not a built-in, no size", img("mdi:rocket")),
  one("not a built-in, tint token and id kept", img("mdi:rocket", { id: "go", tint: "ok", ...mm(6) })),
  one("tint pick of two literals: a class pick over two classes the rule names", img("mdi:rocket", { ...mm(6), tint: "{on == 1 ? 'ok' : 'muted'}" })),
  one("tint pick nested in the else branch: a class pick", img("mdi:rocket", { ...mm(6), tint: "{a == 1 ? 'ok' : b == 1 ? 'warn' : 'muted'}" })),
  one("tint function call is fill-color as written", img("mdi:rocket", { ...mm(6), tint: "{mix(#fff0df, #23375b, night)}" })),
  one("tint expression with a key: fill-color as written", img("mdi:rocket", { ...mm(6), tint: "{tone}" })),
  one("tint pick with a key in a branch: fill-color as written", img("mdi:rocket", { ...mm(6), tint: "{on ? 'ok' : tone}" })),
  one("tint binding of a record: fill-color as written", img("mdi:rocket", { ...mm(6), tint: "{t0.tint}" })),
  one("two sides: the box stays, the path is the smaller side, centred", img("mdi:lock-open-variant", { width: "10mm", height: "6mm" })),
  one("a side of 0 stays an image", img("mdi:rocket", { width: 0, height: "6mm" })),
  one("src pick of two names: two paths, the state shows one, the second while `icon` has no value", img("{lock == 1 ? 'mdi:lock' : 'mdi:lock-open-variant'}", mm(6))),
  one("src pick as the only icon of the document", img("{on == 1 ? 'mdi:lock' : 'mdi:rocket'}", mm(6))),
  one("src pick nested: three names, three paths", img("{a == 1 ? 'mdi:lock' : b == 1 ? 'mdi:rocket' : 'mdi:cat'}", mm(6))),
  one("src pick of two built-ins at their own size stays", img("{lock == 1 ? 'mdi:lock' : 'mdi:fan'}")),
  one("src pick with a name that does not exist", img("{lock == 1 ? 'mdi:lock' : 'mdi:lokc'}", mm(6))),
  one("a name that does not exist", img("mdi:rockt", mm(6))),
  one("an upper-case name is written lower-case", img("mdi:Rocket", mm(6))),
  one("an upper-case built-in at its own size is written lower-case", img("mdi:Fan")),
  one("a bound name is not touched", img("{sky_icon}", { width: "8mm" })),
  one("a link is not touched", img("https://example.org/a.png", { width: "8mm" })),
  one("a bitmap name without mdi: is not touched", img("play", { width: "8mm" })),
  one("opacity on the node moves to the path", img("mdi:rocket", { ...mm(6), opacity: 40 })),
  one("opacity in the style moves to the path", img("mdi:rocket", { ...mm(6), style: { opacity: 40, margin: 2 } })),
  one("opacity in the class moves to the path", img("mdi:rocket", { ...mm(6), class: "dim" }), 170, { classes: { dim: { opacity: 40 } } }),
  one("no tint stated: the class's tint paints the path", img("mdi:rocket", { class: "ic", ...mm(6) }), 170, { classes: { ic: { tint: "muted" } } }),
  one("style tint moves to the path", img("mdi:rocket", { style: { tint: "ok", opacity: 80 }, ...mm(6) })),
  one("a class's size is the icon's size", img("mdi:rocket", { class: "big" }), 170, { classes: { big: { width: "14mm", height: "14mm" } } }),
  one("a built-in with a class size of 24 px stays a bitmap", img("mdi:fan", { class: "sm" }), 170, { classes: { sm: { width: 24, height: 24 } } }),
  one("a built-in with a class size of 14 mm is a path", img("mdi:fan", { class: "big" }), 170, { classes: { big: { width: "14mm", height: "14mm" } } }),
  one("a class with a while look stays an image", img("mdi:rocket", { class: "press", ...mm(6) }), 170, { classes: { press: { tint: "ok", while: { pressed: { tint: "warn" } } } } }),
  one("a class of the document named icon_t keeps its meaning: the rule names its classes freely", img("mdi:rocket", { ...mm(6), tint: "{on == 1 ? 'ok' : 'danger'}" }), 170, { classes: { icon_t: { "fill-color": "red" }, icon_ok: { "fill-color": "red" } } }),
  row("a class of a component is read", wrap([{ type: "tile", id: "a" }], { components: { tile: { classes: { ic: { tint: "ok" } }, root: { type: "col", width: "30mm", height: "26mm", children: [img("mdi:lock", { class: "ic", ...mm(5) })] } } } })),
  one("a class picked by the state: a path with the pick kept and the classes' tints as fill-color, under free names", img("mdi:rocket", { ...mm(6), class: ["{on == 1 ? 'good' : 'bad'}"] }), 170, { classes: { good: { tint: "ok" }, bad: { tint: "danger" } } }),
  one("a class picked by the state without a tint: the default colour", img("mdi:rocket", { ...mm(6), class: ["{on == 1 ? 'good' : 'bad'}"] }), 170, { classes: { good: { opacity: 50 } } }),
  one("a class that is some other expression stays an image", img("mdi:rocket", { ...mm(6), class: ["{c}"] })),
  one("inside an each list: the image stays (a group is refused there)", { type: "col", each: "{rows}", children: [img("mdi:rocket", mm(6))] }),
  one("inside a shapes group: untouched", { type: "shapes", width: "20mm", height: "20mm", children: [img("mdi:rocket", mm(6))] }),
  one("a while look only an image takes: the image stays", img("mdi:rocket", { while: { pressed: { opacity: 50 } }, ...mm(6) })),
  one("fit cover stays an image", img("mdi:rocket", { ...mm(6), fit: "cover" })),
  one("fit fill stays an image", img("mdi:rocket", { ...mm(6), fit: "fill" })),
  one("a text condition is a pick: the `?` is read outside quotes", img("{s == 'home' ? 'mdi:rocket' : 'mdi:cat'}", mm(6))),
  one("a text condition picks a built-in at its own size: stays", img("{s == 'home' ? 'mdi:lock' : 'mdi:fan'}")),
  one("a text condition in the tint is a class pick", img("mdi:rocket", { ...mm(6), tint: "{s == 'home' ? 'ok' : 'muted'}" })),
  one("opacity stays on the group, which dims its background, and goes to the path", img("mdi:rocket", { ...mm(6), opacity: 40, "background-color": "surface-1" })),
  one("opacity in the style stays in the style and goes to the path", img("mdi:rocket", { ...mm(6), style: { opacity: 40, "background-color": "surface-1" } })),
  one("a plain class then a picked one with '': the picked class comes last and wins, '' is no class", img("mdi:rocket", { ...mm(6), class: ["base", "{on == 1 ? 'lit' : ''}"] }), 170, { classes: { base: { tint: "muted" }, lit: { tint: "ok" } } }),
  one("opacity in a picked class goes to the path with its tint", img("mdi:rocket", { ...mm(6), class: ["{on == 1 ? 'lit' : 'dim'}"] }), 170, { classes: { lit: { tint: "ok" }, dim: { tint: "muted", opacity: 40 } } }),
  one("a picked class with an opacity only: the default colour", img("mdi:rocket", { ...mm(6), class: ["{on == 1 ? 'lit' : 'dim'}"] }), 170, { classes: { lit: { opacity: 90 }, dim: { opacity: 40 } } }),
  one("the icon states its tint and a picked class has an opacity: the path is dimmed by the pick", img("mdi:rocket", { ...mm(6), tint: "warn", class: ["{on == 0 ? 'dim' : ''}"] }), 170, { classes: { dim: { opacity: 40 } } }),
  one("a src pick with a fill side: one group has both the side and the icon", img("{on == 1 ? 'mdi:lock' : 'mdi:rocket'}", { width: "fill", height: "10mm" })),
  one("src pick, a condition that is true while the key has no value (`on == 0`): the path of the first name reads it itself", img("{on == 0 ? 'mdi:lock' : 'mdi:rocket'}", mm(6))),
  one("src pick `on != 1`", img("{on != 1 ? 'mdi:lock' : 'mdi:rocket'}", mm(6))),
  one("src pick `!on`", img("{!on ? 'mdi:lock' : 'mdi:rocket'}", mm(6))),
  one("src pick `t < 5`", img("{t < 5 ? 'mdi:lock' : 'mdi:rocket'}", mm(6))),
  one("src pick on text, `s != 'home'`", img("{s != 'home' ? 'mdi:lock' : 'mdi:rocket'}", mm(6))),
  one("src pick of three names with conditions that hold while a key has no value", img("{a == 0 ? 'mdi:lock' : b != 1 ? 'mdi:rocket' : 'mdi:cat'}", mm(6))),
  one("src pick with a tint picked the same way: both read the key alike", img("{on == 0 ? 'mdi:lock' : 'mdi:rocket'}", { ...mm(6), tint: "{on == 0 ? 'ok' : 'danger'}" })),
  one("fit contain is the default and becomes a path", img("mdi:rocket", { ...mm(6), fit: "contain" })),
];
const out = cases.map((c) => {
  const r = vectorIcons(c.doc, { icons, builtins: new Set(builtins), dpi: c.dpi });
  return { ...c, doc_out: r.doc, fixes: r.fixes.length, kept: r.kept.map(({ pointer, reason }) => ({ pointer, reason })), unknown_nearest_first: r.unknown[0]?.nearest[0] ?? null };
});
writeFileSync(new URL("./vector_cases.json", import.meta.url), JSON.stringify({ builtins, cases: out }, null, 1) + "\n");
console.log(out.length, "cases");
