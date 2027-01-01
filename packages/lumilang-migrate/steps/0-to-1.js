/* Format 0 to format 1. Frozen: frozen.json holds this file's hash; a fault found later is repaired by a later step, never here.
 *
 * Format 0 is what was written before LumiLang went public: the first key is `facet`, and a value is an object: `{"$": "temp"}` reads a
 * key, `{"expr": "a + b"}` calculates, `eq` to `le` compare, `then`/`else` pick, `step` and `digits` format, a text is a list of parts.
 * Format 1 writes all of these as a string with the expression in braces. What format 1 still reads as an object stays as it is: a `$`
 * that a control writes back or a list reads, `bind`, a watched `change`, and a `$` or `expr` with a range (`min`, `max`) or an `ease`.
 * Format 0 also writes the words of the language with `_` (`fill_color`, `surface_2`), format 1 with `-`.
 *
 * A value is converted by the place it ends up in, never by a name alone: names an author chose (state keys, bindings, classes,
 * components, parameters) keep their spelling, and what is handed to a component's parameter is converted as the places where the
 * component uses that parameter ask for. Where they ask for different forms, or nobody can tell, the value stays and is named in `unsure`.
 *
 * It imports nothing, so a change elsewhere cannot change what it does. @req FMT-29 */
const COMPARE = new Map([["eq", "=="], ["ne", "!="], ["gt", ">"], ["lt", "<"], ["ge", ">="], ["le", "<="]]);
const KEPT = new Set(["min", "max", "ease"]);
const REFERENCES = new Set(["value", "checked", "src", "each", "emit", "selected"]);   // where a control writes back or a list reads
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
  ["arc-color background-color border-color color fill-color gradient-to gradient-via scale-color shadow-color stroke-color tint track-color " +
    "arc-color>from background-color>from border-color>from color>from tint>from track-color>from arc-color>to background-color>to border-color>to color>to tint>to track-color>to", "accent-container on-accent on-accent-container surface-1 surface-2 surface-3"],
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
const NAMED = new Set(["when", "classes", "components", "globals", "binding", "set", "ramps", "pushed", "params", "state", "store"]);
/** What places an instance of a component; its other keys are parameters. */
const PLACED = new Set(["type", "id", "at", "width", "height", "min-width", "min-height", "max-width", "max-height", "grow", "span", "hidden", "when", "children"]);

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const has = (v, key) => Object.hasOwn(v, key);
const isOld = (v) => isObject(v) && !has(v, "type") && has(v, "$") !== has(v, "expr");
const isParameter = (v) => isObject(v) && Object.keys(v).length === 1 && typeof v.param === "string";
const isPick = (v) => has(v, "then") || has(v, "else");
/** A list of picks of which one holds at most: one key, each with a value of its own. */
const isChain = (v) => Array.isArray(v) && v.length > 0 && v.every((old) => isOld(old) && Object.keys(old).sort().join() === "$,eq,then" && old.$ === v[0].$) &&
  new Set(v.map((old) => old.eq)).size === v.length;
const isNote = (key) => key.startsWith("_");
const keysOf = (v) => Object.keys(v).filter((key) => !isNote(key));

/** Thrown inside for a form that has no value string; the place is reported. */
class NoForm extends Error {}
/** Thrown inside for a value that could mean two things; it stays, and the place is named. */
class Unsure extends Error {}

/* ---- Places. A place is {key, parent}: the key of the language a value stands under, in the object under the key `parent`. `key` is
 * null where an author chose the name. `picked`: in the branch of a pick. `passed`: through a component's parameter, where format 1 writes
 * a key as "{lamp}" also for a control that writes it back: the reader makes it a key again where the component uses it. ---- */
const wordsAt = ({ key, parent }) => (key === null ? undefined : WORDS.get(`${parent}>${key}`) ?? WORDS.get(key));
const isWatched = ({ key, parent }) => key === "bind" || (key === "change" && parent === "on");

/** The kind of a place: places of one kind ask for the same form. */
function kindOf(place) {
  const { key, parent, picked, passed } = place;
  if (wordsAt(place)) return `words ${WORDS.has(`${parent}>${key}`) ? `${parent}>${key}` : key}`;
  if (picked || (passed && REFERENCES.has(key))) return "plain";
  if (key === null) return !passed && parent === "binding" ? "binding entry" : "plain";
  if (isWatched(place)) return "watched";
  if (REFERENCES.has(key)) return "reference";
  return key === "text" || key === "while" || key === "on" || NAMED.has(key) ? key : "plain";
}

