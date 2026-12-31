// @req HW-40. The #if branches of a C header. One header often holds several boards, chosen by a name the build
// passes in: reading every branch would mix their pins, so each choice is read as the compiler would read it.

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

/** The value of an #if expression. `look(name, literal)` gives a macro's text or undefined. A form not read here is 0. */
function evaluate(expr, look) {
  const toks = [...expr.replace(/\b0x([0-9a-f]+)\b/gi, (_, h) => String(parseInt(h, 16))).matchAll(TOKEN)].map((m) => m[1] ?? m[3] ?? m[4] ?? m[5]);
  let i = 0;
  const literal = () => (/^[=!<>]=?$/.test(toks[i] ?? "") && /^\d+$/.test(toks[i + 1] ?? "") ? toks[i + 1] : undefined);
  const number = (name, depth = 0) => {
    const v = look(name, literal());
    if (v === undefined || depth > 8) return 0;
    const t = v.trim().replace(/^\((.*)\)$/, "$1");
    return /^(0x[\da-f]+|\d+)[ul]*$/i.test(t) ? Number(t.replace(/[ul]+$/i, "")) : /^[A-Za-z_]\w*$/.test(t) && t !== name ? number(t, depth + 1) : 0;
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
      return 0;
    }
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
  return or();
}

/** One reading: `given` holds the names the build is taken to pass in. `asked` collects the open names a condition tested. */
function read(lines, known, given) {
  const own = new Map(), out = [], asked = new Map(), stack = [];
  const look = (name, literal) => {
    if (own.has(name)) return own.get(name);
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
    const m = /^\s*#\s*(ifdef|ifndef|if|elifdef|elifndef|elif|else|endif|define|undef)\b\s*(.*)$/.exec(line);
    if (!m) { if (live()) out.push(line); continue; }
    const [, word, rest] = m, name = /^\w+/.exec(rest)?.[0] ?? "";
    const test = (w) => {
      const negated = w === "ifndef" ? name : /^!\s*defined\s*\(?\s*(\w+)\s*\)?\s*$/.exec(rest)?.[1];
      if (negated && !own.has(negated) && !given.has(negated) && isDefault(at, negated)) return true;
      return w === "ifdef" ? look(name) !== undefined : w === "ifndef" ? look(name) === undefined : !!evaluate(rest, look);
    };
    if (/^if/.test(word)) { const on = live() && test(word); stack.push({ outer: live(), on, done: on }); }
    else if (/^el/.test(word) && stack.length) {
      const s = stack[stack.length - 1];
      s.on = s.outer && !s.done && (word === "else" || test(word.slice(2)));
      s.done ||= s.on;
    } else if (word === "endif") stack.pop();
    else if (live()) {
      if (word === "define") own.set(name, /^\w+\(/.test(rest) ? "" : rest.slice(name.length).trim());
      else if (word === "undef") own.delete(name);
      out.push(line);
    }
  }
  return { text: out.join("\n"), asked };
}

/**
 * The header as built with no name passed in, then once per name (and value) its conditions leave open.
 * @param {string} text @param {string|null} chip  "ESP32-S3"
 * @returns {{text: string, names: string[]}[]}
 */
export function branches(text, chip) {
  const lines = stripComments(text).split("\n"), known = buildNames(chip);
  const out = [], seen = new Set(), queue = [{ given: new Map(), before: new Set() }];
  while (queue.length && out.length < 64) {
    const { given, before } = queue.shift();
    const { text: got, asked } = read(lines, known, given);
    if (!seen.has(got)) { seen.add(got); out.push({ text: got, names: [...given.keys()] }); }
    const open = [...asked.keys()].filter((n) => !before.has(n));
    for (const n of open) for (const v of asked.get(n)) queue.push({ given: new Map([...given, [n, v]]), before: new Set([...before, ...asked.keys()]) });
  }
  return out;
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
  const all = branches(text, chip).map((b) => ({ ...b, result: importOne(b.text) }));
  const shown = all.filter((b) => b.result.board.panel.interface);
  const first = (shown[0] || all[0]).result;
  const other = shown.filter((b) => wiring(b.result) !== wiring(first));
  if (other.length) {
    const names = [...new Set(other.map((b) => b.names[b.names.length - 1]))];
    first.ok = false;
    first.errors.unshift({ code: "several-boards", message: `The file holds several boards with different pins, chosen by ${names.slice(0, 3).join(", ")}: it does not say which is yours.`, fix: "Paste only the part for your board." });
    return first;
  }
  const shape = ({ board: { panel: p } }) => JSON.stringify([p.width, p.height, p.timing, p.invert, p.rgb_order, p.rotation]);
  const varies = shown.filter((b) => shape(b.result) !== shape(first));
  if (varies.length) first.warnings.push({ code: "header-choice", message: `The header changes the size, timing or colours by ${[...new Set(varies.map((b) => b.names[b.names.length - 1]))].slice(0, 3).join(", ")}: its own default was read.`, fix: "Check the size, or paste only the part for your board." });
  return first;
}
