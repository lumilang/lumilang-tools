/* An icon the panel does not hold as a bitmap, written as the vector path it is: the ONE rule every surface that lets an AI draw uses
 * (the MCP server, the website's "describe one", Home Assistant), so an AI writes `mdi:<any name>` on an `image` and the document that
 * leaves the server carries the paths.
 *
 *   native: a name the panel holds as a built-in bitmap (`builtins`), drawn at exactly 24 x 24 px (no width and height on the node, or
 *           both resolving to 24 px at `dpi`, or `fit: none`) stays an `image`;
 *   path:   every other size, a size not known when compiling (a percentage), and every other name that exists becomes a `shapes`
 *           group of one `path` on `view` [0, 0, 24, 24]; the group's box is the image's box (its smaller side when both sides are
 *           stated, an image being letterboxed), `tint` becomes the path's `fill-color` (a token, a binding or a condition alike);
 *   unknown: a name the Material Design set lacks is left as it is, for the checker to refuse, and reported with its nearest names.
 * An `image` whose `src` is not a literal `mdi:` name (a key, a link, inline data, a pick) is not touched.
 *
 * No imports: `icons` is { has(name), iconShape(name, opts), nearest(name, n) } (the bundle's own exports). Cases: vector_cases.json. @req UI-168 */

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

/** true when the image is drawn at the built-in bitmap's own size: no side stated, both sides 24 px, or `fit: none`. */
export function isNativeSize(node, dpi) {
  if (node.fit === "none") return true;
  const sides = ["width", "height"].filter((k) => node[k] !== undefined);
  return sides.every((k) => { const px = sidePx(node[k], dpi); return px !== null && Math.round(px) === NATIVE_PX; });
}

/** The group a vector icon is: the image's keys but what only an image has (`src`, `alt`, `fit`, `radius`: a shapes group takes no `alt`), a box the size of the image's, one path painted by `tint`. */
export function iconNode(node, shape) {
  const { src: _s, alt: _a, tint, fit: _f, radius: _r, width, height, ...rest } = node;
  const path = { ...shape.children[0] };
  path["fill-color"] = tint ?? "fg";
  let side = width ?? height ?? NATIVE_PX, other = side;
  if (width !== undefined && height !== undefined) { side = width; other = height; }
  return { ...rest, type: "shapes", width: side, height: other, children: [path] };
}

/** Walks `doc` (mutating nothing) and returns { doc, fixes, unknown }: the document with every vector icon written as its path, one line a
 * change in `fixes`, and `unknown` the names left for the checker, each { pointer, name, nearest }. opts: { icons, builtins (Set of full names, "mdi:play"), dpi }. */
export function vectorIcons(doc, { icons, builtins = new Set(), dpi } = {}) {
  const fixes = [], unknown = [];
  const side = (n) => (typeof n === "number" ? n : sidePx(n, dpi));
  const walk = (v, ptr) => {
    if (Array.isArray(v)) return v.map((x, i) => walk(x, `${ptr}/${i}`));
    if (!isObj(v)) return v;
    const src = v.type === "image" && typeof v.src === "string" && v.src.startsWith("mdi:") ? v.src : null;
    if (src !== null) {
      const bare = src.slice(4), native = builtins.has(src) && isNativeSize(v, dpi);
      if (native) return v;
      if (!icons.has(bare)) { unknown.push({ pointer: ptr, name: src, nearest: icons.nearest(bare, 5) }); return v; }
      const out = iconNode(v, icons.iconShape(bare));
      if (out.width !== out.height) {
        const a = side(out.width), b = side(out.height);
        if (a !== null && b !== null) out.width = out.height = a <= b ? out.width : out.height;   // letterboxed: the smaller side, as `contain` draws it
      }
      fixes.push(`${ptr}: '${src}' written as a vector path, sharp at any size${builtins.has(src) ? " (its bitmap is 24 px only)" : ""}.`);
      return out;
    }
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = walk(x, `${ptr}/${k.replace(/~/g, "~0").replace(/\//g, "~1")}`);
    return out;
  };
  return { doc: walk(doc, ""), fixes, unknown };
}
