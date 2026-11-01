/* energy_house: a home's solar, battery and grid as a cut-away house: PV on the roof, inverter and battery under it, the house's own
 * draw, the grid outside the wall, and a link between each pair whose dots run the way the power does. A round panel gets the same
 * four readings as a cross round one junction.
 *
 * State is what Home Assistant delivers: signed power in kW (battery positive while it charges, grid positive while it imports),
 * state of charge in percent, the sun's elevation in degrees. Nothing is formatted or split by a server; the links read the sign
 * themselves. Ported from lumilang/examples/energy_house/generate.py. Pure. */
import * as h from "../house.js";
import { deepFreeze } from "../num.js";

// stage positions
const PV = [17, 29], INV = [17, 55], BAT = [17, 85], LOAD = [52, 55], GRID = [86, 55];
const NIGHT = deepFreeze({ expr: "sun_elevation <= 0" });
const DAY = deepFreeze({ expr: "sun_elevation > 0" });

/** The battery is the one control: a tap asks the server to charge it from the grid, or to stop. */
const CHARGE = deepFreeze({
  checked: { $: "grid_charge" }, on: { tap: "battery.grid_charge" },
  style: { "border-radius": "1mm", "border-width": 0, while: [{ state: "checked", "background-color": "accent-container" }, { state: "pressed", "background-color": "surface-3" }] },
});

/** @typedef {{battery_low: number, kw_max: number, beat_ms: number, link_ms: number}} Params */

/** The sun while it is up, the moon while it is not. @param {number[]} at */
function sky(at) {
  return [h.tile(h.sun(), at, { cls: "h_sky", hidden: NIGHT, _comment: "The sun, shown while the sun is above the horizon.", _role: "scenery" }),
    h.tile(h.moon(), at, { cls: "h_sky", hidden: DAY, _comment: "The moon, shown while the sun is down.", _role: "scenery" })];
}

/** Which way the grid runs, in a word: the reading keeps its sign. @param {number[]|null} [at] */
function gridWords(at = null) {
  const crisp = { color: "fg" }; // a word alone carries the direction on a one-frame panel
  return [h.word("import", "h_unit", at, { style: crisp, hidden: { expr: "grid_power <= 0" } }),
    h.word("export", "h_unit", at, { style: crisp, hidden: { expr: "grid_power >= 0" } })];
}

/** @param {Params} p */
function rectStage(p) {
  const kw = [-p.kw_max, p.kw_max];
  const flow = { ms: p.link_ms, beat: p.beat_ms };
  const links = [
    h.link("pv_link", PV, INV, "pv_power", "warn", flow),
    h.link("battery_link", INV, BAT, "battery_power", "ok", flow),
    h.link("inverter_link", INV, LOAD, "pv_power - battery_power", "accent", flow),
    h.link("grid_link", GRID, LOAD, "grid_power", "cool", flow),
  ];
  const stations = [
    h.station(INV, h.inverter()),
    h.station(BAT, h.battery("battery_soc", p.battery_low), {
      id: "battery", ...CHARGE, _comment: "The battery, the one control: a tap asks the server to charge it from the grid, or to stop.",
      right: [h.reading("battery_soc", "%", 0, 100, { step: 1 }), h.reading("battery_power", "kW", kw[0], kw[1], { when: { compact: { hidden: true } } })],
    }),
    h.station(LOAD, h.plug(), { below: h.reading("load_power", "kW", 0, p.kw_max) }),
    h.station(GRID, h.pylon(), { below: h.reading("grid_power", "kW", kw[0], kw[1]) }),
  ];
  const attic = h.reading("pv_power", "kW", 0, p.kw_max, { at: [30, 30], hidden: { expr: "pv_power <= 0" } });
  return h.stage([h.house("pv_power"), ...links, ...sky([8, 11]), ...stations, attic, ...gridWords([86, 81])], false, { padding: "1mm" });
}

