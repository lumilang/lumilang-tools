/* heatpump_house: a heat pump in energy_house's house.
 *
 * Two rooms with their radiators and the hot-water cylinder stand on the floor under the shared roof, the outdoor unit outside the
 * wall, each reading at the thing it belongs to; a flow and a return pipe run under the floor, dots hopping along whichever loop the
 * pump drives. The house fills the top three quarters of the stage, so its floor is a whole number of the stage's own 0-100 units and
 * the pipes below meet it. A round panel draws the `face` instead: the same plant with one room.
 *
 * State is what Home Assistant holds for a heat pump: per room a climate entity's current temperature, its target and whether it
 * calls for heat; a water heater's temperature; the outlet, inlet and outdoor sensors; the pump's binary sensor and the flow rate.
 * A condition compares numbers, so `action` and `mode` are the enumerations as numbers.
 * Ported from lumilang/examples/heatpump_house/generate.py. Pure. */
import * as h from "../house.js";
import { deepCopy, deepFreeze } from "../num.js";
import { note } from "../notes.js";

// action, what the unit is doing; mode, what it was asked to do.
const IDLE = 0, HEATING = 1, HOT_WATER = 2, DEFROST = 3;
const ACTIONS = ["Idle", "Heating", "Hot water", "Defrost"];
const MODES = ["Off", "Heat", "Auto"];
const RATE = "flow_rate / 4"; // a pipe's dots hop this often a second

// The house is drawn in a box this share of the stage's height; below it lies the cellar.
const HOUSE_H = 75;
const FLOOR = Math.floor((h.FLOOR * HOUSE_H) / 100); // 72: where everything stands, in stage units
const TOP = 30; // under the roof at every bay
const OUT_Y = 82, BACK_Y = 91; // the two pipes in the cellar
const LIVING = 17, BATH = 37, CYLINDER = 57, UNIT = 81; // where each consumer stands
const BAY = 15; // a bay's width: 7 mm on the smallest panel
const SIDE = 2; // a consumer's two pipes, this far either side of it

// A pictogram's box per size class, millimetres: compact, regular, wide.
const RADIATOR = [[6.6, 4.2], [10, 6.4], [17, 11]];
const TANK = [[5, 7.4], [7.5, 11], [12, 18]];
const OUTDOOR = [[10, 7.5], [13, 9.75], [22, 16.5]];
// A line's weight where the base one reads wrong: heavier on the 7" panel, a finer pipe on a disc.
const WEIGHTS = deepFreeze({ wide: { [h.STROKE["stroke-width"]]: "0.6mm", "0.5mm": "0.9mm" }, round: { "0.5mm": "0.3mm" } });

/** @typedef {{target_min: number, target_max: number, target_step: number, fan_ms: number}} Params */

/** One `shapes` widget in a millimetre box that a larger panel states larger. */
function picture(parts, sizes, place = {}) {
  const [small, ...larger] = sizes.map(([w, t]) => ({ width: `${w}mm`, height: `${t}mm` }));
  const when = {};
  ["regular", "wide"].forEach((k, i) => { if (i < larger.length) when[k] = larger[i]; });
  return note({ type: "shapes", children: parts, ...small, ...place, when }, `The drawing of ${h.titleOf(parts)}, stated larger on larger panels.`, "scenery");
}

/** A bound temperature and its sign in one voice; `lo`..`hi` reserve the widest reading. */
function degrees(key, cls, lo, hi, step = 0.1, place = {}) {
  const number = { $: key, min: lo, max: hi, step };
  return note({ type: "row", gap: 0, width: "hug", height: "hug", ...place, children: [h.word(number, cls, null, { "text-align": "end" }), h.word("°", cls)] },
    `The reading of ${key} in degrees, ${lo} to ${hi}.`, "reading");
}

/** One label per name, shown while `key` is its index: a pick chooses between two. */
const words = (key, names, cls) => names.map((name, n) => h.word(name, cls, null, { hidden: { $: key, ne: n } }));

/** A small reading after the word that says what it is. */
function beside(word, key, lo, hi, step = 0.1, said = {}) {
  return note({ type: "row", class: "pair", children: [h.word(word, "note", null, said), degrees(key, "note", lo, hi, step)] }, `A small reading of ${key} after its caption '${word}'.`, "reading");
}

