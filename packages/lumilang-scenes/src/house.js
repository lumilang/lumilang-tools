/* What the house-schematic examples share: the house outline, line pictograms, the link a flow runs along, readings, and the
 * class tidy-up (energy_house, heatpump_house). Ported from lumilang/examples/_house.py. Pure.
 *
 * Everything is placed by `at` in a stage `box`, in percent of it. A pictogram is one `shapes` widget in a millimetre box, so it
 * keeps its proportions on any panel while the stage stretches, and what belongs to it sits in a millimetre frame around it, so a
 * reading stays beside its pictogram.
 *
 *   document(id, ...stages)           the document; stage(kids) one panel-filling box, for rectangular panels or (onRound) round ones
 *   house(pv)                         roof, walls, ground, and a PV bar on the roof
 *   station(at, picto, opts)          a pictogram in its frame, readings beside it
 *   tile(picto, at, opts)             the pictogram alone, on an opaque ground
 *   link(id, a, b, p, ink, opts)      a straight track from a to b, dots while p != 0
 *   reading(value, unit, lo, hi, ..)  a number and its unit; word(text) a caption
 *   tidy(doc)                         classes one node uses become its `style`
 *
 * Every function returns nodes that carry a `_comment` (and a `_role` where it helps); the pictogram functions return arrays
 * that the tile that holds them quotes by `titleOf`. */
import { tidy } from "./classes.js";
import { deepFreeze, fmtG, pyRound, truthy } from "./num.js";
import { note } from "./notes.js";

export { tidy };

/** @typedef {Record<string, any>} Node */

export const STROKE = deepFreeze({ "stroke-width": "0.35mm", when: { wide: { "stroke-width": "0.5mm" } } });

/** A square's side per size class, as a class's layout keys. */
function sq(mm, compact, wide) {
  const side = (v) => ({ width: `${v}mm`, height: `${v}mm` });
  return { ...side(mm), when: { compact: side(compact), wide: side(wide) } };
}

/** Marks: a class per ink, because a condition picks a class, never a colour. Read-only: a document copies what it keeps. */
export const CLASSES = {
  h_ink: { "stroke-color": "fg", ...STROKE },
  h_dim: { "stroke-color": "outline", ...STROKE },
  h_num: { font: "title", color: "fg", when: { wide: { font: "numeral" } } },
  h_unit: { font: "caption", color: "muted", when: { wide: { font: "body" } } },
  h_tile: { "background-color": "bg", ...sq(9, 6, 16) },
  h_sky: { "background-color": "bg", ...sq(6, 5, 10) },
  h_key: { "background-color": "bg", ...sq(9, 7, 16) }, // a pictogram a finger taps: never under 7 mm
  h_key_r: { "background-color": "bg", width: "7mm", height: "7mm", padding: "0.8mm" },
  // The frame round a pictogram: a reading at a percent of it is millimetres away on every panel.
  h_frame: sq(19, 14, 35),
  h_dot: { "border-radius": "2mm", ...sq(1.1, 1.1, 1.8) },
  h_chev: sq(1.8, 1.8, 2.8),
  h_pv: { "stroke-width": "1.2mm", when: { wide: { "stroke-width": "2mm" } } },
};
// The wide frame holds readings beside the pictogram; its left half is empty.
CLASSES.h_frame_w = {
  ...CLASSES.h_frame, width: "110mm",
  when: { compact: { width: "60mm", height: "14mm" }, wide: { width: "160mm", height: "35mm" } },
};
CLASSES.h_clear = { width: "5.5mm", when: { compact: { width: "4mm" }, wide: { width: "10mm" } } };
for (const ink of ["warn", "ok", "cool", "heat", "accent", "fg", "muted", "danger", "water"]) {
  CLASSES[`h_s_${ink}`] = { "stroke-color": ink };
  CLASSES[`h_f_${ink}`] = { "background-color": ink };
}
// heatpump_house's: its pictograms and its pipe, on the conventions above.
Object.assign(CLASSES, {
  h_faint: { "background-opacity": 45 },
  h_pipe: { "stroke-width": "0.5mm" },
  h_track: { "stroke-color": "surface-3", "stroke-width": "0.5mm" },
});
deepFreeze(CLASSES);

