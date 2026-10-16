// The server's judge of a touch/1 record (SRV-74, SRV-75): pass, fail or unclear from where, when and how long the glass was
// touched, never from a verdict the probe states. No dependencies, nothing Node-specific; python/board_touch.py is its twin,
// both held to vectors/touch_judge.json. @req SRV-74 @req SRV-75

import { touchMap } from "./setup.js";

export const JUDGE_VERSION = "touch-judge/1";
/** Starting values, tuned on replayed DEV sessions (SRV-74). */
export const LIMITS = Object.freeze({
  TUPLES_MAX: 12, MARKS_MIN: 4, MARKS_MAX: 5, MARGIN_MIN_PX: 12, REACTION_MIN_MS: 150, HOLD_MIN_MS: 30, HOLD_MAX_MS: 10000,
  TRAVEL_PX_PER_MS: 6, SPAN_SLACK_MS: 2000, GAP_SLACK_MS: 1500, SAME_TAPS: 3, EXACT_PX: 1, RAW_SPAN_MIN: 400, CENTRE_REACH_TARGETS: 2,
});
export const FLAGS = Object.freeze(["replayed_nonce", "clock_regress", "clock_mismatch", "too_fast", "duplicate_point", "zero_variance", "shape"]);
const TRANSFORMS = [1, 2, 3, 4, 5, 6, 7].map((bits) => ({ swap_xy: (bits & 4) > 0, mirror_x: (bits & 2) > 0, mirror_y: (bits & 1) > 0 }));
// A tuple is [shown, down, up, raw_x, raw_y, x, y, pressure, mark, hit]; -1 is unknown and the probe's own hit is never read.
const SHOWN = 0, DOWN = 1, UP = 2, RAW_X = 3, RAW_Y = 4, POINT_X = 5, POINT_Y = 6, MARK = 8;

const isInt = (value) => typeof value === "number" && Number.isInteger(value);
const intIn = (value, low, high) => isInt(value) && value >= low && value <= high;
const isList = (value) => Array.isArray(value);
const minOf = (list) => Math.min(...list);
const maxOf = (list) => Math.max(...list);
const largestGroup = (keys) => {
  const counts = new Map();
  for (const key of keys.map((parts) => parts.join())) counts.set(key, (counts.get(key) ?? 0) + 1);
  return maxOf([0, ...counts.values()]);
};

function malformedMarks(record) {
  const { marks } = record;
  if (!isList(marks) || marks.length < LIMITS.MARKS_MIN || marks.length > LIMITS.MARKS_MAX) return "marks";
  return marks.every((mark) => isList(mark) && mark.length === 2 && mark.every((value) => intIn(value, 0, 4096))) ? null : "marks";
}

function malformedTuples(record) {
  const tuples = record.ev;
  if (!isList(tuples) || tuples.length > LIMITS.TUPLES_MAX) return "ev";
  for (const tap of tuples) {
    if (!isList(tap) || tap.length !== 10 || !tap.slice(0, 8).every((value) => intIn(value, -1, 65535))) return "ev";
    if (!intIn(tap[MARK], 0, record.marks.length - 1) || !intIn(tap[9], 0, 1)) return "ev";
  }
  return null;
}

/** The first field that is not what touch/1 allows, or null. */
function malformed(record) {
  if (typeof record.nonce !== "string" || record.nonce.length < 1 || record.nonce.length > 64) return "nonce";
  if (record.bus !== "i2c" && record.bus !== "spi") return "bus";
  for (const [key, high] of [["w", 4096], ["h", 4096], ["target", 1024]]) if (!intIn(record[key], 1, high)) return key;
  return malformedMarks(record) ?? malformedTuples(record);
}

const quadrant = (width, height, x, y) => (y * 2 < height ? (x * 2 < width ? 0 : 1) : (x * 2 < width ? 3 : 2));

/** hit inside the target box grown by the margin; near in the mark's quadrant (2 targets around a central mark); else miss. */
function markState(record, mark, x, y) {
  const { target, w: width, h: height } = record;
  const reach = Math.trunc(target / 2) + Math.max(LIMITS.MARGIN_MIN_PX, Math.trunc(target / 4));
  const distance = Math.max(Math.abs(x - mark[0]), Math.abs(y - mark[1]));
  if (distance <= reach) return "hit";
  if (Math.abs(mark[0] * 2 - width) < target && Math.abs(mark[1] * 2 - height) < target) return distance <= LIMITS.CENTRE_REACH_TARGETS * target ? "near" : "miss";
  return quadrant(width, height, x, y) === quadrant(width, height, mark[0], mark[1]) ? "near" : "miss";
}