/** A column standing on the floor at stage `x`: text from the top, the pictogram at the bottom. */
function bay(id, x, width, text, pictogram, comment, touch = {}) {
  return note({ type: "col", id, class: "bay", at: [x, Math.floor((TOP + FLOOR) / 2)], width: `${width}%`, height: `${FLOOR - TOP}%`,
    children: [...text, { type: "spacer" }, pictogram], ...touch }, comment, touch && Object.keys(touch).length ? "target" : "layout");
}

const warms = (key) => h.radiator({ $: `${key}_heating`, eq: 1 });

/** A drag that moves a room's target by the finger's travel, reported once on release. */
function setpoint(key, target) {
  // relative: a room is touched anywhere, so the target never jumps to the finger
  const turn = { set: `${key}_target`, min: target.min, max: target.max, step: target.step, direction: "to-top", travel: "25mm" };
  return { drag: { mode: "relative", y: turn }, on: { "drag-end": `${key}.set_temperature` } };
}

function room(key, name, x, target) {
  const text = [h.word(name, "note"), degrees(`${key}_temp`, "temp", 5, 35),
    // the word goes where a bay is only a finger wide
    beside("to", `${key}_target`, target.min, target.max, target.step, { when: { compact: { hidden: true } } })];
  return bay(key, x, BAY, text, picture(warms(key), RADIATOR), `The ${name} room: its temperature, its target and its radiator; a drag moves the target.`, setpoint(key, target));
}

const BOOST = { on: { tap: { set: { dhw_boost: { expr: "1 - dhw_boost" } }, emit: "dhw.boost" } } };
const CHARGING = { expr: `(action == ${HOT_WATER}) + dhw_boost > 0` };

function hotWater() {
  const boosted = { $: "dhw_boost", eq: 1, then: "Boost", else: "Water" };
  const text = [h.word(boosted, "note", null, { reserve: "Water" }), degrees("dhw_temp", "temp", 5, 80, 1)];
  return bay("dhw", CYLINDER, BAY, text, picture(h.cylinder("dhw_temp", 20, 60, CHARGING), TANK), "The hot-water cylinder: its temperature; a tap boosts the heating.", BOOST);
}

const unit = (sizes, fanMs, place = {}) => picture(h.heatPump(`action != ${IDLE}`, { $: "action", ne: DEFROST }, fanMs), sizes, place);

function outdoors(fanMs) {
  const text = [...words("action", ACTIONS, "state"), beside("outside", "outdoor_temp", -30, 45)];
  return bay("outdoors", UNIT, 30, text, unit(OUTDOOR, fanMs), "The outdoor unit: what the pump is doing and the outside temperature.");
}

function modeKey() {
  const step = { mode: { expr: `(mode + 1) % ${MODES.length}` } };
  const look = { "background-color": "surface-2", color: "fg", "border-radius": "3.5mm", width: "14mm", height: "7mm", justify: "center", align: "center", gap: "0.8mm",
    when: { wide: { width: "26mm", height: "11mm", "border-radius": "5.5mm" } }, while: [{ "background-color": "surface-3", state: "pressed" }] };
  return note({ type: "row", id: "mode", at: [UNIT, 14], style: look, on: { tap: { set: step, emit: "mode.set" } },
    // `muted` on a raised surface grades under a caption's floor: the word takes `fg` and the smaller face
    children: [h.word("Mode", "key"), ...words("mode", MODES, "state")] }, "The mode key: a tap steps off, heat, auto.", "target");
}

// an expression has no `and` or `or`: a product is both, a sum is either
const NO_HEAT = { expr: `pump * ((action == ${HEATING}) + (action == ${DEFROST})) == 0` };
const NO_CHARGE = { expr: `pump * (action == ${HOT_WATER}) == 0` };

const thawing = (then, other) => ({ $: "action", eq: DEFROST, then, else: other });

// a defrost takes its heat back out of the radiators: the water runs on the same way, the pipes swap colours
const OUT = thawing("h_s_cool", "h_s_heat"), BACK = thawing("h_s_heat", "h_s_cool");