const TITLES = new WeakMap();
/** A pictogram's parts, remembered under a name the tile that holds them quotes (the array itself stays plain JSON). @param {string} title @param {Node[]} parts */
const titled = (title, parts) => {
  TITLES.set(parts, title);
  return parts;
};
/** The name a pictogram was made under. @param {Node[]} parts @returns {string} */
export const titleOf = (parts) => TITLES.get(parts) ?? "a pictogram";

/** A `repeat` of one child. @param {number} count @param {Node} child @param {string} comment */
const rep = (count, child, comment) => note({ type: "repeat", count, children: [child] }, comment);

/** A line. `cls` is a class name, a list or a condition (null for none); `extra` is merged last. @returns {Node} */
export function ln(points, cls = "h_ink", extra = {}) {
  return { type: "line", ...(cls ? { class: cls } : {}), points, ...extra };
}

/** A box at `at`; a non-empty `style` becomes its own. @returns {Node} */
export function rect(at, w, h, cls = null, style = {}) {
  const node = { type: "box", at, width: w, height: h };
  if (cls) node.class = cls;
  if (truthy(style)) node.style = style;
  return node;
}

/** An outlined, unfilled box. @returns {Node} */
export const outlineBox = (at, w, h, radius = "0.8mm") => rect(at, w, h, null, { "border-color": "fg", "border-width": "0.35mm", "border-radius": radius });

// ---------------------------------------------------------------- house ---
// Stage positions, percent of the stage box: a gable on the left two thirds, the right third outside the wall.
export const APEX = [36, 8], EAVE_L = [3, 44], EAVE_R = [69, 44];
export const WALL_L = 8, WALL_R = 64, FLOOR = 96;

/** The roof line's height over stage x. @param {number} x */
export function roofY(x) {
  const [ax, ay] = APEX, [lx, ly] = EAVE_L, [rx, ry] = EAVE_R;
  return x <= ax ? ly + ((ay - ly) * (x - lx)) / (ax - lx) : ay + ((ry - ay) * (x - ax)) / (rx - ax);
}

/**
 * Roof, walls and ground as one widget filling the stage. `pv` is a state expression: given, a PV bar lies on the left slope,
 * lit while it is > 0.
 * @param {string|null} [pv]
 * @returns {Node}
 */
export function house(pv = null) {
  // One stroke: up the left wall, out to the eave, over the ridge, back in and down the right wall.
  const shell = [[WALL_L, FLOOR], [WALL_L, pyRound(roofY(WALL_L))], EAVE_L, APEX, EAVE_R, [WALL_R, pyRound(roofY(WALL_R))], [WALL_R, FLOOR]];
  const parts = [ln([[0, FLOOR], [100, FLOOR]], "h_dim"), ln(shell)];
  if (pv) {
    const lit = ["h_pv", `{${pv} > 0 ? 'h_s_warn' : 'h_s_muted'}`];
    parts.push(ln([[8, pyRound(roofY(8)) - 3], [31, pyRound(roofY(31)) - 3]], lit));
    // Seams in the ground's colour cut the bar into modules.
    for (const x of [15, 23]) parts.push(ln([[x, pyRound(roofY(x)) - 6], [x + 2, pyRound(roofY(x))]], null, { style: { "stroke-color": "bg", "stroke-width": "0.3mm" } }));
  }
  return note({ type: "shapes", at: [50, 50], width: "100%", height: "100%", children: parts }, `The house in section: ground line, roof and walls${pv ? ", and a PV bar on the roof lit while there is PV power" : ""}.`, "scenery");
}

/**
 * One panel-filling box of `at`-placed children: shown on a rectangular panel, or with `onRound` on a round one instead.
 * A document holds both.
 * @param {Node[]} kids
 * @param {boolean} [onRound]
 * @param {Record<string, any>} [style]
 * @returns {Node}
 */
export function stage(kids, onRound = false, style = {}) {
  const shown = onRound ? { hidden: true, when: { round: { hidden: false } } } : { when: { round: { hidden: true } } };
  return note({ type: "box", width: "fill", height: "fill", children: kids, ...shown, ...(truthy(style) ? { style } : {}) },
    onRound ? "The stage for a round panel: a reduced picture, hidden on rectangles." : "The stage for a rectangular panel, hidden on a round one.", "layout");
}

