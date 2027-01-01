import assert from "node:assert/strict";
import test from "node:test";
import { check } from "../../lumilangcheck/lumilangcheck.js";
import { MigrationError, STEPS, formatOf, migrate } from "../migrate.js";
import { files, read } from "./files.js";

/* What the panel would refuse, and a word in an old spelling: the checker only warns, but the panel draws without it. */
const errorsOf = (document) => check(document).filter((f) => f.severity === "error" || f.rule === "style-key-snake").map((f) => `${f.rule} ${f.where}: ${f.message}`);
const refused = (code, words) => (error) => error instanceof MigrationError && error.code === code && words.test(error.message);
const design = (more) => ({ lumilang: 1, id: "a", root: { type: "box", ...more } });
/** A design in format 0, with a component `part`. */
const old = (part, ...children) => ({ facet: 1, id: "a", components: { part }, root: { type: "box", children } });

test("there is a step for every format, and the newest is the one the checker takes", () => {
  assert.equal(formatOf(design()), STEPS.length);
  assert.deepEqual(errorsOf({ ...design(), lumilang: STEPS.length }), []);
  for (let n = 0; n < STEPS.length; n++) assert.ok(files("pairs").some((f) => f.startsWith(`pairs/${n}-to-${n + 1}/`)), `step ${n} has no pair`);
});

