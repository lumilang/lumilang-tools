/* lumilangcheck's findings located on the text, without the path its CLI prints. @req WEB-12 */
import { DiagnosticSeverity } from "vscode-languageserver";
import { EXPR_FUNCS } from "../../lumilang/lumiexpr.js";
import { propertiesAt } from "../../lumilang/schemacheck.js";
import { plainExpr, readExpr } from "./expr.js";
import { closest, inner, ownObjects, prop, range, span, strRange, val } from "./tree.js";

const WHERE = /^([A-Za-z_][\w-]*(?:\/[\w-]+)*)((?:\.[A-Za-z_]\w*|\[\d+\])*)(?:\.\.\d+)?:\s+/;
const PATH = String.raw`(?:root|layers)[^\s,]*`;
const LIST = new RegExp(String.raw`: (${PATH}(?:, ${PATH})*)(?:, … \(\d+ nodes\))?$`);
const EMBED = /\b((?:root|layers)(?:\/[\w-]+)+): /g;

function stepInto(value, seg) {
  if (value?.type === "object") {
    const p = prop(value, seg);
    if (p) return { prop: p, value: p.children[1] };
    const kid = /^\d+$/.test(seg) && val(value, "children")?.children?.[Number(seg)];
    return kid ? { prop: null, value: kid } : null;
  }
  const item = value?.type === "array" && /^\d+$/.test(seg) && value.children[Number(seg)];
  return item ? { prop: null, value: item } : null;
}

function resolve(from, segs) {
  let at = null;
  for (const seg of segs) {
    const next = stepInto(at ? at.value : from, seg);
    if (!next) break;
    at = next;
  }
  return at;
}

function home(doc, at) {
  const t = at.value?.type === "object" && prop(at.value, "t");
  if (t) return span(doc, t);
  return span(doc, at.value || at.prop);
}

function tokenRange(c, obj, name) {
  const str = val(obj, "expr");
  if (str?.type !== "string") return null;
  const ref = readExpr(str.value, c.points).refs.find((r) => r.name === name);
  return ref ? strRange(c.doc, str, ref.at, ref.end) : null;
}

const findBinding = (s, key) => [s, ...(s ? [...ownObjects(s)].map(([o]) => o) : [])]
  .find((o) => o?.type === "object" && val(o, "$")?.value === key);

function bindingRange(c, p, key) {
  const node = c.at.value;
  let target = p === "s" ? findBinding(val(node, "s"), key) : resolve(node, p.split("."))?.value;
  if (val(target, "emit")) target = val(target, "emit");
  const dollar = val(target, "$");
  if (dollar?.value === key) return inner(c.doc, dollar);
  return tokenRange(c, target, key);
}

function exprError(c) {
  const v = c.at.value;
  const found = val(v, "expr") ? [[v, []]] : [...ownObjects(v || {})];
  for (const [obj, path] of found) {
    const str = val(obj, "expr");
    if (str?.type !== "string") continue;
    const e = readExpr(str.value, c.points || path.includes("points")).error;
    if (!e || e.message !== c.rest) continue;
    const at = strRange(c.doc, str, e.at, e.end);
    const fn = /^unknown function '(\w+)'/.exec(e.message);
    const best = fn && closest(fn[1], Object.keys(EXPR_FUNCS));
    return { range: at, message: plainExpr(str.value, e), fixes: best ? [{ title: `Change to '${best}'`, edits: [{ range: at, newText: best }] }] : [] };
  }
  return null;
}

const dym = (best) => (best ? ` - did you mean "${best}"?` : "");
const rename = (c, node, best) => (best ? [{ title: `Change to "${best}"`, edits: [{ range: span(c.doc, node), newText: JSON.stringify(best) }] }] : []);