/**
 * The document holding `stages`, its classes CLASSES plus `classes`, tidied.
 * @param {string} id
 * @param {Node[]} stages
 * @param {Record<string, any>} [classes]
 * @param {string} [comment] what the document is, one line
 * @returns {Node}
 */
export function document(id, stages, classes = {}, comment = "A house schematic document.") {
  const root = note({ type: "box", width: "fill", height: "fill", children: [...stages] }, "The root: one stage per panel shape.", "layout");
  return note(tidy({ lumilang: 1, id, classes: { ...CLASSES, ...classes }, root }), comment);
}

// ------------------------------------------------------------ pictograms ---
// Each returns the children of one `shapes` group, drawn in its 0-100 box.

export function sun() {
  // Four strokes through the middle are eight rays once the ground's disc covers their crossing.
  const rays = ln([{ radius: 46, angle: 0 }, { radius: 46, angle: 180 }], ["h_ink", "h_s_warn"], { rotate: "{i * 45}" });
  return titled("the sun", [rep(4, rays, "Four strokes through the centre: eight rays."),
    rect([50, 50], "66%", "66%", null, { "background-color": "bg", "border-radius": "10mm" }),
    rect([50, 50], "44%", "44%", null, { "background-color": "warn", "border-radius": "10mm" })]);
}

export function moon() {
  // A crescent is a disc with the ground's own disc laid over it.
  return titled("the moon", [rect([46, 50], "56%", "56%", null, { "background-color": "muted", "border-radius": "10mm" }),
    rect([60, 40], "50%", "50%", null, { "background-color": "bg", "border-radius": "10mm" })]);
}

export function inverter() {
  const wave = [[54, 74], [60, 65], [66, 74], [72, 83], [78, 74]];
  return titled("the inverter", [outlineBox([50, 50], "84%", "84%"), ln([[16, 84], [84, 16]]),
    ln([[20, 24], [42, 24]]), ln([[20, 34], [42, 34]]), ln(wave)]);
}

/**
 * Upright cell whose fill stands on its floor: `soc` is a state key, 0-100.
 * @param {string} soc
 * @param {number} [low] percent under which the fill turns warning
 */
export function battery(soc, low = 20) {
  const ink = `{${soc} > ${low} ? 'h_f_ok' : 'h_f_warn'}`;
  const fill = { type: "box", class: ink, width: "40%", style: { "border-radius": "0.3mm" },
    height: `{clamp(${soc}, 0, 100) * 0.68%}`, at: { x: 50, y: `{90 - clamp(${soc}, 0, 100) * 0.34}` } };
  return titled("the battery", [rect([50, 10], "26%", "8%", null, { "background-color": "fg", "border-radius": "0.3mm" }),
    outlineBox([50, 56], "60%", "80%", "1mm"), fill]);
}

export function pylon() {
  return titled("the grid pylon", [ln([[30, 96], [50, 8], [70, 96]]), ln([[18, 38], [18, 30], [82, 30], [82, 38]]),
    ln([[26, 50], [74, 50]]), ln([[39, 58], [64, 78], [36, 78], [61, 58]])]);
}

export function plug() {
  const body = [[50, 92], [50, 68], [40, 68], [26, 52], [26, 34], [74, 34], [74, 52], [60, 68], [50, 68]];
  return titled("the house load", [ln([[38, 12], [38, 34]]), ln([[62, 12], [62, 34]]), ln(body)]);
}

/**
 * A pictogram on the page's own ground, so a link listed before it ends under it. The group is the tile; one that takes a tap
 * (`on` in `extra`) sits in a box, which can.
 * @param {Node[]} picto
 * @param {number[]} [at]
 * @param {{id?: string|null, cls?: string, [k: string]: any}} [opts] `id`, `cls`, and the node's own members (`on`, `checked`, `hidden`, `style`, `_comment`)
 * @returns {Node}
 */
