import assert from "node:assert/strict";
import { test } from "node:test";
import { deepCopy, deepFreeze, fmtG, pyRound, rng, truthy } from "../src/num.js";

test("pyRound is Python's round: half to even", () => {
  assert.deepEqual([0.5, 1.5, 2.5, 34.5, 35.5, -0.5, -1.5, 2.4, 2.6, 38.5454].map(pyRound), [0, 2, 2, 34, 36, 0, -2, 2, 3, 39]);
});

test("fmtG is Python's :g, ties to even, exponents as Python writes them (values taken from Python 3.12)", () => {
  const want = [[8.333333, 4, "8.333"], [100, 6, "100"], [1.5, 6, "1.5"], [0.0001234, 6, "0.0001234"], [0.00001234, 6, "1.234e-05"],
    [1234567, 6, "1.23457e+06"], [9.9996, 4, "10"], [1.0625, 4, "1.062"], [0.125, 2, "0.12"], [-3.3333, 4, "-3.333"], [0, 3, "0"],
    [1e20, 6, "1e+20"], [123456, 6, "123456"], [999999.5, 6, "1e+06"], [0.5, 3, "0.5"], [3.5, 6, "3.5"], [1.5, 3, "1.5"]];
  for (const [x, p, s] of want) assert.equal(fmtG(x, p), s, `${x} .${p}g`);
});

test("fmtG refuses what it cannot format as Python would", () => {
  assert.throws(() => fmtG(NaN), /not finite/);
  assert.throws(() => fmtG(1e30), /outside/);
  assert.throws(() => fmtG(1, 18), /above 17/);
});

test("deepCopy keeps sharing, deepFreeze makes a shared constant read-only", () => {
  const shared = { a: 1 };
  const c = deepCopy({ x: shared, y: shared, z: [shared] });
  assert.equal(c.x, c.y);
  assert.equal(c.x, c.z[0]);
  assert.notEqual(c.x, shared);
  const f = deepFreeze({ a: { b: [1] } });
  assert.throws(() => { "use strict"; f.a.b.push(2); }, TypeError);
});

test("truthy is Python's truth", () => {
  assert.deepEqual([null, undefined, 0, "", [], {}, "a", 1, [0], { a: 1 }].map(truthy), [false, false, false, false, false, false, true, true, true, true]);
});

test("rng is a seeded stream: same seed same numbers, in [0, 1)", () => {
  const a = rng(7), b = rng(7), c = rng(8);
  const xs = Array.from({ length: 5 }, a), ys = Array.from({ length: 5 }, b), zs = Array.from({ length: 5 }, c);
  assert.deepEqual(xs, ys);
  assert.notDeepEqual(xs, zs);
  assert.ok(xs.every((v) => v >= 0 && v < 1));
});
