/* Composite widgets built from LumiLang's own primitives: author-time composition, not a new renderer concept.
 * A component is a plain function that returns a node; the device never sees it, only the flat tree it built.
 * Ported from lumilang/components.py (UI-29): same nodes, same key order, same refusals. Pure. */
import { fmtG } from "./num.js";
import { note } from "./notes.js";
import { ParamError } from "./params.js";

/** @typedef {Record<string, any>} Node a LumiLang node: plain JSON */

const MAX_TICKS = 64;

/**
 * A chart's axis or a gauge's tick marks: `count` evenly spaced `line` nodes in a row (`h`, a bottom axis) or a column (`v`).
 * Each tick is a `line` whose box is `tickLen` along the axis and 4 px across it (a thinner box clips the stroke);
 * `justify: space-between` spaces them across whatever box the device lays out.
 * @param {number} count 2..64 ticks
 * @param {{orientation?: "h"|"v", tickLen?: string, length?: string, style?: string}} [o]
 * @returns {Node}
 * @throws {ParamError} count outside 2..64 or an orientation that is neither h nor v
 */
export function axis(count, { orientation = "h", tickLen = "4mm", length = "fill", style } = {}) {
  if (!Number.isInteger(count) || count < 2 || count > MAX_TICKS) {
    throw new ParamError("param_invalid", `axis: ${count} tick(s) is not an axis; the range is 2..${MAX_TICKS}.`, "count");
  }
  if (orientation !== "h" && orientation !== "v") throw new ParamError("param_invalid", `axis: orientation is '${orientation}'; use 'h' or 'v'.`, "orientation");
  const horizontal = orientation === "h";
  const cross = 4;
  const [tw, th] = horizontal ? [cross, tickLen] : [tickLen, cross];
  const points = horizontal ? [[50, 0], [50, 100]] : [[0, 50], [100, 50]];
  const tick = () => {
    const node = { type: "line", width: tw, height: th, points };
    if (style) node.class = style;
    return note(node, "One tick mark across the axis.");
  };
  return note({
    type: horizontal ? "row" : "col",
    width: horizontal ? length : "hug",
    height: horizontal ? "hug" : length,
    align: "center", justify: "space-between",
    children: Array.from({ length: count }, tick),
  }, `A ${horizontal ? "horizontal" : "vertical"} axis of ${count} evenly spaced ticks.`, "gauge");
}

/** `dial()`'s and `hand()`'s shared tail: an id and a style class, both optional. */
function tagged(node, id, style) {
  if (id) node.id = id;
  if (style) node.class = style;
  return node;
}

/**
 * A classical dial's tick ring: one `line` node carrying `ticks`, `count` radial marks evenly spaced over `fromDeg`..`toDeg`
 * (equal angles are a full circle with no seam; 270 puts the first mark at twelve o'clock). `w` and `h` restate the enclosing
 * box's size because a box's children do not inherit `fill`.
 * @param {{w: string|number, h: string|number, count: number, id?: string, fromDeg?: number, toDeg?: number, inner?: number, outer?: number, style?: string}} o
 * @returns {Node}
 */
export function dial({ w, h, count, id, fromDeg = 270, toDeg = 270, inner = 35, outer = 46, style }) {
  if (!Number.isInteger(count) || count < 1 || count > 360) throw new ParamError("param_invalid", `dial: ${count} mark(s); the range is 1..360.`, "count");
  return note(tagged({ type: "line", width: w, height: h, ticks: { count, from: fromDeg, to: toDeg, inner, outer } }, id, style),
    `A dial's ring of ${count} radial tick marks.`, "gauge");
}

/**
 * A classical dial's needle: one `line` node carrying `needle`, bound to `value` and sweeping between states.
 * @param {{w: string|number, h: string|number, value: *, length: number, id?: string, fromDeg?: number, toDeg?: number, style?: string}} o
 * @returns {Node}
 */
export function hand({ w, h, value, length, id, fromDeg = 270, toDeg = 270, style }) {
  const needle = { value, length, from: fromDeg, to: toDeg };
  return note(tagged({ type: "line", width: w, height: h, needle }, id, style), "A dial's needle, swept by its bound value.", "gauge");
}

const MAX_WAVE_POINTS = 16 - 2; // the 16-point cap less the two literal bottom corners

/**
 * A liquid-fill tank gauge: one `polygon` (two literal bottom corners plus an `each`-generated wave along the top) that
 * ripples off `g.uptime`, inside a `box` a border class can outline. `value` names the state key the level is read from;
 * `capacity` is baked into the expression. Both `w` and `h` go on the wave and on the box (a box's children do not inherit `fill`).
 * @param {{value: string, w?: string|number, h?: string|number, capacity?: number, points?: number, amplitude?: number, periodMs?: number, id?: string, style?: string, waveStyle?: string}} o
 * @returns {Node}
 * @throws {ParamError} points outside 1..14, capacity not above 0, periodMs under 150
 */
export function tank({ value, w, h, capacity = 1.0, points = 8, amplitude = 4, periodMs = 3000, id, style, waveStyle }) {
  if (!Number.isInteger(points) || points < 1 || points > MAX_WAVE_POINTS) {
    throw new ParamError("param_invalid", `tank: ${points} generated point(s); 2 literal corners plus the wave must fit the 16-point cap (the range is 1..${MAX_WAVE_POINTS}).`, "points");
  }
  if (!(capacity > 0) || capacity > 1e6) throw new ParamError("param_invalid", `tank: capacity is ${capacity}; the range is above 0 to 1000000.`, "capacity");
  if (!Number.isInteger(periodMs) || periodMs < 150 || periodMs > 60000) throw new ParamError("param_invalid", `tank: period_ms is ${periodMs}; the range is 150..60000.`, "periodMs");
  const spread = Math.floor(360 / Math.max(points - 1, 1));
  const xExpr = "i / (total - 1) * 100";
  const levelPct = 100 / capacity;
  const yExpr = `100% - ${value} * ${fmtG(levelPct)}% - ${amplitude}% * sin(progress * 360 + i * ${spread})`;
  const wavePoints = [
    [0, 100],
    { repeat: { count: points, x: `{${xExpr}}`, y: `{${yExpr}}`, period: periodMs } },
    [100, 100],
  ];
  const wave = note({ type: "polygon", points: wavePoints }, "The tank's surface: a rippling wave over two bottom corners.");
  if (waveStyle) wave.class = waveStyle;
  if (w !== undefined) wave.width = w;
  if (h !== undefined) wave.height = h;
  const box = note({ type: "box", children: [wave] }, "A liquid-fill tank gauge.", "gauge");
  if (w !== undefined) box.width = w;
  if (h !== undefined) box.height = h;
  if (style) box.class = style;
  if (id) box.id = id;
  return box;
}
