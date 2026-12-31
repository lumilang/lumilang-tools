// @req HW-40. The #if branches of a C header. One header often holds several boards, chosen by a name the build
// passes in: reading every branch would mix their pins, so each choice is read as the compiler would read it.

import { definitions } from "./constants.js";

/** Comments out, continued lines joined. */
export function stripComments(text) {
  return text.replace(/\r\n?/g, "\n").replace(/\\\n/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/.*$/gm, "");
}

/** What the build of any ESP32 panel defines, and what it does not. The chip's own names are left open while it is unknown. */
function buildNames(chip) {
  const known = new Map([["ESP32", "1"], ["ARDUINO_ARCH_ESP32", "1"], ["ESP_PLATFORM", "1"], ["__cplusplus", "201703"]]);
  for (const k of ["ESP8266", "ARDUINO_ARCH_ESP8266", "ARDUINO_ARCH_RP2040", "ARDUINO_ARCH_STM32", "STM32", "__INTELLISENSE__"]) known.set(k, undefined);
  if (chip) for (const c of ["ESP32", "ESP32S2", "ESP32S3", "ESP32C3", "ESP32C5", "ESP32C6", "ESP32P4"])
    known.set(`CONFIG_IDF_TARGET_${c}`, c === chip.replace("-", "") ? "1" : undefined);
  return known;
}

const TOKEN = /\s*(\d+)[uUlL]*|\s*(0x[0-9a-fA-F]+)|\s*([A-Za-z_]\w*)|\s*(&&|\|\||[=!<>]=|[!<>()])|\s*(\S)/g;

/** The value of an #if expression. `look(name, literal)` gives a macro's text or undefined. A form not read here is 0 and told to `unread`. */
function evaluate(expr, look, unread) {
  const toks = [...expr.replace(/\b0x([0-9a-f]+)\b/gi, (_, h) => String(parseInt(h, 16))).matchAll(TOKEN)].map((m) => m[1] ?? m[3] ?? m[4] ?? m[5]);
  let i = 0;
  const literal = () => (/^[=!<>]=?$/.test(toks[i] ?? "") && /^\d+$/.test(toks[i + 1] ?? "") ? toks[i + 1] : undefined);
  const number = (name, depth = 0) => {
    const v = look(name, literal());
    if (v === undefined || depth > 8) return 0;
    const t = v.trim().replace(/^\((.*)\)$/, "$1");
    return /^(0x[\da-f]+|\d+)[ul]*$/i.test(t) ? Number(t.replace(/[ul]+$/i, "")) : /^[A-Za-z_]\w*$/.test(t) && t !== name ? number(t, depth + 1) : (unread(name), 0);
  };
  const atom = () => {
    const t = toks[i++];
    if (t === undefined) return 0;
    if (t === "!") return atom() ? 0 : 1;
    if (t === "(") { const v = or(); i++; return v; }
    if (/^\d+$/.test(t)) return Number(t);
    if (t === "defined") {
      const paren = toks[i] === "(";
      const name = toks[paren ? i + 1 : i];
      i += paren ? 3 : 1;
      return look(name) === undefined ? 0 : 1;
    }
    if (/^[A-Za-z_]/.test(t)) {
      if (toks[i] !== "(") return number(t);
      for (let d = 0; i < toks.length;) { const c = toks[i++]; d += c === "(" ? 1 : c === ")" ? -1 : 0; if (!d) break; } // __has_include(...), a macro call
      unread(t);
      return 0;
    }
    unread(expr.trim());
    return 0;
  };
  const cmp = () => {
    let v = atom();
    while (/^([=!<>]=|[<>])$/.test(toks[i] ?? "")) {
      const op = toks[i++], w = atom();
      v = Number({ "==": v === w, "!=": v !== w, "<": v < w, ">": v > w, "<=": v <= w, ">=": v >= w }[op]);
    }
    return v;
  };
  const and = () => { let v = cmp(); while (toks[i] === "&&") { i++; const w = cmp(); v = v && w ? 1 : 0; } return v; };
  const or = () => { let v = and(); while (toks[i] === "||") { i++; const w = and(); v = v || w ? 1 : 0; } return v; };
  const v = or();
  if (i < toks.length) unread(expr.trim());
  return v;
}

/** A line that says a part or a pin of the display or its touch. */
const WIRING = /^\s*#\s*define\s+((TFT|TOUCH)_\w+|\w+_DRIVER)\b|lgfx::(Panel|Bus|Touch|Light)_|\.pin_\w+\s*=/;

