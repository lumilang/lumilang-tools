/* LumiLang's colour derivation (display-fleet UI-11, UI-61): one seed becomes the panel's colour tokens.
 *
 * The third implementation of display-fleet's lumilang/theme.py and panel/main/theme/lumilang_theme.c,
 * for a browser or node: OKLCH placement, the walk onto the RGB565 lattice against the APCA/WCAG
 * floors, the surface ladder, and a server's colours walked as the panel walks them. It shares their
 * numbers (data.js, generated from display-fleet's lumilang/theme.json) and is held to theme.py's bytes
 * by test/fixture.json; no code is shared, so a mistake has to be made twice to pass.
 *
 * Pure: no DOM, no node module, no dependency. The colour display class only; a grey, mono or palette
 * panel ignores a theme message's colours. @req UI-46 */

import { CONTRACT, THEME } from "./data.js";

/** The token names, in the panel's order. */
export const TOKENS = Object.freeze([...THEME.tokens]);
/** The modes a theme message may name. */
export const MODES = Object.freeze([...CONTRACT.keys.mode]);
/** The directions, each with its display name and its own seed. */
export const DIRECTIONS = Object.freeze(Object.entries(THEME.directions)
  .map(([id, d]) => Object.freeze({ id, name: d.name, seed: d.seed })));
/** What a panel wears before anybody sets a theme. */
export const DEFAULT = Object.freeze({ direction: THEME.default.direction, mode: THEME.default.mode,
  seed: THEME.directions[THEME.default.direction].seed });
/** The firmware's theme contract (lumilangcheck's theme-contract.json), its colour tokens and dn/lumilang/theme's keys. */
export { CONTRACT as contract };

const HEX = /^#[0-9a-fA-F]{6}$/;
const isHex = (v) => typeof v === "string" && HEX.test(v);
const LAT = THEME.lattice;
const SURFACES = ["bg", "surface_1", "surface_2", "surface_3"];
const RAD = Math.PI / 180, DEG = 180 / Math.PI;   // CPython's math.radians and math.degrees

/* ------------------------------------------------------------- python --- */
// theme.py's arithmetic where JavaScript's differs: float modulo takes the divisor's sign, round() halves to even.

function pmod(a, m) {
  const r = a % m;
  return r !== 0 && (r < 0) !== (m < 0) ? r + m : r;
}

function pround(x) {
  return Math.abs(x - Math.trunc(x)) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x);
}

/* ------------------------------------------------------------- colour --- */

const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linToSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function oklabToLin(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
}

function linToOklab(r, g, b) {
  const l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3);
  const m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3);
  const s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}

/* Gamut map by shrinking chroma, never lightness: lightness is what every floor is stated in. */
function oklchToRgb(L, C, h) {
  const cos = Math.cos(h * RAD), sin = Math.sin(h * RAD);
  let lin;
  for (let i = 0; i < 40; i++) {
    lin = oklabToLin(L, C * cos, C * sin);
    if (lin.every((v) => v >= -0.0005 && v <= 1.0005)) break;
    C *= 0.92;
  }
  return lin.map((v) => pround(Math.min(1, Math.max(0, linToSrgb(v))) * 255));
}

function rgbToOklch(rgb) {
  const [L, a, b] = linToOklab(...rgb.map((v) => srgbToLin(v / 255)));
  return [L, Math.hypot(a, b), pmod(Math.atan2(b, a) * DEG, 360)];
}

const hexs = (rgb) => "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
const unhex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/* What RGB565 glass shows. */
function snap565([r, g, b]) {
  const r5 = r >> 3, g6 = g >> 2, b5 = b >> 3;
  return [(r5 << 3) | (r5 >> 2), (g6 << 2) | (g6 >> 4), (b5 << 3) | (b5 >> 2)];
}

/* A grey a server gave, onto the lattice's neutral axis: G6 is R5 scaled to 63. @req UI-61 */
function snap565Axis([r, g, b]) {
  const r5 = Math.floor((r + g + b + 1) / 3) >> 3;
  const g6 = Math.floor((r5 * 126 + 31) / 62);
  const v = (r5 << 3) | (r5 >> 2);
  return [v, (g6 << 2) | (g6 >> 4), v];
}

/* ----------------------------------------------------------- contrast --- */

