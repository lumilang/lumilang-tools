import test from "node:test";
import assert from "node:assert/strict";
import * as bs from "../setup.js";
import * as rail from "../rail.js";

// ESP-IDF's rgb_lcd_rotation_sw.h on a square, independent of setup.js: where a point lands for [swap, mirror x, mirror y], the swap first.
const SIZE = 3;
const drawn = (w, [x, y]) => {
  const [column, row] = w[0] ? [y, x] : [x, y];
  return [w[1] ? SIZE - 1 - column : column, w[2] ? SIZE - 1 - row : row];
};
const ALL = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n >> 2 & 1, n >> 1 & 1, n & 1]);
const PROBE = [[0, 0], [1, 0], [0, 2]];
const same = (a, b) => a[0] === b[0] && a[1] === b[1];

test("every glass turn against every wiring: the shape the person names gives the wiring that draws the picture upright", () => {
  for (const glass of ALL) for (const wired of ALL) {
    const seen = (point) => drawn(glass, drawn(wired, point));
    const name = Object.keys(bs.SHAPES).find((k) => PROBE.every((point) => same(drawn(bs.SHAPES[k], point), seen(point))));
    if (!name) { assert.ok(PROBE.every((point) => same(seen(point), point))); continue; }
    const fixed = bs.shapeFlags(wired, name);
    assert.ok(PROBE.every((point) => same(drawn(glass, drawn(fixed, point)), point)), `glass ${glass} wiring ${wired} seen ${name} gives ${fixed}`);
  }
});

test("the owner's three corner answers moved the Smart 86 Box to mirror_x=1; the letter says mirrored left to right and takes it back (2026-10-20)", () => {
  const line = "id=waveshare-esp32-s3-smart-86-box ctrl=ST7701 bus=rgb w=480 h=480 swap_xy=0 mirror_x=1 mirror_y=0";
  const out = bs.nextLine(line, [{ kind: "image.shape", value: "mirror_x", origin: "user" }]);
  assert.equal(out.line, "id=waveshare-esp32-s3-smart-86-box ctrl=ST7701 bus=rgb w=480 h=480 swap_xy=0 mirror_x=0 mirror_y=0");
  assert.deepEqual(out.flip, ["mirror_x"]);
});

test("a shape that is none of the seven is refused", () => {
  assert.equal(bs.checkObservations([{ kind: "image.shape", value: "sideways", origin: "user" }]).ok, false);
});

// The shown rotation as a point map, independent of setup.js: each quarter turn (x, y) -> (SIZE-1-y, x), then the wiring draws it.
const turnedPoint = (degrees, point) => { let at = point; for (let n = degrees / 90; n > 0; n--) at = [SIZE - 1 - at[1], at[0]]; return at; };
const flagsDrawing = (map) => ALL.find((w) => PROBE.every((point) => same(drawn(w, point), map(point))));
const words = (w) => `swap_xy=${w[0]} mirror_x=${w[1]} mirror_y=${w[2]}`;

test("a line with a shown rotation: the probe stages one triple for the turned picture, and the shape seen there gives a wiring the panel draws upright", () => {
  for (const degrees of [0, 90, 180, 270]) for (const glass of ALL) for (const wired of ALL) {
    const staged = flagsDrawing((point) => drawn(wired, turnedPoint(degrees, point)));
    assert.deepEqual(bs.turnedFlags(wired, degrees), staged);
    const seen = (point) => drawn(glass, drawn(staged, point));
    const name = Object.keys(bs.SHAPES).find((k) => PROBE.every((point) => same(drawn(bs.SHAPES[k], point), seen(point))));
    if (!name) continue;
    const line = `id=a ctrl=ST7701 bus=rgb w=480 h=480 ${words(wired)} rotm=${degrees}`;
    const next = bs.nextLine(line, [{ kind: "image.shape", value: name, origin: "user" }]).line ?? line;
    const fixed = ALL.find((w) => next.includes(words(w)));
    assert.ok(PROBE.every((point) => same(drawn(glass, drawn(fixed, turnedPoint(degrees, point))), point)), `${line} seen ${name} gives ${next}`);
  }
});

test("a shown rot wins over the mounting rotm, and the staged lamp map carries the one triple", () => {
  const map = { id: "a", line: "ctrl=ST7701 bus=rgb w=480 h=480 swap_xy=0 mirror_x=1 mirror_y=0 rotm=180 rot=90" };
  assert.ok(rail.lampMapLines(map).join(" ").endsWith("swap_xy=1 mirror_x=0 mirror_y=0"));
  assert.equal(rail.lampMapLines({ id: "a", line: "ctrl=ST7701 swap_xy=1 mirror_x=0 mirror_y=1" }).join(" ").includes("rot"), false);
});
