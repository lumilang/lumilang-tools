/* An icon the panel does not hold as a bitmap, written as the vector path it is: the ONE rule every surface that lets an AI draw uses
 * (the MCP server, the website's "describe one", Home Assistant), so an AI writes `mdi:<any name>` on an `image` and the document that
 * leaves the server carries the paths.
 *
 * An `image` whose `src` is a literal `mdi:` name (any case; written lower-case) or a pick of two (`{on == 1 ? 'mdi:lock' : 'mdi:lock-open'}`):
 *   stays an image:  a built-in bitmap (`builtins`) drawn at 24 px (`fit: none`, or the smaller side of its box is 24 px, a side not stated being 24 px);
 *                    inside an `each` list (a group is refused there) or a `shapes` group; with `fit` cover or fill; with a key only an image takes
 *                    (`while`, `hit`, `zone`, `disabled`, `checked`, `motion`, `touch-action`, `transition-*`), also in its class; with a class
 *                    chosen by the state; with a tint no path can read; with a side of 0 or a bound `binding`; with a size not known when compiling
 *                    (a percentage, `fill`) when every name is a built-in (the engine letterboxes the bitmap);
 *   becomes a path:  every other image whose names exist: a `shapes` group on the image's box (a side not stated is 24 px, as the engine takes it; a side
 *                    stated in the node, its style or its class) with one `path` on a `view` that centres the 24 grid in it, so the icon is the smaller side
 *                    and neighbours do not move. `tint` (node, style or class) is the path's `fill-color`; a pick of two literals is a class pick over two
 *                    classes the rule names freely; a function call (`{mix(...)}`) is `fill-color` as written. `opacity` (node, style or class) is the path's.
 *                    A size not known when compiling, with a name that is no built-in, is the side that is known (24 px when none is) on both sides.
 *                    A `src` pick of two names is two paths, the group computes `icon` (1 or 2) once; the second path shows while `icon` has no value, as the
 *                    else branch of the pick did;
 *   unknown name:    left as it is, for the checker to refuse, and reported with the nearest names (at most 8 names, each looked up once, 40 characters).
 * Strings the rule reads are at most 255 characters (the engine's limit) and are read without backtracking. `note: true` writes the names
 * on the group as `_icon`, so a tool can say which icon a group was.
 *
 * No imports: `icons` is { has(name), iconShape(name), nearest(name, n) } (the bundle's own exports). Cases: vector_cases.json. @req UI-210 */

export const NATIVE_PX = 24;
export const MAX_STRING = 255;
const MM = 25.4;
const NEAREST_CHARS = 40, MAX_UNKNOWN = 8;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** A side as pixels: a number is px, "12mm" is mm at `dpi`, "12px" px; null when it is not known when compiling (a percentage, a binding, mm without a dpi). */
export function sidePx(v, dpi) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v !== "string" || v.length > 24) return null;
  const m = /^(\d+(?:\.\d+)?)(mm|px)?$/.exec(v.trim());
  if (!m) return null;
  if (m[2] === "mm") return dpi ? Number(m[1]) * dpi / MM : null;
  return Number(m[1]);
}

/** true when the icon is drawn at the built-in bitmap's own size: `fit: none`, or the smaller side of its box is 24 px (a side not stated is 24 px; an icon is letterboxed).
 * `width` and `height` are the sides as the node, its style or its class state them (undefined when none does). */
export function isNativeSize(node, dpi, width = node.width, height = node.height) {
  if (node.fit === "none") return true;
  const a = sidePx(width ?? NATIVE_PX, dpi), b = sidePx(height ?? NATIVE_PX, dpi);
  return a !== null && b !== null && Math.round(Math.min(a, b)) === NATIVE_PX;
}

/** Keys an `image` takes and a `shapes` group does not: an icon that has one stays an image (a look, a state, a hit area the group cannot hold). */
export const IMAGE_ONLY = ["checked", "disabled", "hit", "hit-items", "motion", "touch-action", "transition-duration", "transition-property", "while", "zone"];

const MAX_PICK = 16;
/** The index of the first `?` outside single quotes at or after `from`, or -1. One pass. */
function questionMark(s, from) {
  let quoted = false;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (c === "'") quoted = !quoted;
    else if (c === "?" && !quoted) return i;
  }
  return -1;
}
/** `{c1 ? 'a' : c2 ? 'b' : 'c'}` (picks of written literals, nested in the else branch; a condition may compare text, `s == 'home'`) as { conds: [c1, c2], leaves: ['a', 'b', 'c'] }, or null.
 * Read in one pass, never by a pattern that backtracks on spaces; at most 255 characters, 16 leaves. */
