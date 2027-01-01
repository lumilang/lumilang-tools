/* Format 0 to format 1. Frozen: frozen.json holds this file's hash; a fault found later is repaired by a later step, never here.
 *
 * Format 0 is what was written before LumiLang went public: the first key is `facet`, and a value is an object: `{"$": "temp"}` reads a
 * key, `{"expr": "a + b"}` calculates, `eq` to `le` compare, `then`/`else` pick, `step` and `digits` format, a text is a list of parts.
 * Format 1 writes all of these as a string with the expression in braces. What format 1 still reads as an object stays as it is: a `$`
 * that a control writes back or a list reads, and a `$` or `expr` with a range (`min`, `max`) or an `ease`.
 * Format 0 also writes the words of the language with `_` (`fill_color`, `surface_2`), format 1 with `-`. Names an author chose keep theirs.
 * What a control is bound to (`bind`) and what a watched `change` names are objects in both formats.
 *
 * It imports nothing, so a change elsewhere cannot change what it does. @req FMT-29 */
const COMPARE = new Map([["eq", "=="], ["ne", "!="], ["gt", ">"], ["lt", "<"], ["ge", ">="], ["le", "<="]]);
const KEPT = new Set(["min", "max", "ease"]);
const REFERENCES = new Set(["value", "checked", "src", "binding", "each", "emit", "selected"]);
const OBJECTS = new Set(["bind", "change"]);   // objects in format 1 too, whatever they hold
const VALUE_ROOTS = new Set(["root", "components", "layers", "classes", "on"]);   // where a document holds values; the rest is names and data
const NAME = /^[A-Za-z_./][A-Za-z0-9_.]*$/, NAME_MAX = 63, TEXT_PARTS = 8;

/* The words of the language that hold a `-` in format 1: keys, and what stands under which key. */
const KEYS = new Map((
  "arc-color arc-knob arc-mode arc-width background-color background-opacity border-color border-radius border-width " +
  "drag-cancel drag-end fill-alpha fill-angle fill-blur fill-color fill-count fill-dither fill-glow fill-glow-at " +
  "fill-grain fill-jitter fill-level fill-pattern fill-pitch fill-rule fill-seed gradient-direction gradient-shape " +
  "gradient-to gradient-via gradient-via-at hit-items margin-bottom margin-left margin-right margin-top max-angle " +
  "max-height max-length max-lines max-radius max-width min-angle min-height min-length min-radius min-width " +
  "object-position on-face route-gap scale-color scale-labels scale-major-every scale-mode scale-tick-length scale-ticks " +
  "scale-width scroll-snap shadow-blur shadow-color shadow-opacity shadow-spread shadow-x shadow-y stroke-color " +
  "stroke-width text-align text-overflow timing-function touch-action track-color transition-duration transition-property"
).split(" ").map((word) => [word.replaceAll("-", "_"), word]));
const WORDS = new Map([
  ["arc-color background-color border-color color fill-color from gradient-to gradient-via scale-color shadow-color stroke-color tint to track-color", "accent-container on-accent on-accent-container surface-1 surface-2 surface-3"],
  ["direction", "counter-clockwise to-bottom to-left to-right to-top"],
  ["fill-rule", "even-odd non-zero"],
  ["font", "icon-fill"],
  ["gradient-direction", "to-bottom to-right"],
  ["justify", "space-between"],
  ["layers>dismiss", "tap-outside"],
  ["scale-mode", "horizontal-bottom horizontal-top round-inner round-outer vertical-left vertical-right"],
  ["timing-function", "ease-in ease-in-out ease-out step-end"],
  ["transition-property", "background-color background-opacity border-color border-radius stroke-color stroke-width"]
].flatMap(([keys, words]) => keys.split(" ").map((key) => [key, new Map(words.split(" ").map((word) => [word.replaceAll("-", "_"), word]))])));
/** Objects whose members an author named. */
const NAMED = new Set(["classes", "components", "globals", "binding", "set", "ramps", "pushed", "params", "state", "store"]);
const PLACED = new Set(["min_width", "min_height", "max_width", "max_height"]);   // the keys of the language an instance of a component takes

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const has = (v, key) => Object.hasOwn(v, key);
const isOld = (v) => isObject(v) && !has(v, "type") && has(v, "$") !== has(v, "expr");
/** A list of picks of which one holds at most: one key, each with a value of its own. */
const isChain = (v) => Array.isArray(v) && v.length > 0 && v.every((old) => isOld(old) && Object.keys(old).sort().join() === "$,eq,then" && old.$ === v[0].$) &&
  new Set(v.map((old) => old.eq)).size === v.length;
const isPick = (v) => has(v, "then") || has(v, "else");
const isNote = (key) => key.startsWith("_");
const keysOf = (v) => Object.keys(v).filter((key) => !isNote(key));

