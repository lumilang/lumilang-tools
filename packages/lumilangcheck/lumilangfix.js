/* `lumilangcheck --fix`: the findings' safe fixes, applied to a document until none is left. A safe fix is one
 * that cannot alter what the author meant (a kebab-case key written in snake_case, "20px" as 20); every
 * other fix is offered as `fix_ops` and left to a person or a tool. Deterministic: the same document gives
 * the same result, and a fixed document gives itself back. A fix whose place an earlier one moved fails to apply and is found again on the next pass. */
import { check } from "./lumilangcheck.js";
import { applyInPlace, segmentsOf } from "./fixops.js";
import { withWork } from "./work.js";

const MAX_PASSES = 20;

/* Findings by their first operation's place, deepest and furthest along a list first; list indexes compare as numbers. */
function lastPlaceFirst(one, other) {
  const [left, right] = [one, other].map((finding) => segmentsOf(finding.fix_ops[0].path));
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    if (left[index] === right[index]) continue;
    const numeric = /^\d+$/.test(left[index]) && /^\d+$/.test(right[index]);
    return numeric ? Number(right[index]) - Number(left[index]) : right[index] < left[index] ? -1 : 1;
  }
  return right.length - left.length;
}

/** `{ doc, changes, rest }`: `doc` with every safe fix applied; `changes` each `{ rule, code?, where, message, fix_ops }`; `rest` the findings left. */
export function fixDocument(doc, opts = {}) {
  return withWork((work) => mend(doc, opts, work));
}

function mend(doc, opts, work) {
  let current = doc;
  const changes = [];
  const seen = new Set();
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const findings = check(current, opts);
    if (work.over) return { doc: current, changes, rest: findings };   // no pass after one that did not get through
    let applied = 0;
    /* Last place first: a fix that takes an element out of a list then moves no pointer a later fix of the pass still needs. */
    const safe = findings.filter((f) => f.fix_safe === true && f.fix_ops?.length).sort(lastPlaceFirst).map((f) => ({ ...f, fix_ops: structuredClone(f.fix_ops) }));   // a fix may hold a piece of `current`
    if (safe.length && current === doc) current = structuredClone(doc);   // the one copy every fix works on; `doc` stays as it is
    for (const finding of safe) {
      if (applyInPlace(current, finding.fix_ops) === null) continue;
      applied++;
      changes.push({ rule: finding.rule, ...(finding.data?.code ? { code: finding.data.code } : {}), where: finding.where, message: finding.message, fix_ops: finding.fix_ops });
    }
    const state = JSON.stringify(current);
    if (!applied || seen.has(state)) return { doc: current, changes, rest: findings };
    seen.add(state);
  }
  return { doc: current, changes, rest: check(current, opts) };
}

/** `text` re-serialised with its indent, its line ending and its final newline; other layout (a short object written on one line) is not kept. */
export function writeLike(text, doc) {
  const indent = /\n([ \t]+)["{\[\d\-tfn]/.exec(text);   // the first indented line, whatever it starts with
  const body = JSON.stringify(doc, null, indent ? indent[1] : undefined).replace(/\n/g, text.includes("\r\n") ? "\r\n" : "\n");
  return /\r?\n$/.test(text) ? `${body}${text.endsWith("\r\n") ? "\r\n" : "\n"}` : body;
}
