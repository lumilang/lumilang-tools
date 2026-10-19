// index.js against vectors/*.json, which python/make_vectors.py writes from the Python twin: the two agree case by case.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as bf from "../index.js";
import * as bs from "../setup.js";
import * as br from "../rank.js";
import * as bl from "../rail.js";
import * as bd from "../device.js";
import * as brp from "../repair.js";
import * as bc from "../choose.js";
import * as bt from "../touch.js";

// A case's optional "rule" (an MR id or a list) names the matcher rule it demonstrates; it never changes the run.
const load = (n) => {
  const cases = JSON.parse(readFileSync(new URL(`../vectors/${n}.json`, import.meta.url), "utf8")).cases;
  for (const c of cases) if ("rule" in c) assert.ok([c.rule].flat().every((id) => /^MR-[1-9][0-9]*$/.test(id)), `${n}: ${c.name}`);
  return cases;
};
const rec = (x) => bf.parseRecord(x).record;
const finite = (x) => JSON.parse(JSON.stringify(x, (_k, v) => (v === Infinity ? "inf" : v)));
const libs = {
  bench: JSON.parse(readFileSync(new URL("../library.json", import.meta.url), "utf8")),
  synthetic: (() => {
    const s = JSON.parse(readFileSync(new URL("../vectors/inputs/synthetic.json", import.meta.url), "utf8"));
    return { ...s.library, catalogue: [] };
  })(),
};
const corpus = JSON.parse(readFileSync(new URL("../corpus.json", import.meta.url), "utf8"));
const repairBoards = JSON.parse(readFileSync(new URL("../vectors/inputs/repair.json", import.meta.url), "utf8")).corpus.boards;
// The catalogue's attributes by corpus id, as make_vectors.py layout_attributes() reads them.
const attributes = Object.fromEntries(libs.bench.catalogue.filter((entry) => entry.attrs).map((entry) => [entry.id.split(":").pop(), entry.attrs]));
const view = (r) => {
  const { pool, ...rest } = r;
  return { ...rest, pool: { size: pool.length, ids: pool.map((c) => c.id).slice(0, 12) } };
};

