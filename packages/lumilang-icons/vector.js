/* An icon the panel does not hold as a bitmap, written as the vector path it is: the ONE rule every surface that lets an AI draw uses
 * (the MCP server, the website's "describe one", Home Assistant), so an AI writes `mdi:<any name>` on an `image` and the document that
 * leaves the server carries the paths.
 *
 *   native: a name the panel holds as a built-in bitmap (`builtins`), drawn at 24 px (`fit: none`, or the smaller side of its box is 24 px, a side not stated being 24 px) stays an `image`;
 *   path:   every other size, a size not known when compiling (a percentage), and every other name that exists becomes a `shapes`
 *           group of one `path` on `view` [0, 0, 24, 24]; the group's box is the image's box (a side not stated is 24 px, as the engine takes it) and the path is the smaller
 *           side of it, centred (the view is as much wider than the 24 grid as the box is), so neighbours do not move; `tint` becomes the path's `fill-color` (a token or a colour), a pick of two literals
 *           (`{on == 1 ? 'ok' : 'muted'}`) a class pick (the document gets `icon_ok` and `icon_muted` classes, the pick in a list as a class takes it), a function call (`{mix(...)}`)
 *           `fill-color` as written; a tint that is any other expression keeps the image, since a path cannot read it;
 *   pick:   a `src` that picks between two literal names (`{on == 1 ? 'mdi:lock' : 'mdi:lock-open'}`) becomes a group of two paths of which
 *           the state shows one (the group computes `icon` once, 1 or 2; a path is `hidden` when it is not its number);
 *   unknown: a name the Material Design set lacks is left as it is, for the checker to refuse, and reported with its nearest names.
 * An icon inside an `each` list stays an image (a shapes group is refused there).
 * An icon that states a key only an image takes (`while`, `hit`, `zone`, `disabled`, `checked`, `motion`, `touch-action`, `transition-*`) stays an image, and so does one whose class is picked by the state.
 * With no `tint` stated the path takes the `tint` of the node's classes (`classes` of the document) or style, as its `fill-color`.
 * An `image` whose `src` is not a literal `mdi:` name or such a pick (a key, a link, inline data) is not touched.
 *
 * No imports: `icons` is { has(name), iconShape(name, opts), nearest(name, n) } (the bundle's own exports). Cases: vector_cases.json. @req UI-210 */

export const NATIVE_PX = 24;
const MM = 25.4;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** A side as pixels: a number is px, "12mm" is mm at `dpi`, "12px" px; null when it is not known when compiling (a percentage, a binding, mm without a dpi). */
export function sidePx(v, dpi) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v !== "string") return null;
  const m = /^(\d+(?:\.\d+)?)(mm|px)?$/.exec(v.trim());
  if (!m) return null;
  if (m[2] === "mm") return dpi ? Number(m[1]) * dpi / MM : null;
  return Number(m[1]);
}

/** true when the icon is drawn at the built-in bitmap's own size: `fit: none`, or the smaller side of its box is 24 px (a side that is not stated is 24 px, as the engine takes it; an icon is letterboxed). */
export function isNativeSize(node, dpi) {
  if (node.fit === "none") return true;
  const a = sidePx(node.width ?? NATIVE_PX, dpi), b = sidePx(node.height ?? NATIVE_PX, dpi);
  return a !== null && b !== null && Math.round(Math.min(a, b)) === NATIVE_PX;
}

