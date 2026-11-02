/* Components (SPEC 6, Components): a document's `components` written out
 * once per instance, by the rules panel/main/lumilang_expand.inc applies on the
 * panel; panel/test/test_lumilang_expand.py holds the two to the same output.
 * Each written node's source is kept, so a finding lands where it was
 * written. A component's own `classes` are written into the document's as
 * `<component>.<name>`, and a `class` inside its body names them first.
 * Shared by lumilangcheck.js and tools/lumilang-lsp. @req UI-58 @req UI-69 */

export const MAX_DEPTH = 8;
export const PREFIX_MAX = 96;
/** An instance's keys that place its root rather than name a parameter. */
export const PLACEMENT = new Set(["width", "height", "min-width", "min-height", "max-width",
  "max-height", "grow", "span", "at", "hidden", "when"]);

import { ownClasses } from "./lumilangwalk.js";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const has = (o, k) => isObj(o) && Object.hasOwn(o, k);
const alpha = (c) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
const digit = (c) => c >= "0" && c <= "9";

/** Is `v` a `{"param": name}` reference? */
export const isParamRef = (v) => isObj(v) && Object.keys(v).length === 1 && "param" in v;

/** The definition `node` uses, or null for a core node (`core`: the core type names). */
export function componentOf(doc, node, core) {
  if (!isObj(node) || typeof node.type !== "string" || core.has(node.type)) return null;
  return has(doc?.components, node.type) ? doc.components[node.type] : null;
}

// A number's end, its unit included.
function numberEnd(s, i) {
  while (i < s.length && (alpha(s[i]) || digit(s[i]) || s[i] === "." || s[i] === "%")) i++;
  return i;
}

function identEnd(s, i) {
  while (i < s.length && (alpha(s[i]) || digit(s[i]) || (s[i] === "." && alpha(s[i + 1] || "")))) i++;
  return i;
}

class Expander {
  constructor(doc, core) {
    this.doc = doc;
    this.core = core;
    this.origin = new Map();
    this.tooBig = false;
    this.counts = [];   // each unrolled repeat's written count and place: the schema never sees the repeat, so its caller holds the count
    this.sites = new WeakMap();   // a written object -> its keys a parameter filled -> where that value was written
    this.uses = new Map();   // an instance node as written -> its path
    this.misreads = [];   // a parameter an expression reads as a number that is none: where it was written, and what
  }

  def(node) { return componentOf(this.doc, node, this.core); }

  holds(v) {
    if (this.def(v)) return true;
    if (!v || typeof v !== "object") return false;
    return Object.values(v).some((x) => this.holds(x));
  }

  name(sc, s, verb) {
    if (s.startsWith("/")) return s.slice(1);
    if (!verb && has(this.doc.globals, s)) return s;   // a declared global is the host's, never scoped (UI-89)
    const local = !verb && (s.startsWith(".") || has(sc.bind, s) || has(sc.group, s) || this.isIndex(sc, s));
    return local ? s : sc.prefix + s;
  }

  // A repeat's `as` and `<as>_total` in scope: the panel's outer_name(), which hides any other name (UI-59).
  isIndex(sc, s) {
    return typeof sc.as === "string" && (s === sc.as || s === `${sc.as}_total`);
  }

  // A class name in a component's body: its own `<component>.<name>` when it declares one, else the document's.
  className(sc, s) {
    return has(sc.comp?.classes, s) ? `${sc.comp.name}.${s}` : s;
  }

  // A `class`: a name, a list, a condition's branches or a param, each read in the scope it was written in.
  classValue(sc, v) {
    if (typeof v === "string") return this.className(sc, v);
    if (Array.isArray(v)) return v.map((e) => this.classValue(sc, e));
    if (!isObj(v)) return v;
    if (sc.inst && isParamRef(v)) {
      const at = typeof v.param === "string" ? this.paramAt(sc, v.param) : null;
      return at ? this.classValue(at[1], at[0]) : null;
    }
    const out = {};
    for (const [k, m] of Object.entries(v)) out[k] = k === "then" || k === "else" ? this.classValue(sc, m) : this.value(sc, m, k, "class");
    return out;
  }

  // `[value, the scope it reads in, where it was written]`: the instance's key, or the definition's default.
  paramAt(sc, name) {
    if (has(sc.inst, name)) return [sc.inst[name], sc.caller, { node: sc.inst, name }];
    if (has(sc.params, name) && sc.params[name] !== null) return [sc.params[name], { ...sc, inst: null }, { component: sc.comp?.name, name }];
    return null;
  }

  // Where the value of the `{"param"}` at `reference` was finally written, the chain of passes followed.
  writtenAt(scope, reference) {
    let from = null, found;
    while (scope?.inst && isParamRef(reference) && typeof reference.param === "string" && (found = this.paramAt(scope, reference.param))) [reference, scope, from] = found;
    return from;
  }

  // The key `key` of `written` was a parameter's: its value was written at `writtenAt()`.
  mark(scope, written, key, reference) {
    const from = scope.inst && isParamRef(reference) ? this.writtenAt(scope, reference) : null;
    if (from) this.sites.set(written, (this.sites.get(written) ?? new Map()).set(key, from));
  }

