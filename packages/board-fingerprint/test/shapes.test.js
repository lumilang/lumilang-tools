import test from "node:test";
import assert from "node:assert/strict";
import * as bs from "../setup.js";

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