const groups = {
  parse: (c) => bf.parseRecord(c.in),
  transcript: (c) => bf.sessionFromTranscript(c.in),
  distance: (c) => finite(bf.distance(rec(c.in[0]), rec(c.in[1]))),
  scan: (c) => {
    const scan = bf.buildScan(c.in);
    return { scan, errors: scan ? bf.checkScan(scan) : [] };
  },
  derive: (c) => {
    const o = c.in.opts || {};
    return bf.deriveDecay(c.in.scan, c.in.chip, { capUs: o.cap_us, trials: o.trials, skipHeld: o.skip_held });
  },
  variant: (c) => bf.variant(rec(c.in[0]), rec(c.in[1])),
  evidence: (c) => bf.evidence(rec(c.in[0]), rec(c.in[1])),
  answer_evidence: (c) => bf.answerEvidence(...c.in),
  questions: (c) => ({
    gains: Object.fromEntries(bf.QUESTIONS.map((q) => [q.id, bf.gain(q, c.in.pool)])),
    choose: bf.chooseQuestion(c.in.pool, c.in.asked, undefined, c.in.measured),
  }),
  size_score: (c) => bf.sizeScore(...c.in),
  ask_effects: (c) => ({
    order: bf.driveOrder(c.in.pool, c.in.answers, undefined, c.in.cap, c.in.answered_at),
    conflicts: bf.ownerConflicts(c.in.answers, c.in.measured),
  }),
  contradicts: (c) => bf.contradicts(...c.in),
  labels: (c) => bf.normaliseLabel(c.in),
  label_body: (c) => bf.buildLabel(...c.in),
  secret_key: (c) => bf.secretKey(c.in),
  payload: (c) => bf.buildSetupPayload(c.in),
  contribution: (c) => bf.buildContribution(c.in),
  confirmation_weight: (c) => bf.confirmationWeight(c.in),
  promote: (c) => bf.promote(c.in.confirmations, bf.loadLibrary(libs[c.in.library]).library),
  setup_line: (c) => ({ parse: bs.parseLine(c.in.line, "pins" in c.in ? bf.parsePins(c.in.pins) : null), normalised: bs.normaliseLine(c.in.line) }),
  compose_line: (c) => {
    const composed = bs.composeLine(c.in.fields, c.in.caps ? { caps: c.in.caps } : {});
    return { compose: composed, sealed: composed.ok ? bs.sealLine(composed.line) : null };
  },
  observations: (c) => bs.checkObservations(c.in),
  setup_rules: (c) => bs.nextLine(c.in.line, c.in.observations),
  touch_evidence: (c) => bs.checkEvidence(c.in),
  touch_fit: (c) => ({ fit: bs.fitTouch(c.in.evidence, c.in.line), observations: bs.evidenceObservations(c.in.evidence, c.in.line) }),
  touch_judge: (c) => bt.judgeTouch(c.in.record, c.in.context),
  rank_inventory: (c) => br.inventoryFromRecord(c.in.record ?? null, c.in.answers, c.in.lines),
  device_evidence: (c) => {
    if (!("lines" in c.in)) return { table: bd.addressTable({ boards: c.in.boards }) };
    const scans = bd.i2cScans(c.in.lines, c.in.record);
    return { scans, touch_bus: bd.touchBus(scans), touch_answer: bd.touchAnswerBus(scans), evidence: c.in.boards.map((board) => bd.deviceEvidence(scans, board)) };
  },
  rank: (c) => br.rankPinMaps(c.in, corpus),
  rank_small: (c) => br.rankPinMaps(c.in.inventory, c.in.corpus, { exclude: c.in.exclude }),
  layouts: (vector) => br.rankLayouts(vector.in.inventory, corpus, { exclude: vector.in.exclude, answers: vector.in.answers, attributes, limit: vector.in.limit }),
  confidence: (vector) => br.rankConfidence(br.rankPinMaps(load("rank").find((ranked) => ranked.name === vector.in.rank).in, corpus, { explain: true }), { perfect: vector.in.perfect }),
  rank_explain: (vector) => {
    const ranked = br.rankPinMaps(vector.in.inventory, vector.in.corpus ?? corpus, { explain: true });
    return { ids: ranked.candidates.map((candidate) => candidate.id), candidates: ranked.candidates.map((candidate) => candidate.explain), explain: ranked.explain };
  },
  repair_candidates: (c) => brp.repairCandidates(c.in.record, c.in.board, c.in.symptoms, { boards: [...repairBoards, ...c.in.extra] }, c.in.lines),
  touch_controller_order: (c) => brp.touchControllerOrder(c.in.board, { boards: repairBoards }),
  design: (c) => br.designDistance(c.in[0], c.in[1]),
  rail: (c) => bl.railStep(c.in),
  stated_touch: (c) => bl.statedTouchStep(c.in),
  lamp: (c) => bl.lampStep(c.in, corpus),
  line_roles: (c) => bs.lineRoles(c.in),
  line_risks: (c) => bl.lineRisks(c.in.fields, c.in.chip, c.in.con),
  electrical: (c) => br.electricalDistance(c.in[0], c.in[1]),
  same_board: (c) => br.sameBoard(c.in[0], c.in[1]),
  line_fit: (c) => br.lineFit(c.in.fields, c.in.inventory),
  i2c_pairs: (c) => br.i2cPairs(c.in, corpus),
  i2c_address: (vector) => {
    const got = br.agreement({ ...vector.in.inventory, i2c: vector.in.scans }, vector.in.file, null, br.addressRarity(vector.in.boards));
    return { i2c: got.aspects.i2c, i2c_weight: got.i2c_weight, ...(got.i2c_seen ? { i2c_seen: got.i2c_seen } : {}), contradictions: got.contradictions.map((contradiction) => contradiction.why) };
  },
  i2c_class: (vector) => bd.classifyAnswer(vector.in.address, vector.in.id),
  choose: (c) => bc.chooseStep(c.in.state, c.in.actions),
  ai_view: (c) => bc.aiView(c.in),
  ledger_class: (c) => bc.classifyExclusion(c.in.entry, c.in.rules),
  ledger: (c) => bc.ledger(c.in.record, c.in.candidates, c.in.rules),
  validate_choice: (c) => bc.validateChoice(c.in.choice, c.in.state, c.in.actions, c.in.consent_state),
  match_bench: (c) => matchCase(c),
  match_synthetic: (c) => matchCase(c),
};

function matchCase(c) {
  const lj = structuredClone(libs[c.in.library]);
  const ex = c.in.exclude || {};
  if (ex.board) delete lj.boards[ex.board];
  if (ex.sample) for (const b of Object.values(lj.boards)) b.samples = b.samples.filter((s) => s.sample !== ex.sample);
  const lib = bf.loadLibrary(lj).library;
  return view(bf.match(rec(c.in.record), lib, { answers: c.in.answers, asked: c.in.asked, can: c.in.can }));
}

for (const [name, run] of Object.entries(groups)) {
  test(`vectors: ${name}`, () => {
    const cases = load(name);
    assert.ok(cases.length > 0);
    for (const c of cases) assert.deepEqual(JSON.parse(JSON.stringify(run(c))), c.out, c.name);
  });
}

test("vectors: external_pull, the same file as the firmware's probe/test/vectors/external_pull.json", () => {
  const cases = load("external_pull");
  assert.ok(cases.length > 0);
  for (const c of cases) {
    const got = bf.externalPullOhms(c.millivolts, c.top, c.up);
    assert.deepEqual([got.ohms, got.low, got.high], c.ohms, c.name);
  }
});
