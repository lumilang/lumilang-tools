/* The registry: every generator as `{id, title, params, cost, run(params, ctx)}`.
 *
 * `run` is pure: it takes bounded parameters and a `ctx` (a seed, never a clock) and returns plain JSON, the same bytes every time.
 * A parameter out of range is refused with `ParamError` (`param_invalid`), never clamped. The returned document is annotated: every
 * node with children carries a `_comment` and some a `_role`; strip them (lumilangcheck's `dropNotes`) before anything reaches a device. */
import * as energyHouse from "./gen/energy_house.js";
import * as heatpumpHouse from "./gen/heatpump_house.js";
import * as meadowCatsClock from "./gen/meadow_cats_clock.js";
import { checkNotes, countNodes } from "./notes.js";
import { ParamError, resolveCtx, resolveParams, schemaProblems } from "./params.js";

/**
 * @typedef {object} Result
 * @property {object} document the annotated LumiLang document
 * @property {object|null} state the example's canonical reading (`<id>.state.json`)
 * @property {Record<string, object>} [cases] further readings, `<id>-<case>.state.json`
 */

/**
 * @typedef {object} Cost what a caller may plan with before running (a count, until a measured record replaces it)
 * @property {"counted"} basis
 * @property {number} nodes nodes in the document with notes dropped
 * @property {string[]} boards board classes the example is verified on
 * @property {boolean} animated whether anything moves by `g.uptime`
 * @property {number|null} min_step_ms the fastest step any moving part makes at default parameters
 */

/**
 * @typedef {object} Generator
 * @property {string} id stable name; the example directory is lumilang/examples/<id>/
 * @property {string} title
 * @property {string} group
 * @property {string} summary one line
 * @property {string} version semver; moves with any change to the output at default parameters
 * @property {Record<string, import("./params.js").ParamSpec>} params
 * @property {Cost} cost
 * @property {(params?: Record<string, any>, ctx?: import("./params.js").Ctx) => Result & {id: string, version: string, params: Record<string, any>}} run
 */

/** @param {any} m @param {Omit<Generator, "run"|"params"|"id"|"title">} meta @returns {Generator} */
function entry(m, meta) {
  const problems = schemaProblems(m.params);
  if (problems.length) throw new Error(`generator ${m.id}: ${problems.join("; ")}`);
  return {
    id: m.id, title: m.title, ...meta, params: m.params,
    run(given, ctx) {
      const params = resolveParams(m.id, m.params, given);
      const refusal = m.check ? m.check(params) : null;
      if (refusal) throw new ParamError("param_invalid", refusal);
      const out = m.run(params, resolveCtx(ctx));
      const bad = checkNotes(out.document);
      if (bad.length) throw new Error(`generator ${m.id} wrote bad notes: ${bad.slice(0, 5).join(" | ")}`);
      return { id: m.id, version: meta.version, params, ...out };
    },
  };
}

/** @type {Generator[]} */
export const GENERATORS = [
  entry(energyHouse, {
    group: "energy", version: "1.0.1",
    summary: "A home's solar, battery and grid as a cut-away house; each link's dots run the way the power does.",
    cost: { basis: "counted", nodes: 137, boards: ["colour", "grey", "mono", "round"], animated: true, min_step_ms: 150 },
  }),
  entry(heatpumpHouse, {
    group: "energy", version: "1.0.2",
    summary: "A heat pump drawn in the energy house: two rooms, a hot-water cylinder, the outdoor unit and the pipes between.",
    cost: { basis: "counted", nodes: 202, boards: ["colour", "grey", "mono", "round"], animated: true, min_step_ms: 150 },
  }),
  entry(meadowCatsClock, {
    group: "clock", version: "1.0.0",
    summary: "An idle clock as a painted meadow: big outlined digits from the panel's clock, three cats that blink, dusk and night by the hour.",
    cost: { basis: "counted", nodes: 313, boards: ["colour", "grey", "mono", "round"], animated: true, min_step_ms: 150 },
  }),
];

/** @param {string} id @returns {Generator|undefined} */
export const find = (id) => GENERATORS.find((g) => g.id === id);

/**
 * Runs generator `id`.
 * @param {string} id
 * @param {Record<string, any>} [params]
 * @param {import("./params.js").Ctx} [ctx]
 * @throws {ParamError} unknown generator, unknown or out-of-range parameter
 */
export function run(id, params, ctx) {
  const g = find(id);
  if (!g) throw new ParamError("param_invalid", `no generator '${id}'. Generators: ${GENERATORS.map((x) => x.id).join(", ")}.`);
  return g.run(params, ctx);
}

export { countNodes };