export function pick(s) {
  if (typeof s !== "string" || s.length > MAX_STRING || s[0] !== "{" || s.at(-1) !== "}") return null;
  let rest = s.slice(1, -1).trim();
  const conds = [], leaves = [];
  for (let depth = 0; depth < MAX_PICK; depth++) {
    const q = questionMark(rest, 0);
    if (q < 1) return null;
    const cond = rest.slice(0, q).trim(), after = rest.slice(q + 1).trim();
    if (!cond || /[{}]/.test(cond) || after[0] !== "'") return null;
    const close = after.indexOf("'", 1);
    if (close < 0) return null;
    const colon = after.slice(close + 1).trim();
    if (colon[0] !== ":") return null;
    const next = colon.slice(1).trim();
    conds.push(cond); leaves.push(after.slice(1, close));
    const last = next.slice(1, -1);
    if (next[0] === "'" && next.length >= 2 && next.at(-1) === "'" && !last.includes("'") && questionMark(next, 0) < 0) { leaves.push(last); return { conds, leaves }; }
    rest = next;
  }
  return null;
}
/** The pick written again with `leaves` in place of its leaves, quoted: `{c1 ? 'a' : c2 ? 'b' : 'c'}`. */
const pickWith = (p, leaves) => `{${p.conds.map((c, i) => `${c} ? '${leaves[i]}' : `).join("")}'${leaves.at(-1)}'}`;
/** The number of the picked leaf as a number expression: `{c1 ? 1 : c2 ? 2 : 3}`. */
const pickNumber = (p) => `{${p.conds.map((c, i) => `${c} ? ${i + 1} : `).join("")}${p.leaves.length}}`;

/** The classes a node names plainly, [name...]; and `picks`, the ones chosen by the state as parsed picks (null when one is some other expression). */
const classNames = (node) => [node.class ?? []].flat().filter((n) => typeof n === "string" && !n.includes("{"));
const classPicks = (node) => { const out = []; for (const n of [node.class ?? []].flat()) { if (typeof n === "string" && !n.includes("{")) continue; const p = pick(n); if (!p) return null; out.push(p); } return out; };

/** The value of a look as the node states it: on the node, in its style, else in its last class that has it; undefined when none does. */
function lookOf(node, key, known) {
  if (node[key] !== undefined) return node[key];
  if (isObj(node.style) && node.style[key] !== undefined) return node.style[key];
  let value;
  for (const n of classNames(node)) if (isObj(known[n]) && known[n][key] !== undefined) value = known[n][key];
  return value;
}

/** A free class name: not in the document's classes, not among those this rule made. */
function freeClass(ctx, prefix) {
  const { classes, known = {} } = ctx;
  for (let n = 0; ; n++) { const id = `${prefix}${n || ""}`; if (!(id in classes) && !(id in known)) return id; }
}