  parameterExpression(scope, value, from) {
    if (typeof value === "number") return `(${value})`;
    if (isObj(value) && scope.inst && isParamRef(value)) {
      const found = typeof value.param === "string" ? this.paramAt(scope, value.param) : null;
      return found ? this.parameterExpression(found[1], found[0], found[2]) : "0";
    }
    if (isObj(value) && typeof value.$ === "string") return this.name(scope, value.$, false);
    if (isObj(value) && typeof value.expr === "string") return `(${this.expr(scope, value.expr)})`;
    this.misreads.push({ from, value });
    return "0";
  }

  exprName(sc, n) {
    const builtin = n === "i" || n === "total";
    if (builtin && sc.counted) return String(n === "i" ? sc.sub : sc.total);
    if (builtin || n === "g.uptime" || n === "tick" || this.isIndex(sc, n)) return n;
    if (!sc.inst || !has(sc.params, n)) return this.name(sc, n, false);
    const at = this.paramAt(sc, n);
    return at ? this.parameterExpression(at[1], at[0], at[2]) : "0";
  }

  // A word of an `expr` at `i`: `[text, end, operand]`. A name before `(` is a
  // function, `/name` where an operand starts a global key.
  word(sc, p, i) {
    const global = p[i] === "/";
    const j = identEnd(p, i + (global ? 1 : 0));
    let k = j;
    while (k < p.length && p[k] === " ") k++;
    const call = !global && p[k] === "(";
    const text = global || call ? p.slice(i + (global ? 1 : 0), j) : this.exprName(sc, p.slice(i, j));
    return [text, j, !call];
  }

  expr(sc, p) {
    let out = "", operand = false;
    for (let i = 0, j; i < p.length; i = j) {
      const c = p[i];
      if (digit(c) || (c === "." && digit(p[i + 1] || ""))) {
        j = numberEnd(p, i + 1);
        out += p.slice(i, j);
        operand = true;
      } else if (alpha(c) || (c === "/" && !operand && alpha(p[i + 1] || ""))) {
        let text;
        [text, j, operand] = this.word(sc, p, i);
        out += text;
      } else {
        j = i + 1;
        out += c;
        if (!" \t\n".includes(c)) operand = c === ")";
      }
    }
    return out;
  }

  string(sc, s, key, pk) {
    if (key === "expr") return this.expr(sc, s);
    const verb = key === "emit" || (pk === "on" && key !== "nav");
    if (key === "$" || key === "set" || verb) return this.name(sc, s, verb);
    if (key === "id") return sc.prefix + s + (sc.sub >= 0 ? `_${sc.sub}` : "");
    if (pk === "route" && (key === "from" || key === "to")) return sc.prefix + s;
    return s;
  }

  setAction(sc, v) {
    const out = {};
    for (const [k, m] of Object.entries(v)) out[this.name(sc, k, false)] = typeof m === "string" ? m : this.value(sc, m, null, "set");
    return out;
  }

  members(sc, v, key, at) {
    // A repeat's `i`, `total`, binding and `as` names are its own (an inner repeat keeps the outer's `as`); a shapes group's binding names too.
    const inner = v.type === "repeat" ? { ...sc, counted: false, bind: v.binding, as: typeof v.as === "string" ? v.as : sc.as }
      : v.type === "shapes" ? { ...sc, group: v.binding } : sc;
    const out = {};
    for (const [k, m] of Object.entries(v)) {
      if (k === "set" && isObj(m) && !isParamRef(m)) out[k] = this.setAction(sc, m);
      else if (k === "class") out[k] = this.classValue(sc, m);
      else out[k] = this.value(k === "children" ? inner : sc, m, k, key, k === "children" ? at : null);
      this.mark(sc, out, k, m);
    }
    return out;
  }

  instance(sc, node, def, at) {
    const root = isObj(def) ? def.root : null;
    const id = node.id;
    if (!isObj(root) || typeof id !== "string" || sc.depth >= MAX_DEPTH) return this.node(sc, node, null, at);
    if (sc.prefix.length + id.length + 5 >= PREFIX_MAX) { this.tooBig = true; return null; }
    const prefix = `${sc.prefix}${id}${sc.sub >= 0 ? `_${sc.sub}` : ""}.`;
    const inner = { caller: sc, inst: node, params: isObj(def.params) ? def.params : null, bind: null, prefix, depth: sc.depth + 1, sub: -1, total: 0,
      comp: { name: node.type, classes: ownClasses(def) } };
    const kids = root.type === "shapes" ? { ...inner, group: root.binding } : inner;   // a group root names its own bindings
    const src = `components/${node.type}/root`;
    if (at) {
      this.origin.set(at.ep, { path: src, instance: prefix.slice(0, -1), use: at.sp });
      this.uses.set(node, at.sp);
    }
    const out = {};
    for (const [k, m] of Object.entries(root)) {
      if (k === "id" || (PLACEMENT.has(k) && Object.hasOwn(node, k))) continue;
      if (k === "set" && isObj(m) && !isParamRef(m)) out[k] = this.setAction(inner, m);
      else if (k === "class") out[k] = this.classValue(inner, m);
      else out[k] = this.value(k === "children" ? kids : inner, m, k, "root", k === "children" && at ? { ep: at.ep, sp: src } : null);
      this.mark(inner, out, k, m);
    }
    out.id = prefix.slice(0, -1);
    for (const [key, member] of Object.entries(node)) {
      if (!PLACEMENT.has(key)) continue;
      out[key] = this.value(sc, member, key, null);
      this.mark(sc, out, key, member);
    }
    return out;
  }

