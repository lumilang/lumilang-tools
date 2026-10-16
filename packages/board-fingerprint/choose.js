// The next owner step, chosen by information gain and bounded by a validator; pure, no I/O. python/board_choose.py is its twin, both held to vectors/{choose,ledger,ledger_class,validate_choice}.json.
// API contract: chooseStep(state, actions) -> {action, why, bits, expected_split, scores}; state {candidates: [{id, config?, aspects, facts: {key: {value, source}}}], taken: [fact key]};
// actions [{id, drive: none|pins|panel|i2c_write, consent: none|candidate, cost_s, reveals: [fact key], test?, reliability?, dont_know?}] (the service builds them, an AI never adds one).
// ledger(record, candidates, rules) -> [{id, rule, evidence, class: hard|soft|defect, source}] over rank.js's exclusions (not the touch-bus or backlight filters, which rank.js does not report); reopenable(ledger) -> [id]; rules {MR id: "defect"} from the registry.
// validateChoice(choice {action_id, board?, reopen?: [id]}, state {ledger}, actions, consentState {boards: [id], selected}) -> {ok, reason}; a refusal means the static chooseStep step runs.
// Provenance: every fact and ledger entry carries source declared|measured|library|answer_key; aiView(state) keeps declared and measured only and only the fields below, so a scanned board reads like any corpus board.
// Proposed rules: MR-47 chooseStep, MR-48 validateChoice, MR-49 ledger classes, MR-50 provenance (rules.txt does not exist yet). Facts are {value, source}.

import { rankPinMaps, scoreMap } from "./rank.js";

/** A step below this many bits is not worth the owner's time (index.js Q_MIN_GAIN). */
export const MIN_GAIN_BITS = 0.2;
const DEFAULT_RELIABILITY = 0.9, DEFAULT_DONT_KNOW = 0.02;
const VISIBLE_SOURCES = ["declared", "measured"];
const round = (value) => Math.round(value * 1e6) / 1e6;
const valueOf = (candidate, keys) => {
  const values = keys.map((key) => candidate.facts?.[key] ?? null);
  return values.includes(null) ? null : JSON.stringify(keys.length === 1 ? values[0] : values);
};

/** The state as the AI and the chooser may see it: per candidate only id, config, aspects and declared or measured facts (never a scan, unit, photo or library verdict). */
export function aiView(state) {
  const candidates = state.candidates.map((candidate) => {
    const facts = {};
    for (const [key, fact] of Object.entries(candidate.facts ?? {})) if (VISIBLE_SOURCES.includes(fact?.source)) facts[key] = fact.value; // guard:fact_source
    return { id: candidate.id, config: candidate.config ?? null, aspects: candidate.aspects ?? null, facts };
  });
  const ledger = [];
  for (const entry of state.ledger ?? []) if (VISIBLE_SOURCES.includes(entry.source)) ledger.push(entry); // guard:ledger_source
  return { candidates, taken: state.taken ?? [], ledger };
}

/** P(outcome | candidate) over `outcomes` plus "dk" (the owner does not know); an undeclared value is uniform, never "equal". */
function outcomeRow(value, outcomes, reliability, dontKnow) {
  const row = {};
  for (const outcome of outcomes) {
    if (value === null) row[outcome] = 1 / outcomes.length;
    else if (outcomes.length === 1) row[outcome] = 1;
    else row[outcome] = outcome === value ? reliability : (1 - reliability) / (outcomes.length - 1);
    row[outcome] *= 1 - dontKnow;
  }
  row.dk = dontKnow;
  return row;
}