/** Thrown inside for a form that has no value string; the place is reported. */
class NoForm extends Error {}

/** Whether format 1 still reads this object under `key` (in an object under `parent`). */
function stays(old, key, parent) {
  if (OBJECTS.has(key)) return true;
  const keys = keysOf(old);
  if (keys.some((k) => COMPARE.has(k)) || isPick(old)) return false;
  return keys.some((k) => KEPT.has(k)) || (has(old, "$") && (REFERENCES.has(key) || parent === "binding"));
}

const quoted = (text) => `'${text.replaceAll("\\", "\\\\").replaceAll("'", "\\'").replaceAll("{", "\\{")}'`;

/** What stands right of a compare or in a branch. */
function operand(v) {
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "number") {
    const text = String(v);
    if (text.includes("e")) throw new NoForm(`the number ${text} cannot be written out`);
    return text;
  }
  if (typeof v === "string") return quoted(v);
  if (isOld(v)) return `(${isPick(v) ? pick(v) : condition(v).text})`;
  if (isChain(v)) return v.reduceRight((rest, old) => `(${condition(old).text} ? ${operand(old.then)} : ${rest})`, "''");
  if (isObject(v) && Object.keys(v).length === 1 && typeof v.param === "string") return v.param;
  throw new NoForm("a branch or a compared value is no number, text or value");
}