  node(sc, v, key, at) {
    if (at) this.origin.set(at.ep, { path: at.sp, instance: sc.prefix ? sc.prefix.slice(0, -1) : null });
    return this.members(sc, v, key, at);
  }

  unroll(sc, rep, out, at, j) {
    this.counts.push({ count: rep.count, path: at ? `${at.sp}/${j}/count` : "root" });
    const count = Number.isInteger(rep.count) ? Math.max(0, Math.min(255, rep.count)) : 0;
    const kids = Array.isArray(rep.children) ? rep.children : [];
    for (let i = 0; i < count; i++) {
      const copy = { ...sc, sub: i, total: count, counted: true };
      kids.forEach((child, c) => out.push(this.value(copy, child, null, "children",
        at && { ep: `${at.ep}/${out.length}`, sp: `${at.sp}/${j}/${c}` })));
    }
  }

  value(sc, v, key, pk, at = null) {
    if (Array.isArray(v)) {
      if (key !== "children") return v.map((e) => this.value(sc, e, null, key === null ? pk : key));
      const out = [];
      v.forEach((e, j) => {
        // A repeat does not nest: one inside a copy stays a repeat, and is refused.
        if (isObj(e) && e.type === "repeat" && sc.sub < 0 && this.holds(e.children)) this.unroll(sc, e, out, at, j);
        else out.push(this.value(sc, e, null, "children", at && { ep: `${at.ep}/${out.length}`, sp: `${at.sp}/${j}` }));
      });
      return out;
    }
    if (isObj(v)) {
      if (sc.inst && isParamRef(v)) {
        const found = typeof v.param === "string" ? this.paramAt(sc, v.param) : null;
        return found ? this.value(found[1], found[0], key, pk) : null;
      }
      const def = (pk === "children" || key === "root") && this.def(v);
      return def ? this.instance(sc, v, def, at) : this.node(sc, v, key, at);
    }
    return typeof v === "string" ? this.string(sc, v, key, pk) : v;
  }
}

/** `doc` with every instance written out: `{doc, origin, tooBig, counts, sites, uses, misreads}`, `origin` taking
 * each written node's path to `{path, instance, use}` - where it was written,
 * the instance it belongs to, and for an instance's root the instance node.
 * `sites` takes a written object and a key a parameter filled to `{node, name}` (the instance that passed it) or
 * `{component, name}` (the default), `uses` an instance node to its path, `misreads` lists `{from, value}`: a
 * parameter an expression reads that is no number, no state key and no expression.
 * Null when the document has no `components`. `core`: the core type names. */
export function expand(doc, core) {
  if (!isObj(doc) || !isObj(doc.components)) return null;
  const x = new Expander(doc, core);
  const top = { caller: null, inst: null, params: null, bind: null, prefix: "", depth: 0, sub: -1, total: 0, comp: null };
  const out = {};
  // The document's classes, then each component's as `<component>.<name>`: where `classes` stands, else last.
  const classes = (v) => {
    const all = isObj(v) ? x.value(top, v, "classes", null) : {};
    for (const [cn, def] of Object.entries(doc.components)) {
      for (const [name, body] of Object.entries(ownClasses(def))) all[`${cn}.${name}`] = x.value(top, body, name, "classes");
    }
    return all;
  };
  for (const [k, v] of Object.entries(doc)) {
    if (k === "components") continue;
    if (k === "classes" && isObj(v)) out.classes = classes(v);
    else if (k === "root") out.root = x.value(top, v, "root", null, { ep: "root", sp: "root" });
    else if (k === "layers" && Array.isArray(v)) {
      out.layers = v.map((layer, i) => (isObj(layer)
        ? Object.fromEntries(Object.entries(layer).map(([lk, lv]) => [lk, lk === "root"
          ? x.value(top, lv, "root", null, { ep: `layers/${i}/root`, sp: `layers/${i}/root` })
          : x.value(top, lv, lk, null)]))
        : x.value(top, layer, null, "layers")));
    } else out[k] = x.value(top, v, k, null);
  }
  if (!("classes" in doc)) {
    const own = classes(undefined);
    if (Object.keys(own).length) out.classes = own;
  }
  return { doc: out, origin: x.origin, tooBig: x.tooBig, counts: x.counts, sites: x.sites, uses: x.uses, misreads: x.misreads };
}