/** Keys an `image` takes and a `shapes` group does not: an icon that has one stays an image (a look, a state, a hit area the group cannot hold). */
const IMAGE_ONLY = ["checked", "disabled", "hit", "hit-items", "motion", "touch-action", "transition-duration", "transition-property", "while", "zone"];
const PICK = /^\{\s*([^?{}]+?)\s*\?\s*'([^']+)'\s*:\s*'([^']+)'\s*\}$/;

/** The paint of a `tint`: absent or a literal colour is the path's `fill-color`; a pick of two literals (`{on == 1 ? 'ok' : 'muted'}`) is a class pick (a shapes child is painted by its
 * class, and `fill-color` takes no pick); another expression is `fill-color` as written when it is a function call (`{mix(...)}`); anything else null: the image stays. */
function paint(tint, classes) {
  if (tint === undefined) return { "fill-color": "fg" };
  if (typeof tint !== "string") return null;
  const pick = PICK.exec(tint);
  if (pick) {
    const name = (t) => `icon_${t.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "").toLowerCase()}`.slice(0, 32);   // a class name is [a-z][a-z0-9_.]{0,31}
    for (const t of [pick[2], pick[3]]) classes[name(t)] = { "fill-color": t };
    return { class: [`{${pick[1]} ? '${name(pick[2])}' : '${name(pick[3])}'}`] };
  }
  if (!tint.includes("{")) return { "fill-color": tint };
  return /^\{\s*[a-z_]+\(.*\)\s*\}$/.test(tint) ? { "fill-color": tint } : null;
}

/** The group a vector icon is: the image's keys but what only an image has (`src`, `alt`, `fit`, `radius`, `tint`: a shapes group takes no `alt`), a box the size of the image's, one path
 * (or, for a `src` that is a pick of two names, two paths of which the state shows one) painted by `tint`. Null when its paint cannot be a path's. `classes` gets the paint classes it needs. */
export function iconNode(node, shapes, classes = {}, dpi, known = {}) {
  const { src: _s, alt: _a, tint: stated, fit: _f, radius: _r, width = NATIVE_PX, height = NATIVE_PX, ...rest } = node;
  /* A tint the node does not state is the one its classes or its style state (the last class wins): the path is painted by `fill-color`, which a class's `tint` does not reach. */
  let tint = stated;
  if (tint === undefined) {
    const names = [node.class ?? []].flat();
    if (names.some((n) => typeof n !== "string" || n.includes("{"))) return null;   // a class that is picked by the state: its tint is not known
    for (const n of names) if (known[n]?.tint !== undefined) tint = known[n].tint;
    if (isObj(node.style) && node.style.tint !== undefined) tint = node.style.tint;
  }
  const look = paint(tint, classes);
  if (look === null) return null;
  const pick = shapes.length > 1;
  if (pick && shapes.cond.length > 200) return null;   // the engine compiles at most 255 program bytes of an expression
  /* The box stays the image's, so neighbours do not move; the icon is the smaller side of it, centred, as `contain` draws it: the view is wider (or taller) than the 24 grid by the box's ratio. */
  const w = sidePx(width, dpi), h = sidePx(height, dpi), r = w !== null && h !== null && h > 0 ? w / h : 1;
  const view = Math.abs(r - 1) < 0.01 ? [0, 0, 24, 24] : r > 1 ? [-12 * (r - 1), 0, 24 * r, 24] : [0, -12 * (1 / r - 1), 24, 24 / r];
  const round = (n) => Math.round(n * 1000) / 1000;
  const children = (pick ? shapes.map((g, i) => ({ ...g.children[0], ...look, hidden: `{icon != ${i + 1}}` })) : [{ ...shapes[0].children[0], ...look }]).map((p) => ({ ...p, view: view.map(round) }));
  if (isObj(rest.style) && "tint" in rest.style) { const { tint: _t, ...style } = rest.style; rest.style = style; if (!Object.keys(style).length) delete rest.style; }
  return { ...rest, type: "shapes", width, height, ...(pick ? { binding: { icon: `{${shapes.cond} ? 1 : 2}` } } : {}), children };
}

/** Walks `doc` (mutating nothing) and returns { doc, fixes, unknown }: the document with every vector icon written as its path, one line a
 * change in `fixes`, and `unknown` the names left for the checker, each { pointer, name, nearest }. opts: { icons, builtins (Set of full names, "mdi:play"), dpi }. */
export function vectorIcons(doc, { icons, builtins = new Set(), dpi } = {}) {
  const fixes = [], unknown = [], classes = {};
  const walk = (v, ptr, inEach = false) => {
    if (Array.isArray(v)) return v.map((x, i) => walk(x, `${ptr}/${i}`, inEach));
    if (!isObj(v)) return v;
    if (v.type === "image" && typeof v.src === "string" && !inEach) {
      const pick = PICK.exec(v.src);
      const names = pick ? [pick[2], pick[3]] : [v.src];
      if (names.every((n) => n.startsWith("mdi:"))) {
        const native = names.every((n) => builtins.has(n)) && isNativeSize(v, dpi);
        const missing = names.filter((n) => !icons.has(n.slice(4)));
        if (native || IMAGE_ONLY.some((k) => k in v)) return v;
        if (missing.length) { for (const n of missing) unknown.push({ pointer: ptr, name: n, nearest: icons.nearest(n.slice(4), 5) }); return v; }
        const shapes = names.map((n) => icons.iconShape(n.slice(4)));
        if (pick) shapes.cond = pick[1];
        const out = iconNode(v, shapes, classes, dpi, isObj(doc) && isObj(doc.classes) ? doc.classes : {});
        if (out === null) return v;
        fixes.push(`${ptr}: '${names.join("' or '")}' written as a vector path, sharp at any size${names.some((n) => builtins.has(n)) ? " (a built-in bitmap is 24 px only)" : ""}.`);
        return out;
      }
    }
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = walk(x, `${ptr}/${k.replace(/~/g, "~0").replace(/\//g, "~1")}`, inEach || "each" in v);
    return out;
  };
  let out = walk(doc, "");
  if (Object.keys(classes).length && isObj(out)) out = { ...out, classes: { ...classes, ...(isObj(out.classes) ? out.classes : {}) } };
  return { doc: out, fixes, unknown };
}