export function tile(picto, at = [50, 50], { id = null, cls = "h_tile", ...extra } = {}) {
  const place = { ...(id ? { id } : {}), at: [...at], class: cls, ...extra };
  const what = titleOf(picto);
  if (!("on" in extra)) return "_comment" in place ? { type: "shapes", children: picto, ...place } : note({ type: "shapes", children: picto, ...place }, `A tile holding ${what}.`, "scenery");
  const inner = note({ type: "shapes", width: "100%", height: "100%", children: picto }, `The drawing of ${what}.`, "scenery");
  const box = { type: "box", children: [inner], ...place };
  return "_comment" in place ? box : note(box, `A tappable tile holding ${what}.`, "target");
}

/**
 * A pictogram at stage position `at` in a frame that holds its readings: `below` one node under it, `right` nodes in a row beside it.
 * `id` and the rest (`on`, `checked`, a `style`) are the pictogram's.
 * @param {number[]} at
 * @param {Node[]} picto
 * @param {{below?: Node|null, right?: Node[], id?: string|null, [k: string]: any}} [opts]
 * @returns {Node}
 */
export function station(at, picto, { below = null, right = [], id = null, ...extra } = {}) {
  const kids = [tile(picto, [50, 50], { id, cls: "on" in extra ? "h_key" : "h_tile", ...extra })];
  if (below) kids.push({ ...below, at: [50, 88] });
  if (right.length) {
    // The frame's right half as a row: readings start a fixed clearance past the pictogram.
    const clear = { type: "box", class: "h_clear", height: 1 };
    kids.push(note({ type: "row", at: [75, 50], width: "50%", height: "100%", align: "center", gap: "2mm", children: [clear, ...right] },
      "The readings beside the pictogram, after a fixed clearance.", "layout"));
  }
  return note({ type: "box", at: [...at], children: kids, class: right.length ? "h_frame_w" : "h_frame" },
    `A frame holding ${titleOf(picto)} and its readings.`, "layout");
}

/** `kids` in one row centred on `at`: a pictogram and its reading on a round panel's rim. @param {number[]} at @param {Node[]} kids */
export function beside(at, ...kids) {
  return note({ type: "row", at: [...at], width: "hug", height: "hug", gap: "0.8mm", align: "center",
    children: kids.map((kid) => Object.fromEntries(Object.entries(kid).filter(([k]) => k !== "at"))) }, "A pictogram and its reading side by side on the rim of a round panel.", "layout");
}

// ------------------------------------------------------------------ links ---

/**
 * A straight track between stage positions `a` and `b`, horizontal or vertical.
 *
 * `p` is an expression over state, signed: positive runs a to b. The dots' count is the magnitude (one past each of `steps`), their
 * direction its sign, and a chevron at the middle says the same on a panel that draws one frame. One `shapes` widget. The dots cross
 * in `ms`, moved once per `beat` ms: the group's named `ph` is the only reader of `g.uptime`, so the dots are read again when it steps
 * and not on every frame, and not at all at rest.
 * @param {string} id
 * @param {number[]} a
 * @param {number[]} b
 * @param {string} p
 * @param {string} ink one of the h_s_/h_f_ inks: warn ok cool heat accent fg muted danger water
 * @param {{steps?: number[], ms?: number, beat?: number, thick?: string}} [o]
 * @returns {Node}
 */
