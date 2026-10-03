/* A "surprise me" button: deterministic for a seeded rng, and every theme it draws derives. @req UI-46 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { DIRECTIONS, derive, randomSeed, randomTheme } from "../theme.js";

const rng = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

test("the same rng draws the same seed and theme", () => {
  assert.equal(randomSeed(rng(9)), randomSeed(rng(9)));
  assert.match(randomSeed(), /^#[0-9a-f]{6}$/);
  assert.deepEqual(randomTheme({ rng: rng(9) }), randomTheme({ rng: rng(9) }));
});

test("random themes derive, cover every direction, and keep a direction or mode they are given", () => {
  const r = rng(46), seen = new Set();
  for (let i = 0; i < 300; i++) {
    const mode = ["dark", "light", "night"][i % 3];
    const t = randomTheme({ rng: r, mode });
    assert.equal(t.mode, mode);
    assert.ok(derive(t).tokens, JSON.stringify(t));
    seen.add(t.direction);
  }
  assert.equal(seen.size, DIRECTIONS.length);
  assert.equal(randomTheme({ rng: r, direction: "signal" }).direction, "signal");
});