/**
 * The lines that say a part or a pin, over all branches: those of WIRING, and each that defines a name such a line uses,
 * directly or through another name. A name used only for a size or a clock does not count.
 * @param {string[]} lines
 */
function wiringLines(lines) {
  const text = lines.join("\n"), defs = definitions(text), out = new Set(), names = new Set();
  lines.forEach((l, at) => { if (WIRING.test(l)) out.add(at); });
  const use = (value) => { for (const [n] of value.matchAll(/\b[A-Za-z_]\w*/g)) if (!names.has(n)) { names.add(n); for (const d of defs) if (d.name === n) use(d.value); } };
  for (const m of text.matchAll(/\.pin_\w+\s*=\s*([^;]+)/g)) use(m[1]);
  for (const d of defs) if (/^(TFT|TOUCH)_/.test(d.name) && !/^TFT_(WIDTH|HEIGHT)$/.test(d.name)) use(d.value);
  const lineOf = (i) => text.slice(0, i).split("\n").length - 1;
  for (const d of defs) if (names.has(d.name)) for (let at = lineOf(d.at); at <= lineOf(d.end); at++) out.add(at);
  return out;
}

/**
 * One reading: `given` holds the names the build is taken to pass in. `asked` collects the open names a condition tested,
 * `taken` the wiring lines read, `left` those a condition kept out that rests on an open name, an own default or a form not read.
 */