/** A round panel drops the house and the inverter: four arms meet at one junction. @param {Params} p */
function roundStage(p) {
  const kw = [-p.kw_max, p.kw_max];
  const [hub, top, left, right, low] = [[50, 50], [50, 24], [30, 50], [72, 50], [50, 76]];
  const arm = (id, a, b, pw, ink) => h.link(id, a, b, pw, ink, { steps: [0, 2.5], ms: p.link_ms, beat: p.beat_ms });
  const arms = [arm("pv_arm", top, hub, "pv_power", "warn"), arm("battery_arm", hub, left, "battery_power", "ok"),
    arm("grid_arm", right, hub, "grid_power", "cool"), arm("load_arm", hub, low, "load_power", "accent")];
  return h.stage([
    ...arms,
    h.rect([...hub], "1.2mm", "1.2mm", null, { "background-color": "fg", "border-radius": "1mm" }),
    h.beside([50, 14], ...sky([0, 0]), h.reading("pv_power", "kW", 0, p.kw_max)),
    h.beside([50, 87], h.tile(h.plug(), [50, 50], { cls: "h_sky" }), h.reading("load_power", "kW", 0, p.kw_max)),
    h.tile(h.battery("battery_soc", p.battery_low), [19, 47], { id: "battery_r", cls: "h_key_r", ...CHARGE, _comment: "The battery as the round panel's one control: a tap asks the server to charge it from the grid.", _role: "target" }),
    h.reading("battery_soc", "%", 0, 100, { step: 1, at: [23, 68] }),
    h.tile(h.pylon(), [82, 46], { cls: "h_sky" }),
    h.reading("grid_power", "kW", kw[0], kw[1], { at: [77, 66] }),
  ], true);
}

/** @param {Params} p @returns {object} the annotated document */
export function buildDoc(p) {
  return h.document("energy_house", [rectStage(p), roundStage(p)], {},
    "A home's solar, battery and grid as a cut-away house; links read the sign of each power. Reduced to four arms on a round panel.");
}

/** The state keys the document reads, with `over` laid on a quiet baseline. @param {Record<string, number>} [over] */
export function state(over = {}) {
  return { pv_power: 0, battery_power: 0, battery_soc: 50, grid_power: 0, load_power: 0, sun_elevation: 35, grid_charge: 0, ...over };
}

/** A sunny noon: PV runs the house, charges the battery and exports the rest. */
export const NOON = deepFreeze(state({ pv_power: 4.6, battery_power: 1.8, battery_soc: 72, grid_power: -1.4, load_power: 1.4 }));
/** energy_house-<case>.state.json */
export const CASES = deepFreeze({
  night: state({ battery_power: -0.6, battery_soc: 41, load_power: 0.6, sun_elevation: -24 }),
  import: state({ pv_power: 0.3, battery_soc: 8, grid_power: 3.1, load_power: 3.4, sun_elevation: 6 }),
  // Asked to charge from the grid: the inverter link turns round and feeds the battery.
  charge: state({ pv_power: 0.3, battery_power: 2.0, battery_soc: 8, grid_power: 5.1, load_power: 3.4, sun_elevation: 6, grid_charge: 1 }),
  idle: state({ battery_soc: 100, sun_elevation: -40 }),
});

export const id = "energy_house";
export const title = "Energy house";
export const params = {
  battery_low: { type: "integer", min: 1, max: 60, default: 20, unit: "%", description: "Charge under which the battery's fill turns warning-coloured." },
  kw_max: { type: "number", min: 1, max: 99.9, default: 9.9, unit: "kW", description: "The widest power a reading reserves room for; a signed reading reserves it either side of zero." },
  beat_ms: { type: "integer", min: 150, max: 1000, default: 150, unit: "ms", description: "How often the flow dots step; 150 is the floor the panel redraws cheaply at." },
  link_ms: { type: "integer", min: 600, max: 6000, default: 1800, unit: "ms", description: "How long a dot takes to cross its link." },
};

/** Cross-parameter rules the per-parameter bounds cannot state. @param {Params} p @returns {string|null} a refusal, else null */
export function check(p) {
  return p.link_ms < p.beat_ms * 4 ? `'link_ms' is ${p.link_ms}; it must be at least four times 'beat_ms' (${p.beat_ms * 4}), or a dot crosses in fewer than four steps.` : null;
}

/** @param {Params} p @param {import("../params.js").Ctx} _ctx @returns {import("../registry.js").Result} */
export function run(p, _ctx) {
  return { document: buildDoc(p), state: NOON, cases: CASES };
}
