/* Generated designs: each is made twice side by side, as format 0 wrote it and as format 1 does, with names taken from the words of the
 * language, since those are the ones a step could mistake. The same seed gives the same designs. */
import assert from "node:assert/strict";
import test from "node:test";
import { migrate } from "../migrate.js";
import { files, read } from "./files.js";

const DESIGNS = 3000;
const NAMES = ["change", "bind", "value", "text", "checked", "src", "emit", "each", "max_width", "min_height", "surface_1", "on_accent", "text_align", "color", "lamp", "a", "room.level", "state", "set"];

function maker(seed) {
  let at = seed;
  const random = () => { at = (Math.imul(at, 1103515245) + 12345) >>> 0; return (at >>> 8) / 2 ** 24; };
  const below = (n) => Math.floor(random() * n), one = (list) => list[below(list.length)], chance = (p) => random() < p;
  const both = (old, now) => [old, now], same = (v) => [v, v];
  const members = (made) => [0, 1].map((n) => Object.fromEntries(made.map(([old, now, v]) => [n ? now : old, v[n]])));
  const M = (k, v, now = k) => [k, now, v];
  /* `own`: the parameters of the component this stands in; a `$` cannot name one of them. */
  const key = (own) => one(NAMES.filter((name) => !own.includes(name)));
  const calculated = (own) => { const k = key(own), n = below(9); return both({ expr: `${k} + ${n}` }, `{${k} + ${n}}`); };
  const shown = (own) => { const k = key(own); return one([() => both({ $: k }, `{${k}}`), () => both({ $: k, step: 0.1 }, `{fixed(${k}, 1)}`), () => calculated(own)])(); };
  const flag = (own) => { const k = key(own); return both({ $: k, gt: 2 }, `{${k} > 2}`); };
  const text = (own) => one([() => same(one(NAMES)), () => shown(own), () => { const [o, n] = shown(own); return both(["T {x} ", o, " C"], `T \\{x} ${n} C`); },
    () => { const k = key(own), w = one(NAMES); return both({ $: k, eq: 1, then: w, else: "no" }, `{${k} == 1 ? '${w}' : 'no'}`); }])();
  const colour = (own) => one([() => both("surface_1", "surface-1"), () => same("accent"),
    () => { const k = key(own); return both({ $: k, then: "on_accent", else: "fg" }, `{${k} ? 'on-accent' : 'fg'}`); }])();
  const written = (own) => { const k = key(own); return same(one([{ $: k }, { $: k, min: 0, max: 9 }])); };
  const handed = (own) => { const k = key(own); return one([both({ $: k }, `{${k}}`), same({ $: k, min: 0, max: 9 })]); };   // through a parameter
  const KINDS = { text, colour, written: handed, calculated };
  const style = (own) => members([M("text_align", same("center"), "text-align"), M("color", colour(own)), M("max_lines", same(2), "max-lines")].filter(() => chance(0.6)));
  const action = (own) => members([M("set", members([...new Set([one(NAMES), one(NAMES)])].map((name) => M(name, calculated(own))))), M("emit", same(one(NAMES)))]);
  const watched = (own) => { const k = key(own); return both({ $: k, color: "surface_1", duration: 200 }, { $: k, color: "surface-1", duration: 200 }); };

  function node(depth, own, parts) {
    const made = [M("_why", same({ $: one(NAMES), text_align: "surface_1" }))].filter(() => chance(0.2));
    if (parts.length && chance(0.3)) {
      const part = one(parts);
      made.push(M("type", same(part.name)), M("id", same(one(NAMES))), M("hidden", flag(own)));
      if (!part.params.some(({ name }) => name === "max_width")) made.push(M("max_width", same(30), "max-width"));
      for (const { name, kind } of part.params) made.push(M(name, KINDS[kind](own)));
      return members(made);
    }
    const kind = one(["label", "toggle", "arc", "box", "shapes"]);
    made.push(M("type", same(kind)), M("id", same(one(NAMES))));
    if (chance(0.5)) made.push(M("style", style(own)));
    if (chance(0.2)) made.push(M("when", members([M(one(["small", "min_width"]), members([M("max_lines", same(1), "max-lines"), M("min_width", same(20), "min-width")]))])));
    if (chance(0.3)) made.push(M("class", same(one(NAMES))));
    if (chance(0.3)) made.push(M("on", members([M("tap", action(own)), M("change", watched(own))])));
    if (chance(0.2)) { const k = key(own); made.push(M("while", both([{ $: k, gt: 1, color: "surface_1" }], [{ state: `{${k} > 1}`, color: "surface-1" }]))); }
    if (kind === "label") made.push(M("text", text(own)));
    if (kind === "toggle") made.push(M("value", written(own)));
    if (kind === "arc") made.push(M("bind", same({ $: key(own), step: 5 })));
    if (kind === "shapes") made.push(M("binding", members([M(one(NAMES), calculated(own))])));
    if (kind === "box" && chance(0.3)) made.push(M("each", same({ $: key(own), limit: 3 })));
    if (kind === "box" && depth) { const made2 = Array.from({ length: below(4) }, () => node(depth - 1, own, parts)); made.push(M("children", both(made2.map(([o]) => o), made2.map(([, n]) => n)))); }
    return members(made);
  }
  const user = { text: (p) => M("text", same(p)), colour: (p) => M("style", members([M("background_color", same(p), "background-color")])), written: (p) => M("value", same(p)), calculated: (p) => M("width", same(p)) };
  function design() {
    const parts = Array.from({ length: below(3) }, (_, n) => ({ name: one(["surface_1", "change", "mark"]) + n,
      params: [...new Set(Array.from({ length: below(4) }, () => one(NAMES.filter((name) => !name.includes(".")))))].map((name) => ({ name, kind: one(Object.keys(KINDS)) })) }));
    const components = members(parts.map(({ name, params }, n) => {
      const own = params.map((p) => p.name), users = params.map((p) => members([M("type", same("box")), user[p.kind]({ param: p.name })]));
      const inner = node(2, own, parts.slice(0, n));
      for (const other of parts.slice(0, n)) {   // a component that passes its parameters on, as they are or in a condition
        users.push(members([M("type", same(other.name)), M("id", same("passed")), ...other.params.map((q) => {
          const mine = params.filter((p) => p.kind === q.kind);
          if (!mine.length) return M(q.name, KINDS[q.kind](own));
          const given = { param: one(mine).name }, k = one(["k1", "k2"]);
          return M(q.name, q.kind === "colour" && chance(0.5) ? both({ $: k, then: given, else: "on_accent" }, `{${k} ? ${given.param} : 'on-accent'}`) : same(given));
        })]));
      }
      return M(name, members([M("params", members(params.map((p) => M(p.name, chance(0.5) ? same(null) : KINDS[p.kind](own))))),
        M("root", members([M("type", same("box")), M("children", both([...users.map(([o]) => o), inner[0]], [...users.map(([, now]) => now), inner[1]]))]))]));
    }));
    const body = [M("id", same("d")), M("state", same({ surface_1: 1, text_align: { $: "a" } })), M("classes", members([M(one(NAMES), style([]))])), M("components", components), M("root", node(4, [], parts)),
      M("layers", both(...[0, 1].map((n) => [{ id: "surface_1", dismiss: n ? "tap-outside" : "tap_outside" }])))];
    return [members([["facet", "facet", same(1)], ...body])[0], members([["lumilang", "lumilang", same(1)], ...body])[1]];
  }
  return design;
}

