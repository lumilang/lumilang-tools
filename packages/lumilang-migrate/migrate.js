/* Opens a design of any older format: one step for each format, run one after the other. Every step is kept for ever and none is
 * changed after its release (frozen.json, test/frozen.test.js). The design handed in is never changed. @req FMT-29 */
import * as step0 from "./steps/0-to-1.js";

/** STEPS[n] takes format n to n + 1. A new format adds one at the end. */
export const STEPS = Object.freeze([step0]);
const DEEPEST = 200;   // nested objects and lists; a step calls itself once a level

/** `code`: "no-format", "newer", "too-deep" or "no-form", with `places` [{pointer, why}] for the last. */
export class MigrationError extends Error {
  constructor(code, message, places = []) {
    super(message);
    this.name = "MigrationError";
    this.code = code;
    this.places = places;
  }
}

function deeperThan(value, limit) {
  let level = [value];
  for (let depth = 0; level.length; depth++) {
    if (depth > limit) return true;
    level = level.flatMap((v) => Object.values(v)).filter((v) => v !== null && typeof v === "object");
  }
  return false;
}

/** The format a design is written in. */
export function formatOf(document, steps = STEPS) {
  const isDocument = document !== null && typeof document === "object" && !Array.isArray(document);
  const said = isDocument ? Object.hasOwn(document, "lumilang") ? document.lumilang : document.facet : undefined;
  if (!Number.isInteger(said) || said < 1) {
    throw new MigrationError("no-format", "This is no LumiLang design: it does not start with \"lumilang\" and a format number.");
  }
  if (deeperThan(document, DEEPEST)) throw new MigrationError("too-deep", `This design is nested more than ${DEEPEST} levels deep, so it cannot be opened.`);
  for (let n = 0; n < steps.length; n++) if (steps[n].reads(document)) return n;
  if (!Object.hasOwn(document, "lumilang")) throw new MigrationError("no-format", "This is no LumiLang design: `facet` was only ever 1.");
  return said;
}

const pointerOf = (path) => path.map((part) => `/${String(part).replaceAll("~", "~0").replaceAll("/", "~1")}`).join("");

/** `document` in the newest format (or format `to`), as {document, from, to, unsure}: `unsure` [{pointer, why}] names
 * each value that could mean two things and was left as it is. Throws a MigrationError whose message is meant for people. */
export function migrate(document, { steps = STEPS, to = steps.length } = {}) {
  const from = formatOf(document, steps);
  if (from > to) throw new MigrationError("newer", `This design needs a newer LumiLang: it is written in format ${from}, and this one reads up to format ${to}. Update LumiLang, then open it again.`);
  let now = document;
  const unsure = [];
  for (let n = from; n < to; n++) {
    const left = [];
    const open = [];
    now = steps[n].convert(now, left, open);
    unsure.push(...open.map(({ path, why }) => ({ pointer: pointerOf(path), why })));
    if (left.length) {
      const places = left.map(({ path, why }) => ({ pointer: pointerOf(path), why }));
      throw new MigrationError("no-form", `This design is in the old format ${n}, and ${places.length === 1 ? "one value" : `${places.length} values`} cannot be taken over. The first is at ${places[0].pointer}: ${places[0].why}.`, places);
    }
  }
  return { document: now, from, to: Math.max(from, to), unsure };
}
