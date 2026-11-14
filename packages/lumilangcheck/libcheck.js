/* A library held to what its importers rely on (FMT-5): its shape, its scope, each
 * example passing lumilangcheck, and a minor or patch keeping every exported component's
 * params, defaults, keys read and verbs emitted. @req FMT-5 */
import { check } from "./lumilangcheck.js";
import { lowerValues } from "./valuesyntax.js";
import { expand } from "./lumilangexpand.js";
import { scanExpr } from "./lumiexpr.js";
import { canonical, inlineLibraries, scopeProblems, withLib } from "./lumilanglib.js";
import { libraryErrors } from "./schemacheck.js";
import { lumilangSchema, libSchema } from "#data";
import { dropNotes } from "./lumilangwalk.js";
import { LOWERED_PARAMS } from "./lower.js";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const CORE = new Set(lumilangSchema.$defs.node.properties.type.enum);
/* A finding worded to lumilang-tools' MESSAGES.md: `message` "<what>: <why>", `fix` one action. */
const err = (rule, where, what, why, fix) => ({ severity: "error", rule, where, message: `${what}: ${why}`, fix });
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
  const read = (l) => lowerValues(dropNotes(l)).doc;   /* a body's values are read as the checker reads them: its keys are what it reads */
  lib = read(lib);
  libs = libs.map(read);
  for (const name of (lib.export ?? []).filter((n) => isObj(lib.components?.[n]))) {
    const r = inlineLibraries(exampleDoc(lib, name), withLib(libs, lib));
    const ex = r.problems.length ? null : expand(r.doc, CORE);
    out[name] = { params: lib.components[name].params ?? {}, ...touched(ex?.doc.root ?? null) };
  }
  return out;
}

/** A library's own findings: schema, scope, each exported component's example through lumilangcheck. */
export function checkLibrary(lib, libs = []) {
  const problems = libraryErrors(JSON.parse(canonical(lib)), libSchema).map((e) => err("schema", `${label(lib)} ${e.pointer}`,
    `this does not fit the library format (${e.message.replace(/[.]$/, "")})`, "the library does not build", "Correct the value at this place"));
  if (problems.length) return problems;
  problems.push(...scopeProblems(lib, libs));
  if (problems.length) return problems;
  for (const name of (lib.export ?? []).filter((n) => isObj(lib.components?.[n]))) {
    const def = lib.components[name];
    if (Object.values(def.params ?? {}).includes(null) && !isObj(def.example?.instance)) {
      problems.push(err("component", `${label(lib)} ${name}`, "this component has a required parameter and no `example`", "it cannot be checked without one", "Add an `example` instance that sets every required parameter"));
      continue;
    }
    const doc = exampleDoc(lib, name);
    for (const f of check(doc, { libs: withLib(libs, lib) })) {
      if (f.severity !== "error") continue;
      const own = f.where?.startsWith(`${label(lib)} `);   /* a finding on the library's own body is said once, not for each example */
      if (own && problems.some((p) => p.where === f.where && p.message === f.message)) continue;
      problems.push(own ? f : { ...f, where: `${label(lib)} example of ${name}: ${f.where ?? ""}` });
    }
  }
  return problems;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A minor or patch refused where it breaks what `published` promised; a new major may. */
export function compat(next, published, libs = []) {
  const out = [];
  const BREAKS = "documents written for the published version would break";
  const refuse = (what, fix = "Keep the old behaviour, or publish a new major version") => out.push(err("lib-compat", `${label(next)} against ${label(published)}`, what, BREAKS, fix));
  const [n0, p0] = [next, published].map((l) => l.version.split(".").map(Number));
  const diff = n0.findIndex((x, i) => x !== p0[i]);
  if (diff < 0 || n0[diff] < p0[diff]) {
    out.push(err("lib-compat", `${label(next)} against ${label(published)}`, `version ${next.version} is not above ${published.version}`, "it would not replace the published one", "Raise the version number"));
    return out;
  }
  if (diff === 0) return out;  // a new major may break
  const [was, now] = [contract(published, libs), contract(next, libs)];
  for (const [name, c] of Object.entries(was)) {
    const n = now[name];
    if (!n) { refuse(`'${name}' is removed or no longer exported`); continue; }
    for (const [p, d] of Object.entries(c.params)) {
      if (!(p in n.params)) { if (LOWERED_PARAMS[name] !== p) refuse(`'${name}' loses the parameter '${p}'`); }   /* a lowered one: resolve() rewrites the documents written with it */
      else if (d !== null && n.params[p] === null) refuse(`'${name}' now requires '${p}'`);
      else if (d !== null && !same(d, n.params[p])) refuse(`'${name}' changes the default of '${p}' from ${JSON.stringify(d)} to ${JSON.stringify(n.params[p])}`);
    }
    for (const [p, d] of Object.entries(n.params)) if (!(p in c.params) && d === null) refuse(`'${name}' adds the required parameter '${p}'`, "Give it a default, or publish a new major version");
    if (!same(c.reads, n.reads)) refuse(`'${name}' now reads [${n.reads}], where it read [${c.reads}]`);
    if (!same(c.emits, n.emits)) refuse(`'${name}' now sends [${n.emits}], where it sent [${c.emits}]`);
  }
  for (const n of published.export ?? []) {
    if (isObj(published.classes?.[n]) && !(isObj(next.classes?.[n]) && (next.export ?? []).includes(n))) refuse(`the class '${n}' is removed or no longer exported`);
  }
  for (const n of Object.keys(published.looks ?? {})) if (!isObj(next.looks?.[n])) refuse(`the look '${n}' is removed`);
  for (const [k, list] of Object.entries(next.needs ?? {})) {
    const more = (Array.isArray(list) ? list : []).filter((x) => !(published.needs?.[k] ?? []).includes(x));
    if (more.length) refuse(`it needs more ${k} than ${label(published)}: [${more}]`, "Keep the panel needs, or publish a new major version");
  }
  return out;
}