function lum(rgb) {
  const [r, g, b] = rgb.map((v) => srgbToLin(v / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function wcagRgb(a, b) {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/* APCA 0.0.98G-4g, Lc; negative is light text on a dark ground. */
function apcaRgb(txt, bg) {
  const Y = (rgb) => {
    const [r, g, b] = rgb.map((v) => (v / 255) ** 2.4);
    const y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
    return y < 0.022 ? y + (0.022 - y) ** 1.414 : y;
  };
  const yt = Y(txt), yb = Y(bg);
  if (yb > yt) {
    const s = (yb ** 0.56 - yt ** 0.57) * 1.14;
    return s < 0.1 ? 0 : (s - 0.027) * 100;
  }
  const s = (yb ** 0.65 - yt ** 0.62) * 1.14;
  return s > -0.1 ? 0 : (s + 0.027) * 100;
}

/**
 * APCA Lc (signed) and the WCAG 2 ratio of text `fg` on `bg`.
 * @param {string} fg `#rrggbb`
 * @param {string} bg `#rrggbb`
 * @returns {{lc: number, wcag: number}}
 */
export function contrast(fg, bg) {
  return { lc: apcaRgb(unhex(fg), unhex(bg)), wcag: wcagRgb(unhex(fg), unhex(bg)) };
}

const floorsFor = (mode) => (mode === "night" ? THEME.floors.night : THEME.floors.colour);
const pairFloor = (fl, a, b) => fl[`${a}/${b}`] ?? fl["*"] ?? [30, 3.0];

/**
 * Each graded pair `[text, ground]` with its `[Lc, WCAG]` floor in `mode`.
 * @param {string} [mode]
 * @returns {Array<{pair: [string, string], floor: [number, number]}>}
 */
export function floors(mode = "dark") {
  const fl = floorsFor(mode);
  return THEME.pairs.map(([a, b]) => ({ pair: [a, b], floor: pairFloor(fl, a, b) }));
}

/* ------------------------------------------------------------ lattice --- */
// theme.py's _bindings/_unmet/_walk: a pair binds when the later of its two tokens is placed, and a
// token walks its lightness in fixed steps, nearest first, + before -, until its snapped value holds.

function bindings(name, placed, fl, ladder, tint) {
  const out = [];
  for (const [a, b] of THEME.pairs) {
    const [flc, fw] = pairFloor(fl, a, b);
    if (a === name && b in placed) out.push({ kind: "apca", label: `${a}/${b}`, other: placed[b], sense: true, flc, fw });
    else if (b === name && a in placed) out.push({ kind: "apca", label: `${a}/${b}`, other: placed[a], sense: false, flc, fw });
  }
  if (name in ladder) {
    const [prev, flc, sense] = ladder[name];
    out.push({ kind: "ladder", label: `${prev}->${name}`, other: placed[prev], sense, flc });
    for (const other of SURFACES) {
      if (other === name) break;
      out.push({ kind: "distinct", label: `${other}!=${name}`, other: placed[other], flc });
    }
  }
  if (name === "accent" && tint) {
    const [flc, fw] = pairFloor(fl, "on_accent", "accent");
    out.push({ kind: "legible", label: "on_accent/accent", tint, flc, fw });
  }
  return out;
}

/* Near-black and near-white at the theme's own tint, which `on_accent` is chosen between. */
const poles = (tint) => [[0.16, tint], [0.985, tint * 0.5]];

/* Whether pole `i`'s extreme reaches the floor on this accent at all. */
function poleReaches(accent, i, [tint, nh], snap, flc, fw) {
  const c = snap(oklchToRgb(i === 0 ? 0.0 : 1.0, poles(tint)[i][1], nh));
  return Math.abs(apcaRgb(c, accent)) >= flc && wcagRgb(c, accent) >= fw;
}

/* The first binding `c` misses, or null. */
function unmet(c, binds, snap) {
  for (const b of binds) {
    let miss;
    if (b.kind === "apca") {
      const [txt, bg] = b.sense ? [c, b.other] : [b.other, c];
      miss = Math.abs(apcaRgb(txt, bg)) < b.flc || wcagRgb(txt, bg) < b.fw;
    } else if (b.kind === "distinct") {
      miss = same(c, b.other);
    } else if (b.kind === "legible") {
      miss = !(poleReaches(c, 0, b.tint, snap, b.flc, b.fw) || poleReaches(c, 1, b.tint, snap, b.flc, b.fw));
    } else {
      miss = same(c, b.other) || b.sense * (rgbToOklch(c)[0] - rgbToOklch(b.other)[0]) < b.flc;
    }
    if (miss) return b;
  }
  return null;
}

function walk(L0, C, h, snap, binds) {
  const failed = new Set(), clamped = new Set();   // unmet() depends on the colour alone; past 0 or 1 a side repeats
  for (let k = 0; k <= LAT.max_steps; k++) {
    for (const sgn of k === 0 ? [0] : [1, -1]) {
      if (clamped.has(sgn)) continue;
      const raw = L0 + sgn * k * LAT.step_L, L = Math.min(1, Math.max(0, raw));
      if (raw !== L) clamped.add(sgn);
      const c = snap(oklchToRgb(L, C, h)), key = (c[0] << 16) | (c[1] << 8) | c[2];
      if (failed.has(key)) continue;
      if (!unmet(c, binds, snap)) return [c, k];
      failed.add(key);
    }
  }
  return [null, -1];
}

/* No representable colour holds a floor: theme.py's Unsatisfiable, worded as the panel words it. */
class Unsatisfiable extends Error {
  constructor(token, L0, C, h, snap, binds) {
    const got = hexs(snap(oklchToRgb(L0, C, h)));
    const b = unmet(unhex(got), binds, snap);
    super(`colour: token \`${token}\` cannot be placed - no representable colour satisfies ${b.label} at floor ${b.flc} (closest miss ${got})`);
    Object.assign(this, { token, constraint: b.label, floor: b.flc, display: "colour", got });
  }
}

/* --------------------------------------------------------- derivation --- */

/* Each token's ideal (L, C, h), the ladder's signed steps, and the tint and hue the accent's poles use. */
function plan(direction, seed, mode) {
  const d = THEME.directions[direction];
  const [, Cs, hs] = rgbToOklch(unhex(seed));
  const grey = Cs < THEME.grey_seed_chroma;
  const hue = grey ? d.default_hue : hs;
  const [lo, hi] = d.accent_c;
  const accC = grey ? THEME.grey_seed_accent_c : Math.min(Math.max(Cs, lo), hi);
  let r, tint, nh, mutedK, semC, acc, fg;
  if (mode === "night") {
    const n = THEME.night;
    [r, nh, tint, mutedK, semC] = [n.L, n.hue, n.tint, 2.2, n.semantic_chroma];
    const m = n.hue_pull_max;
    const ah = pmod(nh + Math.max(-m, Math.min(m, pmod(hue - nh + 540, 360) - 180)) * n.hue_pull_factor, 360);
    acc = [["accent", r.accent, 0.09, ah], ["accent_container", r.acc_c, 0.05, ah], ["on_accent_container", r.on_acc_c, 0.06, ah]];
    fg = ["fg", r.fg, 0.045, 75.0];
  } else {
    [r, tint, nh, mutedK, semC] = [d[mode], d.tint, hue, 2.0, 1.0];
    acc = [["accent", r.accent, accC, hue], ["accent_container", r.acc_c, accC * 0.5, hue],
      ["on_accent_container", r.on_acc_c, accC * 0.6, hue]];
    fg = ["fg", r.fg, tint * 0.6, hue];
  }
  const ladder = {};
  for (const [prev, cur, pk, ck] of [["bg", "surface_1", "bg", "s1"], ["surface_1", "surface_2", "s1", "s2"],
    ["surface_2", "surface_3", "s2", "s3"]]) {
    ladder[cur] = [prev, THEME.ladder.colour_dL, r[ck] >= r[pk] ? 1.0 : -1.0];
  }
  const specs = [["bg", r.bg, tint, nh], ["surface_1", r.s1, tint, nh], ["surface_2", r.s2, tint, nh],
    ["surface_3", r.s3, tint, nh], fg, ["muted", r.muted, tint * mutedK, nh], ["outline", r.outline, tint * 1.6, nh],
    acc[0], ["on_accent"], acc[1], acc[2]];
  for (const [k, sm] of Object.entries(THEME.semantic)) {
    if (!k.startsWith("_")) specs.push([k, sm.L[mode], sm.c * semC, sm.h]);
  }
  return { specs, ladder, tint, nh };
}

/* A server's colour as an ideal (L, C, h) and the lattice it walks on: a grey keeps to the neutral axis. @req UI-61 */
function givenPoint(g) {
  const [L, C, h] = rgbToOklch(g);
  return g[0] === g[1] && g[1] === g[2] ? [[L, 0.0, 0.0], snap565Axis] : [[L, C, h], snap565];
}

/* A given token walks from the server's colour and answers to no ladder floor. */
function givenSpec(spec, given, ladder) {
  const name = spec[0];
  if (!(name in given)) return [spec, snap565, ladder];
  const lad = { ...ladder };
  delete lad[name];
  const [point, snap] = givenPoint(given[name]);
  return [[name, ...point], snap, lad];
}

/* on_accent is decided: the pole reading better on the snapped accent, else the other, walked outward. */
function placeOnAccent(t, fl, ladder, tint, nh) {
  const p = poles(tint);
  const c0 = snap565(oklchToRgb(p[0][0], p[0][1], nh)), c1 = snap565(oklchToRgb(p[1][0], p[1][1], nh));
  const [flc, fw] = pairFloor(fl, "on_accent", "accent");
  const reach = [0, 1].map((i) => poleReaches(t.accent, i, [tint, nh], snap565, flc, fw));
  let first = Math.abs(apcaRgb(c1, t.accent)) > Math.abs(apcaRgb(c0, t.accent)) ? 1 : 0;
  if (!reach[first]) first = 1 - first;
  const binds = bindings("on_accent", t, fl, ladder);
  const [c, k] = reach[first] ? walk(p[first][0], p[first][1], nh, snap565, binds) : [null, -1];
  if (!c) throw new Unsatisfiable("on_accent", p[first][0], p[first][1], nh, snap565, binds);
  return [c, k];
}

/* theme.py's _colour_tokens on RGB565: every token placed against partners already on the lattice. */
function place(direction, seed, mode, given) {
  const { specs, ladder, tint, nh } = plan(direction, seed, mode);
  const fl = floorsFor(mode);
  const t = {}, steps = {};
  for (const raw of specs) {
    const [spec, snap, lad] = givenSpec(raw, given, ladder);
    if (spec.length === 1) {
      [t.on_accent, steps.on_accent] = placeOnAccent(t, fl, ladder, tint, nh);
      continue;
    }
    const [name, L, C, h] = spec;
    const binds = bindings(name, t, fl, lad, [tint, nh]);
    const [c, k] = walk(L, C, h, snap, binds);
    if (!c) throw new Unsatisfiable(name, L, C, h, snap, binds);
    [t[name], steps[name]] = [c, k];
  }
  return { t, steps };
}

/* ------------------------------------------------------------ message --- */
// panel/main/plug_view.c's read_theme(): what a panel takes from dn/lumilang/theme and what it refuses.

const REFUSED_MAX = 8;

function refuse(refused, key, why) {
  if (Object.keys(refused).length < REFUSED_MAX) refused[String(key).slice(0, 23).replace(/[^A-Za-z0-9_-]/g, "?")] = why;
}

function takeColors(colors, refused) {
  const given = {};
  for (const [k, v] of Object.entries(colors)) {
    if (!TOKENS.includes(k)) refuse(refused, k, "not a token");
    else if (!isHex(v)) refuse(refused, k, "not #rrggbb");
    else given[k] = v.toLowerCase();
  }
  return given;
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * What a panel takes from a dn/lumilang/theme message, and what it refuses, as plug_view.c reads it.
 * @param {unknown} msg the message, parsed
 * @returns {{seed?: string, mode?: string, colors: Record<string, string>, refused: Record<string, string>}}
 */
export function checkMessage(msg) {
  const out = { colors: {}, refused: {} };
  if (!isObject(msg)) return out;
  for (const [k, v] of Object.entries(msg)) {
    if (k === "seed") {
      if (isHex(v)) out.seed = v.toLowerCase();
      else refuse(out.refused, k, "not #rrggbb");
    } else if (k === "mode") {
      if (MODES.includes(v)) out.mode = v;
      else refuse(out.refused, k, "not dark, light or night");
    } else if (k === "colors" && isObject(v)) {
      out.colors = takeColors(v, out.refused);
    } else {
      refuse(out.refused, k, "not seed, mode or colors");
    }
  }
  return out;
}

/* ------------------------------------------------------------- public --- */

/** `direction-mode`, as the panel names its theme on up/lumilang/theme. @type {(direction: string, mode: string) => string} */
export const themeId = (direction, mode) => `${direction}-${mode}`;

/**
 * A panel's theme id (up/lumilang/theme's `theme`) as its direction, mode and display class; null if it is none.
 * @param {string} id
 * @returns {{direction: string, mode: string, display: string} | null}
 */
export function parseThemeId(id) {
  const [direction, mode, display = "colour", ...rest] = String(id).split("-");
  return THEME.directions[direction] && MODES.includes(mode) && !rest.length ? { direction, mode, display } : null;
}

/**
 * Every token for a seed, a direction and a mode, with a server's colours walked onto the floors - what
 * lumilang/theme.py's derive() and the panel's lumilang_theme_give() produce on the colour display class.
 *
 * `walked`, `refused` and `ignored` are what the panel reports on up/lumilang/theme: each given colour the
 * floors moved, `[given, shown]`; each key it could not take, with why; `"night"` when the colours were
 * ignored at night. When no representable colour holds a floor, `tokens` is null and `error` says which
 * token, pair and floor, worded as the panel's `{"theme", "error"}` answer; the panel keeps its old theme.
 *
 * @param {{seed?: string, direction?: string, mode?: string, overrides?: Record<string, string>}} [theme]
 * @returns {{theme: string, tokens: Record<string, string> | null, walked: Record<string, [string, string]>,
 *   refused: Record<string, string>, ignored?: string,
 *   error?: {message: string, token: string, constraint: string, floor: number, got: string}}}
 */
export function derive({ seed, direction = DEFAULT.direction, mode = DEFAULT.mode, overrides = {} } = {}) {
  if (!THEME.directions[direction]) throw new TypeError(`no such direction: ${direction}`);
  if (!MODES.includes(mode)) throw new TypeError(`no such mode: ${mode}`);
  const refused = {};
  if (seed !== undefined && !isHex(seed)) {
    refuse(refused, "seed", "not #rrggbb");
    seed = undefined;
  }
  const valid = takeColors(isObject(overrides) ? overrides : {}, refused);
  const any = Object.keys(valid).length > 0;
  const given = mode === "night" ? {} : Object.fromEntries(Object.entries(valid).map(([k, v]) => [k, unhex(v)]));
  const out = { theme: themeId(direction, mode), tokens: null, walked: {}, refused };
  if (any && mode === "night") out.ignored = "night";
  let placed;
  try {
    placed = place(direction, (seed ?? THEME.directions[direction].seed).toLowerCase(), mode, given);
  } catch (e) {
    if (!(e instanceof Unsatisfiable)) throw e;
    const { message, token, constraint, floor, got } = e;
    return { ...out, error: { message, token, constraint, floor, got } };
  }
  out.tokens = Object.fromEntries(TOKENS.map((k) => [k, hexs(placed.t[k])]));
  for (const k of TOKENS) {
    if (k in given && placed.steps[k] > 0) out.walked[k] = [hexs(given[k]), out.tokens[k]];
  }
  return out;
}

/* The order the panel places tokens in: a pair binds the later of its two. */
const ORDER = plan(DEFAULT.direction, DEFAULT.seed, DEFAULT.mode).specs.map(([name]) => name);

/**
 * Per overridden token, what the panel shows before any walk (a grey on the neutral axis) and each floor it
 * answers to - a pair whose other token the panel places first, taken from `tokens`, and for `accent` that
 * some `on_accent` can be read on it - as the panel grades it. `ok: false` is exactly a token derive() walks;
 * cheap enough for every keystroke. Night ignores given colours, so it is graded as dark.
 * @param {{seed?: string, direction?: string, mode?: string}} theme the theme the overrides are laid over
 * @param {Record<string, string>} tokens the panel's tokens, such as derive({...theme, overrides}).tokens
 * @param {Record<string, string>} overrides token -> `#rrggbb`
 * @returns {Record<string, {ok: boolean, refused?: string, shown?: string, floors: Array<{pair: string,
 *   lc?: number, wcag?: number, floor: [number, number], ok: boolean}>}>}
 */
export function checkOverrides({ seed, direction = DEFAULT.direction, mode = DEFAULT.mode } = {}, tokens, overrides) {
  const graded = mode === "night" ? "dark" : mode;
  const { tint, nh } = plan(direction, isHex(seed) ? seed : THEME.directions[direction].seed, graded);
  const fl = floorsFor(graded);
  const out = {};
  for (const [k, v] of Object.entries(overrides)) {
    if (!TOKENS.includes(k) || !isHex(v)) {
      out[k] = { ok: false, refused: TOKENS.includes(k) ? "not #rrggbb" : "not a token", floors: [] };
      continue;
    }
    const [[L, C, h], snap] = givenPoint(unhex(v));
    const shown = snap(oklchToRgb(L, C, h));
    const first = Object.fromEntries(ORDER.slice(0, ORDER.indexOf(k)).map((t) => [t, unhex(tokens[t])]));
    const floors = bindings(k, first, fl, {}, [tint, nh]).map((b) => {
      const ok = !unmet(shown, [b], snap);
      if (b.kind !== "apca") return { pair: b.label, floor: [b.flc, b.fw], ok };
      const [txt, bg] = b.sense ? [shown, b.other] : [b.other, shown];
      return { pair: b.label, lc: apcaRgb(txt, bg), wcag: wcagRgb(txt, bg), floor: [b.flc, b.fw], ok };
    });
    out[k] = { ok: floors.every((f) => f.ok), shown: hexs(shown), floors };
  }
  return out;
}

/**
 * A random seed, `#rrggbb`: any hue, at a chroma and lightness that read as a colour. Deterministic for a given `rng`.
 * @param {() => number} [rng] uniform in [0, 1)
 * @returns {string}
 */
export function randomSeed(rng = Math.random) {
  const h = rng() * 360, C = 0.10 + rng() * 0.12, L = 0.55 + rng() * 0.2;
  return hexs(oklchToRgb(L, C, h));
}

/**
 * A random theme for a "surprise me" button: a random seed in a random direction (or the one given), in
 * `mode` (a person's light or dark is theirs, not chance's). Every one derives; one that would not is drawn again.
 * @param {{rng?: () => number, direction?: string, mode?: string}} [opts]
 * @returns {{seed: string, direction: string, mode: string}}
 */
export function randomTheme({ rng = Math.random, direction, mode = DEFAULT.mode } = {}) {
  for (;;) {
    const theme = { seed: randomSeed(rng), direction: direction ?? DIRECTIONS[Math.floor(rng() * DIRECTIONS.length)].id, mode };
    if (derive(theme).tokens) return theme;
  }
}

/**
 * The dn/lumilang/theme message that puts this theme on a panel, with no firmware change. The message names no
 * direction, so a theme with one goes as all its colours, which a panel in any direction takes unwalked; one
 * without goes as its overrides over the panel's own direction. At night a panel ignores colours, so none
 * are sent. Throws on a key the panel would refuse, or a theme no colour satisfies.
 * @param {{seed?: string, direction?: string, mode?: string, overrides?: Record<string, string>}} theme
 * @returns {{seed?: string, mode?: string, colors?: Record<string, string>}}
 */
export function toThemeMessage({ seed, direction, mode, overrides = {} }) {
  const msg = {};
  if (seed !== undefined || direction !== undefined) msg.seed = seed ?? THEME.directions[direction]?.seed;
  if (mode !== undefined || direction !== undefined) msg.mode = mode ?? DEFAULT.mode;
  if (msg.mode !== "night") msg.colors = overrides;
  const took = checkMessage(msg);
  if (Object.keys(took.refused).length) throw new TypeError(`a panel refuses ${JSON.stringify(took.refused)}`);
  const out = { seed: took.seed, mode: took.mode, colors: took.colors };
  if (msg.colors && direction !== undefined) {
    const d = derive({ seed: out.seed, direction, mode: out.mode, overrides });
    if (d.error) throw new RangeError(d.error.message);
    out.colors = d.tokens;
  }
  for (const k of ["seed", "mode"]) if (out[k] === undefined) delete out[k];
  if (!Object.keys(out.colors).length) delete out.colors;
  return out;
}