/** One action over the candidates: bits of information, and the noise-free blocks (an undeclared candidate stays in every block). */
function scoreAction(candidates, action) {
  const count = candidates.length, keys = action.reveals;
  const tested = "test" in action ? JSON.stringify(action.test) : null;
  const values = candidates.map((candidate) => {
    const value = valueOf(candidate, keys);
    return tested === null || value === null ? value : value === tested ? "ok" : "not_ok";
  });
  const outcomes = tested === null ? [...new Set(values.filter((value) => value !== null))].sort() : ["ok", "not_ok"];
  const base = { id: action.id, drive: action.drive };
  if (!outcomes.length) return { ...base, bits: 0, expected_left: count, worst: count, blocks: [count] };
  const reliability = action.reliability ?? DEFAULT_RELIABILITY, dontKnow = action.dont_know ?? DEFAULT_DONT_KNOW;
  const rows = values.map((value) => outcomeRow(value, outcomes, reliability, dontKnow));
  const marginal = Object.fromEntries([...outcomes, "dk"].map((outcome) => [outcome, rows.reduce((sum, row) => sum + row[outcome] / count, 0)]));
  let bits = 0;
  for (const row of rows) for (const outcome of [...outcomes, "dk"]) if (row[outcome] > 0 && marginal[outcome] > 0) bits += (row[outcome] / count) * Math.log2(row[outcome] / marginal[outcome]);
  const blockOf = (outcome) => values.filter((value) => value === null || value === outcome).length;
  let expectedLeft = 0, worst = 0;
  for (const value of values) for (const outcome of value === null ? outcomes : [value]) {
    const share = value === null ? outcomes.length : 1;
    expectedLeft += blockOf(outcome) / count / share;
    worst = Math.max(worst, blockOf(outcome));
  }
  const blocks = outcomes.map(blockOf).sort((first, second) => second - first);
  return { ...base, bits: round(bits), expected_left: round(expectedLeft), worst, blocks };
}

/**
 * The action with the most information per owner second, a no-drive action before any drive, a drive only when no cheaper one reaches MIN_GAIN_BITS; ties by id.
 * `why` is a code: no_candidates, one_class, no_gain, best_gain_per_cost, drive_only. `expected_split` is {expected_left, worst, blocks} of the chosen action.
 */
export function chooseStep(state, actions) {
  const { candidates, taken } = aiView(state);
  const stop = (why) => ({ action: null, why, bits: 0, expected_split: null, scores: [] });
  if (!candidates.length) return stop("no_candidates");
  const configs = new Set(candidates.map((candidate) => candidate.config));
  if (candidates.length === 1 || (configs.size === 1 && !configs.has(null))) return stop("one_class");
  const scores = actions.filter((action) => !(action.reveals.length && action.reveals.every((key) => taken.includes(key))))
    .map((action) => scoreAction(candidates, action)).sort((first, second) => second.bits - first.bits || (first.id < second.id ? -1 : 1));
  const costOf = new Map(actions.map((action) => [action.id, Math.max(action.cost_s, 1)]));
  const worthwhile = scores.filter((score) => score.bits >= MIN_GAIN_BITS);
  const best = (tier) => tier.reduce((top, score) => {
    const gain = score.bits / costOf.get(score.id), topGain = top && top.bits / costOf.get(top.id);
    return !top || gain > topGain || (gain === topGain && score.id < top.id) ? score : top;
  }, null);
  const free = best(worthwhile.filter((score) => score.drive === "none")), pick = free ?? best(worthwhile);
  const listed = scores.map(({ id, drive, bits, expected_left, worst }) => ({ id, drive, bits, expected_left, worst }));
  if (!pick) return { ...stop("no_gain"), scores: listed };
  return { action: pick.id, why: free ? "best_gain_per_cost" : "drive_only", bits: pick.bits,
    expected_split: { expected_left: pick.expected_left, worst: pick.worst, blocks: pick.blocks }, scores: listed };
}

// The class of each exclusion rank.js reports, by "source:aspect"; an exclusion not listed is hard, so nothing unknown is ever reopened.
const EXCLUSION_RULES = {
  "board file:chip": ["MR-1", "hard"],
  "board file:flash": ["MR-2", "hard"],
  "board file:psram": ["MR-2", "hard"],
  "board file:touch_pins": ["MR-3", "hard"],
  "board file:pins": ["MR-6", "hard"],
  "pin inventory:pin": ["MR-6", "hard"],
  "answer:taken": ["MR-6", "hard"],
};

