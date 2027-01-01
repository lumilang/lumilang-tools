// rank-explain/1: why the shortlist is in this order and what was ruled out, as numbers and ids; the ranking itself is unchanged. @req SRV-63
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import * as br from "../rank.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const corpus = read("../corpus.json"), run = read("../vectors/inputs/rank_run.json"), cases = read("../vectors/rank_explain.json").cases;
const MAX_BYTES = 16384;
const view = (ranked) => ({ ids: ranked.candidates.map((candidate) => candidate.id), candidates: ranked.candidates.map((candidate) => candidate.explain), explain: ranked.explain });
const rankedRun = br.rankPinMaps(br.inventoryFromRecord(run.record), corpus, { explain: true });

test("explain is off unless asked, and asking changes no order, score or source", () => {
  const plain = br.rankPinMaps(br.inventoryFromRecord(run.record), corpus);
  assert.ok(!("explain" in plain) && plain.candidates.every((candidate) => !("explain" in candidate)));
  const { explain, candidates, ...rest } = rankedRun;
  assert.deepEqual(rest, (({ candidates: _candidates, ...others }) => others)(plain));
  assert.deepEqual(candidates.map(({ explain: _explain, ...row }) => row), plain.candidates);
});

test("a weak board with the higher score sits above on score, and the explain names the comparison and both values", () => {
  const map = (id, pins, chip) => ({ id, aliases: "", controller: "ST7789", bus: "spi", w: 240, h: 320, sig: [pins[0], pins[1], -1, -1, pins[2], pins[3] ?? -1, -1, -1], data: [], data_width: 0, ...(chip ? { chip } : {}) });
  const pins = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((gpio) => [String(gpio), { state: "held_low" }]));
  const ranked = br.rankPinMaps({ chip: "ESP32-S3", pins, taken: [], touch_bus: null, i2c: [] }, { boards: [], refs: [], candidates: [map("a_four", [1, 2, 3, 4]), map("b_three", [5, 6, 7], "ESP32-S3")] }, { explain: true });
  const [first, second] = ranked.candidates;
  assert.deepEqual([first.id, first.weak, second.weak, first.score > second.score], ["a_four", true, false, true]);
  assert.deepEqual(first.explain.above, { id: second.id, step: "score", mine: 8, theirs: 6, equal_before: ["evidence", "touch_confirmed", "memory_off"], rule: "higher first" });
  assert.match(first.explain.summary, /score 8, agrees on pins \(weak\); above b_three on score \(8 against 6\)/);
});

test("every comparison that decided an order is true of its two values, in each case", () => {
  const rules = { evidence: (mine, theirs) => mine > theirs, touch_confirmed: (mine, theirs) => mine > theirs, score: (mine, theirs) => mine > theirs, memory_off: (mine, theirs) => mine < theirs,
    i2c_weight: (mine, theirs) => mine > theirs, aux: (mine, theirs) => mine > theirs, touch_bus_reference: (mine, theirs) => mine > theirs, id: (mine, theirs) => mine < theirs };
  const seen = new Set();
  for (const { name, out } of cases) for (const { above } of out.candidates) {
    if (!above || above.step === "source") continue;
    seen.add(above.step);
    assert.ok(rules[above.step](above.mine, above.theirs), `${name}: ${above.step} ${above.mine} against ${above.theirs}`);
  }
  assert.deepEqual([...seen].sort(), ["aux", "evidence", "i2c_weight", "id", "memory_off", "score", "touch_confirmed"], "the goldens exercise these steps");
});

test("every case: the aspects' points add up to the score, and the last board has nothing below it", () => {
  assert.ok(cases.length > 20);
  for (const { name, in: input, out } of cases) {
    const ranked = br.rankPinMaps(input.inventory, input.corpus ?? corpus, { explain: true });
    ranked.candidates.forEach((candidate, index) => {
      const points = Object.values(candidate.explain.aspects).reduce((sum, aspect) => sum + aspect.points, 0);
      assert.equal(points, candidate.score, `${name}: ${candidate.id}`);
      assert.equal(candidate.explain.above === null, index === ranked.candidates.length - 1, name);
    });
    assert.equal(ranked.explain.matcher, br.RANK_VERSION);
    assert.equal(ranked.explain.corpus.hash, br.corpusHash(input.corpus ?? corpus));
    assert.equal(out.explain.version, br.EXPLAIN_VERSION);
  }
});