/** The group a vector icon is, or { keep: reason } when the icon cannot be one. `shapes` the shape of each name (several for a pick, with `pickOfNames`). */
export function iconNode(node, shapes, ctx) {
  const { classes, known = {}, dpi, names: picked, tints = new Map() } = ctx;
  const { src: _s, alt: _a, tint: _t, fit: _f, radius: _r, width: _w, height: _h, ...rest } = node;   // opacity stays on the group: it dims the group's own background
  const two = shapes.length > 1;
  if ("binding" in rest && two) return { keep: "it already has a binding" };
  const picks = classPicks(node), look = {};
  if (picks === null) return { keep: "its class is an expression the rule cannot read" };
  const stated = picks.length ? (node.tint ?? (isObj(node.style) ? node.style.tint : undefined)) : lookOf(node, "tint", known);   // with a picked class the classes decide in order, below
  /* A class of the image, written for the path: its tint as `fill-color` and its opacity, under a name no other node uses; "" when it paints nothing, null when it paints with an expression. */
  const copy = (leaf) => {
    if (leaf === "") return "";
    if (!tints.has(leaf)) {
      const own = isObj(known[leaf]) ? known[leaf] : {}, tint = own["fill-color"] ?? own.tint, paint = {};
      if (tint !== undefined) paint["fill-color"] = tint;
      if (own.opacity !== undefined) paint.opacity = own.opacity;
      if (typeof tint === "string" && tint.includes("{")) tints.set(leaf, null);
      else if (!Object.keys(paint).length) tints.set(leaf, "");
      else { const id = freeClass(ctx, "icon_c"); classes[id] = paint; tints.set(leaf, id); }
    }
    return tints.get(leaf);
  };
  const ownOpacity = node.opacity ?? (isObj(node.style) ? node.style.opacity : undefined);
  if (stated === undefined && picks.length) {   // the classes in the order the node writes them, the picked one last wins as it does on the image
    const entries = [node.class].flat().map((entry) => {
      const p = typeof entry === "string" && entry.includes("{") ? pick(entry) : null;
      return p ? { p, ids: p.leaves.map(copy) } : { id: copy(entry) };
    });
    if (entries.some((e) => (e.ids ?? [e.id]).includes(null))) return { keep: "a class of it paints with an expression" };
    const list = entries.map((e) => (e.p ? pickWith(e.p, e.ids) : e.id)).filter((x) => x !== "");
    if (list.length) look.class = list;
    const paints = (id) => id !== "" && (classes[id]?.["fill-color"] !== undefined);
    if (!entries.some((e) => (e.ids ?? [e.id]).some(paints))) look["fill-color"] = "fg";
    if (ownOpacity !== undefined) look.opacity = ownOpacity;
  } else if (stated === undefined) look["fill-color"] = "fg";
  else if (typeof stated !== "string" || stated.length > MAX_STRING) return { keep: "its tint is not a colour" };
  else {
    const p = pick(stated);
    if (p) {   // every branch a written colour: a class pick (a shapes child is painted by its class, and `fill-color` takes no pick)
      const ids = p.leaves.map((t) => { const key = `t:${t}`; if (!tints.has(key)) { const id = freeClass(ctx, "icon_t"); classes[id] = { "fill-color": t }; tints.set(key, id); } return tints.get(key); });
      look.class = [pickWith(p, ids)];
    } else look["fill-color"] = stated;   // a colour, or any expression: the path reads it as the bitmap did
  }
  if (picks.length && stated !== undefined) {   // the icon states its own tint: a picked class still dims it
    const only = (leaf) => {
      const o = isObj(known[leaf]) ? known[leaf].opacity : undefined, key = `o:${leaf}`;
      if (o === undefined) return "";
      if (!tints.has(key)) { const id = freeClass(ctx, "icon_o"); classes[id] = { opacity: o }; tints.set(key, id); }
      return tints.get(key);
    };
    const dims = picks.map((p) => ({ p, ids: p.leaves.map(only) })).filter((e) => e.ids.some((id) => id !== ""));
    if (dims.length) look.class = [...(look.class ?? []), ...dims.map((e) => pickWith(e.p, e.ids))];
  }
  if (!picks.length || stated !== undefined) { const opacity = lookOf(node, "opacity", known); if (opacity !== undefined) look.opacity = opacity; }
  if (two && picked.expr.length > 200) return { keep: "its pick is too long" };
  const wv = lookOf(node, "width", known), hv = lookOf(node, "height", known);
  let w = sidePx(wv ?? NATIVE_PX, dpi), h = sidePx(hv ?? NATIVE_PX, dpi), width = wv ?? NATIVE_PX, height = hv ?? NATIVE_PX;
  if (w === null || h === null) {   // a size not known when compiling: the side that is known on both
    const one = w !== null ? [wv ?? NATIVE_PX, w] : h !== null ? [hv ?? NATIVE_PX, h] : [NATIVE_PX, NATIVE_PX];
    width = height = one[0]; w = h = one[1];
  }
  if (!(w > 0 && h > 0)) return { keep: "a side of it is 0" };
  const r = w / h, round = (n) => Math.round(n * 1000) / 1000;
  const view = Math.abs(r - 1) < 0.01 ? [0, 0, 24, 24] : r > 1 ? [-12 * (r - 1), 0, 24 * r, 24] : [0, -12 * (1 / r - 1), 24, 24 / r];
  const n = shapes.length;
  /* The group computes which name once (`icon`, 1..n); every path but the last is hidden unless it is its number, the last one shows while `icon` has no value, as the else branch did. */
  const hide = (i) => (i < n - 1 ? `{icon != ${i + 1}}` : n === 2 ? "{icon == 1}" : `{icon >= 1 && icon < ${n}}`);
  const paths = shapes.map((g, i) => ({ ...g.children[0], ...look, view: view.map(round), ...(two ? { hidden: hide(i) } : {}) }));
  if (isObj(rest.style)) {   // what moved to the path leaves the group's style
    const { tint: _x, width: _z, height: _v, ...style } = rest.style;   // opacity stays too
    if (Object.keys(style).length) rest.style = style; else delete rest.style;
  }
  return { node: { ...rest, type: "shapes", width, height, ...(two ? { binding: { icon: picked.expr } } : {}), children: paths } };
}