/** The expression an old form reads; `simple` when it is one key. */
function source(old) {
  const simple = has(old, "$"), text = simple ? old.$ : old.expr;
  if (typeof text !== "string" || !text.trim()) throw new NoForm("it names no key and no expression");
  if (simple) {
    if (!NAME.test(text) || text.length > NAME_MAX || text === "i" || text === "total") throw new NoForm(`an expression cannot name the key \`${text}\``);
    return { text, simple };
  }
  if (/[{']/.test(text)) throw new NoForm("its expression holds a brace or a quote");
  return { text: text.replace(/(?<![\w.])tick(?![\w.(])/g, "g.uptime"), simple };
}

function condition(old) {
  const { text, simple } = source(old), compares = [...COMPARE.keys()].filter((k) => has(old, k));
  if (compares.length > 1) throw new NoForm("it holds two compares");
  if (!compares.length) return { text, simple };
  return { text: `${simple ? text : `(${text})`} ${COMPARE.get(compares[0])} ${operand(old[compares[0]])}`, simple: false };
}

function pick(old) {
  const { text } = condition(old);
  return `${text.includes("?") ? `(${text})` : text} ? ${operand(old.then ?? "")} : ${operand(old.else ?? "")}`;
}

/** The decimals a `step` shows: the first of up to six that leaves it whole. */
function decimals(step) {
  if (typeof step !== "number" || step <= 0) return null;
  for (let n = 0; n < 7; n++) {
    const scaled = step * 10 ** n;
    if (Math.abs(scaled - Math.round(scaled)) <= 1e-9 * Math.max(scaled, 1)) return n;
  }
  return 6;
}

/** One old form as the expression between the braces. */
function expression(old) {
  const unknown = keysOf(old).filter((k) => !["$", "expr", "step", "digits", "then", "else"].includes(k) && !COMPARE.has(k));
  if (unknown.length) throw new NoForm(`a value has no form for ${unknown.map((k) => `\`${k}\``).join(", ")}`);
  if (isPick(old)) return pick(old);
  let { text } = condition(old);
  const places = decimals(old.step);
  if (places !== null) text = `fixed(${text}, ${places})`;
  if (Number.isInteger(old.digits) && old.digits > 0) text = `pad(${text}, ${old.digits})`;
  return text;
}

/** A text list as one text with values in braces. */
function template(parts) {
  if (parts.length > TEXT_PARTS) throw new NoForm(`a text of ${parts.length} parts; ${TEXT_PARTS} is the most`);
  return parts.map((part) => {
    if (typeof part === "string") return part.replaceAll("\\", "\\\\").replaceAll("{", "\\{");
    if (!isOld(part)) throw new NoForm("a part of the text is no text and no value");
    return `{${expression(Object.fromEntries(Object.entries(part).filter(([k]) => !KEPT.has(k))))}}`;
  }).join("");
}

/** `v` under `key` with every old form rewritten; `left` takes each place that has no form in format 1. */
function walk(v, key, parent, path, left) {
  const attempt = (write) => {
    try { return write(); } catch (why) {
      if (!(why instanceof NoForm)) throw why;
      left.push({ path, why: why.message });
      return v;
    }
  };
  if (Array.isArray(v)) {
    if (key === "text" && v.some(isOld)) return attempt(() => template(v));
    return v.map((item, n) => walk(item, key, null, [...path, n], left));
  }
  if (!isObject(v)) return v;
  const members = (entries, holder) => Object.fromEntries(entries.map(([k, m]) => [k, isNote(k) ? m : walk(m, k, holder, [...path, k], left)]));
  if (key === "while" && isOld(v) && !has(v, "state")) {   // a look's condition moves into `state`
    return attempt(() => {
      const isCondition = (k) => k === "$" || k === "expr" || COMPARE.has(k);
      const old = Object.fromEntries(Object.entries(v).filter(([k]) => isCondition(k)));
      return { state: `{${condition(old).text}}`, ...members(Object.entries(v).filter(([k]) => !isCondition(k)), "while") };
    });
  }
  if (isOld(v) && !stays(v, key, parent)) return attempt(() => `{${expression(v)}}`);
  return members(Object.entries(v), key);
}

/** The words an author may write under `key` (in an object under `parent`), or none. */
const wordsUnder = (key, parent) => WORDS.get(`${parent}>${key}`) ?? WORDS.get(key);

/** For each component the words its parameters stand for: a parameter used as a colour takes a colour. */
function parameterWords(components) {
  const all = new Map();
  for (const [name, component] of Object.entries(isObject(components) ? components : {})) {
    const words = new Map();
    const find = (v, key) => {
      if (Array.isArray(v)) v.forEach((item) => find(item, key));
      else if (isObject(v) && typeof v.param === "string") { if (wordsUnder(key)) words.set(v.param, wordsUnder(key)); }
      else if (isObject(v)) for (const [k, m] of Object.entries(v)) find(m, k === "then" || k === "else" ? key : KEYS.get(k) ?? k);
    };
    find(component, null);
    all.set(name, words);
  }
  return all;
}

/** `v` under `key` with every word of the language in its format 1 spelling. `names`: what parameterWords() found. */
function respell(v, key, parent, names, words = wordsUnder(key, parent)) {
  if (typeof v === "string") return words?.get(v) ?? v;
  if (Array.isArray(v)) return v.map((item) => respell(item, key, parent, names, words));
  if (!isObject(v)) return v;
  const named = NAMED.has(key), parameters = typeof v.type !== "string" ? undefined : names.get(v.type) ?? (v.type.includes(".") ? new Map() : undefined);   // `ha.tile` is a library's
  return Object.fromEntries(Object.entries(v).map(([k, m]) => {
    if (isNote(k)) return [k, m];
    if (k === "then" || k === "else") return [k, respell(m, key, parent, names, words)];   // a branch stands where the pick stands
    const spelled = named || (parameters && !PLACED.has(k)) ? k : KEYS.get(k) ?? k;
    const to = spelled !== k && has(v, spelled) ? k : spelled;
    return [to, parameters?.has(k) ? respell(m, null, null, names, parameters.get(k)) : respell(m, named || (parameters && to === k && k !== "children") ? null : to, key, names)];
  }));
}

/** The document's `components`: a parameter's default is a word where the parameter stands for one. */
function respellComponents(components, names) {
  if (!isObject(components)) return components;
  return Object.fromEntries(Object.entries(components).map(([name, component]) => {
    if (isNote(name) || !isObject(component) || !isObject(component.params)) return [name, isNote(name) ? component : respell(component, null, "components", names)];
    const own = names.get(name), params = Object.fromEntries(Object.entries(component.params).map(([p, value]) => [p, respell(value, null, null, names, own.get(p))]));
    return [name, { ...respell({ ...component, params: null }, null, "components", names), params }];
  }));
}

/** The member `k` of the document with its words respelled. */
const respelled = (k, m, names) => (k === "components" ? respellComponents(m, names) : respell(m, k, null, names));

/** Whether `document` is in format 0: its first key, or a value or a word format 1 does not read (people and AIs wrote those under `"lumilang": 1` too). */
export function reads(document) {
  if (has(document, "facet") && !has(document, "lumilang")) return document.facet === 1;
  if (document.lumilang !== 1) return false;
  const old = (v, key, parent) => {
    if (Array.isArray(v)) return (key === "text" && v.some(isOld)) || v.some((item) => old(item, key, null));
    if (!isObject(v)) return false;
    if (isOld(v) && !stays(v, key, parent)) return true;
    return Object.entries(v).some(([k, m]) => !isNote(k) && old(m, k, key));
  };
  const names = parameterWords(document.components);
  return Object.entries(document).some(([k, m]) => VALUE_ROOTS.has(k) && (old(m, k, null) || JSON.stringify(respelled(k, m, names)) !== JSON.stringify(m)));
}

/** The document in format 1. What cannot be written in it is added to `left` as {path, why}. */
export function convert(document, left) {
  const named = has(document, "facet") && !has(document, "lumilang"), names = parameterWords(document.components);
  return Object.fromEntries(Object.entries(document).map(([k, m]) =>
    named && k === "facet" ? ["lumilang", 1] : [k, VALUE_ROOTS.has(k) ? walk(respelled(k, m, names), k, null, [k], left) : m]));
}
