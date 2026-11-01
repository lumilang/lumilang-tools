/* The LED meter two mixer examples share: one `vu_meter` component, one look. Ported from lumilang/examples/_meter.py.
 *
 * Ten 4 dB cells from -40 dB in one `shapes` widget: the level is a named value computed once per frame, and each cell is lit
 * while it is under it, else `dim` in its zone's colour. `db` is the signal in dB, 22 dB under the fader's own reading, so
 * 0 dB fills the green cells and +10 reaches red; noise steps every 100 ms and `seed` keeps two meters apart. Pure. */
import { deepCopy } from "./num.js";
import { note } from "./notes.js";

export const CELLS = 10, CELL_DB = 4, HEADROOM = 22;
export const ZONES = [["ok", 7], ["warn", 2], ["danger", 1]];
export const PULSE = "8 * rand(floor(g.uptime / 100) + seed)";
export const LIT = `clamp(floor((db + ${PULSE} + ${HEADROOM}) / ${CELL_DB}), 0, ${CELLS})`;

/** The meter's own styles: they travel with the component. */
export const CLASSES = { cell: { width: "100%", height: "8%", "border-radius": "0.3mm" }, dim: { "background-opacity": 25 } };

/** @returns {{params: object, classes: object, root: object}} the `vu_meter` component body */
export function vuMeter() {
  const zones = [];
  let base = 0;
  for (const [zone, n] of ZONES) {
    const cell = note({
      type: "box", class: ["cell", { expr: `level > i + ${base}`, else: "dim" }],
      style: { "background-color": zone },
      at: { x: 50, y: { expr: `${100 - Math.floor(Math.floor(100 / CELLS) / 2)} - (i + ${base}) * ${Math.floor(100 / CELLS)}` } },
    }, `One ${zone} LED cell, lit while the level is above it.`);
    zones.push(note({ type: "repeat", count: n, children: [cell] }, `${n} ${zone} cells.`));
    base += n;
  }
  const root = note({ type: "shapes", width: "3mm", height: "fill", binding: { level: { expr: LIT } }, children: zones },
    "The LED meter: ten cells lit by one level computed per frame.", "gauge");
  return { params: { db: -60, seed: 0 }, classes: deepCopy(CLASSES), root };
}