/* What a located message's text names, most specific first: [pattern, (match, c) => fields]. */
const NARROW = [
  [/^"(.+)" is not a property/, (m, c) => {
    const key = c.at.prop.children[0];
    const best = closest(m[1], propertiesAt(c.data, `#/${c.segs.slice(0, -1).join("/")}`).map((p) => p.name));
    return { range: span(c.doc, key), message: `"${m[1]}" is not a property of this node${dym(best)}`, fixes: rename(c, key, best) };
  }],
  [/^"(.*)" is not one of (\[.*\])$/, (m, c) => {
    const options = JSON.parse(m[2]).map(String);
    const best = closest(m[1], options);
    return { message: `"${m[1]}" is not one of ${options.join(", ")}${dym(best)}`, fixes: rename(c, c.at.value, best) };
  }],
  [/^id '(.*)' already used at (\S+)$/, (m, c) => {
    const first = resolve(c.tree, m[2].split("/"));
    const id = first && val(first.value, "id");
    return {
      range: inner(c.doc, val(c.at.value, "id")), message: `id '${m[1]}' is already used`,
      related: id ? [{ location: { uri: c.doc.uri, range: inner(c.doc, id) }, message: "first used here" }] : undefined,
    };
  }],
  [/^route (from|to) '/, (m, c) => ({ range: inner(c.doc, val(val(c.at.value, "route"), m[1])) })],
  [/^'([\w.]+)' (?:binds undeclared state|reads item field) '([^']*)'/, (m, c) => ({ range: bindingRange(c, m[1], m[2]) })],
  [/^each (?:binds undeclared state|over) '/, (m, c) => ({ range: inner(c.doc, val(val(c.at.value, "each"), "$")) })],
  [/^repeat\.binding\.(\w+) /, (m, c) => ({ range: inner(c.doc, val(val(val(c.at.value, "binding"), m[1]), "$")) })],
  [/^`at\.(\w+)` reads '(\w+)'/, (m, c) => ({ range: tokenRange(c, val(val(c.at.value, "at"), m[1]), m[2]) })],
  [/^bound '(\w+)' expression references '(\w+)'/, (m, c) => ({ range: tokenRange(c, val(c.at.value, m[1]), m[2]) })],
  [/[\s\S]/, (m, c) => exprError(c) || {}],
];

function located(c) {
  for (const [re, fn] of NARROW) {
    const m = re.exec(c.rest);
    const got = m && fn(m, c);
    if (got?.range || got?.message) return { range: got.range || home(c.doc, c.at), message: c.rest, ...got };
  }
  return { range: home(c.doc, c.at), message: c.rest };
}

function unlocated(doc, tree, message) {
  const style = /^style '([^']+)'/.exec(message);
  const def = style && prop(val(tree, "styles"), style[1]);
  if (def) return { range: span(doc, def.children[0]), message };
  const list = LIST.exec(message);
  const paths = [...[...message.matchAll(EMBED)].map((m) => m[1]), ...(list ? list[1].split(", ") : [])];
  const ats = paths.map((p) => resolve(tree, p.split("/"))).filter(Boolean);
  if (!ats.length) return { range: range(doc, 0, 1), message };
  return {
    range: home(doc, ats[0]), message: (list ? message.slice(0, list.index) : message).replace(EMBED, ""),
    related: ats.slice(1).map((at) => ({ location: { uri: doc.uri, range: home(doc, at) }, message: "also here" })),
  };
}

export function diagnostic(doc, tree, data, [kind, message]) {
  const w = WHERE.exec(message);
  const segs = w ? w[1].split("/") : [];
  const at = w && prop(tree, segs[0]) ? resolve(tree, segs) : null;
  let found;
  if (at) {
    const suffix = [...w[2].matchAll(/\.([A-Za-z_]\w*)|\[(\d+)\]/g)].map((x) => x[1] ?? x[2]);
    const target = suffix.length ? resolve(at.value, suffix) || at : at;
    found = located({ doc, tree, data, segs, at: target, points: suffix.includes("points"), rest: message.slice(w[0].length) });
  } else {
    found = unlocated(doc, tree, message);
  }
  return {
    range: found.range, message: found.message, relatedInformation: found.related,
    severity: kind === "warn" ? DiagnosticSeverity.Warning : DiagnosticSeverity.Error,
    source: "lumilangcheck", code: kind, data: found.fixes?.length ? { fixes: found.fixes } : undefined,
  };
}
