/* A finding's fix as doc_patch operations (RFC 6902: add, replace, remove, move), and the same operations
 * applied to a document, so a tool sends the fix unchanged and `lumilangcheck --fix` makes it. Browser-safe. */

import { spend } from "./work.js";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const escapeSegment = (segment) => String(segment).replace(/~/g, "~0").replace(/\//g, "~1");
const unescapeSegment = (segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~");

/** The JSON pointer of a finding's node path (`root/1/0`, `classes/btn`) plus `property` segments in `doc`, or null where the document has no such place. */
export function pointerOfPath(doc, path, property = []) {
  let value = doc, pointer = "";
  spend();
  const steps = [...String(path ?? "").split("/").filter(Boolean), ...property];
  for (const [index, step] of steps.entries()) {
    const inPath = index < steps.length - property.length;
    if (Array.isArray(value)) {
      value = value[step];
      pointer += `/${step}`;
    } else if (isObject(value)) {
      if (inPath && /^\d+$/.test(String(step)) && Array.isArray(value.children)) {
        value = value.children[step];
        pointer += `/children/${step}`;
      } else {
        value = value[step];
        pointer += `/${escapeSegment(step)}`;
      }
    } else return null;
    if (value === undefined) return null;
  }
  return pointer;
}

/** The decoded segments of a JSON pointer, with or without the leading `#` a schema error's pointer has. */
export const segmentsOf = (pointer) => (spend(), pointer.replace(/^#/, "").split("/").slice(1).map(unescapeSegment));

/** The value at a JSON pointer in `doc`, or undefined. */
export const valueAtPointer = (doc, pointer) => segmentsOf(pointer).reduce((value, segment) => (value == null ? undefined : value[segment]), doc);

/** The property a pointer ends in: its last segment that is not a list index. */
export const propertyOf = (pointer) => segmentsOf(pointer).filter((segment) => !/^\d+$/.test(segment)).at(-1) ?? "";

/** The JSON pointer of decoded segments. */
export const pointerOf = (segments) => segments.map((segment) => `/${escapeSegment(segment)}`).join("");

/** The container at `segments` minus its last, and that last segment; null where a step is missing. */
function holderOf(doc, segments) {
  let value = doc;
  for (const segment of segments.slice(0, -1)) {
    if (value === null || typeof value !== "object" || !(segment in value)) return null;
    value = value[segment];
  }
  return value !== null && typeof value === "object" ? { holder: value, last: segments.at(-1) } : null;
}

/** The holders an operation reads and writes in `doc`, or null when it does not apply: nothing is changed. */
function placesOf(doc, operation) {
  const target = holderOf(doc, segmentsOf(operation.path));
  if (!target) return null;
  const { holder, last } = target;
  const present = Array.isArray(holder) ? /^\d+$/.test(last) && Number(last) < holder.length : last in holder;
  if (operation.op === "replace") return present ? { target } : null;
  if (operation.op === "add") return Array.isArray(holder) || last in holder ? null : { target };
  if (operation.op === "remove") return present ? { target } : null;
  if (operation.op !== "move") return null;
  const from = holderOf(doc, segmentsOf(operation.from));
  return !from || Array.isArray(from.holder) || Array.isArray(holder) || !(from.last in from.holder) || last in holder ? null : { target, from };
}

/** Whether `operation` applies to `doc` as it stands, without copying it. */
const canApply = (doc, operation) => placesOf(doc, operation) !== null;

/** Does `operation` at its `places`. */
function perform(operation, { target: { holder, last }, from }) {
  if (operation.op === "remove") { if (Array.isArray(holder)) holder.splice(Number(last), 1); else delete holder[last]; }
  else if (operation.op === "move") {
    const moved = from.holder[from.last];
    delete from.holder[from.last];
    holder[last] = moved;
  } else holder[last] = structuredClone(operation.value);
}

/** `doc` with the objects and lists on the way to the last of `segments` copied, each one level deep and each once: `own` holds the copies. The rest is shared with `doc`. */
function copyDownTo(doc, segments, own) {
  const mine = (value) => {
    if (own.has(value)) return value;
    const copy = Array.isArray(value) ? value.slice() : { ...value };
    own.add(copy);
    return copy;
  };
  const copy = mine(doc);
  let holder = copy;
  for (const segment of segments.slice(0, -1)) holder = holder[segment] = mine(holder[segment]);
  return copy;
}

/** `doc` with every operation applied in order, or null if one does not apply. Nothing is changed in `doc` itself; it shares with the result what no operation touches. */
export function applyOperations(doc, operations) {
  const own = new Set();
  let current = doc;
  for (const operation of operations) {
    if (!canApply(current, operation)) return null;
    current = copyDownTo(current, segmentsOf(operation.path), own);
    if (operation.op === "move") current = copyDownTo(current, segmentsOf(operation.from), own);
    perform(operation, placesOf(current, operation));
  }
  return current;
}

/** `doc` with one operation applied, or null when it does not apply (nothing is changed in `doc` itself). */
export const applyOperation = (doc, operation) => applyOperations(doc, [operation]);

/** What takes `operation` back once it is done. Only a key taken out of an object needs a copy, of that one object: put back alone it would come last. */
function undoOf(operation, { target: { holder, last }, from }) {
  const value = holder[last];
  const putBack = (object) => {
    const entries = Object.entries(object);
    return () => { for (const key of Object.keys(object)) delete object[key]; for (const [key, each] of entries) object[key] = each; };
  };
  if (operation.op === "add") return () => { delete holder[last]; };
  if (operation.op === "replace") return () => { holder[last] = value; };
  if (operation.op === "remove") return Array.isArray(holder) ? () => { holder.splice(Number(last), 0, value); } : putBack(holder);
  const back = putBack(from.holder);
  return () => { delete holder[last]; back(); };
}

/** Applies every operation to `doc` itself, all or none. Answers what takes several back, or null where one does not apply. */
export function applyInPlace(doc, operations) {
  const undo = [];
  const takeBack = () => { while (undo.length) undo.pop()(); };
  for (const operation of operations) {
    const places = placesOf(doc, operation);
    if (!places) { takeBack(); return null; }
    if (operations.length > 1) undo.push(undoOf(operation, places));   // one alone applies or does not
    perform(operation, places);
  }
  return takeBack;
}

/**
 * Findings with `fix_ops` that apply to `doc` kept as they are, the rest without it: a fix for another
 * document (a component expanded, a library inlined) must not reach a tool as if it were for this one.
 */
export function keepApplicable(doc, findings) {
  let trial = null;   // one copy, on which a fix of several operations is tried and taken back
  const canDo = (operations) => {
    if (operations.length === 1) return canApply(doc, operations[0]);
    const takeBack = applyInPlace(trial ??= structuredClone(doc), operations);
    takeBack?.();
    return takeBack !== null;
  };
  return findings.map((finding) => {
    if (!finding.fix_ops) return finding;
    const applies = canDo(finding.fix_ops);
    if (applies) return finding;
    const rest = { ...finding };
    delete rest.fix_ops;
    delete rest.fix_safe;
    return rest;
  });
}