function read(lines, wired, known, given) {
  const own = new Map(), out = [], asked = new Map(), stack = [], defaults = new Set(), taken = new Set(), left = new Map();
  /** names set or unset in a branch that rests on an open name or an own default: a later condition on them rests on it too, on the open one first */
  const carried = new Map();
  /** @type {any} */
  let rests = null; // what the condition being tested rests on
  const look = (name, literal) => {
    const by = carried.get(name);
    if (by) rests = by.own ? rests ?? by : by;
    if (own.has(name)) { if (defaults.has(name)) rests ??= { name, own: true }; return own.get(name); }
    if (!known.has(name)) rests = { name };
    if (given.has(name)) return given.get(name);
    if (known.has(name)) return known.get(name);
    if (!asked.has(name)) asked.set(name, new Set());
    asked.get(name).add(literal ?? "1");
    return undefined;
  };
  // `#ifndef X` then `#define X`: an include guard or the file's own default, not a choice between boards.
  const isDefault = (at, name) => new RegExp(`^\\s*#\\s*define\\s+${name}\\b`).test(lines.slice(at + 1).find((l) => l.trim()) ?? "");
  const live = () => stack.every((s) => s.on);
  for (const [at, line] of lines.entries()) {
    if (wired.has(at)) {
      if (live()) taken.add(at);
      else { const by = stack.find((s) => !s.on)?.rests; if (by) left.set(at, by); }
    }
    const m = /^\s*#\s*(ifdef|ifndef|if|elifdef|elifndef|elif|else|endif|define|undef)\b\s*(.*)$/.exec(line);
    if (!m) { if (live()) out.push(line); continue; }
    const [, word, rest] = m, name = /^\w+/.exec(rest)?.[0] ?? "";
    const test = (w) => {
      const negated = w === "ifndef" ? name : /^!\s*defined\s*\(?\s*(\w+)\s*\)?\s*$/.exec(rest)?.[1];
      if (negated && !own.has(negated) && !given.has(negated) && isDefault(at, negated)) { defaults.add(negated); return true; }
      return w === "ifdef" ? look(name) !== undefined : w === "ifndef" ? look(name) === undefined : !!evaluate(rest, look, (what) => { rests = { name: what }; });
    };
    rests = null;
    if (/^if/.test(word)) { const outer = live(), on = outer && test(word); stack.push({ outer, on, done: on, rests }); }
    else if (/^el/.test(word) && stack.length) {
      const s = stack[stack.length - 1];
      s.on = s.outer && !s.done && (word === "else" || test(word.slice(2)));
      s.rests = rests && !rests.own ? rests : s.rests || rests;
      s.done ||= s.on;
    } else if (word === "endif") stack.pop();
    else {
      const off = stack.findIndex((s) => !s.on), around = (off < 0 ? stack : stack.slice(0, off + 1)).map((s) => s.rests).filter(Boolean);
      const by = off >= 0 && !stack[off].rests ? undefined : around.find((x) => !x.own) || around[0];
      if (by && (!by.own || !carried.has(name) || carried.get(name).own)) carried.set(name, by);
      else if (!stack.some((s) => s.rests) && live() && !defaults.has(name)) carried.delete(name);
      if (!live()) continue;
      if (word === "define") own.set(name, /^\w+\(/.test(rest) ? "" : rest.slice(name.length).trim());
      else if (word === "undef") own.delete(name);
      out.push(line);
    }
  }
  return { text: out.join("\n"), asked, taken, left };
}

/**
 * The header as built with no name passed in, then once per name (and value) its conditions leave open.
 * @param {string} text @param {string|null} chip  "ESP32-S3"
 * @returns {{readings: {text: string, names: string[]}[], unread: string[], assumed: string[]}}
 *   unread: what keeps wiring out of every reading; assumed: the header's own defaults that keep wiring out
 */
export function branches(text, chip) {
  const lines = stripComments(text).split("\n"), known = buildNames(chip), wired = wiringLines(lines);
  const out = [], taken = new Set(), left = new Map(), seen = new Set(), queue = [{ given: new Map(), before: new Set() }];
  while (queue.length && out.length < 64) {
    const { given, before } = queue.shift();
    const { text: got, asked, ...wires } = read(lines, wired, known, given);
    for (const at of wires.taken) taken.add(at);
    for (const [at, by] of wires.left) if (!left.has(at) || !by.own) left.set(at, by);
    if (!seen.has(got)) { seen.add(got); out.push({ text: got, names: [...given.keys()] }); }
    const open = [...asked.keys()].filter((n) => !before.has(n));
    for (const n of open) for (const v of asked.get(n)) queue.push({ given: new Map([...given, [n, v]]), before: new Set([...before, ...asked.keys()]) });
  }
  const kept = [...left].filter(([at]) => !taken.has(at)).map(([, by]) => by);
  const unread = kept.filter((by) => !by.own).map((by) => by.name);
  if (queue.length) unread.push(...queue[0].given.keys());
  return { readings: out, unread: [...new Set(unread)], assumed: [...new Set(kept.filter((by) => by.own).map((by) => by.name))] };
}

/** What must be the same in every reading: the parts and pins the panel would drive. */
function wiring({ board }) {
  const p = board.panel, t = board.touch || {};
  return JSON.stringify([p.interface, p.controller, p.pins, t.controller, t.pins]);
}

/**
 * Import a header that may hold several boards. Readings that name no display are set aside; where the others wire the
 * display differently the file does not say which board it is, and the import is refused.
 * @param {string} text @param {string|null} chip @param {(text: string) => any} importOne
 */
export function importBranches(text, chip, importOne) {
  const { readings, unread, assumed } = branches(text, chip);
  const all = readings.map((b) => ({ ...b, result: importOne(b.text) }));
  const shown = all.filter((b) => b.result.board.panel.interface);
  const first = (shown[0] || all[0]).result;
  const other = shown.filter((b) => wiring(b.result) !== wiring(first));
  const last = (b) => b.names[b.names.length - 1];
  if (other.length || unread.length) {
    const names = [...new Set([...other.map((b) => last(b) ?? shown[0].names[0]), ...unread])];
    first.ok = false;
    first.errors.unshift({ code: "several-boards", message: `The file holds several boards with different pins, chosen by ${names.slice(0, 3).join(", ")}: it does not say which is yours.`, fix: "Paste only the part for your board.", what: names.slice(0, 3).join(", ") });
    return first;
  }
  if (assumed.length) first.warnings.push({ code: "header-default", message: `The header holds several boards: the one its own ${assumed.slice(0, 3).join(", ")} selects was read.`, fix: "Check it, or paste only the part for your board." });
  if (shown[0]?.names.length) first.warnings.push({ code: "header-assumed", message: `The header names a display only when ${last(shown[0])} is set: it was read that way.`, fix: "Check this is the display of your board." });
  const shape = ({ board: { panel: p } }) => JSON.stringify([p.width, p.height, p.timing, p.invert, p.rgb_order, p.rotation]);
  const varies = shown.filter((b) => shape(b.result) !== shape(first));
  if (varies.length) first.warnings.push({ code: "header-choice", message: `The header changes the size, timing or colours by ${[...new Set(varies.map(last))].slice(0, 3).join(", ")}: its own default was read.`, fix: "Check the size, or paste only the part for your board." });
  return first;
}