/** Walks `doc` (mutating nothing) and returns { doc, fixes, unknown, kept, written }: the document with every vector icon written as its path;
 * `fixes` one line for all of them; `unknown` the names left for the checker, each { pointer, name, nearest }; `kept` the icons that stay images and
 * why, each { pointer, name, reason } (not those a built-in at 24 px); `written` the pointers of the groups.
 * opts: { icons, builtins (Set of full names, "mdi:play"), dpi, note }. */
export function vectorIcons(doc, { icons, builtins = new Set(), dpi, note = false } = {}) {
  const unknown = [], kept = [], written = [], classes = {}, tints = new Map(), nearestOf = new Map();
  let lowered = 0;
  const base = isObj(doc) && isObj(doc.classes) ? doc.classes : {};
  const nearest = (name) => { if (!nearestOf.has(name)) nearestOf.set(name, icons.nearest(name.slice(0, NEAREST_CHARS), 5)); return nearestOf.get(name); };
  const walk = (v, ptr, ctx) => {
    if (Array.isArray(v)) return v.map((x, i) => walk(x, `${ptr}/${i}`, ctx));
    if (!isObj(v)) return v;
    if (/^\/components\/[^/]+$/.test(ptr) && isObj(v.classes)) ctx = { ...ctx, known: { ...ctx.known, ...v.classes } };
    if (v.type === "image" && typeof v.src === "string" && v.src.length <= MAX_STRING && !ctx.inShapes) {
      const p = pick(v.src), raw = p ? p.leaves : [v.src];
      if (raw.every((n) => /^mdi:/i.test(n))) {
        const names = raw.map((n) => n.toLowerCase()), bare = names.map((n) => n.slice(4));
        const missing = [...new Set(names.filter((n) => !icons.has(n.slice(4))))];
        if (missing.length) {
          for (const n of missing) if (unknown.length < MAX_UNKNOWN) unknown.push({ pointer: ptr, name: n, nearest: nearest(n.slice(4)) });
          return v;
        }
        const lower = (node) => { if (names.every((n, i) => n === raw[i])) return node; lowered++; return { ...node, src: p ? pickWith(p, names) : names[0] }; };
        const stay = (reason) => { kept.push({ pointer: ptr, name: raw.join("' or '"), reason }); return lower(v); };
        const allBuiltin = names.every((n) => builtins.has(n));
        if (ctx.inEach) return stay("it stands in a list row (each), where a vector group is refused");
        const picks = classPicks(v), classHere = [...classNames(v), ...(picks ?? []).flatMap((q) => q.leaves)];
        const only = IMAGE_ONLY.find((k) => k in v) ?? classHere.flatMap((n) => IMAGE_ONLY.filter((k) => isObj(ctx.known[n]) && k in ctx.known[n]))[0];
        if (only) return stay(`it has a \`${only}\` look, which a vector group cannot take`);
        if (v.fit === "cover" || v.fit === "fill") return stay(`its \`fit\` is ${v.fit}`);
        const wv = lookOf(v, "width", ctx.known), hv = lookOf(v, "height", ctx.known);
        const native = allBuiltin && isNativeSize(v, dpi, wv, hv);
        if (native) return lower(v);
        const unsized = sidePx(wv ?? NATIVE_PX, dpi) === null || sidePx(hv ?? NATIVE_PX, dpi) === null;
        if (allBuiltin && unsized) return stay("its size is not known when compiling, and the bitmap is letterboxed");
        const out = iconNode(v, bare.map((n) => icons.iconShape(n)), { classes, known: ctx.known, dpi, names: p ? { expr: pickNumber(p) } : undefined, tints });
        if (out.keep) return stay(out.keep);
        written.push(ptr);
        return note ? { ...out.node, _icon: names.join(" or ") } : out.node;
      }
    }
    const inShapes = ctx.inShapes || v.type === "shapes";
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = walk(x, `${ptr}/${k.replace(/~/g, "~0").replace(/\//g, "~1")}`, { ...ctx, inShapes, inEach: ctx.inEach || "each" in v });
    return out;
  };
  let out = walk(doc, "", { inEach: false, inShapes: false, known: base });
  if (Object.keys(classes).length && isObj(out)) out = { ...out, classes: { ...(isObj(out.classes) ? out.classes : {}), ...classes } };
  const fixes = [];
  if (written.length) fixes.push(`${written.length} icon${written.length > 1 ? "s" : ""} written as a vector path, sharp at any size (${written.slice(0, 3).join(", ")}${written.length > 3 ? ", ..." : ""}).`);
  if (lowered) fixes.push(`${lowered} icon name${lowered > 1 ? "s" : ""} written in lower case.`);
  return { doc: out, fixes, unknown, kept, written };
}
