// The server's ranking is the probe's: on the owner's run it prints the shortlist the probe printed, rank for rank.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as br from "../rank.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const corpus = read("../corpus.json"), run = read("../vectors/inputs/rank_run.json");
const printed = run.printed.map((c) => ({ rank: c.rank, id: c.id, score: c.score, source: c.source ?? "corpus" }));
const shown = (r) => r.candidates.map(({ rank, id, score, source }) => ({ rank, id, score, source }));

test("from the run's console lines, the shortlist is the one the probe printed", () => {
  assert.deepEqual(shown(br.rankPinMaps(br.inventoryFromLines(run.lines), corpus)), printed);
});

test("from the fingerprint record alone, the same shortlist", () => {
  assert.deepEqual(shown(br.rankPinMaps(br.inventoryFromRecord(run.record), corpus)), printed);
});

test("the corpus is the one the probe compiled: its counts", () => {
  assert.deepEqual([corpus.boards.length, corpus.candidates.length, corpus.refs.length], [7, 157, 38]);
});
