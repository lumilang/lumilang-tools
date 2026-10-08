import assert from "node:assert/strict";
import { test } from "node:test";
import { AGES, CATS, hours, outlinedDigits, seatedCat } from "../src/meadow.js";
import { run } from "../src/registry.js";

/** `hours()`'s expression for one hour, evaluated as the panel's `wrap` does. */
const inRange = (expr, h) => {
  const [, from, span] = expr.match(/^wrap\(g\.time\.hour - (\d+), 24\) < (\d+)$/);
  return (((h - Number(from)) % 24) + 24) % 24 < Number(span);
};

test("hours() covers its range across midnight and nothing else", () => {
  const night = hours(21, 6), veil = hours(18, 7);
  const hrs = Array.from({ length: 24 }, (_, h) => h);
  assert.deepEqual(hrs.filter((h) => inRange(night, h)), [0, 1, 2, 3, 4, 5, 21, 22, 23]);
  assert.deepEqual(hrs.filter((h) => inRange(veil, h)), [0, 1, 2, 3, 4, 5, 6, 18, 19, 20, 21, 22, 23]);
});

test("every glyph 0-9 has an outline and a fill stroke at each of the four positions", () => {
  const g = outlinedDigits({ w: 34, h: 9.5 });
  const reps = g.children.filter((c) => c.type === "repeat");
  for (const v of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    const mine = reps.filter((r) => r.children[0].hidden.expr.endsWith(`!= ${v}`));
    assert.ok(mine.length >= 2 && mine.length % 2 === 0, `glyph ${v}: ${mine.length} strokes`);
    for (const r of mine) assert.equal(r.count, 4);
  }
  assert.equal(g.children.filter((c) => c.type === "box").length, 4, "two colon dots, outline and fill");
});

test("a still cat reads no clock; a blinking one reads it through one flag", () => {
  const head = { size: 11 };
  assert.doesNotMatch(JSON.stringify(seatedCat({ look: CATS.black, ...head })), /g\.uptime/);
  const blink = seatedCat({ look: CATS.orange, ...head, blinkMs: 150 });
  assert.match(blink.binding.bl.expr, /== 0$/);
  assert.equal(JSON.stringify(blink).match(/g\.uptime/g).length, 1);
});

test("life: false gives a scene that never reads g.uptime", () => {
  assert.doesNotMatch(JSON.stringify(run("meadow_cats_clock", { life: false }).document), /g\.uptime/);
  assert.match(JSON.stringify(run("meadow_cats_clock").document), /g\.uptime/);
});

test("age sets the proportions: a kitten's head is about half its height, an adult's a third", () => {
  const mm = (v) => Number(v.replace("mm", ""));
  for (const [age, lo, hi] of [["kitten", 0.45, 0.55], ["adult", 0.3, 0.4]]) {
    const cat = seatedCat({ look: CATS.grey, size: 10, age });
    const share = 100 / AGES[age].h; // the head's width over the widget's height, both in head units
    assert.ok(share >= lo && share <= hi, `${age}: ${share}`);
    assert.equal(mm(cat.height), AGES[age].h / 10);
  }
});