export function link(id, a, b, p, ink, { steps = [0, 1.5, 3.5], ms = 1800, beat = 150, thick = "3mm" } = {}) {
  const [ax, ay] = a, [bx, by] = b;
  const across = ay === by;
  const span = across ? Math.abs(bx - ax) : Math.abs(by - ay);
  const fwd = across ? bx > ax : by > ay;
  // `run`: 0-100 along the track from its top-left end, whichever way the power goes.
  const away = fwd ? "p > 0" : "p < 0";
  const n = steps.length;
  const run = `(ph * ${fmtG((beat * 100) / ms, 4)} + i * ${Math.floor(100 / n)}) % 100`;
  const pos = `{${away} ? ${run} : 100 - ${run}}`;
  const gate = `abs(p) <= (${steps.slice(0, -1).map((s, k) => `i == ${k} ? ${fmtG(s)}`).join(" : ")} : ${fmtG(steps[steps.length - 1])})`;
  const dot = { type: "box", class: ["h_dot", `h_f_${ink}`], hidden: `{${gate}}`, at: across ? { x: pos, y: 50 } : { x: 50, y: pos } };
  const ends = across ? [[0, 50], [100, 50]] : [[50, 0], [50, 100]];
  const track = ln(ends, ["h_dim", `{p != 0 ? 'h_s_${ink}' : ''}`]);
  const turn = across ? [0, 180] : [90, 270];
  const chevron = ln([[30, 15], [75, 50], [30, 85]], ["h_ink", "h_chev", `h_s_${ink}`], { at: [50, 50], hidden: "{p == 0}", rotate: `{${away} ? ${turn[0]} : ${turn[1]}}` });
  return note({
    type: "shapes", id, at: [pyRound((ax + bx) / 2), pyRound((ay + by) / 2)],
    width: across ? `${span}%` : thick, height: across ? thick : `${span}%`,
    binding: { p: `{${p}}`, ph: `{(${p}) == 0 ? 0 : floor(g.uptime / ${beat})}` },
    children: [track, chevron, rep(n, dot, `${n} flow dots, shown by magnitude and moving with the sign.`)],
  }, `The ${ink} flow link ${id}: a track, a direction chevron and up to ${n} dots stepping every ${beat} ms while ${p} is not 0.`, "link");
}

// --------------------------------------------------------------- readings ---

/** A caption (a label). @param {*} text @param {string} [cls] @param {number[]|null} [at] @param {Node} [extra] @returns {Node} */
export function word(text, cls = "h_unit", at = null, extra = {}) {
  return { type: "label", text, ...(at ? { at } : {}), class: cls, ...extra };
}

/**
 * A bound number and its unit on one baseline; `lo`..`hi` reserve its width.
 * @param {string} value state key
 * @param {string} unit
 * @param {number} lo
 * @param {number} hi
 * @param {{step?: number, at?: number[]|null, [k: string]: any}} [opts] `step` and `at`; the rest is the row's own members
 * @returns {Node}
 */
export function reading(value, unit, lo, hi, { step = 0.1, at = null, ...extra } = {}) {
  const number = word({ $: value, min: lo, max: hi, step }, "h_num", null, { "text-align": "end" });
  return note({ type: "row", width: "hug", height: "hug", gap: "0.6mm", align: "end", children: [number, word(unit)], ...(at ? { at } : {}), ...extra },
    `The reading of ${value} in ${unit}, ${lo} to ${hi}.`, "reading");
}

// ---------------------------------------------------------------- heating ---
// heatpump_house's pictograms and its pipe. Each fills its box to the bottom edge, so it stands on whatever its box stands on.

/** The expression inside a value string's braces. @param {string} value */
const bare = (value) => value.slice(1, -1);

/** A pictogram stroke in `ink` while `cond` (a value in braces) holds, the plain line otherwise. @param {string} cond @param {string} ink */
export const lit = (cond, ink) => ["h_ink", `{${bare(cond)} ? 'h_s_${ink}' : ''}`];

/** A panel radiator on two feet, for a box about 8:5; warm while `heating` (a value in braces) holds. @param {string} heating */
export function radiator(heating) {
  const warm = lit(heating, "heat");
  const fins = [20, 35, 50, 65, 80].map((x) => ln([[x, 20], [x, 66]], warm));
  const feet = [16, 84].map((x) => ln([[x, 82], [x, 100]], warm));
  return titled("a radiator", [ln([[4, 4], [96, 4], [96, 82], [4, 82], [4, 4]], warm), ...fins, ...feet]);
}

/**
 * A hot-water cylinder, for a box about 2:3: its warm layer stands as high as `temp` (a state key) lies between `lo` and `hi`,
 * solid while `charging` (a value in braces) holds.
 * @param {string} temp @param {number} lo @param {number} hi @param {string} charging
 */
export function cylinder(temp, lo, hi, charging) {
  const level = `clamp((${temp} - ${lo}) / ${hi - lo}, 0.08, 1)`;
  const layer = { type: "box", class: ["h_f_heat", `{${bare(charging)} ? '' : 'h_faint'}`], style: { "border-radius": "0.8mm" }, width: "60%",
    height: `{${level} * 78%}`, at: { x: 50, y: `{88 - ${level} * 39}` } };
  return titled("the hot-water cylinder", [layer, outlineBox([50, 48], "90%", "92%", "1.6mm"), ...[28, 72].map((x) => ln([[x, 94], [x, 100]]))]);
}