/** An I2C exclusion is soft: a touch part on another pair is MR-4, a declared pair scanned clean MR-5, a disagreeing address list has no MR id yet. */
function i2cRule(entry) {
  if (entry.address !== undefined) return "i2c_address";
  return entry.record_pair ? "MR-4" : "MR-5";
}

/** {rule, class} of one rank.js ruled_out entry; a rule the registry marks defect is `defect`, whatever its class. */
export function classifyExclusion(entry, rules = {}) {
  const key = `${entry.source}:${entry.by}`;
  const [rule, kind] = entry.by === "i2c" && entry.source === "board file" ? [i2cRule(entry), "soft"] : EXCLUSION_RULES[key] ?? [key, "hard"];
  return { rule, class: rules[rule] === "defect" ? "defect" : kind };
}

const evidenceOf = (entry) => entry.why ?? (entry.by === "taken" ? `pin ${entry.pin} was taken by an answer` : `${entry.pins} of ${entry.of} claimed pins, first ${entry.pin}, are reserved or not measured`);

/** Every board ruled out for this inventory (record) over these corpus candidates, with the rule and class; rank.js lists some only as a score of -1, which is read here from scoreMap. */
export function ledger(record, candidates, rules = {}) {
  const ranked = rankPinMaps(record, candidates);
  const entry = (id, rule, evidence, kind) => ({ id, rule, evidence, class: rules[rule] === "defect" ? "defect" : kind, source: "measured" });
  if (ranked.refused) return [entry(ranked.refused.id, "MR-7", ranked.refused.why, "hard")];
  const entries = ranked.ruled_out.map((excluded) => ({ id: excluded.id, ...classifyExclusion(excluded, rules), evidence: evidenceOf(excluded), source: "measured" }));
  const listed = new Set(entries.map((excluded) => excluded.id));
  for (const candidate of candidates.candidates) {
    if (listed.has(candidate.id)) continue;
    const fit = scoreMap(candidate, record, true);
    if (fit.why === "reserved") entries.push(entry(candidate.id, "MR-6", `pin ${fit.pin} of the map is reserved or not measured`, "hard"));
    else if (fit.why === "data_grounded") entries.push(entry(candidate.id, "MR-6", `pin ${fit.pin} carries data and is held low`, "hard"));
    else if (fit.why === "bus") entries.push(entry(candidate.id, "MR-7", `this chip cannot drive the ${candidate.bus} bus`, "hard"));
    else if (record.panel_class === "epaper" && ["i80", "rgb"].includes(candidate.bus)) entries.push(entry(candidate.id, "MR-8", `an e-paper answer drops the ${candidate.bus} map`, "soft"));
  }
  return entries;
}

/** Ids the ledger allows to reopen: some soft or defect entry and no hard one (an owner's final answer is hard too). */
export function reopenable(entries) {
  const isHard = (entry) => entry.class === "hard" || entry.class === "hard-by-owner";
  const hard = new Set(entries.filter(isHard).map((entry) => entry.id));
  return [...new Set(entries.filter((entry) => !isHard(entry) && !hard.has(entry.id)).map((entry) => entry.id))].sort();
}

/** Whether a choice (the AI's or any caller's) may run; reason is a code. Every `guard:` line is held by a test that fails when it is switched off. */
export function validateChoice(choice, state, actions, consentState) {
  const refuse = (reason) => ({ ok: false, reason });
  const action = actions.find((entry) => entry.id === choice.action_id);
  if (!action) return refuse("not_whitelisted"); // guard:not_whitelisted
  if (action.drive === "i2c_write" && !consentState.selected) return refuse("i2c_write_unselected"); // guard:i2c_write_unselected
  if (action.drive !== "none" && !(action.consent === "candidate" && consentState.boards.includes(choice.board))) return refuse("no_consent"); // guard:no_consent
  const entries = aiView(state).ledger, open = reopenable(entries);
  for (const id of choice.reopen ?? []) {
    if (!entries.some((entry) => entry.id === id)) return refuse("reopen_unknown"); // guard:reopen_unknown
    if (!open.includes(id)) return refuse("reopen_hard"); // guard:reopen_hard
  }
  return { ok: true, reason: null };
}
