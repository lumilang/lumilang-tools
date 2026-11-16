/* What resolve() sends of std scale instances (specialise.js): each fixtures/specialise_<name>.json, a document as
 * inlineLibraries() gives it, specialises to the .sent.json beside it, and the cases below on their own. @req FMT-5 */
import { readFileSync, readdirSync } from "node:fs";
import { inlineLibraries, resolve } from "./lumilanglib.js";
import { specialise } from "./specialise.js";

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log("usage: node packages/lumilangcheck/test_specialise.mjs\n"
    + "Specialises each fixtures/specialise_<name>.json and compares its .sent.json; resolve() sends what specialise()\n"
    + "gives and lumilangcheck's inlining does not; a single-use std definition folds only what it can. Exit 1 on a failure.");
  process.exit(0);
}

const FX = new URL("./fixtures/", import.meta.url).pathname;
const read = (file) => JSON.parse(readFileSync(`${FX}${file}`, "utf8"));
const fail = [];
const ok = (cond, msg) => { if (!cond) fail.push(msg); console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); };

const vectors = readdirSync(FX).filter((file) => /^specialise_.*(?<!\.sent)\.json$/.test(file));
ok(vectors.length >= 3, `${vectors.length} vectors found`);
for (const file of vectors) {
  const sent = file.replace(/\.json$/, ".sent.json");
  ok(JSON.stringify(specialise(read(file))) === JSON.stringify(read(sent)), `${file} specialises to ${sent}`);
}

/* a hand one instance alone uses, its value bound to state: shared, the literal params written into the definition */
const hand = {
  params: { value: 0, min: 0, max: 100, length: 0, style: {} },
  root: { type: "shapes", binding: { a: { expr: "floor(360 * (value - min) / (max - min))", ease: "follow" } },
    children: [{ type: "line", style: { param: "style" }, points: [[50, 50], ["{50 + length / 2 * cos(a)}", "{50 + length / 2 * sin(a)}"]] }] },
};
const page = (...children) => ({ lumilang: 1, id: "p", components: { hand: structuredClone(hand) }, root: { type: "box", children } });
const pointer = (more = {}) => ({ type: "hand", id: "n", value: { $: "v" }, max: 8, length: 36, style: { "stroke-color": "fg" }, ...more });
const one = specialise(page(pointer()));
const def = one.components.hand, inst = one.root.children[0];
ok(JSON.stringify(Object.keys(def.params)) === '["value"]' && JSON.stringify(Object.keys(inst)) === '["type","id","value"]',
  "a single-use definition keeps only the bound param, and its instance only that and its id");
ok(def.root.binding.a.expr === "floor(360 * (value - 0) / 8)" && def.root.children[0].points[1][0] === "{50 + 18 * cos(a)}",
  `its literal params are written in and what they make constant folded (${def.root.binding.a.expr}; ${def.root.children[0].points[1][0]})`);
ok(def.root.children[0].style["stroke-color"] === "fg", "a style passed by `{\"param\"}` is written in");
const two = specialise(page(pointer(), pointer({ id: "m" })));
ok(JSON.stringify(two.components.hand.root) === JSON.stringify(hand.root), "a definition two instances use stays as it is");
const asked = specialise({ ...page(pointer()), components: { hand: { ...structuredClone(hand), root: { ...structuredClone(hand.root), hidden: "{!has(max)}" } } } });
ok(asked.components.hand.params.max === 100 && asked.root.children[0].max === 8, "a param `has()` asks of stays a param");
const shadowed = specialise({ ...page(pointer()), components: { hand: { ...structuredClone(hand), root: { type: "repeat", count: 3, as: "length", children: [structuredClone(hand.root)] } } } });
ok(shadowed.root.children[0].length === 36, "a param named like a repeat's index stays a param");
const classed = specialise({ ...page(pointer({ tone: "warm" })), components: { hand: { ...structuredClone(hand), params: { ...hand.params, tone: "" },
  root: { ...structuredClone(hand.root), class: { param: "tone" } } } } });
ok(classed.root.children[0].tone === "warm", "a class passed by `{\"param\"}` stays a param: it names a class in the instance's scope");

/* resolve() is the sender's: what specialise() gives; lumilangcheck reads inlineLibraries(), the document as inlined */
const fixture = read(vectors[0]);
ok(JSON.stringify(resolve(fixture).doc) === JSON.stringify(specialise(structuredClone(fixture))), "resolve() sends what specialise() gives");
ok(JSON.stringify(inlineLibraries(fixture).doc) === JSON.stringify(fixture), "inlineLibraries() hands the inlined document back unspecialised");
const plainPage = { lumilang: 1, id: "q", root: { type: "box" } };
ok(specialise(plainPage) === plainPage, "a document with no std definition comes back as it is");

/* a repeat's literal count past the copies a panel builds (REPEAT_COUNT_MAX) folds over those copies: a count of 2e19
 * (a fuzz case's scale-ticks) returns at once, as 255 does */
const counted = (count) => ({ lumilang: 1, id: "h", components: { ticks: { params: {}, root: { type: "shapes", children: [
  { type: "repeat", count, as: "k", children: [{ type: "box", width: 4, height: "{k * 0 + 4}" }] }] } } },
  root: { type: "box", children: [{ type: "ticks", id: "t" }] } });
const started = Date.now(), huge = specialise(counted(2e19)).root.children[0].children[0];
ok(Date.now() - started < 2000 && huge.count === 2e19 && huge.children[0].height === 4,
  `a repeat of 2e19 copies folds its index over the 255 a panel builds, in ${Date.now() - started} ms`);

if (fail.length) { console.log(`\n${fail.length} failed`); process.exit(1); }
console.log("\nall passed");