const transformName = (transform) => ["swap_xy", "mirror_x", "mirror_y"].filter((name) => transform[name]).join("+");

/** The one swap or mirror, applied to the mapped points, that puts every tapped mark in its box; null if none or several. */
function explainingTransform(record, answers) {
  if (answers.length < 2) return null;
  const fits = (transform) => answers.every(([mark, tap]) => {
    const moved = touchMap(transform, record.w, record.h, { x: tap[POINT_X], y: tap[POINT_Y] });
    return markState(record, record.marks[mark], moved.x, moved.y) === "hit";
  });
  const found = TRANSFORMS.filter(fits);
  return found.length === 1 ? found[0] : null;
}

function identityFlags(record, context) {
  const out = [];
  if (context.nonce_used === true) out.push(["replayed_nonce", "replayed_nonce:used"]);
  if (typeof context.nonce === "string" && context.nonce !== record.nonce) out.push(["replayed_nonce", "replayed_nonce:wrong_step"]);
  return out;
}

function timingFlags(tuples, timed) {
  const out = [];
  timed.slice(1).forEach((tap, index) => {
    if (tap[SHOWN] < timed[index][SHOWN] || tap[DOWN] < timed[index][UP]) out.push(["clock_regress", "clock_regress:between"]);
  });
  for (const tap of timed) {
    if (tap[DOWN] < tap[SHOWN] || tap[UP] < tap[DOWN]) out.push(["clock_regress", "clock_regress:within"]);
    if (tap[DOWN] - tap[SHOWN] < LIMITS.REACTION_MIN_MS) out.push(["too_fast", "too_fast:reaction"]);
    if (tap[UP] - tap[DOWN] >= 0 && tap[UP] - tap[DOWN] < LIMITS.HOLD_MIN_MS) out.push(["too_fast", "too_fast:hold"]);
    if (tap[UP] - tap[DOWN] > LIMITS.HOLD_MAX_MS) out.push(["shape", "hold_long"]);
  }
  tuples.slice(1).forEach((tap, index) => {
    const before = tuples[index];
    if (minOf([before[UP], tap[DOWN], before[POINT_X], before[POINT_Y], tap[POINT_X], tap[POINT_Y]]) < 0 || tap[DOWN] < before[UP]) return;
    const squared = (tap[POINT_X] - before[POINT_X]) ** 2 + (tap[POINT_Y] - before[POINT_Y]) ** 2;
    if ((tap[DOWN] - before[UP]) ** 2 * LIMITS.TRAVEL_PX_PER_MS ** 2 < squared) out.push(["too_fast", "too_fast:travel"]);
  });
  return out;
}

function clockFlags(tuples, span, context) {
  const out = [];
  if (isInt(context.elapsed_ms) && span > context.elapsed_ms + LIMITS.SPAN_SLACK_MS) out.push(["clock_mismatch", "clock_mismatch:server"]);
  const page = context.rx;
  if (!isList(page) || !page.every(isInt)) return out;
  if (page.length !== tuples.length) return [...out, ["clock_mismatch", "clock_mismatch:page_count"]];
  for (let index = 1; index < tuples.length; index++) {
    if (page[index] < page[index - 1]) out.push(["clock_regress", "clock_regress:page"]);
    const probeGap = tuples[index][DOWN] - tuples[index - 1][DOWN];
    if (Math.min(tuples[index][DOWN], tuples[index - 1][DOWN]) >= 0 && Math.abs(probeGap - (page[index] - page[index - 1])) > LIMITS.GAP_SLACK_MS)
      out.push(["clock_mismatch", "clock_mismatch:page"]);
  }
  return out;
}

