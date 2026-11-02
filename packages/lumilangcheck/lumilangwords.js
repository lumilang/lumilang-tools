/* The words an author writes that LumiLang spells another way (written-words.json), and the fix a refusal of one
 * carries: what to write, where the key lives, or that nothing equals it. Browser-safe. schemacheck.js asks
 * explainError() once the schema has said a name or a value is wrong, so a word the table knows is never
 * guessed at from spelling. */
import { writtenWords } from "#data";
import { pointerOf, segmentsOf } from "./fixops.js";

const has = (object, key) => Object.hasOwn(object, key);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** `fontSize` and `font_size` as `font-size`: how every key of the format is written. */
export const kebabCase = (word) => word.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/[_\s]+/g, "-").toLowerCase();

/** The fewest single-character edits from `a` to `b`, a swap of two neighbours counting one. */
export function editDistance(a, b) {
  const rows = [Array.from({ length: b.length + 1 }, (_, column) => column)];
  for (let row = 1; row <= a.length; row++) {
    rows[row] = [row];
    for (let column = 1; column <= b.length; column++) {
      rows[row][column] = Math.min(rows[row - 1][column] + 1, rows[row][column - 1] + 1, rows[row - 1][column - 1] + (a[row - 1] === b[column - 1] ? 0 : 1));
      if (row > 1 && column > 1 && a[row - 1] === b[column - 2] && a[row - 2] === b[column - 1]) rows[row][column] = Math.min(rows[row][column], rows[row - 2][column - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

/** How far a word may be from a suggestion that rests on spelling alone: a short word one edit, a long one a fifth of itself. */
const reach = (word) => (word.length <= 5 ? 1 : word.length <= 10 ? 2 : Math.floor(word.length / 5));

/** The pool's word nearest to `word`, or null when none is within reach. */
export function nearest(word, pool) {
  let best = null, bestDistance = Infinity;
  for (const candidate of pool) {
    if (Math.abs(candidate.length - word.length) > reach(word)) continue;
    const distance = editDistance(word, candidate);
    if (distance < bestDistance) [best, bestDistance] = [candidate, distance];
  }
  return best !== null && bestDistance <= reach(word) ? best : null;
}

// --- the table ---------------------------------------------------------------------------------

/** A table cell as an entry: a bare string or value is a safe replacement. */
const asEntry = (raw) => (isObject(raw) ? raw : { replace: raw, safe: true });

/** The table's entry for `word` in `section`, as written or in kebab-case, or null. */
export function entryFor(section, word) {
  const rows = writtenWords[section];
  if (!rows || typeof word !== "string") return null;
  for (const spelled of [word, kebabCase(word)]) if (has(rows, spelled)) return asEntry(rows[spelled]);
  return null;
}

/** The entry for the value `word` under the property `key`, or null. */
function valueEntryFor(key, word) {
  const rows = writtenWords.value[key];
  if (!rows || typeof word !== "string") return null;
  for (const spelled of [word, kebabCase(word)]) if (has(rows, spelled)) return asEntry(rows[spelled]);
  return null;
}

/** Every entry of the table, as [where, word, entry], for the test that holds each target to the format. */
export function* entries() {
  for (const section of Object.keys(writtenWords).filter((name) => !["_", "version", "value", "unit"].includes(name))) {
    for (const [word, raw] of Object.entries(writtenWords[section])) yield [section, word, asEntry(raw)];
  }
  for (const [key, rows] of Object.entries(writtenWords.value)) for (const [word, raw] of Object.entries(rows)) yield [`value.${key}`, word, asEntry(raw)];
}

/** What a slot says about its own unit and range, or null. */
const unitFor = (key) => (has(writtenWords.unit, key) ? writtenWords.unit[key] : null);

// --- wording ------------------------------------------------------------------------------------

const code = (word) => `\`${word}\``;
const quoted = (value) => JSON.stringify(value);
const either = (words) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} or ${words.at(-1)}` : words[0]);
const withArticle = (word) => `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`;
/** The fix for a key moved to another place; a slot with a unit says it, since the value may need the unit's form too. */
const movedTo = (segments) => {
  const slot = unitFor(segments.at(-1));
  return `Move it to ${code(segments.join("."))}${slot ? `: ${slot.unit}, ${slot.limit}` : ""}`;
};

/** Allowed values as a fix reads them: spelled out up to six, else one run so the fix stays short. */
export function optionsText(options) {
  const words = options.map(String);
  return words.length <= 6 ? words.map(quoted).join(", ") : code(words.slice(0, 20).join(", ") + (words.length > 20 ? ", ..." : ""));
}

/** The table sections that hold a slot's words when the slot is not a property with its own `value` rows. */
const SECTION_OF = { type: "type", state: "state", font: "font" };
const NOUN = { type: "a node type", font: "a font role", state: "a look state", lumilang: "the format version" };
const COLOUR_KEY = /(^|-)color$|^tint$/;
const SIZE_KEYS = new Set(["width", "height"]);
const NUMBER_TEXT = /^-?\d+(\.\d+)?$/;
/** A number written in quotes, as its patch, or null. */
const quotedNumber = (value) => (NUMBER_TEXT.test(value.trim()) ? { what: `${quoted(value)} is a string where a number goes`, fix: `Write ${Number(value)} without quotes`, replace: Number(value), safe: true } : null);
const UNIT_TEXT = /^(-?\d+(?:\.\d+)?)\s*(px|cm|mm|in|pt|dp|sp|em|rem|vh|vw|vmin|vmax|s|ms|deg|%)$/i;
const MILLIMETRES_PER = { cm: 10, in: 25.4, pt: 25.4 / 72 };
const roundTo = (value, places = 1) => Number(value.toFixed(places));

/** A unit written beside a number ("20px", "1cm", "0.3s") as a patch, or null when `text` is not one. */
function unitPatch(text, key = "width") {
  const sizeKey = SIZE_KEYS.has(key), slot = unitFor(key);
  const match = UNIT_TEXT.exec(text.trim());
  if (!match) return null;
  const amount = Number(match[1]), unit = match[2].toLowerCase(), said = quoted(text);
  if (unit === "px") {
    const whole = Math.max(0, Math.round(amount));
    return { what: `${said} is not a size: a pixel size is a bare number`, fix: `Write ${whole}, or a millimetre size such as "5mm"`, replace: whole, safe: Number.isInteger(amount) && amount >= 0 };
  }
  if (unit === "mm") return /\s/.test(text.trim()) ? { what: `${said} has a space in it`, fix: `Write "${amount}mm" with no space`, replace: `${amount}mm`, safe: true } : null;
  if (unit in MILLIMETRES_PER) {
    const millimetres = roundTo(amount * MILLIMETRES_PER[unit]);
    return { what: `${said} is not a unit LumiLang reads: lengths are millimetres or pixels`, fix: `Write "${millimetres}mm"`, replace: `${millimetres}mm`, safe: true };
  }
  if (unit === "%" && !sizeKey) return { what: `${said} is not a length: a percent is a size, not a length`, fix: "Write millimetres such as \"2mm\", or a bare number for pixels" };
  if (unit === "%") {
    const what = `${said} is not a size: a percent is above 0, at most 100, two decimals at most`;
    const rounded = roundTo(amount, 2);
    if (!(rounded > 0)) return { what, fix: 'Remove the node, or write a share such as "10%"' };
    const near = Math.min(100, rounded);
    return { what, fix: `Write "${near}%", or "fill" so siblings share what is left`, replace: `${near}%`, safe: near === rounded };
  }
  if (unit === "vh" || unit === "vw") {
    const target = amount >= 100 ? "fill" : `${Math.round(amount)}%`;
    return { what: `${said} is not a size: LumiLang has no viewport units`, fix: `Write ${quoted(target)}`, replace: target, safe: true };
  }
  if ((unit === "s" || unit === "ms") && slot?.unit === "milliseconds") {
    const milliseconds = unit === "s" ? Math.round(amount * 1000) : Math.round(amount);
    const fits = milliseconds >= slot.min && milliseconds <= slot.max;
    return { what: `${said} is not a number: a time is whole milliseconds`, fix: fits ? `Write ${milliseconds}` : `Write whole milliseconds, ${slot.limit}`, ...(fits ? { replace: milliseconds, safe: true } : {}) };
  }
  if (unit === "deg" && slot?.unit === "degrees") {
    const degrees = Math.round(amount);
    const fits = degrees >= slot.min && degrees <= slot.max;
    return { what: `${said} is not a number: angles are degrees without a unit`, fix: fits ? `Write ${degrees}` : `Write degrees, ${slot.limit}`, ...(fits ? { replace: degrees, safe: true } : {}) };
  }
  return { what: `${said} is not a unit LumiLang reads: lengths are millimetres or pixels`, fix: "Write a bare number for pixels, or \"5mm\" for millimetres" };
}

// --- an unknown key -----------------------------------------------------------------------------

/** The fix for a key whose place is taken. */
const alreadySet = (name) => ({ fix: `Remove it, since ${code(name)} is already set`, safe: false });

/** What to say when a table's rename cannot be done here: the target is already set, or belongs to other node types. */
function renameFallback(target, { kinds, parent }) {
  if (!target) return null;
  if (has(parent, target)) return alreadySet(target);
  const owners = kinds.get(target) ?? [];
  return owners.length && owners.length <= 4 ? { fix: `Set ${code(target)} on ${either(owners.map(withArticle))}`, safe: false } : null;
}

/** What to say when a table's move cannot be done: its place is already set. */
function setFallback(segments, parent) {
  if (!segments) return null;
  const [container, name] = segments;
  return isObject(parent[container]) && has(parent[container], name) ? alreadySet(segments.join(".")) : null;
}

/** A table entry as a patch for this position, or null when what it names does not fit here. */
function patchFromEntry(entry, { key, valid, styleKeys, kinds, parent, inNode, outer }) {
  const safe = entry.safe === true;
  const fallback = entry.use ? { fix: entry.use, safe: false } : renameFallback(entry.rename, { kinds, parent }) ?? setFallback(entry.moveTo, parent);
  if (entry.rename) return valid.has(entry.rename) && !has(parent, entry.rename) ? { fix: `Write ${code(entry.rename)}`, safe, rename: entry.rename } : fallback;
  if (entry.moveTo) {
    const [container, name] = entry.moveTo, holder = parent[container];
    const roomIn = holder === undefined || (isObject(holder) && !has(holder, name));
    const fits = container === "style" ? inNode && styleKeys.has(name) : valid.has(container);
    return fits && roomIn ? { fix: movedTo(entry.moveTo), safe, moveTo: entry.moveTo } : fallback;
  }
  if (entry.moveOut) {
    const holder = ("$" in parent || "expr" in parent) && outer ? outer() : null;   // a binding's node
    if (!holder || !isObject(holder.node) || !holder.valid.has(key)) return fallback;
    return has(holder.node, key) ? alreadySet(key) : { fix: entry.use, safe, moveOut: true };
  }
  if (entry.moveInto) return isObject(parent[entry.moveInto]) && !has(parent[entry.moveInto], key) ? { fix: movedTo([entry.moveInto, key]), safe, moveInto: entry.moveInto } : fallback;
  return fallback;
}

/** The patch for the unknown `key`, from the table, its kebab-case form, the schema, then spelling; or null. */
function keyPatch(context) {
  const { key, section, valid, styleKeys, kinds, parent } = context;
  const inNode = section === "key" && typeof parent.type === "string";
  const spelled = kebabCase(key);
  const entry = entryFor(section, key);
  const tabled = entry ? patchFromEntry(entry, { ...context, inNode }) : null;
  if (tabled) return tabled;
  if (spelled !== key && valid.has(spelled)) return has(parent, spelled) ? alreadySet(spelled) : { fix: `Write ${code(spelled)}`, safe: true, rename: spelled };
  const owners = inNode ? (kinds.get(spelled) ?? []) : [];
  if (owners.length && owners.length <= 4) return { fix: `Set ${code(spelled)} on ${either(owners.map(withArticle))}`, safe: false };
  const style = parent.style;
  if (inNode && !owners.length && styleKeys.has(spelled) && !valid.has(spelled) && (style === undefined || (isObject(style) && !has(style, spelled)))) {
    return { fix: movedTo(["style", spelled]), safe: true, moveTo: ["style", spelled] };
  }
  const near = nearest(spelled, [...valid]);
  if (near && has(parent, near)) return alreadySet(near);
  return near ? { fix: `Did you mean ${quoted(near)}?`, safe: false, rename: near } : null;
}

// --- a wrong value ------------------------------------------------------------------------------

/* CSS's margin shorthand: two to four lengths, top first, clockwise. */
const SHORTHAND_SIDES = { 2: [0, 1, 0, 1], 3: [0, 1, 2, 1], 4: [0, 1, 2, 3] };
const SIDE_NAMES = ["margin-top", "margin-right", "margin-bottom", "margin-left"];

/** `"margin": "2mm 4mm"` as the four sides it stands for, each a length LumiLang reads, or null. */
function marginShorthand(value, segments) {
  const parts = value.trim().split(/\s+/);
  const lengths = parts.map((part) => (/^[0-9]+(\.[0-9]+)?mm$/.test(part) ? part : /^[0-9]+(px)?$/.test(part) ? parseInt(part, 10) : null));
  if (!SHORTHAND_SIDES[parts.length] || lengths.includes(null)) return null;
  const sides = SHORTHAND_SIDES[parts.length].map((at) => lengths[at]);
  const parent = segments.slice(0, -1);
  const ops = [{ op: "remove", path: pointerOf(segments) }, ...SIDE_NAMES.map((name, at) => ({ op: "add", path: pointerOf([...parent, name]), value: sides[at] })).filter((op) => op.value !== 0)];
  return { what: `${quoted(value)} is CSS's shorthand, not one length`, fix: `Write ${SIDE_NAMES.map((name, at) => `\`${name}: ${quoted(sides[at])}\``).join(", ")}`, ops, safe: true };
}

/** The patch for a value that matched none of the forms its slot takes. */
function formPatch({ key, value, segments }) {
  if (typeof value === "string" && key === "margin" && /\s/.test(value.trim())) {
    const sides = marginShorthand(value, segments);
    if (sides) return sides;
  }
  if (typeof value === "string") {
    const word = valueEntryFor(key, value);
    if (word && word.replace !== undefined) return { what: `${quoted(value)} is not ${typeof word.replace === "boolean" ? "true or false" : "a value this takes"}`, fix: `Write ${quoted(word.replace)}`, replace: word.replace, safe: word.safe === true };
    const unit = unitPatch(value, key);
    if (unit) return unit;
    const number = quotedNumber(value);
    if (number) return number;
    if (/^#/.test(value)) return { what: `${quoted(value)} is not a colour`, fix: "Write # and six hex digits, such as \"#1a2b3c\"" };
    if (SIZE_KEYS.has(key)) {
      const word = entryFor("size", value.replace(/\(.*$/, ""));
      if (word) return { what: `${quoted(value)} is not a size`, fix: word.replace === undefined ? word.use : `Write ${quoted(word.replace)}`, replace: word.replace, safe: word.safe === true };
      if (/[?<>*+()]/.test(value)) return { what: `${quoted(value)} is not a size`, fix: `Write {"expr": ${quoted(value)}} for a size that follows state`, replace: { expr: value } };
    }
    if (/\s/.test(value.trim()) && !/[?<>*+()]/.test(value)) return { what: `${quoted(value)} is not one length`, fix: key === "padding" ? "Write one length: padding is the same on every side" : "Write one length, such as \"2mm\"" };
  }
  if (isObject(value) && ("$" in value || "expr" in value)) {
    if (COLOUR_KEY.test(key)) return { what: "a colour cannot follow state here", fix: "Make two classes and pick one: \"class\": [\"a\", {\"$\": \"on\", \"then\": \"b\"}]" };
    return { what: `\`${key}\` takes a fixed value, not state`, fix: "Write the value itself: this key does not read state" };
  }
  return null;
}

/** The patch for a value of the wrong JSON type. */
function typePatch({ key, value, want }) {
  const unit = unitFor(key);
  const numberWanted = want.some((type) => type === "number" || type === "integer");
  if (numberWanted && typeof value === "number" && unit && unit.unit === "milliseconds") {
    const guess = value > 0 && value < 10 ? Math.round(value * 1000) : null;
    const fromSeconds = guess !== null && guess >= unit.min && guess <= unit.max ? guess : null;
    return { what: `${value} is not a whole number of milliseconds`, fix: `Write ${fromSeconds ?? unit.example}: milliseconds, ${unit.limit}`, ...(fromSeconds === null ? {} : { replace: fromSeconds }) };
  }
  if (numberWanted && typeof value === "boolean") return { what: `this is ${value}, a boolean where a number goes`, fix: `Write ${value ? 1 : 0}: 1 stands for true and 0 for false`, replace: value ? 1 : 0, safe: true };
  if (numberWanted && typeof value === "string") {
    const unitText = unitPatch(value, key);
    if (unitText) return unitText;
    const number = quotedNumber(value);
    if (number) return number;
  }
  if (numberWanted && isObject(value) && ("$" in value || "expr" in value) && key === "count") {
    return { what: "`count` is a state value where a fixed number goes", fix: "Write a fixed number, and hide the extra copies with `hidden`" };
  }
  if (numberWanted && isObject(value) && ("$" in value || "expr" in value)) {
    return { what: `\`${key}\` is a state value where a fixed number goes`, fix: "Write the number itself: this key does not read state" };
  }
  return null;
}

/** The patch for a number outside the least or greatest value its slot takes. */
function rangePatch({ key, value, limit, side, segments }) {
  const unit = segments.includes("camera") ? null : unitFor(key);
  if (!unit) return null;
  if (unit.unit === "degrees") {
    const wrapped = ((Math.round(value) % 360) + 360) % 360;
    return { what: `${value} is outside the 0 to 360 degrees of a circle`, fix: `Write ${wrapped}: degrees run clockwise from three o'clock`, replace: wrapped };
  }
  const bound = side === "min" ? "least" : "greatest";
  return { what: `${value} is ${side === "min" ? "below" : "above"} the ${bound} \`${key}\` takes, ${limit}`, fix: `Use ${limit} ${side === "min" ? "or more" : "or less"}, in ${unit.unit}` };
}

/** The patch for a value outside a closed list: the table's word, a near word, or the list. */
function enumPatch({ key, value, options, doc, parent }) {
  const noun = NOUN[key];
  const said = quoted(value);
  const base = noun ? { what: `${said} is not ${noun}` } : {};
  const entry = typeof value === "string" ? (valueEntryFor(key, value) ?? (SECTION_OF[key] ? entryFor(SECTION_OF[key], value) : null)) : null;
  if (entry?.renameKey) {
    return isObject(parent) && has(parent, entry.renameKey) ? { ...base, ...alreadySet(entry.renameKey) } : { ...base, fix: entry.use, rename: entry.renameKey, safe: entry.safe === true };
  }
  if (entry) {
    const target = entry.replace;
    if (target !== undefined && (typeof target !== "string" || options.includes(target))) return { ...base, fix: `Write ${quoted(target)}`, replace: target, safe: entry.safe === true };
    if (entry.use) return { ...base, fix: entry.use };
  }
  const near = typeof value === "string" ? nearest(kebabCase(value), options.filter((option) => typeof option === "string")) : null;
  if (near) return { ...base, fix: `Did you mean ${quoted(near)}?`, replace: near };
  if (key === "type" && typeof value === "string" && /^[a-z][a-z0-9_]*$/.test(value) && !(isObject(doc?.components) && has(doc.components, value))) {
    return { what: `${code(value)} is not a node type, and no component of that name is defined`, fix: `Define it under \`components\`, or use ${optionsText(options)}` };
  }
  return { ...base, fix: `Use one of ${optionsText(options)}` };
}

const ARITHMETIC = new Set(["mul", "add", "sub", "div", "plus", "minus", "times", "multiply", "divide"]);
const NAME_PATTERN = "^[a-z][a-z0-9_.]{0,31}$";

/** The patch for a required key a value lacks, when what is there says what was meant. */
function requiredPatch({ key, value, name, segments }) {
  if (!isObject(value)) return null;
  const parent = segments.at(-2);
  if (name === "$" && key === "emit") return { what: "`emit` takes a verb string, not an object", fix: "Write the verb alone: \"emit\": \"lamp.off\"; values travel as state" };
  if (name === "expr" && parent === "set" && typeof value.$ === "string" && Object.keys(value).length === 1) {
    return { what: "`set` cannot copy a state key with `$`", fix: `Write {"expr": ${quoted(value.$)}} to copy a state key`, replace: { expr: value.$ }, safe: true };
  }
  if (name === "id" && segments.length === 0) return { what: "the document has no `id`", fix: "Add \"id\": \"my_screen\" beside \"lumilang\"", ops: [{ op: "add", path: "/id", value: "my_screen" }] };
  if (name === "$" && Object.keys(value).some((word) => ARITHMETIC.has(word))) {
    return key === "value"
      ? { what: "a value is not computed with `mul`, `add` and the like", fix: "Bind one state key: {\"$\": \"level\"}; the server sends the computed one" }
      : { what: "a value is not computed with `mul`, `add` and the like", fix: "Write an expression: {\"expr\": \"level * 2\"}" };
  }
  return null;
}

/** An id that is not a name: the nearest name that is. */
function namePatch({ value, pattern }) {
  if (pattern !== NAME_PATTERN || typeof value !== "string") return null;
  const cleaned = value.toLowerCase().replace(/[^a-z0-9_.]+/g, "_").replace(/^[^a-z]+/, "").slice(0, 32);
  return cleaned ? { what: `${quoted(value)} is not a valid name`, fix: `Write ${quoted(cleaned)}: lower case, digits, _ and ., up to 32 characters`, replace: cleaned } : null;
}

// --- the entry point ----------------------------------------------------------------------------

/** The operations that make `patch` real at the pointer's value, in doc_patch's words (RFC 6902), or []. */
function operations(segments, patch) {
  const at = pointerOf(segments), parent = segments.slice(0, -1);
  if (patch.replace !== undefined) return [{ op: "replace", path: at, value: patch.replace }];
  if (patch.rename) return [{ op: "move", from: at, path: pointerOf([...parent, patch.rename]) }];
  if (patch.moveInto) return [{ op: "move", from: at, path: pointerOf([...parent, patch.moveInto, segments.at(-1)]) }];
  if (patch.moveOut) return [{ op: "move", from: at, path: pointerOf([...parent.slice(0, -1), segments.at(-1)]) }];
  if (patch.moveTo) {
    const [container, name] = patch.moveTo;
    return [...(patch.makeContainer ? [{ op: "add", path: pointerOf([...parent, container]), value: {} }] : []), { op: "move", from: at, path: pointerOf([...parent, container, name]) }];
  }
  return [];
}

/**
 * A schema error with its words and a ready fix, or the error itself. `error.meta` says what kind it is;
 * `context`: `doc`, `valueAt(pointer)`, `valid(pointer)` (the keys a position takes), `styleKeys`, `kinds`.
 */
export function explainError(error, context) {
  const meta = error.meta;
  if (!meta) return error;
  const segments = segmentsOf(error.pointer);
  const key = [...segments].reverse().find((segment) => !/^\d+$/.test(segment)) ?? "";
  const parentPointer = error.pointer.slice(0, error.pointer.lastIndexOf("/"));
  const value = meta.code === "unknown-property" ? undefined : context.valueAt(error.pointer);
  let patch = null;
  switch (meta.code) {
    case "unknown-property": {
      const parent = context.valueAt(parentPointer);
      const section = parentPointer === "#" || parentPointer === "" ? "document" : segments.at(-2) === "on" ? "on" : "key";
      if (isObject(parent)) {
        const outerPointer = parentPointer.slice(0, parentPointer.lastIndexOf("/"));
        const outer = () => ({ node: context.valueAt(outerPointer), valid: new Set(context.valid(outerPointer)) });
        patch = keyPatch({ key: meta.name, section, valid: new Set(context.valid(parentPointer)), styleKeys: context.styleKeys, kinds: context.kinds, parent, outer });
        if (patch?.moveTo && parent[patch.moveTo[0]] === undefined) patch.makeContainer = true;
      }
      break;
    }
    case "enum": patch = enumPatch({ key, value: meta.value, options: meta.options, doc: context.doc, parent: context.valueAt(parentPointer) }); break;
    case "form": patch = formPatch({ key, value, segments }); break;
    case "type": patch = typePatch({ key, value, want: meta.want }); break;
    case "range": patch = rangePatch({ key, value, limit: meta.limit, side: meta.side, segments }); break;
    case "required": patch = requiredPatch({ key, value, name: meta.name, segments }); break;
    case "pattern": patch = namePatch({ value, pattern: meta.pattern }); break;
    case "maxLength": patch = typeof value === "string" && value.length > 40 ? { what: `this text is ${[...value].length} characters`, fix: `Shorten it to ${meta.limit} characters, or split it over labels` } : null; break;
    case "key-name": patch = segments.at(-2) === "when" ? { what: `${code(meta.name)} is not a size class`, fix: (entryFor("when", "media") ?? {}).use } : null; break;
    case "const": patch = meta.value !== undefined && valueEntryFor(key, value) ? { fix: `Write ${quoted(meta.value)}`, replace: meta.value, safe: true } : null; break;
    default: break;
  }
  if (!patch) return error;
  const what = patch.what ?? error.what;
  const ops = patch.ops ?? operations(segments, patch);
  return { ...error, what, fix: patch.fix ?? error.fix, message: `${what}: ${error.why}`, ...(ops.length ? { fix_ops: ops, fix_safe: patch.safe === true } : {}) };
}
