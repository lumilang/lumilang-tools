// @req HW-40. Named constants: `#define LCD_CS 15` or `constexpr int LCD_CS = 15;`, then `cfg.pin_cs = LCD_CS`.

const NAME = /^[A-Za-z_]\w*$/;

/** Every place a source gives a name a value, `#define`s first. @param {string} src @returns {{name: string, value: string, at: number, end: number}[]} */
export function definitions(src) {
  return [
    ...[...src.matchAll(/^[ \t]*#[ \t]*define[ \t]+(\w+)[ \t]+(\S.*?)[ \t]*$/gm)].map((m) => ({ name: m[1], value: m[2], at: m.index, end: m.index + m[0].length })),
    ...[...src.matchAll(/\b(?:const|constexpr)\s+(?:(?:static|const|constexpr|unsigned|inline)\s+)*[A-Za-z_][\w:]*\s+(\w+)\s*(?:=\s*([^;,{}]+)|\{\s*([^;,{}]+)\})\s*;/g)].map((m) => ({ name: m[1], value: (m[2] ?? m[3]).trim(), at: m.index, end: m.index + m[0].length })),
  ];
}

/** Every constant a source states, name → text. A name given two different values is left out: which one holds is not known here. */
export function constants(src) {
  const out = new Map(), twice = new Set();
  for (const { name, value } of definitions(src)) { if (out.has(name) && out.get(name) !== value) twice.add(name); out.set(name, value); }
  for (const n of twice) out.delete(n);
  return out;
}

/** `value` with casts and names followed to what they stand for; a name nothing states stays as it is written. */
export function resolve(value, known, depth = 0) {
  const v = value.trim().replace(/^static_cast<[^<>]*>\s*(?=\()/, "").replace(/^\(\s*(?:gpio_num_t|u?int(?:\d+_t)?)\s*\)\s*/, "").replace(/^\(\s*(-?\w+)\s*\)$/, "$1");
  return depth < 8 && NAME.test(v) && known.has(v) ? resolve(known.get(v), known, depth + 1) : NAME.test(v) || /^-?\w+$/.test(v) ? v : value;
}