function syntheticFlags(tuples, timed, offsets) {
  const out = [];
  const raws = tuples.filter((tap) => Math.min(tap[RAW_X], tap[RAW_Y]) >= 0).map((tap) => [tap[RAW_X], tap[RAW_Y]]);
  const points = tuples.filter((tap) => Math.min(tap[POINT_X], tap[POINT_Y]) >= 0).map((tap) => [tap[POINT_X], tap[POINT_Y]]);
  if (Math.max(largestGroup(raws), largestGroup(points)) >= LIMITS.SAME_TAPS) out.push(["duplicate_point", "duplicate_point"]);
  if (largestGroup(timed.map((tap) => [tap[DOWN] - tap[SHOWN], tap[UP] - tap[DOWN]])) >= LIMITS.SAME_TAPS) out.push(["zero_variance", "zero_variance"]);
  const exact = offsets.filter((offset) => Math.max(Math.abs(offset[0]), Math.abs(offset[1])) <= LIMITS.EXACT_PX);
  if (exact.length >= LIMITS.SAME_TAPS) out.push(["shape", "offset_exact"]);
  if (largestGroup(offsets) >= LIMITS.SAME_TAPS) out.push(["shape", "offset_constant"]);
  return out;
}

/** The range of the controller's own readings per axis, or null when the bus gives none. */
function rawSpanOf(tuples) {
  const raws = tuples.filter((tap) => Math.min(tap[RAW_X], tap[RAW_Y]) >= 0);
  if (!raws.length) return null;
  const range = (index) => maxOf(raws.map((raw) => raw[index])) - minOf(raws.map((raw) => raw[index]));
  return { x: range(RAW_X), y: range(RAW_Y), taps: raws.length };
}

/** An SPI panel's readings must travel across the converter's range, which a finger on four corners does. */
function rawFlags(record, rawSpan) {
  const short = rawSpan && record.bus === "spi" && rawSpan.taps >= LIMITS.SAME_TAPS && Math.min(rawSpan.x, rawSpan.y) < LIMITS.RAW_SPAN_MIN;
  return short ? [["shape", "raw_span"]] : [];
}

/** Why the record cannot be judged at all (a legacy line, another version), or null. */
function refusalOf(record) {
  if (record === null || typeof record !== "object" || isList(record) || !("v" in record)) return "legacy_probe";
  return record.v === 1 ? null : "version";
}

/** absent only on the probe's clean scan of the touch pins; a bare claim, taps beside it or an unexpected variant stay unclear. */
function judgeAbsent(record, context) {
  const scan = record.absent;
  const reasons = [];
  if (!(scan !== null && typeof scan === "object" && !isList(scan) && scan.scan === "clean" && intIn(scan.pins, 1, 16))) reasons.push("absent_unproven");
  if (typeof record.nonce !== "string" || !["i2c", "spi", "none"].includes(record.bus)) reasons.push("malformed:absent");
  if (isList(record.ev) ? record.ev.length : record.ev) reasons.push("absent_with_taps");
  if (context.no_touch_variant === false) reasons.push("absent_unexpected");
  const found = typeof record.nonce === "string" ? identityFlags(record, context) : [];
  if (reasons.length || found.length) {
    return { verdict: "unclear", marks: [], reasons: [...reasons, ...found.map(([, reason]) => reason)],
      flags: FLAGS.filter((flag) => found.some(([name]) => name === flag)), features: null, judge: JUDGE_VERSION };
  }
  return { verdict: "absent", marks: [], reasons: [], flags: [], features: { pins: scan.pins }, judge: JUDGE_VERSION };
}

const unclear = (reasons) => ({ verdict: "unclear", marks: [], reasons, flags: [], features: null, judge: JUDGE_VERSION });

/** Flags and doubts keep a set from passing; then a miss fails, and an untapped mark fails only once the owner stopped. */
function verdictOf(kinds, doubts, stopped) {
  if (doubts.length) return ["unclear", []];
  if (kinds.includes("miss")) return ["fail", ["mark_missed"]];
  if (kinds.includes("none")) return stopped ? ["fail", ["stopped"]] : ["unclear", ["incomplete"]];
  return kinds.includes("near") ? ["unclear", ["near_only"]] : ["pass", []];
}

function markStates(record, answers) {
  return record.marks.map((mark, index) => {
    const tap = answers.get(index);
    if (!tap) return { mark: index, state: "none", dx: null, dy: null };
    if (Math.min(tap[POINT_X], tap[POINT_Y]) < 0) return { mark: index, state: "unknown", dx: null, dy: null };
    return { mark: index, state: markState(record, mark, tap[POINT_X], tap[POINT_Y]), dx: tap[POINT_X] - mark[0], dy: tap[POINT_Y] - mark[1] };
  });
}

