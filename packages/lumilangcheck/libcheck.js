/* A library held to what its importers rely on (FMT-5): its shape, its scope, each
 * example passing lumilangcheck, and a minor or patch keeping every exported component's
 * params, defaults, keys read and verbs emitted. @req FMT-5 */
import { check } from "./lumilangcheck.js";
import { expand } from "./lumilangexpand.js";
import { scanExpr } from "./lumiexpr.js";
import { canonical, resolve, scopeProblems, withLib } from "./lumilanglib.js";
import { libraryErrors } from "./schemacheck.js";
import { lumilangSchema, libSchema } from "#data";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const CORE = new Set(lumilangSchema.$defs.node.properties.type.enum);
const err = (rule, where, message) => ({ severity: "error", rule, where, message });
const label = (lib) => `${lib.lib}@${lib.version}`;

/* A document holding one instance of `name`, as its example writes it, or with each required param 0. */
function exampleDoc(lib, name) {
  const def = lib.components[name];
  const ex = isObj(def.example) ? def.example : {};
  const required = Object.entries(isObj(def.params) ? def.params : {}).filter(([, d]) => d === null).map(([p]) => [p, 0]);
  const instance = isObj(ex.instance) ? ex.instance : Object.fromEntries(required);
  return { lumilang: lib.lumilang, id: "example", use: { lib: `${lib.lib}@${lib.version}` },
    root: { type: "col", children: [{ ...instance, type: `lib.${name}`, id: "x" }] } };
}

/* Keys an expanded tree reads and verbs it emits, the instance's `x.` taken off; a global key keeps its `/`. */
function touched(tree) {
  const reads = new Set(), emits = new Set();
  const key = (n) => (n.startsWith("x.") ? n.slice(2) : `/${n}`);
  const walk = (v, pk) => {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, pk));
    if (!isObj(v)) return;
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === "string" && (k === "$" || (k === "set" && pk !== "on"))) reads.add(key(x));
      else if (typeof x === "string" && k === "expr") scanExpr(x).refs.filter((r) => !r.call && r.name.startsWith("x.")).forEach((r) => reads.add(key(r.name)));
      else if (typeof x === "string" && (k === "emit" || (pk === "on" && k !== "nav"))) emits.add(key(x));
      else if (k === "set" && isObj(x)) Object.keys(x).forEach((n) => reads.add(key(n)));
      else walk(x, k);
    }
  };
  walk(tree, null);
  return { reads: [...reads].sort(), emits: [...emits].sort() };
}

/** Each exported component's contract: `{params, reads, emits}` by name. */
export function contract(lib, libs = []) {
  const out = {};
  for (const name of (lib.export ?? []).filter((n) => isObj(lib.components?.[n]))) {
    const r = resolve(exampleDoc(lib, name), withLib(libs, lib));
    const ex = r.problems.length ? null : expand(r.doc, CORE);
    out[name] = { params: lib.components[name].params ?? {}, ...touched(ex?.doc.root ?? null) };
  }
  return out;
}

/** A library's own findings: schema, scope, each exported component's example through lumilangcheck. */
export function checkLibrary(lib, libs = []) {
  const problems = libraryErrors(JSON.parse(canonical(lib)), libSchema).map((e) => err("schema", `${label(lib)} ${e.pointer}`, e.message));
  if (problems.length) return problems;
  problems.push(...scopeProblems(lib, libs));
  if (problems.length) return problems;
  for (const name of (lib.export ?? []).filter((n) => isObj(lib.components?.[n]))) {
    const def = lib.components[name];
    if (Object.values(def.params ?? {}).includes(null) && !isObj(def.example?.instance)) {
      problems.push(err("component", `${label(lib)} ${name}`, "a required parameter needs an `example` instance to check it with"));
      continue;
    }
    const doc = exampleDoc(lib, name);
    for (const f of check(doc, { libs: withLib(libs, lib) })) {
      if (f.severity === "error") problems.push({ ...f, where: `${label(lib)} example of ${name}: ${f.where ?? ""}` });
    }
  }
  return problems;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A minor or patch refused where it breaks what `published` promised; a new major may. */
export function compat(next, published, libs = []) {
  const out = [];
  const refuse = (msg) => out.push(err("lib-compat", `${label(next)} against ${label(published)}`, msg));
  const [n0, p0] = [next, published].map((l) => l.version.split(".").map(Number));
  const diff = n0.findIndex((x, i) => x !== p0[i]);
  if (diff < 0 || n0[diff] < p0[diff]) {
    refuse(`${next.version} is not above ${published.version}`);
    return out;
  }
  if (diff === 0) return out;  // a new major may break
  const [was, now] = [contract(published, libs), contract(next, libs)];
  for (const [name, c] of Object.entries(was)) {
    const n = now[name];
    if (!n) { refuse(`removes or stops exporting '${name}'`); continue; }
    for (const [p, d] of Object.entries(c.params)) {
      if (!(p in n.params)) refuse(`'${name}' loses parameter '${p}'`);
      else if (d !== null && n.params[p] === null) refuse(`'${name}' '${p}' becomes required`);
      else if (d !== null && !same(d, n.params[p])) refuse(`'${name}' changes '${p}''s default from ${JSON.stringify(d)} to ${JSON.stringify(n.params[p])}`);
    }
    for (const [p, d] of Object.entries(n.params)) if (!(p in c.params) && d === null) refuse(`'${name}' adds required parameter '${p}'`);
    if (!same(c.reads, n.reads)) refuse(`'${name}' reads [${n.reads}], was [${c.reads}]`);
    if (!same(c.emits, n.emits)) refuse(`'${name}' emits [${n.emits}], was [${c.emits}]`);
  }
  for (const n of published.export ?? []) {
    if (isObj(published.classes?.[n]) && !(isObj(next.classes?.[n]) && (next.export ?? []).includes(n))) refuse(`removes or stops exporting class '${n}'`);
  }
  for (const n of Object.keys(published.looks ?? {})) if (!isObj(next.looks?.[n])) refuse(`removes look '${n}'`);
  for (const [k, list] of Object.entries(next.needs ?? {})) {
    const more = (Array.isArray(list) ? list : []).filter((x) => !(published.needs?.[k] ?? []).includes(x));
    if (more.length) refuse(`needs more ${k} than ${label(published)}: [${more}]`);
  }
  return out;
}
