import assert from "node:assert/strict";
import test from "node:test";
import { check } from "../../lumilangcheck/lumilangcheck.js";
import { MigrationError, STEPS, formatOf, migrate } from "../migrate.js";
import { files, read } from "./files.js";

/* What the panel would refuse, and a word in an old spelling: the checker only warns, but the panel draws without it. */
const errorsOf = (document) => check(document).filter((f) => f.severity === "error" || f.rule === "style-key-snake").map((f) => `${f.rule} ${f.where}: ${f.message}`);
const refused = (code, words) => (error) => error instanceof MigrationError && error.code === code && words.test(error.message);
const design = (more) => ({ lumilang: 1, id: "a", root: { type: "box", ...more } });

test("there is a step for every format, and the newest is the one the checker takes", () => {
  assert.equal(formatOf(design()), STEPS.length);
  assert.deepEqual(errorsOf({ ...design(), lumilang: STEPS.length }), []);
  for (let n = 0; n < STEPS.length; n++) assert.ok(files("pairs").some((f) => f.startsWith(`pairs/${n}-to-${n + 1}/`)), `step ${n} has no pair`);
});

for (const file of files("pairs").filter((name) => name.endsWith(".before.json"))) {
  test(`${file} gives its pair, and the checker takes it in the newest format`, () => {
    const before = read(file), to = Number(/-to-(\d+)\//.exec(file)[1]);
    const done = migrate(before, { steps: STEPS.slice(0, to) });
    assert.deepEqual(done, { document: read(file.replace(".before.", ".after.")), from: to - 1, to });
    assert.deepEqual(before, read(file), "the design handed in was changed");
    const newest = migrate(before).document;
    assert.deepEqual(errorsOf(newest), []);
    assert.deepEqual(migrate(newest).document, newest);
  });
}

for (const file of files("collection")) {
  test(`${file} opens in the newest format`, () => {
    const document = read(file), { from, to, document: newest } = migrate(document);
    assert.equal(from, Number(file.split("/")[1]));
    if (from === to) assert.deepEqual(newest, document);
    assert.deepEqual(errorsOf(newest), []);
  });
}

test("steps run one after the other, each on the result of the one before", () => {
  const step = (n) => ({ reads: () => false, convert: (d) => ({ ...d, lumilang: n + 1, trail: [...(d.trail ?? []), n] }) });
  const steps = [...STEPS.slice(0, 1), step(1), step(2), step(3)];
  const old = { facet: 1, id: "a", root: { type: "label", text: { $: "name" } } };
  assert.deepEqual(migrate(old, { steps }), { document: { lumilang: 4, id: "a", root: { type: "label", text: "{name}" }, trail: [1, 2, 3] }, from: 0, to: 4 });
  assert.deepEqual(migrate({ ...design(), lumilang: 3 }, { steps }).document.trail, [3]);
  assert.equal(migrate(old, { steps, to: 2 }).document.lumilang, 2);
});

test("a design newer than the reader is refused with both numbers and what to do", () => {
  assert.throws(() => migrate({ ...design(), lumilang: 3 }), refused("newer", /^This design needs a newer LumiLang: it is written in format 3, and this one reads up to format 1\. Update LumiLang, then open it again\.$/));
});

test("old values under the number 1 are taken over too", () => {
  const done = migrate(design({ children: [{ type: "label", text: { $: "name" } }] }));
  assert.equal(done.from, 0);
  assert.equal(done.document.root.children[0].text, "{name}");
});

test("state, notes, names and data are never touched", () => {
  const more = { _note: { $: "x" }, meta: { a: { $: "x" } }, state: { b: { expr: "1" } } };
  assert.deepEqual(migrate({ ...design(), ...more }).document, { ...design(), ...more });
});

test("a value with no form in the new format is refused, each place named", () => {
  const document = design({ children: [{ type: "label", text: { $: "" } }, { type: "label", text: { $: "a", unit: "W" } }] });
  assert.throws(() => migrate(document), (e) => refused("no-form", /2 values cannot be taken over\. The first is at \/root\/children\/0\/text/)(e) && e.places[1].pointer === "/root/children/1/text");
});

test("what is no design is refused, and hostile input ends in a sentence", () => {
  for (const v of [null, 1, "x", [], {}, { lumilang: "1" }, { lumilang: 0 }, { lumilang: 1.5 }, { facet: 2 }]) assert.throws(() => migrate(v), refused("no-format", /no LumiLang design/));
  const deep = JSON.parse(`{"lumilang":1,"root":${"[".repeat(5000)}${"]".repeat(5000)}}`);
  assert.throws(() => migrate(deep), refused("too-deep", /more than 200 levels/));
  const proto = migrate(JSON.parse('{"facet":1,"root":{"__proto__":{"text":{"$":"a"}}}}')).document;
  assert.deepEqual(Object.keys(proto.root), ["__proto__"]);
  assert.equal({}.text, undefined);
});

test("what is an object in format 1 too stays one", () => {
  const document = design({ children: [
    { type: "arc", bind: { $: "a" } }, { type: "slider", bind: { $: "a", step: 5 } }, { type: "arc", bind: { $: "a", gesture: "vertical" } },
    { type: "box", on: { change: { expr: "a + b", opacity: 0, duration: 200 } } }, { type: "box", on: { change: { $: "a", opacity: 0, duration: 200 } } }] });
  assert.equal(formatOf(document), 1);
  assert.deepEqual(migrate({ facet: 1, id: document.id, root: document.root }).document, document);
});

test("old words under the number 1 are taken over too, and a name beside its new spelling is left", () => {
  const style = { text_align: "center", color: "surface_2" };
  assert.deepEqual(migrate(design({ style })).document, design({ style: { "text-align": "center", color: "surface-2" } }));
  assert.equal(formatOf(design({ style: { text_align: "left", "text-align": "center" } })), 1);
});

test("a class picked from a chain is one pick", () => {
  const pick = { $: "m", eq: 1, then: "a", else: [{ $: "m", eq: 2, then: "b" }, { $: "m", eq: 3, then: "c" }] };
  assert.equal(migrate(design({ class: [pick] })).document.root.class[0], "{m == 1 ? 'a' : (m == 2 ? 'b' : (m == 3 ? 'c' : ''))}");
});

test("components are read at the top of a design alone, in time that grows with its size", { timeout: 5000 }, () => {
  let nested = 1;
  for (let n = 0; n < 38; n++) nested = { components: { a: { params: { p: { x: nested } } } } };
  assert.deepEqual(migrate({ facet: 1, root: {}, ...nested }).document, { lumilang: 1, root: {}, ...nested });
  const inner = { type: "box", components: { x: { params: { a: 1 } } } };
  assert.deepEqual(migrate({ facet: 1, root: inner }).document.root, inner);
  assert.throws(() => migrate({ lumilang: null, facet: 1, root: {} }), refused("no-format", /no LumiLang design/));
});
