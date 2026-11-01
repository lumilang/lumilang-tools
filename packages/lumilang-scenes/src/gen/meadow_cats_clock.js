/* meadow_cats_clock: an idle clock as a painted scene: the time in big outlined digits over a spring meadow, three cats sitting in
 * the grass. The time comes from the panel's own clock (g.time.*); the hour also darkens the meadow at dusk and brings out the
 * moon, stars and fireflies at night. The cats blink and one tail flicks, each a step at a time; a swaying flower was left out,
 * since each step repainted the meadow under it at about twice a blink's cost.
 *
 * A composition of meadow.js's ingredients: the layers are stacked in one box, back to front, and the cats and digits sit in
 * columns sized on the class ladder, so a square, a 3:2 and a 5:3 panel keep round faces. A round panel keeps the time and one cat. */
import { note } from "../notes.js";
import { CATS, MEADOW, flowerCluster, foreground, ladder, meadow, nightSky, outlinedDigits, seatedCat, share, veil } from "../meadow.js";

/** @typedef {{life: boolean, blink_ms: number, evening: number, night: number, morning: number}} Params */

// base (compact) millimetres; meadow.js's ladder scales them per class
const DIGITS = { w: 34, h: 9.5 };
const TOP = 3, GAP = 1.5;
const CAT = { size: 11 }, GRASS = 3;

/** A fixed-height spacer on the ladder. @param {number} h @param {number} round */
const spacer = (h, round) => ({ type: "box", width: "1mm", ...ladder({ height: h }, round) });

/** @param {Params} p */
function buildDoc(p) {
  const life = p.life;
  const blink = (every, phase) => (life ? { blinkMs: p.blink_ms, blinkEvery: every, blinkPhase: phase } : {});
  const cats = note({
    type: "row", width: "hug", height: "hug", align: "end", justify: "center", ...ladder({ gap: 1 }),
    children: [
      seatedCat({ look: CATS.black, ...CAT, tail: "left", hideOnRound: true, ...blink(40, 0) }),
      seatedCat({ look: CATS.orange, ...CAT, round: 9 / CAT.size, ...blink(47, 13) }),
      seatedCat({ look: CATS.grey, ...CAT, tail: "right", hideOnRound: true, flickMs: life ? 300 : null, ...blink(53, 27) }),
    ],
  }, "Three cats side by side, sitting on the bottom edge.", "scenery");
  // on a short panel the row runs past the bottom edge and is clipped there, under the front grass
  const catStage = note({ type: "col", width: "100%", height: "100%", align: "center",
    children: [spacer(TOP + DIGITS.h + GAP, 10 / (TOP + DIGITS.h + GAP)), { type: "spacer" }, cats, spacer(1.5, 0.1)] }, "The cats' column: room for the time above them, the row on the bottom edge.", "layout");
  const timeStage = note({ type: "col", width: "100%", height: "100%", align: "center",
    children: [spacer(TOP, 4.5 / TOP), outlinedDigits({ ...DIGITS, round: 0.5 })] }, "The time's column, at the top.", "layout");
  const left = flowerCluster({ at: [9, 13], side: 22, blossoms: [[30, 34, 3.2, "#f07a9a"], [62, 22, 2.6, "#e8505b"], [24, 70, 2.4, "#f9b3c8"], [70, 58, 2.8, "#f49ac1"], [46, 50, 2, "#ffffff"]] });
  const right = flowerCluster({ at: [91, 12], side: 22, blossoms: [[66, 40, 3.2, "#e8505b"], [34, 24, 2.6, "#f49ac1"], [76, 72, 2.4, "#f9c6d8"], [36, 62, 2.8, "#f07a9a"], [56, 16, 2, "#ffe27a"]] });
  const doc = {
    lumilang: 1, id: "meadow_cats_clock",
    globals: { "g.time.hour": 10, "g.time.minute": 48, "g.time.valid": 1 },
    classes: {
      dusk: { "background-color": "#e0785a", "background-opacity": 28 },
      night: { "background-color": "#0c1638", "background-opacity": 58 },
    },
    root: note({
      type: "box", width: "fill", height: "fill", style: { "background-color": MEADOW.ground },
      children: [
        meadow({ seed: 1 }),
        left, right,
        catStage,
        foreground({ h: GRASS, round: 1.2 }),
        veil({ dusk: [p.evening, p.morning + 1], night: [p.night, p.morning], classes: ["dusk", "night"] }),
        nightSky({ night: [p.night, p.morning], flyMs: life ? 600 : null }),
        timeStage,
      ],
    }, "The scene, back to front: meadow, flowers, cats, the time-of-day veil and night sky, then the time.", "layout"),
  };
  return note(share(doc), "A clock as a scene: the time in outlined digits over a spring meadow, three cats in the grass, darker at dusk and night.");
}

export const id = "meadow_cats_clock";
export const title = "Meadow cats clock";
export const params = {
  life: { type: "boolean", default: true, description: "Blinks, a tail flick and fireflies; false draws a still scene that never reads g.uptime." },
  blink_ms: { type: "integer", min: 150, max: 600, default: 150, unit: "ms", description: "How long a blink shows; the cats blink every 40 to 53 such steps." },
  evening: { type: "integer", min: 15, max: 21, default: 18, unit: "h", description: "The hour the dusk veil comes over the meadow." },
  night: { type: "integer", min: 18, max: 23, default: 21, unit: "h", description: "The hour the night sky, moon and fireflies come out." },
  morning: { type: "integer", min: 3, max: 9, default: 6, unit: "h", description: "The hour the night ends; the dusk veil lifts an hour later." },
};

/** @param {Params} p @returns {string|null} */
export function check(p) {
  return p.night <= p.evening ? `'night' is ${p.night}; it must come after 'evening' (${p.evening}).` : null;
}

/** @param {Params} p @param {import("../params.js").Ctx} _ctx @returns {import("../registry.js").Result} */
export function run(p, _ctx) {
  return { document: buildDoc(p), state: null, cases: {} };
}