/** The outlet and inlet temperatures where the two pipes meet the unit, each under a stub of its pipe. */
function pipeEnds() {
  // a heat or cool token is a mark, not a colour to read text in: the stub carries it, the number stays a note
  const end = (word, ink, key) => {
    const stub = note({ type: "shapes", width: "1.4mm", height: "1mm", children: [h.ln([[0, 50], [100, 50]], ["h_pipe", ink])] }, "A stub of the pipe, carrying its colour.", "scenery");
    // the word goes on the smallest panel, where the column is a number wide
    return [h.word(word, "note", null, { when: { compact: { hidden: true } } }),
      note({ type: "row", class: "pair", align: "center", children: [stub, degrees(key, "note", 5, 80)] }, `The ${word} temperature under a stub of its pipe.`, "reading")];
  };
  const lines = [...end("flow", OUT, "outlet_temp"), ...end("return", BACK, "inlet_temp")];
  return note({ type: "col", at: [92, Math.floor((FLOOR + 100) / 2)], width: "hug", height: "hug", gap: 0, align: "center", children: lines }, "The flow and return temperatures where the pipes meet the unit.", "layout");
}

/** A pipe's rise from the cellar at height `y` to the floor at stage `x`. */
const riser = (x, y) => [[x, y], [x, FLOOR]];
const rest = (points) => h.ln(points, "h_track");

/** Every pipe at rest and the walls between the bays: one widget. */
function cellar() {
  const drops = [];
  for (const x of [LIVING, BATH, CYLINDER]) for (const [side, y] of [[-SIDE, BACK_Y], [SIDE, OUT_Y]]) drops.push(rest(riser(x + side, y)));
  const walls = [[LIVING, BATH], [BATH, CYLINDER]].map(([a, b]) => h.ln([[Math.floor((a + b) / 2), TOP + 6], [Math.floor((a + b) / 2), FLOOR]], "h_dim"));
  return note({ type: "shapes", width: "100%", height: "100%", children: [
    ...walls, ...drops,
    rest([[LIVING + SIDE, OUT_Y], ...riser(UNIT - SIDE, OUT_Y)]),
    rest([[LIVING - SIDE, BACK_Y], ...riser(UNIT + SIDE, BACK_Y)])] }, "The cellar: every pipe at rest and the walls between the bays.", "scenery");
}

/** The unit's loop to the consumer at stage `x`: out along the upper pipe, back along the lower. */
function circuit(x, still, out, back) {
  return [h.pipe([...riser(UNIT - SIDE, OUT_Y)].reverse().concat(riser(x + SIDE, OUT_Y)), out, RATE, still),
    h.pipe([...riser(x - SIDE, BACK_Y)].reverse().concat(riser(UNIT + SIDE, BACK_Y)), back, RATE, still)];
}

function stage(target, fanMs) {
  const shell = note({ type: "box", width: "100%", height: `${HOUSE_H}%`, children: [h.house()] }, "The house shell filling the top of the stage.", "scenery");
  const parts = [shell, cellar(),
    ...circuit(LIVING, NO_HEAT, OUT, BACK),
    // the second radiator's branch off the same two pipes, a dot each way
    h.pipe(riser(BATH + SIDE, OUT_Y), OUT, RATE, NO_HEAT, 1),
    h.pipe([...riser(BATH - SIDE, BACK_Y)].reverse(), BACK, RATE, NO_HEAT, 1),
    ...circuit(CYLINDER, NO_CHARGE, "h_s_heat", "h_s_cool"),
    room("living", "Living", LIVING, target), room("bath", "Bath", BATH, target),
    hotWater(), outdoors(fanMs), modeKey(), pipeEnds()];
  return note({ type: "box", id: "stage", height: "100%", width: "100%", children: parts, when: { round: { hidden: true } } }, "The stage for rectangular panels: two rooms, the cylinder and the outdoor unit over the pipes.", "layout");
}

// ---- the round face: one room over the unit and the cylinder, in percent of the disc ----
const R_ROOM = [50, 28], R_UNIT = [27, 70], R_TANK = [68, 70];
const R_RADIATOR = 27, R_CYLINDER = 62; // where the two pictograms' centres fall on the disc