/**
 * An outdoor unit, for a 4:3 box: `running` (an expression, 0 or 1) turns the fan off `g.uptime` in steps of `fanMs`, and frost lies
 * over it unless `thawed` (a flag in braces) holds.
 * @param {string} running @param {string} thawed @param {number} [fanMs] ms per twelfth of a turn
 */
export function heatPump(running, thawed, fanMs = 150) {
  const fan = { at: [36, 46], width: "48%", height: "64%" };
  // a twelfth of a turn at a time: the group repaints when the blades move, not every frame
  const blade = ln([[50, 50], [50, 10]], undefined, { rotate: `{i * 120 + (${running}) * floor(g.uptime / ${fanMs}) * 30}`, ...fan });
  const ice = ln([[50, 0], [50, 100]], ["h_ink", "h_s_cool"], { rotate: "{i * 60}", hidden: thawed, ...fan });
  const ring = rect(fan.at, fan.width, fan.height, null, { "border-color": "fg", "border-width": STROKE["stroke-width"], "border-radius": "10mm" });
  return titled("the outdoor unit", [outlineBox([50, 46], "98%", "88%"), ring,
    rep(3, blade, "Three fan blades, turning in steps while the unit runs."), rep(3, ice, "Three frost strokes, shown until the unit has thawed."),
    ...[26, 39, 53, 66].map((y) => ln([[72, y], [90, y]])), ...[14, 86].map((x) => ln([[x, 90], [x, 100]]))]);
}

/**
 * Water moving through stage `points`, one widget: the pipe in `ink` (a class reference) and `dots` on it that hop a fifth of their
 * spacing at a time, `rate` (a state expression) hops a second, so the group repaints a few times a second and not every frame.
 * Gone while `still` holds: draw the resting track under it.
 * @param {number[][]} points @param {*} ink @param {string} rate @param {string} still @param {number} [dots] @param {number} [steps]
 * @returns {Node}
 */
export function pipe(points, ink, rate, still, dots = 3, steps = 5) {
  // by length on a 3:2 stage; another shape only spaces the dots a little unevenly
  const run = points.slice(0, -1).map((a, k) => { const b = points[k + 1]; return Math.abs(b[0] - a[0]) * 1.5 + Math.abs(b[1] - a[1]); });
  const total = run.reduce((s, x) => s + x, 0);
  const ends = run.map((_, k) => run.slice(0, k + 1).reduce((s, x) => s + x, 0) / total);
  const along = "(i + hop) / total";
  /** This dot's x or y: a chain of `? :`, one arm per segment of the path. */
  const place = (axis) => {
    let arms = String(points[points.length - 1][axis]);
    for (let k = run.length - 1; k >= 0; k--) {
      const a = points[k][axis], b = points[k + 1][axis], start = [0, ...ends][k];
      const arm = a === b ? String(a) : `${a} + (${along} - ${fmtG(start, 3)}) * ${fmtG((b - a) / (ends[k] - start), 4)}`;
      arms = k === run.length - 1 ? arm : `${along} < ${fmtG(ends[k], 3)} ? ${arm} : ${arms}`;
    }
    return /^-?\d+(\.\d{1,2})?$/.test(arms) ? Number(arms) : `{${arms}}`;   /* a straight run's fixed axis is a number */
  };
  // its own millimetre, not h_dot's: a pipe's dot stays one size while the link's grows on the wide panel
  const dot = rect({ x: place(0), y: place(1) }, "1mm", "1mm", null, { "background-color": "fg", "border-radius": "2mm" });
  return note({ type: "shapes", width: "100%", height: "100%", hidden: still, binding: { hop: `{floor(g.uptime * (${rate}) / 1000) % ${steps} / ${steps}}` },
    children: [ln(points, ["h_pipe", ink]), rep(dots, dot, `${dots} water dots hopping along the pipe.`)] },
  `Water moving along a pipe of ${points.length} points: ${dots} dots hopping at ${rate} a second, gone while the pipe stands still.`, "link");
}