/** Whether format 1 still reads the old form `old` as an object in this place. */
function stays(old, place) {
  const keys = keysOf(old);
  if (!place.picked && isWatched(place)) return !place.passed || keys.length > 1;
  if (keys.some((k) => COMPARE.has(k)) || isPick(old)) return false;
  const reference = !place.picked && !place.passed && (place.key === null ? place.parent === "binding" : REFERENCES.has(place.key));
  return keys.some((k) => KEPT.has(k)) || (has(old, "$") && reference);
}

/** The members of `v` in `place`: [key, its format 1 spelling, its place] and, for a parameter of a component, its places instead. */
function membersOf(v, place, components) {
  if (place.key !== null && NAMED.has(place.key)) return Object.keys(v).map((k) => [k, k, { key: null, parent: place.key }]);
  const component = typeof v.type === "string" ? components.get(v.type) : undefined;
  const isLibrarys = !component && typeof v.type === "string" && v.type.includes(".");   // `ha.tile`: what it does with a parameter is not here
  return Object.keys(v).map((k) => {
    const word = KEYS.get(k) ?? k;
    if (component?.has(k)) return [k, k, null, component.get(k)];
    if (isLibrarys && !PLACED.has(word)) return [k, k, null, ANYWHERE];
    const to = (word !== k && has(v, word)) || (component && !PLACED.has(word)) ? k : word;
    return [k, to, { key: word, parent: place.key }];
  });
}

const PLAIN = { key: null, parent: null };
const ANYWHERE = new Map([PLAIN, { key: "text", parent: null }, { key: "color", parent: null }].map((place) => [kindOf(place), place]));

/** For each component its parameters, and for each of those the places its value ends up in, one for each kind: name -> parameter -> kind -> place. */
function componentsOf(document) {
  const all = new Map(), bodies = Object.entries(isObject(document.components) ? document.components : {}).filter(([name, c]) => !isNote(name) && isObject(c));
  for (const [name, { params }] of bodies) all.set(name, new Map(Object.keys(isObject(params) ? params : {}).map((p) => [p, new Map()])));
  const passed = new Map();   // places of a parameter -> the places of those whose value it also is
  for (const [name, { params, ...body }] of bodies) {
    const own = all.get(name);
    const use = (parameter, place, places) => {
      const to = own.get(parameter);
      if (!to) return;
      if (place) to.set(kindOf({ ...place, passed: true }), { ...place, passed: true });
      else if (passed.has(places)) passed.get(places).add(to);
      else passed.set(places, new Set([to]));
    };
    /* What an expression names: alone it is the value of the place, beside others it is read in the expression and may be the value too. */
    const read = (text, place, places) => {
      const names = text.match(/[A-Za-z_][\w.]*/g) ?? [];
      for (const name of names) {
        if (place || places) use(name, place, places);
        if (!(place || places) || names.length > 1) use(name, PLAIN);
      }
    };
    const find = (v, place, places) => {
      if (typeof v === "string") for (const [braces] of v.matchAll(/\{[^{}]*\}/g)) read(braces, place && wordsAt(place) ? place : null, places);
      if (Array.isArray(v)) for (const item of v) find(item, place, places);
      else if (isParameter(v)) use(v.param, place, places);
      else if (isOld(v)) {
        const isValue = !isPick(v) && !keysOf(v).some((k) => COMPARE.has(k));
        if (typeof v.expr === "string") read(v.expr, isValue && place && wordsAt(place) ? place : null, isValue ? places : undefined);
        for (const [k, m] of Object.entries(v)) {
          if (k === "then" || k === "else") find(m, place && { ...place, picked: true }, places);
          else if (!isNote(k) && k !== "$" && k !== "expr") find(m, PLAIN);
        }
      } else if (isObject(v)) for (const [k, , inner, of] of membersOf(v, place ?? PLAIN, all)) if (!isNote(k)) find(v[k], inner, of);
    };
    find(body, { key: null, parent: "components" });
    for (const [p, value] of Object.entries(isObject(params) ? params : {})) find(value, null, own.get(p));
  }
  const open = [...passed.keys()];
  while (open.length) {   // what a passed on value ends up in, until nothing new is found; a parameter has a few kinds at most
    const from = open.pop();
    for (const to of passed.get(from) ?? []) {
      const before = to.size;
      for (const [kind, place] of from) if (!to.has(kind)) to.set(kind, place);
      if (to.size > before) open.push(to);
    }
  }
  return all;
}