/** A pictogram on the page's ground, so a pipe listed before it ends under it. */
function plate(parts, at, width, height) {
  return note({ ...h.rect(at, `${width}mm`, `${height}mm`, null, { "background-color": "bg" }), type: "shapes", children: parts },
    `A plate holding ${h.titleOf(parts)}.`, "scenery");
}

function face(target, fanMs) {
  const [ux, uy] = R_UNIT;
  const toRoom = [R_RADIATOR + SIDE, R_RADIATOR - SIDE].map((x) => [[x, uy], [x, R_ROOM[1]]]);
  // these two run between the plates, not under them: a dot on so short a pipe would spend half its run hidden
  const toTank = [uy - SIDE, uy + SIDE].map((y) => [[ux + 9, y], [R_CYLINDER - 4, y]]);
  const flows = [h.pipe(toRoom[0], OUT, RATE, NO_HEAT, 1), h.pipe([...toRoom[1]].reverse(), BACK, RATE, NO_HEAT, 1),
    h.pipe(toTank[0], "h_s_heat", RATE, NO_CHARGE, 2), h.pipe([...toTank[1]].reverse(), "h_s_cool", RATE, NO_CHARGE, 2)];
  // both targets are boxes whose children sit by `at`, so a pictogram's centre is a known point of the disc
  const living = note({ type: "box", id: "r_living", class: "bay", at: [...R_ROOM], width: "72%", height: "32%", ...setpoint("living", target), children: [
    plate(warms("living"), [18, 50], 4.4, 2.8),
    note({ type: "col", at: [64, 50], width: "hug", height: "hug", align: "center", gap: 0,
      children: [degrees("living_temp", "r_temp", 5, 35), degrees("living_target", "r_note", target.min, target.max, target.step)] }, "The room's temperature over its target.", "reading")] },
  "The room on the disc: its radiator, temperature and target; a drag moves the target.", "target");
  const tank = note({ type: "box", id: "r_dhw", class: "bay", at: [...R_TANK], width: "7mm", height: "7mm", ...BOOST, children: [
    plate(h.cylinder("dhw_temp", 20, 60, CHARGING), [28, 50], 2.6, 4.2), degrees("dhw_temp", "r_note", 5, 80, 1, { at: [72, 50] })] },
  "The hot-water cylinder on the disc; a tap boosts the heating.", "target");
  const tracks = note({ type: "shapes", width: "100%", height: "100%", children: [...toRoom, ...toTank].map(rest) }, "The resting pipes of the disc.", "scenery");
  const outdoor = plate(h.heatPump(`action != ${IDLE}`, { $: "action", ne: DEFROST }, fanMs), [...R_UNIT], 5.6, 4.2);
  return note({ type: "box", id: "face", height: "100%", width: "100%", hidden: true, when: { round: { hidden: false } },
    children: [tracks, ...flows, living, outdoor, tank, note({ type: "col", at: [62, 50], width: "hug", height: "hug", children: words("action", ACTIONS, "state") }, "What the pump is doing, in a word.", "label")] },
  "The face for a round panel: one room over the unit and the cylinder.", "layout");
}

/** Every line weight stated once gets its weight for the wide panel, and a pipe its weight on a disc. */
function bolder(node) {
  if (Array.isArray(node)) {
    for (const part of node) bolder(part);
  } else if (node !== null && typeof node === "object") {
    for (const key of ["stroke-width", "border-width"]) {
      for (const [size, weights] of Object.entries(WEIGHTS)) {
        if (Object.prototype.hasOwnProperty.call(weights, node[key])) {
          node.when = node.when ?? {};
          node.when[size] = node.when[size] ?? {};
          node.when[size][key] = weights[node[key]];
        }
      }
    }
    for (const [key, part] of Object.entries(node)) if (key !== "when") bolder(part);
  }
  return node;
}

