/* How much work one check may be, in steps and not in time, so the same document has the same answer on every machine. What every check is made of counts
 * its steps with `spend()`: the schema library, the walks over the tree, the lookups of a path, the comparisons of a word with the known ones, and each
 * finding. Past the limit it throws `TooInvolved`, which the check turns into the findings it has so far and one that says it did not get through. */

/** Fifteen times the most involved real design there is: 66,000 steps, at 600 KB. */
export const MAX_WORK = 1_000_000;

/** Thrown where the limit is reached, and again at each step after it. */
export class TooInvolved extends Error {}

/* A check never waits for anything, so one at a time counts. */
let now = null;

/** Counts `steps` of the work going on. */
export function spend(steps = 1) {
  if (now && (now.steps += steps) > now.limit) { now.over = true; throw new TooInvolved("the document is too involved to check whole"); }
}

/** Whether the work going on has reached its limit. */
export const isOver = () => now?.over === true;

/** Lets a check that ran out place the findings it has: a tenth of the limit, once. */
export function finishUp() {
  if (now && !now.finishing) { now.finishing = true; now.limit = now.steps + now.limit / 10; }
}

/** Runs `run(work)` under one limit. Inside another it is part of that one. `work.over` says whether the limit was reached, `work.steps` how much it was. */
export function withWork(run, limit = MAX_WORK) {
  if (now) return run(now);
  now = { steps: 0, limit, over: false, finishing: false };
  try { return run(now); } finally { now = null; }
}