/* ---- Values ---- */
const quoted = (text) => `'${text.replaceAll("\\", "\\\\").replaceAll("'", "\\'").replaceAll("{", "\\{")}'`;

/** What stands right of a compare or in a branch; `words`: what a word in this place becomes. */
function operand(v, parameters, words) {
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "number") {
    const text = String(v);
    if (text.includes("e")) throw new NoForm(`the number ${text} cannot be written out`);
    return text;
  }
  if (typeof v === "string") return quoted(words?.get(v) ?? v);
  if (isOld(v)) return `(${isPick(v) ? pick(v, parameters, words) : condition(v, parameters).text})`;
  if (isChain(v)) return v.reduceRight((rest, old) => `(${condition(old, parameters).text} ? ${operand(old.then, parameters, words)} : ${rest})`, "''");
  if (isParameter(v)) return v.param;
  throw new NoForm("a branch or a compared value is no number, text or value");
}

/** The expression an old form reads; `simple` when it is one key. `parameters`: those of the component it stands in. */
function source(old, parameters) {
  const simple = has(old, "$"), text = simple ? old.$ : old.expr;
  if (typeof text !== "string" || !text.trim()) throw new NoForm("it names no key and no expression");
  if (simple) {
    if (!NAME.test(text) || text.length > NAME_MAX || text === "i" || text === "total") throw new NoForm(`an expression cannot name the key \`${text}\``);
    if (parameters?.has(text)) throw new Unsure(`the key \`${text}\` has the name of a parameter, which an expression would read instead`);
    return { text, simple };
  }
  if (/[{']/.test(text)) throw new NoForm("its expression holds a brace or a quote");
  return { text: text.replace(/(?<![\w.])tick(?![\w.(])/g, "g.uptime"), simple };
}

function condition(old, parameters) {
  const { text, simple } = source(old, parameters), compares = [...COMPARE.keys()].filter((k) => has(old, k));
  if (compares.length > 1) throw new NoForm("it holds two compares");
  if (!compares.length) return { text, simple };
  return { text: `${simple ? text : `(${text})`} ${COMPARE.get(compares[0])} ${operand(old[compares[0]], parameters)}`, simple: false };
}

function pick(old, parameters, words) {
  const { text } = condition(old, parameters);
  return `${text.includes("?") ? `(${text})` : text} ? ${operand(old.then ?? "", parameters, words)} : ${operand(old.else ?? "", parameters, words)}`;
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
function expression(old, parameters, words) {
  const unknown = keysOf(old).filter((k) => !["$", "expr", "step", "digits", "then", "else"].includes(k) && !COMPARE.has(k));
  if (unknown.length) throw new NoForm(`a value has no form for ${unknown.map((k) => `\`${k}\``).join(", ")}`);
  if (isPick(old)) return pick(old, parameters, words);
  let { text } = condition(old, parameters);
  const places = decimals(old.step);
  if (places !== null) text = `fixed(${text}, ${places})`;
  if (Number.isInteger(old.digits) && old.digits > 0) text = `pad(${text}, ${old.digits})`;
  return text;
}

/** A text list as one text with values in braces. */
function template(parts, parameters) {
  if (parts.length > TEXT_PARTS) throw new NoForm(`a text of ${parts.length} parts; ${TEXT_PARTS} is the most`);
  return parts.map((part) => {
    if (typeof part === "string") return part.replaceAll("\\", "\\\\").replaceAll("{", "\\{");
    if (isParameter(part)) return `{${part.param}}`;
    if (!isOld(part)) throw new NoForm("a part of the text is no text and no value");
    return `{${expression(Object.fromEntries(Object.entries(part).filter(([k]) => !KEPT.has(k))), parameters)}}`;
  }).join("");
}

/** A text, an old form or a list of them in format 1, as `place` asks for it. */
function single(v, place, parameters) {
  const words = wordsAt(place);
  if (typeof v === "string") return words?.get(v) ?? v;
  if (Array.isArray(v)) return place.key === "text" && !place.picked ? template(v, parameters) : v.map((item) => single(item, place, parameters));
  return isOld(v) && !stays(v, place) ? `{${expression(v, parameters, words)}}` : v;
}
const isSingle = (v) => typeof v === "string" || isOld(v) || (Array.isArray(v) && v.every((item) => !isObject(item) && !Array.isArray(item) || isOld(item) || isParameter(item)));

/** The document in format 1. What cannot be written in it is added to `left`, what could mean two things and stays to `unsure`, as {path, why}. */
export function convert(document, left, unsure) {
  const components = componentsOf(document);
  const attempt = (v, path, write) => {
    try { return write(); } catch (why) {
      if (!(why instanceof NoForm) && !(why instanceof Unsure)) throw why;
      (why instanceof NoForm ? left : unsure).push({ path, why: why.message });
      return v;
    }
  };

  /** `v` in `place`; the same object where nothing in it changes. */
  function walk(v, place, path, parameters) {
    if (Array.isArray(v)) {
      if (place.key === "text") return attempt(v, path, () => template(v, parameters));
      const items = v.map((item, n) => walk(item, place, [...path, n], parameters));
      return items.every((item, n) => item === v[n]) ? v : items;
    }
    if (!isObject(v)) return single(v, place, parameters);
    if (place.key === "while" && isOld(v) && !has(v, "state")) {   // a look's condition moves into `state`
      const isCondition = (k) => k === "$" || k === "expr" || COMPARE.has(k);
      const split = (wanted) => Object.fromEntries(Object.entries(v).filter(([k]) => isCondition(k) === wanted));
      return attempt(v, path, () => ({ state: `{${condition(split(true), parameters).text}}`, ...members(split(false), place, path, parameters) }));
    }
    if (isOld(v) && !stays(v, place)) return attempt(v, path, () => single(v, place, parameters));
    return members(v, place, path, parameters);
  }

  const members = (v, place, path, parameters) => {
    let changed = false;
    const all = membersOf(v, place, components).map(([k, to, inner, places]) => {
      const m = v[k], at = [...path, k];
      if (isNote(k)) return [k, m];
      const now = places ? handed(m, places, at, parameters) : walk(m, inner, at, parameters);
      if (to !== k || now !== m) changed = true;
      return [to, now];
    });
    return changed ? Object.fromEntries(all) : v;
  };

  /** `v` as the value of a parameter that ends up in `places`. */
  function handed(v, places, path, parameters) {
    if (v === null || (typeof v !== "object" && typeof v !== "string") || isParameter(v)) return v;
    if (places.size < 2) return walk(v, [...places.values()][0] ?? PLAIN, path, parameters);   // one that nothing uses takes any form
    const differ = "this parameter is used in places that need different forms, or in a library";
    if (!isSingle(v)) {   // an object of its own: sure where there is nothing to convert
      const [lefts, unsures] = [left.length, unsure.length];
      if (walk(v, PLAIN, path, parameters) !== v || left.length > lefts || unsure.length > unsures) {
        left.length = lefts;
        unsure.length = unsures;
        unsure.push({ path, why: differ });
      }
      return v;
    }
    return attempt(v, path, () => {
      const forms = [...places.values()].map((place) => {
        try { return single(v, place, parameters); } catch (why) { if (why instanceof NoForm) return why; throw why; }
      });
      if (forms.every((form) => form instanceof NoForm)) throw forms[0];
      if (new Set(forms.map((form) => JSON.stringify(form instanceof NoForm ? null : form))).size > 1) throw new Unsure(differ);
      return forms[0];
    });
  }

  const component = (name, c) => {
    if (isNote(name) || !isObject(c)) return c;
    const own = components.get(name), path = ["components", name], { params } = c;
    if (!isObject(params)) return members(c, { key: null, parent: "components" }, path, own);
    return { ...members({ ...c, params: null }, { key: null, parent: "components" }, path, own),
      params: Object.fromEntries(Object.entries(params).map(([p, value]) => [p, isNote(p) ? value : handed(value, own.get(p), [...path, "params", p], own)])) };
  };
  return Object.fromEntries(Object.entries(document).map(([k, m]) => {
    if (k === "facet") return ["lumilang", 1];
    if (k === "components" && isObject(m)) return [k, Object.fromEntries(Object.entries(m).map(([name, c]) => [name, component(name, c)]))];
    return [k, VALUE_ROOTS.has(k) ? walk(m, { key: k, parent: null }, [k], undefined) : m];
  }));
}

/** Whether `document` is in format 0. One that says `"lumilang"` never is, whatever it holds: the checker names what a panel does not read. */
export const reads = (document) => document.facet === 1 && !has(document, "lumilang");