/** @param {Params} p @returns {object} the annotated document */
export function buildDoc(p) {
  const target = { min: p.target_min, max: p.target_max, step: p.target_step };
  // a deep copy: bolder() writes into the class dicts, which house.js's other users share
  const classes = {
    ...deepCopy(h.CLASSES),
    temp: { color: "fg", font: "body", when: { regular: { font: "title" } } },
    note: { color: "muted", font: "caption", when: { wide: { font: "body" } } },
    state: { color: "fg", font: "label", when: { wide: { font: "title" } } },
    key: { color: "fg", font: "caption", when: { wide: { font: "body" } } },
    // a role is a pixel size and a disc is the densest glass: its two faces are a step larger
    r_temp: { color: "fg", font: "title" }, r_note: { color: "muted", font: "body" },
    pair: { gap: "0.6mm", width: "hug", height: "hug" },
    // border-width 0: a box with no fill is a hairline on a 1-bit panel
    bay: { align: "center", gap: "0.2mm", "border-width": 0, "border-radius": "1.5mm", while: [{ state: "pressed", "background-color": "surface-2" }, { state: "dragging", "background-color": "surface-2" }] },
  };
  const root = note({ type: "box", height: "fill", width: "fill", children: [stage(target, p.fan_ms), face(target, p.fan_ms)],
    style: { padding: "0.6mm", when: { wide: { padding: "3mm" }, round: { padding: 0 } } } }, "The root: the rectangular stage and the round face.", "layout");
  const doc = h.tidy({ lumilang: 1, id: "heatpump_house", classes, root });
  return note(bolder(doc), "A heat pump in the energy house: two rooms, a hot-water cylinder, the outdoor unit and the pipes between, with a reduced face for a round panel.");
}

/** What Home Assistant holds for a heat pump in `action`, with `over` laid on top. */
function reading(action, over = {}) {
  const running = action !== IDLE ? 1 : 0;
  const calls = action === HEATING ? 1 : 0;
  return { mode: 1, action, pump: running, flow_rate: 18 * running, outdoor_temp: 3.5, outlet_temp: 35.2, inlet_temp: 30.1,
    living_temp: 20.6, living_target: 21.0, living_heating: calls, bath_temp: 22.4, bath_target: 23.0, bath_heating: calls,
    dhw_temp: 47, dhw_boost: 0, ...over };
}

/** heatpump_house-<case>.state.json */
export const CASES = deepFreeze({
  dhw: reading(HOT_WATER, { outlet_temp: 54.8, inlet_temp: 48.9, dhw_temp: 44, dhw_boost: 1, flow_rate: 24, living_temp: 21.0, bath_temp: 22.9 }),
  idle: reading(IDLE, { outlet_temp: 27.3, inlet_temp: 26.8, living_temp: 21.2, bath_temp: 23.1, dhw_temp: 50 }),
  defrost: reading(DEFROST, { outdoor_temp: -1.5, outlet_temp: 18.4, inlet_temp: 26.2, flow_rate: 12 }),
});
export const HEATING_STATE = deepFreeze(reading(HEATING));

export const id = "heatpump_house";
export const title = "Heat pump house";
export const params = {
  target_min: { type: "number", min: 5, max: 30, default: 16, unit: "degC", description: "The lowest room target a drag can set." },
  target_max: { type: "number", min: 10, max: 35, default: 26, unit: "degC", description: "The highest room target a drag can set." },
  target_step: { type: "number", min: 0.1, max: 2, default: 0.5, unit: "degC", description: "The step a room target moves in." },
  fan_ms: { type: "integer", min: 150, max: 1000, default: 150, unit: "ms", description: "How long the outdoor unit's fan holds each twelfth of a turn; 150 is the floor the panel redraws cheaply at." },
};

/** Cross-parameter rules the per-parameter bounds cannot state. @param {Params} p @returns {string|null} */
export function check(p) {
  return p.target_max - p.target_min < p.target_step ? `'target_max' (${p.target_max}) must be at least one 'target_step' (${p.target_step}) above 'target_min' (${p.target_min}).` : null;
}

/** @param {Params} p @param {import("../params.js").Ctx} _ctx @returns {import("../registry.js").Result} */
export function run(p, _ctx) {
  return { document: buildDoc(p), state: HEATING_STATE, cases: CASES };
}