test(`${DESIGNS} generated designs of format 0 become what they say in format 1`, () => {
  for (let seed = 1; seed <= DESIGNS; seed++) {
    const [before, now] = maker(seed)(), { document, unsure } = migrate(before);
    assert.deepEqual(document, now, `seed ${seed}`);
    assert.deepEqual(unsure, [], `seed ${seed}`);
  }
});

test("a design in format 1 comes back byte for byte, also one taken over before", () => {
  const own = files("collection/1").map(read), made = Array.from({ length: DESIGNS }, (_, n) => maker(n + 1)()).flatMap(([old, now]) => [now, migrate(old).document, { ...old, facet: undefined, lumilang: 1 }]);
  for (const document of [...own, ...made]) {
    const text = JSON.stringify(document), done = migrate(document);
    assert.equal(done.document, document);
    assert.equal(JSON.stringify(done.document), text);
  }
});

/** `{"$": "a"}` and "{a}" are one value where an expression reads it. */
const plain = (v) => JSON.parse(JSON.stringify(v), (_, m) => (m && typeof m === "object" && Object.keys(m).length === 1 && typeof m.$ === "string" ? `{${m.$}}` : m));

test("what format 1 writes means the same in format 0, so the step leaves it", () => {
  for (const file of files("collection/1")) {
    const { lumilang, ...rest } = read(file), { document, unsure } = migrate({ facet: lumilang, ...rest });
    assert.deepEqual(plain(document), plain({ lumilang, ...rest }), file);
    assert.deepEqual(unsure, [], file);
  }
});