for (const file of files("pairs").filter((name) => name.endsWith(".before.json"))) {
  test(`${file} gives its pair, and the checker takes it in the newest format`, () => {
    const before = read(file), to = Number(/-to-(\d+)\//.exec(file)[1]);
    const done = migrate(before, { steps: STEPS.slice(0, to) });
    assert.deepEqual(done, { document: read(file.replace(".before.", ".after.")), from: to - 1, to, unsure: [] });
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
  const first = { facet: 1, id: "a", root: { type: "label", text: { $: "name" } } };
  assert.deepEqual(migrate(first, { steps }), { document: { lumilang: 4, id: "a", root: { type: "label", text: "{name}" }, trail: [1, 2, 3] }, from: 0, to: 4, unsure: [] });
  assert.deepEqual(migrate({ ...design(), lumilang: 3 }, { steps }).document.trail, [3]);
  assert.equal(migrate(first, { steps, to: 2 }).document.lumilang, 2);
});

test("a design newer than the reader is refused with both numbers and what to do", () => {
  assert.throws(() => migrate({ ...design(), lumilang: 3 }), refused("newer", /^This design needs a newer LumiLang: it is written in format 3, and this one reads up to format 1\. Update LumiLang, then open it again\.$/));
});

test("state, notes, names and data are never touched", () => {
  const more = { _note: { $: "x" }, meta: { a: { $: "x" } }, state: { b: { expr: "1" } } };
  assert.deepEqual(migrate({ facet: 1, root: { type: "box" }, ...more }).document, { lumilang: 1, root: { type: "box" }, ...more });
});

test("a value with no form in the new format is refused, each place named", () => {
  const document = design({ children: [{ type: "label", text: { $: "" } }, { type: "label", text: { $: "a", unit: "W" } }] });
  assert.throws(() => migrate({ facet: 1, id: "a", root: document.root }), (e) => refused("no-form", /2 values cannot be taken over\. The first is at \/root\/children\/0\/text/)(e) && e.places[1].pointer === "/root/children/1/text");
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
  assert.deepEqual(migrate({ facet: 1, id: document.id, root: document.root }).document, document);
});

test("a class picked from a chain is one pick", () => {
  const pick = { $: "m", eq: 1, then: "a", else: [{ $: "m", eq: 2, then: "b" }, { $: "m", eq: 3, then: "c" }] };
  assert.equal(migrate({ facet: 1, root: { class: [pick] } }).document.root.class[0], "{m == 1 ? 'a' : (m == 2 ? 'b' : (m == 3 ? 'c' : ''))}");
});

test("components are read at the top of a design alone, in time that grows with its size", { timeout: 5000 }, () => {
  let nested = 1;
  for (let n = 0; n < 38; n++) nested = { components: { a: { params: { p: { x: nested } } } } };
  assert.deepEqual(migrate({ facet: 1, root: {}, ...nested }).document, { lumilang: 1, root: {}, ...nested });
  const inner = { type: "box", components: { x: { params: { a: 1 } } } };
  assert.deepEqual(migrate({ facet: 1, root: inner }).document.root, inner);
  assert.throws(() => migrate({ lumilang: null, facet: 1, root: {} }), refused("no-format", /no LumiLang design/));
});

test("a design that says format 1 is never touched, whatever it holds", () => {
  const document = design({ style: { text_align: "center", color: "surface_2" }, children: [{ type: "label", text: { $: "name" } }] });
  const done = migrate(document);
  assert.equal(done.document, document);
  assert.equal(done.from, 1);
});

test("names an author chose are names, also where they are words of the language", () => {
  const box = (then) => ({ type: "box", on: { tap: { set: { change: then, bind: then, value: then, text: then } } } });
  assert.deepEqual(migrate({ facet: 1, root: box({ expr: "1 - change" }) }).document.root, box("{1 - change}"));
  const shapes = (read) => ({ type: "shapes", binding: { change: read, surface_1: read }, class: "text_align" });
  assert.deepEqual(migrate({ facet: 1, root: shapes({ expr: "a * 2" }) }).document.root, shapes("{a * 2}"));
  const line = { type: "line", route: { from: "surface_1", to: "on_accent" } };
  assert.deepEqual(migrate({ facet: 1, root: line }).document.root, line);
});

test("a parameter's value takes the form of the place it ends up in", () => {
  const shown = (part, instance) => migrate(old(part, { type: "part", id: "one", ...instance })).document.root.children[0];
  const body = (child, ...names) => ({ params: Object.fromEntries(names.map((name) => [name, null])), root: { type: "box", children: [child] } });
  assert.equal(shown(body({ type: "label", text: { param: "value" } }, "value"), { value: { $: "a" } }).value, "{a}");
  assert.deepEqual(shown(body({ type: "toggle", value: { param: "key" } }, "key"), { key: { $: "lamp" } }).key, "{lamp}");
  assert.equal(shown(body({ type: "box", width: { param: "max_width" } }, "max_width"), { max_width: 90 }).max_width, 90);
  assert.equal(shown(body({ type: "box", style: { color: { param: "c" } } }, "c"), { c: "surface_1" }).c, "surface-1");
  assert.equal(shown(body({ type: "label", text: { param: "c" } }, "c"), { c: "surface_1" }).c, "surface_1");
});

test("a parameter passed on takes the form of where it arrives, its default too", () => {
  const document = { facet: 1, root: { type: "outer", id: "o" }, components: {
    outer: { params: { c: "surface_1", key: { $: "lamp" } }, root: { type: "inner", id: "i", paint: { param: "c" }, key: { param: "key" } } },
    inner: { params: { paint: null, key: null }, root: { type: "toggle", value: { param: "key" }, style: { color: { param: "paint" } } } } } };
  assert.deepEqual(migrate(document).document.components.outer.params, { c: "surface-1", key: "{lamp}" });
});

test("a parameter passed on in a condition, or read in an expression, is followed too", () => {
  const inner = { params: { c: "fg" }, root: { type: "label", text: "x", style: { color: { param: "c" } } } };
  const passing = (c, x = "surface_2") => migrate({ facet: 1, root: { type: "chip", id: "a", x }, components: { inner, chip: { params: { x: "surface_1" }, root: { type: "box", children: [{ type: "inner", id: "i", c }] } } } });
  for (const c of [{ param: "x" }, { $: "k", then: { param: "x" }, else: "on_accent" }, { $: "k", then: "fg", else: [{ $: "k", eq: 2, then: { param: "x" } }] }, { expr: "x" }, "{x}"]) {
    const { document, unsure } = passing(c);
    assert.deepEqual([document.components.chip.params.x, document.root.x, unsure], ["surface-1", "surface-2", []], JSON.stringify(c));
  }
  assert.equal(passing("{k ? x : 'fg'}").unsure.length, 2);
});

test("what could mean two things stays and is named", () => {
  const part = { params: { p: null, q: 1 }, root: { type: "box", children: [{ type: "box", style: { color: { param: "p" } } }, { type: "label", text: { param: "p" } }, { type: "label", text: { $: "q" } }] } };
  const { document, unsure } = migrate(old(part, { type: "part", id: "one", p: "surface_1" }, { type: "ha.tile", id: "two", entity: { $: "b" }, tint: "surface_1", name: { expr: "b > 1", then: "x" } }));
  assert.deepEqual(unsure.map(({ pointer }) => pointer), ["/components/part/root/children/2/text", "/root/children/0/p", "/root/children/1/tint"]);
  assert.equal(document.root.children[0].p, "surface_1");
  assert.deepEqual(document.root.children[1], { type: "ha.tile", id: "two", entity: "{b}", tint: "surface_1", name: "{b > 1 ? 'x' : ''}" });
});
