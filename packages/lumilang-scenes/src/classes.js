/* Class bookkeeping: which classes a document's nodes name, and `tidy`, which writes a class one node names plainly into that
 * node's `style` and drops the classes nothing names (UI-52). Ported from check_examples.py's `_refs`/`_class_uses` and _house.py's
 * `tidy`, so a helper may name classes freely. Pure. */

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * `[name, conditional]` for every class a node's `class` names; a name picked by a value string is conditional.
 * @param {*} s a `class` value: a name, a condition, or a list of them
 * @param {boolean} [cond]
 * @returns {Array<[string, boolean]>}
 */
export function classRefs(s, cond = false) {
  if (typeof s === "string" && s.includes("{")) return [...s.matchAll(/'((?:[^'\\]|\\.)*)'/g)].filter((m) => m[1]).map((m) => [m[1].replace(/\\(.)/g, "$1"), true]);   // a value string names the classes it picks between
  if (typeof s === "string") return [[s, cond]];
  if (Array.isArray(s)) return s.flatMap((x) => classRefs(x, cond));
  if (isObj(s)) return ["then", "else"].filter((k) => k in s).flatMap((k) => classRefs(s[k], true));
  return [];
}

/** Every node under `v` (objects with a `type`), outside `when`, `style`, `class` and notes. @param {*} v @returns {Generator<any>} */
function* nodes(v) {
  if (isObj(v)) {
    if ("type" in v) yield v;
    for (const [k, x] of Object.entries(v)) if (!["when", "style", "class"].includes(k) && !k.startsWith("_")) yield* nodes(x);
  } else if (Array.isArray(v)) for (const x of v) yield* nodes(x);
}

/**
 * The nodes naming each class plainly, and the classes named under a condition or a `when`.
 * @param {*} trees
 * @returns {{uses: Map<string, any[]>, named: Set<string>}}
 */
export function classUses(trees) {
  /** @type {Map<string, any[]>} */
  const uses = new Map();
  /** @type {Set<string>} */
  const named = new Set();
  for (const n of nodes(trees)) {
    for (const [name, cond] of classRefs(n.class)) {
      if (cond) named.add(name);
      else uses.set(name, [...(uses.get(name) ?? []), n]);
    }
    for (const patch of Object.values(n.when ?? {})) for (const [name] of classRefs(patch?.class)) named.add(name);
  }
  return { uses, named };
}

/** Writes class `name` into `node`'s own `style`; false when a later class of the node states one of its keys, which a `style` would then beat. */
function inline(classes, name, node) {
  const ref = node.class;
  const refs = Array.isArray(ref) ? ref : [ref];
  const after = classRefs(refs.slice(refs.indexOf(name) + 1)).map(([r]) => r);
  const own = Object.keys(classes[name]);
  if (after.some((r) => (has(classes, r) ? Object.keys(classes[r]) : []).some((k) => own.includes(k)))) return false;
  node.style = { ...classes[name], ...(node.style ?? {}) };
  const keep = refs.filter((r) => r !== name);
  delete node.class;
  if (keep.length) node.class = keep.length === 1 ? keep[0] : keep;
  return true;
}

/**
 * Drops the classes nothing names and writes a class one node names plainly into that node's `style`. Edits `doc` and returns it.
 * @param {{classes: Record<string, any>, root: any}} doc
 * @returns {typeof doc}
 */
export function tidy(doc) {
  const classes = doc.classes;
  const { uses, named } = classUses([doc.root]);
  for (const name of Object.keys(classes).filter((n) => !named.has(n) && (uses.get(n) ?? []).length < 2)) {
    let all = true;
    for (const node of uses.get(name) ?? []) if (!inline(classes, name, node)) { all = false; break; }
    if (all) delete classes[name];
  }
  return doc;
}