function markDoubts(record, context) {
  const columns = record.marks.map((mark) => mark[0]), rows = record.marks.map((mark) => mark[1]);
  const out = [];
  if ((maxOf(columns) - minOf(columns)) * 3 < record.w || (maxOf(rows) - minOf(rows)) * 3 < record.h) out.push("marks_clustered");
  if (isList(context.marks) && JSON.stringify(context.marks) !== JSON.stringify(record.marks)) out.push("marks_changed");
  return out;
}

const spread = (list) => (list.length ? [minOf(list), maxOf(list)] : null);

function featuresOf(tuples, timed, kinds, offsets, rawSpan, transform) {
  const reaction = timed.map((tap) => tap[DOWN] - tap[SHOWN]), hold = timed.map((tap) => tap[UP] - tap[DOWN]);
  const reach = offsets.map((offset) => Math.max(Math.abs(offset[0]), Math.abs(offset[1])));
  return {
    taps: tuples.length, hits: kinds.filter((kind) => kind === "hit").length,
    span_ms: timed.length ? maxOf(timed.map((tap) => tap[UP])) - minOf(timed.map((tap) => tap[SHOWN])) : null,
    reaction_ms: spread(reaction), hold_ms: spread(hold), offset_px: reach.length ? maxOf(reach) : null, raw_span: rawSpan, transform,
  };
}

/**
 * touch/1 record + server context -> {verdict: "pass"|"fail"|"unclear"|"absent", marks, reasons, flags, features, judge}.
 * context, all optional: nonce (the step's), nonce_used, elapsed_ms (server clock, step issue to arrival), rx (page arrival
 * ms per tuple), marks (the marks the step drew), stopped (the owner ended the test before every mark),
 * no_touch_variant (false when the board data has no variant without touch, so an absent claim is unexpected).
 * A flag, a legacy line (no `v`), an unknown version or malformed field, an unknown position or time, and near marks only
 * all leave the verdict unclear; reasons are machine ids for the page to word.
 * @param {any} record
 * @param {any} [context]
 */
export function judgeTouch(record, context = null) {
  const given = context !== null && typeof context === "object" && !isList(context) ? context : {};
  const refusal = refusalOf(record);
  if (refusal) return unclear([refusal]);
  if ("absent" in record) return judgeAbsent(record, given);
  const bad = malformed(record);
  if (bad) return unclear([`malformed:${bad}`]);
  const { marks, ev: tuples } = record;
  const doubts = markDoubts(record, given);
  // The last tuple for a mark is its answer, so a retry round replaces a miss.
  const answers = new Map(tuples.map((tap) => [tap[MARK], tap]));
  const states = markStates(record, answers);
  const kinds = states.map((state) => state.state);
  if (kinds.includes("unknown")) doubts.push("position_unknown");
  const timed = tuples.filter((tap) => minOf(tap.slice(SHOWN, UP + 1)) >= 0);
  if (timed.length < tuples.length) doubts.push("timing_missing");
  const span = (timed.length ? maxOf(timed.map((tap) => tap[UP])) : 0) - (timed.length ? minOf(timed.map((tap) => tap[SHOWN])) : 0);
  const located = tuples.filter((tap) => Math.min(tap[POINT_X], tap[POINT_Y]) >= 0);
  const offsets = located.map((tap) => [tap[POINT_X] - marks[tap[MARK]][0], tap[POINT_Y] - marks[tap[MARK]][1]]);
  const rawSpan = rawSpanOf(tuples);
  const found = [...identityFlags(record, given), ...timingFlags(tuples, timed), ...clockFlags(tuples, span, given),
    ...syntheticFlags(tuples, timed, offsets), ...rawFlags(record, rawSpan)];
  const [verdict, reasons] = verdictOf(kinds, [...doubts, ...found.map(([flag]) => flag)], given.stopped === true);
  const tapped = [...answers].filter(([mark]) => ["hit", "near", "miss"].includes(states[mark].state));
  const transform = kinds.includes("miss") ? explainingTransform(record, tapped) : null;
  if (transform) reasons.push(`transform:${transformName(transform)}`);
  return {
    verdict, marks: states, reasons: [...new Set([...doubts, ...found.map(([, reason]) => reason), ...reasons])],
    flags: FLAGS.filter((flag) => found.some(([name]) => name === flag)), features: featuresOf(tuples, timed, kinds, offsets, rawSpan, transform),
    judge: JUDGE_VERSION,
  };
}