test("the size is bounded: ruled-out boards and addresses are cut with a counter, and no case passes the byte cap", () => {
  const { ruled_out: kept, ruled_out_total: total, truncated } = rankedRun.explain;
  assert.deepEqual([kept.length, truncated.ruled_out], [br.EXPLAIN_CAP.RULED_OUT, total - br.EXPLAIN_CAP.RULED_OUT]);
  assert.ok(kept.every((entry) => entry.summary.startsWith(`${entry.id}: ruled out by `)));
  for (const { name, out } of cases) assert.ok(JSON.stringify(out).length <= MAX_BYTES, `${name}: ${JSON.stringify(out).length}`);
  const addresses = Array.from({ length: 12 }, (_, number) => String(10 + number)), first = corpus.candidates.find((candidate) => candidate.id === rankedRun.candidates[0].id);
  const crowded = { ...corpus, boards: [...corpus.boards, { ...first, touch: [1, 2, -1, -1], i2c: addresses.map((address) => ({ sda: 1, scl: 2, addr: address, part: "x" })) }] };
  const scan = { sda: 1, scl: 2, outcome: "ok", a: addresses, tried: [] };
  const seen = br.rankPinMaps({ ...br.inventoryFromRecord(run.record), i2c: [scan] }, crowded, { explain: true });
  const evidence = seen.candidates.find((candidate) => candidate.id === first.id).explain.aspects.i2c.evidence;
  assert.deepEqual([evidence.seen.length, evidence.declared.length, evidence.matched.length], [8, 8, 8]);
  assert.ok(seen.explain.truncated.addresses >= 12, "the addresses cut from the shortlist and from the removed maps are counted");
});

test("only numbers and ids travel: no address of a network, no MAC, no free text from the console", () => {
  const text = JSON.stringify(cases.map((entry) => entry.out));
  assert.doesNotMatch(text, /([0-9a-f]{2}[:-]){5}[0-9a-f]{2}|\b\d{1,3}(\.\d{1,3}){3}\b|ssid|hostname|password/i);
});

// Mutation: a copy of rank.js with the tie-break order broken must disagree with the goldens.
const mismatches = (module) => cases.filter(({ in: input, out }) => {
  try { return JSON.stringify(view(module.rankPinMaps(input.inventory, input.corpus ?? corpus, { explain: true }))) !== JSON.stringify(out); } catch { return true; }
}).length;
let mutants = 0;
const mutate = async (from, to) => {
  const source = readFileSync(new URL("../rank.js", import.meta.url), "utf8");
  assert.ok(source.includes(from), `the mutation target moved: ${from}`);
  const path = new URL(`./rank.mutant.${process.pid}.${mutants++}.js`, import.meta.url);
  writeFileSync(path, source.replace(from, to).replaceAll('from "./', 'from "../'));
  try { return mismatches(await import(path.href)); } finally { unlinkSync(path); }
};

test("mutation: the unbroken copy matches every golden, a broken tie-break fails them", async () => {
  assert.equal(await mutate("const stepsOf", "const stepsOf"), 0);
  assert.ok(await mutate('["evidence", "touch_confirmed", ...params.tail_order]', '["touch_confirmed", "evidence", ...params.tail_order]') > 0, "step names swapped");
  assert.ok(await mutate("return C[first].id < C[second].id;", "return C[first].id > C[second].id;") > 0, "the id tie-break reversed");
  assert.ok(await mutate('steps[step] === "memory_off" ? mine < theirs : mine > theirs', "mine > theirs") > 0, "fewer size disagreements no longer wins");
});
